use std::cell::RefCell;

use oxc::{
	allocator::{Allocator, Vec},
	ast_visit::Visit,
	diagnostics::OxcDiagnostic,
	parser::{ParseOptions, Parser},
	span::SourceType,
};
use thiserror::Error;

pub mod cfg;
mod changes;
mod rewrite;
mod visitor;

use cfg::{Config, Flags, UrlRewriter};
use changes::JsChanges;
use visitor::Visitor;

#[derive(Error, Debug)]
pub enum RewriterError {
	#[error("transformer error: {0}")]
	Transformer(#[from] transform::TransformError),
	#[error("url rewriter error: {0}")]
	Url(Box<dyn std::error::Error + Sync + Send>),
	#[error("formatting error: {0}")]
	Formatting(#[from] std::fmt::Error),

	/// The source is not parseable javascript. See [`RewriterError::is_source_fault`].
	///
	/// This used to be spelled `OxcPanicked`, after oxc's `ParserReturn::panicked` flag, and the
	/// name cost real debugging time: it reads as "the parser crashed", so it looks like our bug
	/// and like something `catch_unwind` would contain. It is neither. oxc's own docs define the
	/// flag as "the parser cannot recover, so it aborted and `program` is empty" -- an ordinary
	/// fatal syntax error, reported by return value. No Rust panic happens (and none could be
	/// caught anyway: this workspace builds with `panic = "abort"`).
	#[error("source is not parseable javascript: {0}")]
	InvalidSource(String),
	#[error("Already rewriting")]
	AlreadyRewriting,
	#[error("Not rewriting")]
	NotRewriting,
	#[error("Changes left over")]
	Leftover,
}

impl RewriterError {
	/// Is the SOURCE at fault (invalid javascript), rather than the rewriter?
	///
	/// This is the one question that decides whether the original source may be served when a
	/// rewrite fails, and until now nothing asked it -- every failure took the same path.
	///
	/// Invalid source is harmless to hand back: it does not execute. The browser raises the same
	/// SyntaxError with or without the proxy, which is usually the point -- Google evaluates
	/// `x='` on purpose, as an environment probe, and expects to catch the throw.
	///
	/// Our own failure is a different thing entirely. That source was valid and was going to run;
	/// handing it back unrewritten runs it WITHOUT the wrap, so it reads the real `location`, the
	/// real origin and the real cookies. Unwrapped code seeing the real origin is exactly the
	/// family of bugs that broke the YouTube chat panel and reCAPTCHA.
	pub fn is_source_fault(&self) -> bool {
		matches!(self, Self::InvalidSource(_))
	}
}

#[derive(Debug)]
pub struct RewriteResult<'alloc> {
	pub js: Vec<'alloc, u8>,
	pub sourcemap: Vec<'alloc, u8>,

	pub errors: std::vec::Vec<OxcDiagnostic>,
	pub flags: Flags,
}

pub struct Rewriter {
	changes: RefCell<Option<JsChanges<'static, 'static>>>,
}

impl Rewriter {
	fn take_changes<'alloc: 'data, 'data>(
		&'data self,
		alloc: &'alloc Allocator,
	) -> Result<JsChanges<'alloc, 'data>, RewriterError> {
		let mut slot = self
			.changes
			.try_borrow_mut()
			.map_err(|_| RewriterError::AlreadyRewriting)?;

		slot.take()
			.ok_or(RewriterError::AlreadyRewriting)
			.and_then(|x| {
				let mut x = unsafe {
					std::mem::transmute::<JsChanges<'static, 'static>, JsChanges<'alloc, 'data>>(x)
				};
				x.set_alloc(alloc)?;
				Ok(x)
			})
	}

	fn put_changes<'alloc: 'data, 'data>(
		&'data self,
		mut changes: JsChanges<'alloc, 'data>,
	) -> Result<(), RewriterError> {
		if !changes.empty() {
			return Err(RewriterError::Leftover);
		}

		let mut slot = self
			.changes
			.try_borrow_mut()
			.map_err(|_| RewriterError::AlreadyRewriting)?;

		if slot.is_some() {
			Err(RewriterError::NotRewriting)
		} else {
			changes.take_alloc()?;

			let changes = unsafe {
				std::mem::transmute::<JsChanges<'alloc, 'data>, JsChanges<'static, 'static>>(
					changes,
				)
			};

			slot.replace(changes);

			Ok(())
		}
	}

	/// Put the changes back after a failed rewrite, discarding whatever was half-built.
	///
	/// ⚠ This is not tidiness. It is the difference between one failed rewrite and a Rewriter that
	/// is broken for the rest of the page's life.
	///
	/// `take_changes` empties the slot and only `put_changes` refills it. Every early return
	/// between the two used to skip the refill, leaving the slot empty forever -- and `take_changes`
	/// reads an empty slot as [`RewriterError::AlreadyRewriting`], so every later `rewrite` on this
	/// instance failed too. Two paths could do it: the url rewriter reporting an error, and
	/// `perform` failing.
	///
	/// The instance is then reused, which is what turns a local bug into a page-wide one.
	/// `getRewriter` (`shared/rewriters/wasm.ts`) keeps a module-level pool that never evicts, so
	/// the broken Rewriter goes right back in and is handed out again. On the JS side a failed
	/// rewrite falls back to `allowInvalidJs` -- on by default -- which returns the ORIGINAL source.
	/// So one transient error would quietly turn the rewriter into a pass-through: every script
	/// after it served unwrapped, reading the real origin, with nothing in the log but a warning
	/// that looks like the harmless `x='` one.
	///
	/// Not observed in production (the console dump has no `Already rewriting`), so this is a hole
	/// being closed, not an outage being explained.
	fn restore(&self, mut changes: JsChanges<'_, '_>) {
		// Before anything else: these changes borrow from the allocator, and the caller resets it
		// as soon as we return.
		changes.clear();
		let _ = changes.take_alloc();

		if let Ok(mut slot) = self.changes.try_borrow_mut() {
			if slot.is_none() {
				// SAFETY: same as put_changes. The allocator reference is gone and the change list
				// is empty, so nothing in here borrows from the arena any more.
				let changes = unsafe {
					std::mem::transmute::<JsChanges<'_, '_>, JsChanges<'static, 'static>>(changes)
				};

				slot.replace(changes);
			}
		}
	}

	pub fn new() -> Self {
		Self {
			changes: RefCell::new(Some(JsChanges::new())),
		}
	}

	pub fn rewrite<'alloc: 'data, 'data, E: UrlRewriter>(
		&'data self,
		alloc: &'alloc Allocator,
		js: &'data str,
		config: Config,
		flags: Flags,
		rewriter: &E,
	) -> Result<RewriteResult<'alloc>, RewriterError> {
		let source_type = SourceType::unambiguous()
			.with_javascript(true)
			.with_module(flags.is_module)
			.with_standard(true);
		let parsed = Parser::new(alloc, js, source_type)
			.with_options(ParseOptions {
				allow_v8_intrinsics: true,
				allow_return_outside_function: true,
				..Default::default()
			})
			.parse();

		if parsed.panicked {
			use std::fmt::Write;

			let mut errors = String::new();
			for error in parsed.errors {
				writeln!(errors, "{error}")?;
			}
			return Err(RewriterError::InvalidSource(errors));
		}

		let jschanges = self.take_changes(alloc)?;

		// The slot is empty from here down, and only `put_changes` refills it. Every exit below has
		// to go through one of the two, or this Rewriter is bricked -- see `restore`.
		let mut visitor = Visitor {
			alloc,
			jschanges,
			error: None,

			config: &config,
			rewriter: rewriter,
			flags,
		};
		visitor.visit_program(&parsed.program);
		if let Some(error) = visitor.error {
			self.restore(visitor.jschanges);

			return Err(RewriterError::Url(error));
		}
		let mut jschanges = visitor.jschanges;

		let changed = match jschanges.perform(js, &config, &visitor.flags) {
			Ok(changed) => changed,
			Err(err) => {
				self.restore(jschanges);

				return Err(err);
			}
		};

		self.put_changes(jschanges)?;

		let js: Vec<'alloc, u8> = changed.source;
		let sourcemap: Vec<'alloc, u8> = changed.map;

		Ok(RewriteResult {
			js,
			sourcemap,
			errors: parsed.errors,
			flags: visitor.flags,
		})
	}
}

#[cfg(test)]
mod tests {
	use std::error::Error;

	use oxc::allocator::{Allocator, StringBuilder};

	use super::{
		Rewriter, RewriterError,
		cfg::{Config, Flags, UrlRewriter},
	};

	fn config() -> Config {
		Config {
			prefix: "/scramjet/".to_string(),

			wrapfn: "$wrap".to_string(),
			wrappropertybase: "$sj_".to_string(),
			wrappropertyfn: "$prop".to_string(),
			cleanrestfn: "$clean".to_string(),
			importfn: "$import".to_string(),
			rewritefn: "$rewrite".to_string(),
			wrappostmessagefn: "$wrapPostMessage".to_string(),
			metafn: "$meta".to_string(),
			pushsourcemapfn: "$pushsourcemap".to_string(),

			trysetfn: "$tryset".to_string(),
			templocid: "$temploc".to_string(),
			tempunusedid: "$tempunused".to_string(),
		}
	}

	fn flags(is_module: bool) -> Flags {
		Flags {
			base: "https://example.com/".to_string(),
			sourcetag: "test".to_string(),

			is_module,
			capture_errors: false,
			scramitize: false,
			do_sourcemaps: false,
			disable_computed_wrap: false,
			destructure_rewrites: false,
		}
	}

	struct UrlOk;
	impl UrlRewriter for UrlOk {
		fn rewrite(
			&self,
			_cfg: &Config,
			_flags: &Flags,
			url: &str,
			builder: &mut StringBuilder,
			_module: bool,
		) -> Result<(), Box<dyn Error + Sync + Send>> {
			builder.push_str(url);

			Ok(())
		}
	}

	/// Stands in for the real one refusing: on the wasm side it is a callback into JS, so anything
	/// it throws arrives here as an error.
	struct UrlRefuses;
	impl UrlRewriter for UrlRefuses {
		fn rewrite(
			&self,
			_cfg: &Config,
			_flags: &Flags,
			_url: &str,
			_builder: &mut StringBuilder,
			_module: bool,
		) -> Result<(), Box<dyn Error + Sync + Send>> {
			Err("refused".into())
		}
	}

	#[test]
	fn unterminated_string_is_the_sources_fault() {
		let alloc = Allocator::default();
		let rewriter = Rewriter::new();

		// Google evaluates exactly this on purpose, as an environment probe. Nine lines of the
		// production console dump were this and nothing else.
		let err = rewriter
			.rewrite(&alloc, "x='", config(), flags(false), &UrlOk)
			.expect_err("`x='` does not parse");

		assert!(err.is_source_fault(), "got {err:?}");
		assert!(err.to_string().contains("Unterminated string"), "got {err}");

		rewriter
			.rewrite(&alloc, "let x = 1;", config(), flags(false), &UrlOk)
			.expect("a source that does not parse must not affect the next rewrite");
	}

	#[test]
	fn a_url_rewriter_failure_does_not_brick_the_rewriter() {
		let alloc = Allocator::default();
		let rewriter = Rewriter::new();

		let err = rewriter
			.rewrite(&alloc, "import \"./a.js\";", config(), flags(true), &UrlRefuses)
			.expect_err("the url rewriter refused, so the rewrite has to fail");

		assert!(matches!(err, RewriterError::Url(_)), "got {err:?}");
		assert!(
			!err.is_source_fault(),
			"the source parsed fine -- the fault is ours, and serving it unrewritten would run it \
			 without the wrap"
		);

		// The regression. Without `restore`, the changes never went back in the slot, and this
		// second call failed with AlreadyRewriting -- as would every later call on this instance,
		// which the module-level pool in wasm.ts keeps handing out.
		rewriter
			.rewrite(&alloc, "let x = location.href;", config(), flags(false), &UrlOk)
			.expect("the rewriter has to survive a url rewriter failure");
	}

	/// Reescreve e devolve o JS como texto, para as asserções de conteúdo.
	fn reescrever(js: &str, destructure: bool) -> String {
		let alloc = Allocator::default();
		let rewriter = Rewriter::new();
		let mut f = flags(false);
		f.destructure_rewrites = destructure;

		let out = rewriter
			.rewrite(&alloc, js, config(), f, &UrlOk)
			.expect("fonte válida tem que reescrever");

		String::from_utf8(out.js.to_vec()).expect("saída é utf-8")
	}

	/// `location` dentro de um padrão de ARRAY saía sem `$wrap`, e sair sem wrap significa que o
	/// script lê a origem real do servidor em vez da do site proxiado — o mesmo furo de isolamento
	/// que `06e978c0` fechou em quatro outros lugares.
	///
	/// A causa era um `_ => {}` em `recurse_binding_pattern`: `ObjectPattern` tinha braço,
	/// `ArrayPattern` caía no catch-all e nunca era percorrido. O `coverage_checked` do próprio
	/// rewriter apontava para cá com dois avisos (`Function.params` e
	/// `ArrowFunctionExpression.params`), que sumiram com o conserto.
	///
    /// ⚠ Só reproduz com `destructure_rewrites` LIGADO — que é o estado de PRODUÇÃO
	/// (`packages/core/src/index.ts`). O `flags()` destes testes usa `false`, herdado do upstream,
	/// e é por isso que nada aqui pegava o defeito: os testes exercitavam o caminho que produção
	/// não usa.
	#[test]
	fn location_em_padrao_de_array_nao_escapa_do_wrap() {
		let casos = [
			"function f([x = location]) {}",
			"const f = ([x = location]) => {};",
			"const o = { m([x = location]) {} };",
			"class C { m([x = location]) {} }",
			"function f([[x = location]]) {}",
			"function f([x = top]) {}",
			"function f([x = parent]) {}",
			"let [x = location] = a;",
			"try {} catch ([e = location]) {}",
		];

		for js in casos {
			let saida = reescrever(js, true);
			assert!(
				saida.contains("$wrap("),
				"não embrulhou o global em `{js}`; saiu `{saida}`"
			);
		}
	}

	/// A contraprova: o padrão de OBJETO sempre funcionou. Se um dia esta afirmação cair junto com
	/// a de cima, o defeito é outro — e é essa assimetria que denunciou o buraco.
	#[test]
	fn location_em_padrao_de_objeto_continua_embrulhado() {
		for js in ["function f({x = location}) {}", "const f = ({x = location}) => {};"] {
			let saida = reescrever(js, true);
			assert!(saida.contains("$wrap("), "regressão em `{js}`; saiu `{saida}`");
		}
	}

	/// O `return` que existia depois do primeiro shorthand perigoso cegava o objeto INTEIRO —
	/// inclusive os props ANTERIORES, que o laço só tinha inspecionado sem percorrer. Medido:
	/// `({k: parent})` sozinho já saía `({k: $wrap(parent)})`, mas `({location, k: parent})` saía
	/// com o `parent` cru. Cada `$wrap` que falta é a origem real do servidor chegando ao script
	/// da página — o mesmo furo de `[x = location]`, por outro caminho.
	///
	/// O aviso de `coverage_checked` em `ObjectExpression.properties` apontava exatamente para cá,
	/// e o programa mínimo que ele imprimia (`({k: location})`) NÃO demonstrava o escape: era só um
	/// programa que alcança o nó. Quem demonstra precisa de dois props.
	#[test]
	fn um_shorthand_perigoso_nao_cega_o_resto_do_objeto() {
		// A contraprova primeiro: sozinhos, estes sempre foram embrulhados.
		assert_eq!(reescrever("({k: parent})", true), "({k: $wrap(parent)})");

		for (js, esperados) in [
			("({location, k: parent})", 2),
			("({k: parent, location})", 2),
			("({location, top})", 2),
			("({location, [top]: 1})", 2),
		] {
			let saida = reescrever(js, true);
			let n = saida.matches("$wrap(").count();
			assert_eq!(
				n, esperados,
				"`{js}` devia embrulhar {esperados} globais; saiu `{saida}`"
			);
		}

		// E o segundo prop continua sendo tratado mesmo quando não é um `$wrap`.
		let saida = reescrever("({location, k: window.location})", true);
		assert!(saida.contains("window.$sj_location"), "saiu `{saida}`");
	}

	/// Um alvo de atribuição DENTRO de um padrão de desestruturação recebia tratamento diferente do
	/// mesmo alvo fora dele. A causa: três cópias do mesmo `match` — uma em cada `recurse_*`, mais
	/// a de `handle_for_of_in` — e duas delas com um `_ => {}` no lugar dos braços de membro. É a
	/// mesma forma do defeito de `ArrayPattern` que `130e658` fechou: um catch-all engolindo uma
	/// variante que precisava de braço.
	///
    /// Cada par abaixo é (desestruturado, o que o equivalente SOLTO produz). Os equivalentes soltos
	/// estão medidos na contraprova, para os literais esperados não serem invenção minha.
	#[test]
	fn alvo_de_membro_em_desestruturacao_recebe_o_mesmo_tratamento() {
		// O espaço antes do `$prop` vem do PR #187: o wrapper nunca gruda no que vem antes.
		const LE: &str = "obj[ $prop(($wrap(location)))]";
		const ESCREVE: &str = "window.$sj_location";

		// Contraprova: fora da desestruturação, sempre funcionou.
		assert!(reescrever("obj[location] = x", true).contains(LE));
		assert!(reescrever("window.location = x", true).contains(ESCREVE));

		for (js, esperado) in [
			("({a: obj[location]} = x)", LE),
			("[obj[location]] = x", LE),
			("({a: window.location} = x)", ESCREVE),
			("[window.location] = x", ESCREVE),
			("for ({a: obj[location]} of y);", LE),
			("for ([window.location] of y);", ESCREVE),
			("[obj[location] = 1] = x", LE),
			("[...obj[location]] = x", LE),
			// a CHAVE de um prop desestruturado também é uma expressão
			("({[location]: x} = y)", "$prop(($wrap(location)))"),
		] {
			let saida = reescrever(js, true);
			assert!(
				saida.contains(esperado),
				"`{js}` devia conter `{esperado}`; saiu `{saida}`"
			);
		}
	}

	/// `({...obj.a} = x)` é JS VÁLIDO — o alvo de um rest pode ser qualquer expressão de membro — e
	/// caía num `panic!("what?")`. O workspace compila com `panic = "abort"`, então em release o
	/// pânico é um trap do wasm: uma página com essa sintaxe derruba o rewriter inteiro, e não só
	/// aquele script. É indisponibilidade, não vazamento — e por isso nenhuma bancada de escape
	/// jamais o encontraria.
	#[test]
	fn rest_com_alvo_de_membro_nao_derruba_o_rewriter() {
		assert_eq!(reescrever("({...obj.a} = x)", true), "({...obj.a} = x)");

		// E o alvo do rest passou a ser percorrido, nas duas formas.
		let saida = reescrever("({...obj[location]} = x)", true);
		assert!(saida.contains("$wrap(location)"), "saiu `{saida}`");
		let saida = reescrever("[...location] = x", true);
		assert!(saida.contains("$temploc"), "saiu `{saida}`");
	}

	/// `var { location: a } = self` liga `a`, e a chave `location` é o nome lido do objeto. Ela sai
	/// como `$sj_location`, a mesma de `const`, e nada é atribuído ao `location` do escopo. Com o
	/// nome temporário na chave, `a` recebia `undefined`: um script que guarda os globais de uma vez
	/// (`var {parent: p, location: l, navigator: n} = globalThis`) ficava sem o endereço da página.
	#[test]
	fn chave_location_de_var_desestruturado_le_o_location_do_objeto() {
		let saida = reescrever("var {location: a} = self; f(a);", true);
		assert_eq!(saida, "var {$sj_location: a} = self; f(a);");

		let saida = reescrever("var {top: t, location: {href: h}} = self;", true);
		assert_eq!(saida, "var {$sj_top: t, $sj_location: {href: h}} = self;");

		// O valor que é o identificador `location` continua indo para o nome temporário.
		let saida = reescrever("var {x: location} = self;", true);
		assert!(saida.contains("{x: $temploc}"), "saiu `{saida}`");
	}

	/// O `$rewrite(` de um `eval` direto envolve o primeiro argumento pela posição dele, e leva o
	/// `eval` chamado para o cliente conferir se é o nativo. Contado do fim do nome, ele caía depois
	/// de um espaço ou dentro de um comentário, e o código saía quebrado.
	#[test]
	fn eval_direto_envolve_o_primeiro_argumento() {
		assert_eq!(reescrever("eval (\"1\")", true), "eval ($rewrite(\"1\",eval))");
		assert_eq!(reescrever("eval/* c */(\"1\")", true), "eval/* c */($rewrite(\"1\",eval))");
		assert_eq!(reescrever("(eval)(\"1\", 2)", true), "(eval)($rewrite(\"1\",eval), 2)");
		assert_eq!(reescrever("eval(...a)", true), "eval($rewrite(...a))");
		assert_eq!(reescrever("eval()", true), "eval()");
	}

	/// `delete o.eval` apaga a propriedade de `o`; com o nome trocado por `$sj_eval`, ela ficava.
	#[test]
	fn delete_de_propriedade_insegura_apaga_a_propriedade() {
		assert_eq!(reescrever("delete o.eval; delete o[\"top\"];", true), "delete o.eval; delete o[\"top\"];");
		assert_eq!(
			reescrever("delete Error.prepareStackTrace;", true),
			"delete Error.$sj_prepareStackTrace;"
		);
	}

	/// `[location = 1] = x` aplicava o `TempVar` sobre o span do `location = 1` INTEIRO e saía
	/// `[$temploc] = x`: o default sumia, e `location` recebia `undefined` em vez de 1 quando `x[0]`
	/// não existe. Sobre o span do alvo vira `[$temploc = 1]`, que é o que o lado do OBJETO
	/// (`({a: location = 1} = x)`) sempre fez — a assimetria entre os dois é que denunciou.
	/// Defeito de correção, não de isolamento; o outro tipo que uma bancada de escape não pega.
	#[test]
	fn default_de_array_desestruturado_sobrevive_a_reescrita() {
		let saida = reescrever("[location = 1] = x", true);
		assert!(
			saida.contains("[$temploc = 1]"),
			"o default foi engolido; saiu `{saida}`"
		);

		// E um padrão aninhado atrás de um default deixou de passar batido.
		let saida = reescrever("[{location} = 1] = x", true);
		assert!(saida.contains("$sj_location"), "saiu `{saida}`");
	}

	/// Reescreve como módulo (`<script type=module>`), com `destructure_rewrites` ligado como em
	/// produção.
	fn reescrever_modulo(js: &str) -> String {
		let alloc = Allocator::default();
		let rewriter = Rewriter::new();
		let mut f = flags(true);
		f.destructure_rewrites = true;

		let out = rewriter
			.rewrite(&alloc, js, config(), f, &UrlOk)
			.expect("módulo válido tem que reescrever");

		String::from_utf8(out.js.to_vec()).expect("saída é utf-8")
	}

	/// O `import()` do site fica no script dele, e só o endereço passa pelo cliente: é do script que
	/// o navegador tira o nonce de um documento com `strict-dynamic`, e as opções do `with`.
	#[test]
	fn import_dinamico_continua_nativo() {
		for (js, esperado) in [
			("import('a.js')", r#"import($import("https://example.com/",'a.js'))"#),
			(
				"import(x, { with: { type: 'json' } })",
				r#"import($import("https://example.com/",x), { with: { type: 'json' } })"#,
			),
			(
				"import(location)",
				r#"import($import("https://example.com/",$wrap(location)))"#,
			),
			("import /* c */ ((a, b))", r#"import /* c */ ($import("https://example.com/",(a, b)))"#),
		] {
			assert_eq!(reescrever_modulo(js), esperado, "`{js}`");
		}
	}

	/// Um nome do import map sai como o site o escreveu, no `import` e no `export ... from`.
	#[test]
	fn nome_do_import_map_sai_intacto() {
		for js in [
			"import a from 'react'",
			"import a from 'node:fs'",
			"export * from 'react'",
			"export { a } from 'react/jsx-runtime'",
		] {
			assert_eq!(reescrever_modulo(js), js);
		}
		for js in [
			"import a from './a.js'",
			"export * from '/a.js'",
			"export { a } from 'https://cdn.example/a.js'",
		] {
			assert_ne!(reescrever_modulo(js), js, "`{js}` é um endereço");
		}
	}

	/// O corpo de uma declaração exportada é código comum e passa pelo visitor como qualquer outro.
	/// Dentro do quadro do motor, `top` sem `$wrap` é a janela do shell, na origem do portal: um
	/// `export function` que o lesse alcançaria o ambiente. Cada caso traz o marcador que a mesma
	/// forma produz fora do `export`, e a contraprova abaixo o mede.
	#[test]
	fn corpo_de_declaracao_exportada_passa_pelo_visitor() {
		// Contraprova: sem o `export`, as mesmas formas sempre foram reescritas.
		assert!(reescrever_modulo("const x = location.href").contains("$wrap(location)"));
		assert!(reescrever_modulo("function f(){ return top }").contains("$wrap(top)"));
		assert!(reescrever_modulo("function g(){ return import('a.js') }").contains("$import("));

		for (js, esperados) in [
			("export const x = location.href", &["$wrap(location)"][..]),
			("export function f(){ return top }", &["$wrap(top)"][..]),
			(
				"export class C { m() { top.location = 'https://evil.example/' } }",
				&["$wrap(top)", "$sj_location"][..],
			),
			(
				"export function g(){ return import('https://cdn.example/x.js') }",
				&["$import("][..],
			),
			("export let [y = parent] = []", &["$wrap(parent)"][..]),
		] {
			let saida = reescrever_modulo(js);
			for esperado in esperados {
				assert!(
					saida.contains(esperado),
					"`{js}` devia conter `{esperado}`; saiu `{saida}`"
				);
			}
			assert!(
				saida.starts_with("export "),
				"o `export` tem que sobreviver; saiu `{saida}`"
			);
		}

		// `export default` e `export { h }` já eram reescritos, e os especificadores são nomes de
		// binding: `export { top }` exporta um local chamado `top`, e não pode virar `$wrap`. O nome que
		// o reescritor troca na leitura sai também, para `ns.top` achar o que o módulo exporta.
		assert!(reescrever_modulo("export default top").contains("$wrap(top)"));
		assert_eq!(
			reescrever_modulo("const top = 1; export { top }"),
			"const top = 1; export { top,top as $sj_top }"
		);
		assert_eq!(
			reescrever_modulo("export { a as parent, b } from './x.js'").matches("a as $sj_parent").count(),
			1
		);
		assert!(reescrever_modulo("export function parent(){}").ends_with(";export{parent as $sj_parent};"));
	}

	/// O que sai do rewriter tem de continuar sendo JavaScript, e quem confere é o mesmo parser.
	fn saida_e_js_valido(js: &str) -> bool {
		let alloc = Allocator::default();
		let parsed = oxc::parser::Parser::new(&alloc, js, oxc::span::SourceType::cjs()).parse();
		parsed.errors.is_empty() && !parsed.panicked
	}

	/// O ponto de inserção do `$wrapPostMessage` é o começo de uma expressão qualquer, e em código
	/// minificado ela pode vir colada numa palavra-chave (`typeof(x).postMessage`). Sem separador, o
	/// nome do wrapper gruda nela e a saída vira um identificador só (`typeof$wrapPostMessage`), que
	/// lança `ReferenceError` na página. O conserto é o PR #187 do upstream.
	#[test]
	fn wrapper_inserido_depois_de_palavra_chave_nao_gruda_nela() {
		for js in [
			"if (\"function\" != typeof(this.target = i).postMessage) {}",
			"void(x).postMessage(1, '*')",
			"function f(x){ return(x).postMessage(1, '*') }",
		] {
			let saida = reescrever(js, true);
			assert!(saida.contains("$wrapPostMessage("), "`{js}` perdeu o wrapper; saiu `{saida}`");
			assert!(saida_e_js_valido(&saida), "`{js}` saiu inválido: `{saida}`");
			for colado in ["typeof$", "void$", "return$"] {
				assert!(!saida.contains(colado), "`{js}` saiu com `{colado}`: `{saida}`");
			}
		}
	}

	/// O `delete x.postMessage` apaga a propriedade do próprio `x`: o operando fica sem o wrapper,
	/// e o objeto dele continua reescrito como qualquer expressão.
	#[test]
	fn delete_de_postmessage_fica_sem_o_wrapper() {
		for js in ["delete o.postMessage", "delete o[\"postMessage\"]", "x = delete a.b.postMessage"] {
			let saida = reescrever(js, true);
			assert!(!saida.contains("$wrapPostMessage("), "`{js}` saiu com o wrapper: `{saida}`");
			assert!(saida_e_js_valido(&saida), "`{js}` saiu inválido: `{saida}`");
		}
		let saida = reescrever("delete location.postMessage", true);
		assert!(saida.contains("$wrap("), "o objeto do delete perdeu a reescrita: `{saida}`");
		let saida = reescrever("o.postMessage(1)", true);
		assert!(saida.contains("$wrapPostMessage("), "a chamada perdeu o wrapper: `{saida}`");
	}

	#[test]
	fn only_invalid_source_is_the_sources_fault() {
		assert!(RewriterError::InvalidSource(String::new()).is_source_fault());

		assert!(!RewriterError::AlreadyRewriting.is_source_fault());
		assert!(!RewriterError::NotRewriting.is_source_fault());
		assert!(!RewriterError::Leftover.is_source_fault());
		assert!(!RewriterError::Url("refused".into()).is_source_fault());
	}
}
