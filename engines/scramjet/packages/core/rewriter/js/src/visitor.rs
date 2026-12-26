use std::error::Error;

use coverage_macro::coverage_checked;
use oxc::{
	allocator::{Allocator, StringBuilder},
	ast::ast::{
		Argument, AssignmentExpression, AssignmentTarget, AssignmentTargetMaybeDefault,
		AssignmentTargetProperty, AssignmentTargetPropertyIdentifier, BindingPattern,
		BindingPatternKind, BindingProperty, CallExpression, ChainElement, ComputedMemberExpression,
		Declaration, ModuleExportName, PropertyKind, RegExpLiteral,
		DebuggerStatement, ExportAllDeclaration, ExportNamedDeclaration, Expression, ForStatement,
		ForStatementInit, ForStatementLeft, FormalParameter, FunctionBody, IdentifierReference,
		ImportDeclaration, ImportExpression, MemberExpression, MetaProperty, NewExpression,
		ObjectAssignmentTarget, ObjectExpression, ObjectPattern, ObjectPropertyKind,
		PrivateIdentifier, PropertyKey, ReturnStatement, SimpleAssignmentTarget, Statement,
		StringLiteral, ThisExpression, UnaryExpression, UnaryOperator, UpdateExpression,
		VariableDeclaration, VariableDeclarationKind, VariableDeclarator,
	},
	ast_visit::{Visit, walk},
	span::{Atom, GetSpan, Span},
};

use crate::{
	cfg::{Config, Flags, UrlRewriter},
	changes::JsChanges,
	rewrite::rewrite,
};

// required stub markers
macro_rules! audit_skip { ($($t:tt)*) => {}; }
#[allow(unused)]
macro_rules! skip_field { ($($t:tt)*) => {}; }

// js MUST not be able to get a reference to any of these because sbx
//
// maybe move this out of this lib?
const UNSAFE_GLOBALS: &[&str] = &["parent", "top", "location", "eval"];

// vssh fork: propriedades que só se reescrevem como membro de um objeto. O `Error.prepareStackTrace`
// que o motor instala é o que o V8 chama para formatar a pilha, e num Chrome sem o motor ele não
// existe: o site lê e escreve o dele em `$scramjet__prepareStackTrace` (ver `client/shared/wrap.ts`).
const UNSAFE_MEMBERS: &[&str] = &["prepareStackTrace"];

fn propriedade_insegura(nome: &str) -> bool {
	UNSAFE_GLOBALS.contains(&nome) || UNSAFE_MEMBERS.contains(&nome)
}

/// O nome de uma chave de padrão que está escrita no código. Uma chave calculada não tem um.
fn nome_da_chave<'data>(chave: &PropertyKey<'data>) -> Option<Atom<'data>> {
	match chave {
		PropertyKey::StaticIdentifier(id) => Some(id.name),
		PropertyKey::StringLiteral(s) => Some(s.value),
		_ => None,
	}
}

pub struct Visitor<'alloc, 'data, E>
where
	E: UrlRewriter,
{
	pub alloc: &'alloc Allocator,
	pub jschanges: JsChanges<'alloc, 'data>,
	pub error: Option<Box<dyn Error + Sync + Send>>,

	pub config: &'data Config,
	pub rewriter: &'data E,
	pub flags: Flags,
}

impl<'data, E> Visitor<'_, 'data, E>
where
	E: UrlRewriter,
{
	fn rewrite_url(&mut self, url: &StringLiteral<'data>, module: bool) {
		let mut builder = StringBuilder::from_str_in(&self.config.prefix, self.alloc);
		if self.error.is_some() {
			builder.push_str("__URL_REWRITER_ALREADY_ERRORED__");
		} else if let Err(err) =
			self.rewriter
				.rewrite(self.config, &self.flags, &url.value, &mut builder, module)
		{
			self.error.replace(err);
			builder.push_str("__URL_REWRITER_ERROR__");
		}
		let text = builder.into_str();

		self.jschanges
			.add(rewrite!(url.span.shrink(1), Replace { text }));
	}

	/// O especificador de um `import` ou de um `export ... from`. Um nome (`react`, `node:fs`) é do
	/// import map da página, e vai ao navegador como o site o escreveu. A mesma régua, do lado do
	/// cliente, é a `ehEnderecoDeModulo` de `shared/rewriters/url.ts`.
	fn rewrite_specifier(&mut self, source: &StringLiteral<'data>) {
		let str = source.value.as_str();
		let esquema = str.split(':').next().unwrap_or("").to_ascii_lowercase();
		if str.starts_with('/')
			|| str.starts_with('.')
			|| (str.contains(':') && matches!(esquema.as_str(), "http" | "https" | "data" | "blob"))
		{
			self.rewrite_url(source, true);
		}
	}

	fn inserir(&mut self, pos: u32, partes: &[&str]) {
		self.trocar(Span::new(pos, pos), partes);
	}

	fn trocar(&mut self, span: Span, partes: &[&str]) {
		let mut builder = StringBuilder::new_in(self.alloc);
		for parte in partes {
			builder.push_str(parte);
		}
		let text = builder.into_str();
		self.jschanges.add(rewrite!(span, Replace { text }));
	}

	/// O nome exportado que o reescritor troca na leitura. Um namespace de módulo não tem protótipo, e
	/// `ns.parent`, lido como `ns.$sj_parent`, só acha o que o módulo exporta com os dois nomes.
	fn exportar_com_dois_nomes<'n>(&mut self, fim: u32, nomes: impl Iterator<Item = &'n str>) {
		for nome in nomes {
			if propriedade_insegura(nome) {
				let config = self.config;
				self.inserir(fim, &[";export{", nome, " as ", &config.wrappropertybase, nome, "};"]);
			}
		}
	}

	fn rewrite_ident(&mut self, name: &Atom, span: Span) {
		if UNSAFE_GLOBALS.contains(&name.as_str()) {
			self.jschanges.add(rewrite!(span, WrapFn { enclose: true }));
		}
	}

	fn handle_computed_member_expression(&mut self, it: &ComputedMemberExpression<'data>) {
		if matches!(&it.object, Expression::Super(_)) {
			return;
		}
		// `x["postMessage"](...)` is the same call as `x.postMessage(...)`, and the static branch in
		// visit_member_expression wraps the object so the envelope can carry the real origin. Spelling
		// the property as a string used to skip that wrap entirely — the TODO over there says as much
		// ("you could break this with [\"postMessage\"] etc"), and notes the code exists because of
		// recaptcha. Anti-bot code is exactly the kind that reaches for computed access, so the hole
		// was pointed at the one caller it most needed to cover.
		//
		// This sits ABOVE the disable_computed_wrap gate on purpose. That flag turns off the blanket
		// property wrapping for speed; it is not a request to break cross-frame messaging. The cost
		// here is one string compare on computed access whose property is a literal.
		if let Expression::StringLiteral(lit) = &it.expression {
			if lit.value == "postMessage" && !matches!(&it.object, Expression::Super(_)) {
				self.jschanges
					.add(rewrite!(it.object.span(), WrapPostMessage));
			}
		}

		if self.flags.disable_computed_wrap { return };
		match &it.expression {
			Expression::NullLiteral(_)
			| Expression::BigIntLiteral(_)
			| Expression::NumericLiteral(_)
			| Expression::RegExpLiteral(_)
			| Expression::BooleanLiteral(_) => {}
			Expression::StringLiteral(lit) => {
				if propriedade_insegura(lit.value.as_str()) {
					self.jschanges
						.add(rewrite!(it.expression.span(), WrapProperty,));
				}
			}
			_ => {
				self.jschanges
					.add(rewrite!(it.expression.span(), WrapProperty,));
			}
		}
	}

	/// Um alvo de atribuição que aparece DENTRO de um padrão de desestruturação.
	///
	/// Existiam três cópias deste `match` — uma aqui embaixo em cada `recurse_*`, outra em
	/// `handle_for_of_in` — e duas delas estavam incompletas: alvo-membro caía num `_ => {}` e saía
	/// sem tratamento nenhum. Medido: `({a: obj[location]} = x)` lia a `location` real e
	/// `({a: window.location} = x)` escrevia na real, enquanto os mesmos alvos FORA da
	/// desestruturação (`obj[location] = x`, `window.location = x`) eram reescritos normalmente.
	/// Uma cópia só, com todos os braços, é o que impede a divergência de voltar.
	fn recurse_assignment_target(
		&mut self,
		target: &AssignmentTarget<'data>,
		restids: &mut Vec<Atom<'data>>,
		location_assigned: &mut bool,
	) {
		match target {
			AssignmentTarget::AssignmentTargetIdentifier(i) => {
				if i.name == "location" {
					self.jschanges.add(rewrite!(i.span, TempVar));
					*location_assigned = true;
				}
			}
			AssignmentTarget::ObjectAssignmentTarget(o) => {
				self.recurse_object_assignment_target(o, restids, location_assigned);
			}
			AssignmentTarget::ArrayAssignmentTarget(a) => {
				self.recurse_array_assignment_target(a, restids, location_assigned);
			}
			AssignmentTarget::StaticMemberExpression(s) => self.handle_static_member_target(s),
			AssignmentTarget::ComputedMemberExpression(s) => self.handle_computed_member_target(s),
			AssignmentTarget::PrivateFieldExpression(_) => {
				// `({a: location.#p} = x)` — a checagem de marca do campo privado lança TypeError
				// antes de o valor do identificador chegar ao programa.
				audit_skip!("PrivateField em desestruturação: a marca lança antes de expor o valor");
			}
			_ => {}
		}
	}

	/// `const { location, ...resto } = x` sai como `{ $sj_location: location, ...resto }`, e o
	/// navegador tira do resto a chave com o nome do motor, que não existe. O `$clean` recebe o
	/// resto e os nomes que o site escreveu no padrão, e os apaga. Um padrão sem nenhum deles não
	/// paga a chamada.
	fn limpar_resto(&self, restids: &mut Vec<Atom<'data>>, resto: &str, trocadas: Vec<Atom<'data>>) {
		if trocadas.is_empty() {
			return;
		}
		let mut argumentos = resto.to_string();
		for nome in trocadas {
			argumentos.push_str(&format!(",\"{}\"", nome));
		}
		restids.push(self.alloc.alloc_str(&argumentos).into());
	}

	fn recurse_object_assignment_target(
		&mut self,
		s: &ObjectAssignmentTarget<'data>,
		restids: &mut Vec<Atom<'data>>,
		location_assigned: &mut bool,
	) {
		if let Some(r) = &s.rest {
			let trocadas = s
				.properties
				.iter()
				.filter_map(|prop| match prop {
					AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(p) => Some(p.binding.name),
					AssignmentTargetProperty::AssignmentTargetPropertyProperty(p) => nome_da_chave(&p.name),
				})
				.filter(|nome| UNSAFE_GLOBALS.contains(&nome.as_str()))
				.collect();
			// { ...rest } = self;
			match &r.target {
				AssignmentTarget::AssignmentTargetIdentifier(i) => {
					if i.name == "location" {
						self.jschanges.add(rewrite!(i.span, TempVar));
						self.limpar_resto(restids, &self.config.templocid, trocadas);
						*location_assigned = true;
					} else {
						self.limpar_resto(restids, i.name.as_str(), trocadas);
					}
				}
				// `({...obj.a} = x)` é JS VÁLIDO — o alvo de um rest pode ser qualquer expressão de
				// membro — e aqui havia um `panic!("what?")`. O workspace compila com
				// `panic = "abort"`, então em release isso é um trap do wasm: uma página com essa
				// sintaxe derruba o rewriter inteiro, não só aquele script.
				//
				// Não entra em `restids` porque `$clean` recebe o NOME de quem guardou o rest, e
				// aqui não há nome: o resto fica com a propriedade que o padrão já tirou.
				_ => self.recurse_assignment_target(&r.target, restids, location_assigned),
			}
		}
		for prop in &s.properties {
			match prop {
				AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(p) => {
					// { location } = self;
					// correct thing to do here is to change it into an AsignmentTargetPropertyProperty
					// { $sj_location: location } = self;
					if UNSAFE_GLOBALS.contains(&p.binding.name.to_string().as_str()) {
    					let mut tempvar = false;
						if p.binding.name == "location" {
							tempvar = true;
							*location_assigned = true;
						}
						self.jschanges.add(rewrite!(
							p.binding.span(),
							RebindProperty {
								ident: p.binding.name.clone(),
								tempvar,
							}
						));
					}

					if let Some(d) = &p.init {
						// { location = parent } = {};
						// we still need to rewrite whatever stuff might be in the default expression
						walk::walk_expression(self, &d);
					}
				}
				AssignmentTargetProperty::AssignmentTargetPropertyProperty(p) => {
					// { location: x } = self;
					// { location: x = "..."} = self;
					// { location: { href } } = self;
					// { location: { href: x } } = self;
					// { ["location"]: x } = self;

					match &p.name {
						PropertyKey::StaticIdentifier(id) => {
							// { location: x } = self;
							if UNSAFE_GLOBALS.contains(&id.name.to_string().as_str()) {
								self.jschanges.add(rewrite!(
									p.name.span(),
									RewriteProperty { ident: id.name }
								));
							}
						}
						PropertyKey::StringLiteral(s) => {
							if UNSAFE_GLOBALS.contains(&s.value.to_string().as_str()) {
								self.jschanges.add(rewrite!(s.span(), RewriteProperty { ident: s.value }));
							}
						}

						// this is really annoying, we have to list out all the things that *aren't* expressions, you can't just check if it is one
						// otherwise { 0:location } rewrites to { scramjet$prop(0):location } which is obviously invalid syntax 
						PropertyKey::NumericLiteral(_) | PropertyKey::RegExpLiteral(_) | PropertyKey::BigIntLiteral(_) | PropertyKey::PrivateIdentifier(_) => {}
						
						_ => {
							// { ["location"]: x } = self;
							self.jschanges.add(rewrite!(p.name.span(), WrapProperty));
							// A chave é uma EXPRESSÃO, e ela também precisa ser percorrida:
							// `({[location]: x} = y)` saía com a `location` crua dentro do
							// `$prop(...)`, enquanto `obj[location] = x` — o mesmo acesso fora da
							// desestruturação — já saía `$prop(($wrap(location)))`.
							walk::walk_property_key(self, &p.name);
						}
					}

					// O `unreachable!()` que morava aqui dependia de `as_assignment_target()` só
					// devolver `None` para o caso do default — verdade hoje, e uma variante nova do
					// oxc amanhã seria um trap do wasm em release. Perguntar pelo default primeiro
					// dispensa a suposição, e de quebra o verificador de cobertura consegue seguir o
					// caminho (`&d.binding` e `p.binding` creditam o mesmo campo).
					if let AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) = &p.binding {
						// { location: x = parent } = {};
						// we still need to rewrite whatever stuff might be in the default expression
						walk::walk_expression(self, &d.init);
						self.recurse_assignment_target(&d.binding, restids, location_assigned);
					} else if let Some(t) = p.binding.as_assignment_target() {
						self.recurse_assignment_target(t, restids, location_assigned);
					}
				}
			}
		}
	}
	fn recurse_array_assignment_target(
		&mut self,
		s: &oxc::ast::ast::ArrayAssignmentTarget<'data>,
		restids: &mut Vec<Atom<'data>>,
		location_assigned: &mut bool,
	) {
		// O rest de um ARRAY não ganha props reescritas — daí ele nunca ter entrado em `restids`,
		// e isso segue certo. Mas o ALVO dele é um alvo como outro qualquer: `[...obj[location]] = x`
		// lê a `location` real, e `[...location] = x` escreve nela.
		if let Some(r) = &s.rest {
			self.recurse_assignment_target(&r.target, restids, location_assigned);
		}
		for elem in &s.elements {
			if let Some(elem) = elem {
				match elem {
					AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(p) => {
						// O alvo do default é um alvo inteiro, não só um nome: `[{location} = 1] = x`
						// e `[obj[location] = 1] = x` passavam batido porque só se perguntava por
						// `get_identifier_name()`. E o `TempVar` ia sobre o span de `p` — o
						// `location = 1` inteiro —, então `[location = 1] = x` virava
						// `[$temploc] = x` e PERDIA o default. Sobre o span do alvo, vira
						// `[$temploc = 1] = x`, que é o que o lado do objeto sempre fez.
						self.recurse_assignment_target(&p.binding, restids, location_assigned);
						walk::walk_expression(self, &p.init);
					}
					AssignmentTargetMaybeDefault::AssignmentTargetIdentifier(p) => {
						if p.name == "location" {
							self.jschanges.add(rewrite!(p.span(), TempVar));
							*location_assigned = true;
						}
					}
					AssignmentTargetMaybeDefault::ObjectAssignmentTarget(o) => {
						self.recurse_object_assignment_target(o, restids, location_assigned);
					}
					AssignmentTargetMaybeDefault::ArrayAssignmentTarget(a) => {
						self.recurse_array_assignment_target(a, restids, location_assigned);
					}
					AssignmentTargetMaybeDefault::StaticMemberExpression(m) => {
						self.handle_static_member_target(m);
					}
					AssignmentTargetMaybeDefault::ComputedMemberExpression(m) => {
						self.handle_computed_member_target(m);
					}
					AssignmentTargetMaybeDefault::PrivateFieldExpression(_) => {
						audit_skip!("PrivateField em desestruturação: a marca lança antes de expor o valor");
					}
					_ => {}
				}
			}
		}
	}

	fn recurse_binding_pattern(
		&mut self,
		it: &BindingPattern<'data>,
		restids: &mut Vec<Atom<'data>>,
		no_shadow: bool,
		location_assigned: &mut bool,
	) {
		match &it.kind {
			BindingPatternKind::BindingIdentifier(p) => {
				// let a = 0;
				if no_shadow && p.name == "location" {
					self.jschanges.add(rewrite!(p.span, TempVar));
					*location_assigned = true;
				}
			}
			BindingPatternKind::AssignmentPattern(p) => {
				// const {a = 1} = 1;
				walk::walk_binding_pattern(self, &p.left);
				walk::walk_expression(self, &p.right);
			}
			BindingPatternKind::ObjectPattern(p) => {
				for prop in &p.properties {
					match &prop.key {
						PropertyKey::StaticIdentifier(id) => {
							if UNSAFE_GLOBALS.contains(&id.name.to_string().as_str()) {
								if prop.shorthand {
									// const { location } = self;
									let mut tempvar = false;
									if no_shadow && id.name == "location" {
										tempvar = true;
										*location_assigned = true;
									}
									self.jschanges.add(rewrite!(
										id.span(),
										RebindProperty {
											ident: id.name,
											tempvar
										}
									));

									// don't recurse into the value because the value is the same and it would double rewrite the prop
									continue;
								} else {
									// `var { location: a } = self;` liga `a`. A chave é só o nome
									// lido do objeto, e vira `$sj_location` com `var`, `let` ou
									// `const`. Quando o valor é o identificador `location`
									// (`var { x: location } = self`), a recursão abaixo o troca.
									self.jschanges.add(rewrite!(
										id.span(),
										RewriteProperty { ident: id.name }
									));
								}
							}
						}
						PropertyKey::StringLiteral(id) => {
							// const { "location": x } = self;
							// this cannot be shorthand, so we can use the easy path
							if UNSAFE_GLOBALS.contains(&id.value.to_string().as_str()) {
								self.jschanges.add(rewrite!(
									id.span.shrink(1),
									RewriteProperty { ident: id.value }
								));
							}
						}

						// see comment in recurse_object_assignment_target
						PropertyKey::NumericLiteral(_) | PropertyKey::RegExpLiteral(_) | PropertyKey::BigIntLiteral(_) | PropertyKey::PrivateIdentifier(_) => {}

						_ => {
							// const { ["location"]: x } = self;
							self.jschanges.add(rewrite!(prop.key.span(), WrapProperty));
						}
					}
					self.recurse_binding_pattern(&prop.value, restids, no_shadow, location_assigned);
				}

				if let Some(r) = &p.rest {
					let trocadas = p
						.properties
						.iter()
						.filter_map(|prop| nome_da_chave(&prop.key))
						.filter(|nome| UNSAFE_GLOBALS.contains(&nome.as_str()))
						.collect();
					match &r.argument.kind {
						BindingPatternKind::BindingIdentifier(i) => {
							if no_shadow && i.name == "location" {
								self.jschanges.add(rewrite!(i.span, TempVar));
								self.limpar_resto(restids, &self.config.templocid, trocadas);
								*location_assigned = true;
							} else {
								self.limpar_resto(restids, i.name.as_str(), trocadas);
							}
						}
						_ => panic!("what?"),
					}
				}
			}
			// vssh fork: `const [a = location] = x;` — este braço NÃO EXISTIA, e o `_ => {}` abaixo
			// engolia todo ArrayPattern em silêncio. Consequência medida: `location` dentro de um
			// padrão de array saía do rewriter **sem `$wrap`**, ou seja, o script lia a origem REAL
			// do servidor em vez da do site proxiado. Pega função, arrow, método de objeto, método de
			// classe, `catch ([e = location])`, declaração solta e aninhamento — tudo que passa por
			// aqui. `{a = location}` sempre funcionou, e é essa assimetria que denuncia o buraco:
			// não havia razão para as duas formas divergirem.
			//
			// Só vale com `destructure_rewrites` LIGADO, que é o estado de produção
			// (`packages/core/src/index.ts`). Com o flag desligado o visitor delega ao `walk` padrão
			// do oxc, que desce nos elementos sozinho — por isso o defeito não aparecia nos testes
			// do Rust nem na bancada, que herdaram o `false` do `Config::test`.
			BindingPatternKind::ArrayPattern(p) => {
				// `elements` é `Vec<Option<BindingPattern>>`: o `None` é o buraco de `[, a] = x`.
				for elem in p.elements.iter().flatten() {
					self.recurse_binding_pattern(elem, restids, no_shadow, location_assigned);
				}
				// O rest de um ARRAY não entra em `restids`, e a diferença é real: `restids` existe
				// para o `$clean` tirar do rest de um OBJETO a propriedade que o padrão leu pelo nome
				// do motor (ver `limpar_resto`). Um rest de array recolhe valores, não
				// propriedades — não há o que limpar. O que ele ainda precisa é do tratamento de
				// sombra, e recursar dá isso de graça pelo braço BindingIdentifier.
				if let Some(r) = &p.rest {
					self.recurse_binding_pattern(&r.argument, restids, no_shadow, location_assigned);
				}
			}
			_ => {}
		}
	}

	fn handle_var_declarator(
		&mut self,
		v: &VariableDeclaration<'data>,
		restids: &mut Vec<Atom<'data>>,
		location_assigned: &mut bool,
	) {
		// (const/let) location = ... is perfectly fine, no matter the scope
		// var location = ... is dangerous, it will assign to the real global if called in scope
		let no_shadow = matches!(v.kind, VariableDeclarationKind::Var);
		for dec in &v.declarations {
			if let Some(ini) = &dec.init {
				walk::walk_expression(self, ini);
			}
			self.recurse_binding_pattern(&dec.id, restids, no_shadow, location_assigned);
		}
	}

	// Separado de `handle_assignment_target_member` porque os mesmos dois alvos aparecem também
	// como variantes de `AssignmentTargetMaybeDefault` (dentro de um array desestruturado), onde
	// não existe um `&AssignmentTarget` para passar adiante.
	fn handle_static_member_target(
		&mut self,
		s: &oxc::ast::ast::StaticMemberExpression<'data>,
	) {
		// window.location = ...
		if !matches!(&s.object, Expression::Super(_))
			&& propriedade_insegura(s.property.name.as_str())
		{
			self.jschanges.add(rewrite!(
				s.property.span(),
				RewriteProperty {
					ident: s.property.name
				}
			));
		}

		// walk the left hand side of the member expression (`window` for the `window.location = ...` case)
		walk::walk_expression(self, &s.object);
	}

	fn handle_computed_member_target(&mut self, s: &ComputedMemberExpression<'data>) {
		// window["location"] = ...
		self.handle_computed_member_expression(s);
		// `window`
		walk::walk_expression(self, &s.object);
		// `"location"`
		walk::walk_expression(self, &s.expression);
	}

	fn handle_assignment_target_member(&mut self, target: &AssignmentTarget<'data>) {
		match target {
			AssignmentTarget::StaticMemberExpression(s) => self.handle_static_member_target(s),
			AssignmentTarget::ComputedMemberExpression(s) => self.handle_computed_member_target(s),
			_ => {}
		}
	}

	fn handle_for_of_in(&mut self, left: &ForStatementLeft<'data>, right: &Expression<'data>, body: &Statement<'data>) {
    	let mut restids: Vec<Atom<'data>> = Vec::new();
		let mut location_assigned: bool = false;
		let declare_local_location: bool;
		if let ForStatementLeft::VariableDeclaration(v) = &left {
			self.handle_var_declarator(&v, &mut restids, &mut location_assigned);
			// var { location } = ... is special because it will rewrite both the member access to $sj_location
			// and the actual name of the variable to $scramjet$temploc so we can set it back later
			// but this means that the variable location never actually gets assigned
			// so if it was actually meant to be a local, it won't exist in scope
			// we flag this here so it will be appended tos the variable declarations in cleanup
			declare_local_location = location_assigned;
		} else {
		    let target = left.as_assignment_target().unwrap();
		    self.recurse_assignment_target(target, &mut restids, &mut location_assigned);
			declare_local_location = false;
		}

		if location_assigned || restids.len() > 0 {
			match &body {
				Statement::BlockStatement(b) => {
					self.jschanges.add(rewrite!(
						Span::new(b.span.start + 1, b.span.end - 1),
						CleanFunction {
							restids,
							location_assigned,
							expression: false,
							wrap: false,
							declare_local_location,
						}
					));
				}
				Statement::BreakStatement(_)
				| Statement::ContinueStatement(_)
				| Statement::EmptyStatement(_)
				| Statement::DebuggerStatement(_) => {}
				_ => {
					self.jschanges.add(rewrite!(
						body.span(),
						CleanFunction {
							restids,
							location_assigned,
							expression: false,
							wrap: true,
							declare_local_location,
						}
					));
				}
			}
		}
		walk::walk_expression(self, &right);
		walk::walk_statement(self, &body);
	}

	fn scramitize(&mut self, span: Span) {
		self.jschanges.add(rewrite!(span, Scramitize));
	}
}

impl<'data, E> Visit<'data> for Visitor<'_, 'data, E>
where
	E: UrlRewriter,
{
	#[coverage_checked(IdentifierReference)]
	fn visit_identifier_reference(&mut self, it: &IdentifierReference) {
		if UNSAFE_GLOBALS.contains(&it.name.as_str()) {
			self.jschanges
				.add(rewrite!(it.span, WrapFn { enclose: false }));
		}
	}

	#[coverage_checked(NewExpression)]
	fn visit_new_expression(&mut self, it: &NewExpression<'data>) {
		match &it.callee {
			Expression::StaticMemberExpression(_) | Expression::Identifier(_) => {
				// new top(), new location.top(), etc
				// rewriting to new $wrap(location).top() WILL change semantics
				// so it has to be wrapped to new ($wrap(location).top)()
				// TODO: skip paren wrap if it's determined to be safe
				self.jschanges.add(rewrite!(it.callee.span(), WrapNew));
				walk::walk_expression(self, &it.callee);
			}
			Expression::ComputedMemberExpression(c) => {
				walk::walk_expression(self, &c.expression);
			}
			_=>{
				// any other kind of expression
				// new (f(location))()
				walk::walk_expression(self, &it.callee);
			}
		}
		walk::walk_arguments(self, &it.arguments);
	}

	#[coverage_checked(MemberExpression)]
	fn visit_member_expression(&mut self, it: &MemberExpression<'data>) {
		match &it {
			MemberExpression::StaticMemberExpression(s) => {
				// TODO
				// you could break this with ["postMessage"] etc
				// however this code only exists because of recaptcha whatever
				// and it would slow down js execution a lot
				if s.property.name == "postMessage" && !matches!(&s.object, Expression::Super(_)) {
					self.jschanges.add(rewrite!(s.object.span(), WrapPostMessage));

					walk::walk_expression(self, &s.object);
					return; // unwise to walk the rest of the tree
				}

				// `super.parent` lê a propriedade da classe de cima, e nunca a da janela. Com o nome
				// trocado, o acessor do cliente leria `this.parent`, que é o getter que chamou, e a
				// chamada não teria fim. O mesmo vale para `super["parent"]` e para a atribuição.
				if !matches!(&s.object, Expression::Super(_))
					&& propriedade_insegura(s.property.name.as_str())
				{
					self.jschanges.add(rewrite!(
						s.property.span(),
						RewriteProperty {
							ident: s.property.name
						}
					));
				}
			}
			MemberExpression::ComputedMemberExpression(s) => {
				self.handle_computed_member_expression(s);
			}
			_ => {}
		}

		walk::walk_member_expression(self, it);
	}

	#[coverage_checked(DebuggerStatement)]
	fn visit_debugger_statement(&mut self, it: &DebuggerStatement) {
		// delete debugger statements entirely. some sites will spam debugger as an anti-debugging measure, and we don't want that!
		self.jschanges.add(rewrite!(it.span, Delete));
	}

	// we can't overwrite window.eval in the normal way because that would make everything an
	// indirect eval, which could break things. we handle that edge case here
	#[coverage_checked(CallExpression)]
	fn visit_call_expression(&mut self, it: &CallExpression<'data>) {
		audit_skip!(it.callee, "top(0): none of the unsafe globals can be called as functions, other than eval which we handle above");
		// vssh fork: os parênteses em volta do nome não mudam a chamada, e `(eval)(x)` também é um
		// `eval` direto.
		let mut callee = &it.callee;
		while let Expression::ParenthesizedExpression(p) = callee {
			callee = &p.expression;
		}
		if let Expression::Identifier(s) = callee {
			// if it's optional that actually makes it an indirect eval which is handled separately
			if s.name == "eval" && !it.optional {
				// vssh fork: o `$rewrite(` envolve o primeiro argumento pela posição dele. Contada
				// do fim do nome, ela caía dentro de um comentário ou depois de um espaço
				// (`eval ("x")`, `eval/* c */("x")`) e o código saía quebrado. O `eval` chamado vai
				// junto, e o cliente só reescreve a fonte quando ele é o nativo: um `eval` que é
				// parâmetro ou que o site trocou recebe o texto que o site passou.
				if let Some(primeiro) = it.arguments.first() {
					let (inner, com_callee) = match primeiro {
						Argument::SpreadElement(_) => (
							Span::new(primeiro.span().start, it.arguments.last().unwrap().span().end),
							false,
						),
						_ => (primeiro.span(), true),
					};
					self.jschanges.add(rewrite!(it.span, Eval { inner, callee: com_callee }));
				}

				// then we walk the arguments, but not the callee, since we want it to resolve to
				// the real eval
				walk::walk_arguments(self, &it.arguments);
				return;
			}
		}
		if self.flags.scramitize {
			self.scramitize(it.span);
		}
		walk::walk_call_expression(self, it);
	}

	#[coverage_checked(ImportDeclaration)]
	fn visit_import_declaration(&mut self, it: &ImportDeclaration<'data>) {
		self.rewrite_specifier(&it.source);
		walk::walk_import_declaration(self, it);
	}
	// vssh fork: o `import()` continua sendo o do script que o site escreveu, e só o endereço passa
	// pelo cliente. Dele o navegador tira o nonce, a política de referenciador e as opções
	// (`with: { type: "json" }`); chamado de dentro do motor, um documento com `strict-dynamic`
	// recusaria o módulo.
	#[coverage_checked(ImportExpression)]
	fn visit_import_expression(&mut self, it: &ImportExpression<'data>) {
		self.jschanges.add(rewrite!(it.source.span(), ImportFn));
		walk::walk_import_expression(self, it);
	}

	#[coverage_checked(ExportAllDeclaration)]
	fn visit_export_all_declaration(&mut self, it: &ExportAllDeclaration<'data>) {
		self.rewrite_specifier(&it.source);
	}
	#[coverage_checked(ExportNamedDeclaration)]
	fn visit_export_named_declaration(&mut self, it: &ExportNamedDeclaration<'data>) {
		if let Some(source) = &it.source {
			self.rewrite_specifier(source);
		}
		// the declaration body is normal code and must be rewritten, we just can't touch the
		// specifiers below since those are binding names, not references
		if let Some(declaration) = &it.declaration {
			self.visit_declaration(declaration);
			let fim = it.span.end;
			match declaration {
				Declaration::VariableDeclaration(v) => {
					for d in &v.declarations {
						let ids = d.id.get_binding_identifiers();
						self.exportar_com_dois_nomes(fim, ids.iter().map(|i| i.name.as_str()));
					}
				}
				Declaration::FunctionDeclaration(f) => {
					self.exportar_com_dois_nomes(fim, f.id.iter().map(|i| i.name.as_str()));
				}
				Declaration::ClassDeclaration(c) => {
					self.exportar_com_dois_nomes(fim, c.id.iter().map(|i| i.name.as_str()));
				}
				_ => {}
			}
		}
		for s in &it.specifiers {
			let nome = s.exported.name();
			if propriedade_insegura(nome.as_str()) {
				let config = self.config;
				let local = s.local.name();
				// `export { "a-b" as parent } from` escreve o nome local entre aspas.
				let aspas = if matches!(s.local, ModuleExportName::StringLiteral(_)) { "\"" } else { "" };
				self.inserir(
					s.span.end,
					&[",", aspas, local.as_str(), aspas, " as ", &config.wrappropertybase, nome.as_str()],
				);
			}
		}
		audit_skip!(it.specifiers, "export {x as y} is safe because you can only export locals");
	}

	#[coverage_checked(TryStatement)]
	fn visit_try_statement(&mut self, it: &oxc::ast::ast::TryStatement<'data>) {
		// for debugging we need to know what the error was

		if self.flags.capture_errors
			&& let Some(h) = &it.handler
			&& let Some(name) = &h.param
			&& let Some(ident) = name.pattern.get_identifier_name()
		{
			let start = h.body.span.start + 1;
			self.jschanges
				.add(rewrite!(Span::new(start, start), ScramErr { ident }));
		}

		if !self.flags.destructure_rewrites {
			walk::walk_try_statement(self, it);
			return;
		}

		if let Some(h) = &it.handler {
			if let Some(p) = &h.param {
				let mut restids: Vec<Atom<'data>> = Vec::new();
				let mut location_assigned: bool = false;

				// variables defined in catch shadow the global, don't rewrite location to the temploc here
				self.recurse_binding_pattern(
					&p.pattern,
					&mut restids,
					false,
					&mut location_assigned,
				);
				if h.body.body.len() > 0 {
					self.jschanges.add(rewrite!(
						h.body.body[0].span(),
						CleanFunction {
							restids,
							expression: false,
							location_assigned,
							wrap: false,
							declare_local_location: false,
						}
					));
				}
			}
			walk::walk_block_statement(self, &h.body);
		}

		if let Some(f) = &it.finalizer {
    		walk::walk_block_statement(self, f);
		}
		walk::walk_block_statement(self, &it.block);
	}

	// O `groups` de um resultado não tem protótipo, e `r.groups.parent` precisa do do motor. Só o
	// literal que dá um destes nomes a um grupo passa pelo cliente: um `exec` trocado no
	// `RegExp.prototype` tiraria do V8 o caminho rápido de toda expressão regular da página.
	#[coverage_checked(RegExpLiteral)]
	fn visit_reg_exp_literal(&mut self, it: &RegExpLiteral<'data>) {
		let fonte = it.regex.pattern.text.as_str();
		let nomeia = fonte
			.split("(?<")
			.skip(1)
			.any(|resto| resto.split('>').next().is_some_and(propriedade_insegura));
		if nomeia {
			let config = self.config;
			self.inserir(it.span.start, &[" ", &config.wrapfn, ".regexp("]);
			self.inserir(it.span.end, &[")"]);
		}
	}

	#[coverage_checked(ObjectExpression)]
	fn visit_object_expression(&mut self, it: &ObjectExpression<'data>) {
		for prop in &it.properties {
			// Um objeto sem protótipo recebe o do motor, que responde pelos nomes trocados e se
			// apresenta como `null` (ver `client/shared/sem-prototipo.ts`).
			if let ObjectPropertyKind::ObjectProperty(p) = prop
				&& let Expression::NullLiteral(n) = &p.value
				&& p.kind == PropertyKind::Init
				&& !p.computed
				&& p.key.static_name().is_some_and(|k| k == "__proto__")
			{
				let config = self.config;
				self.trocar(n.span, &[&config.wrapfn, ".nulo"]);
				continue;
			}
			if let ObjectPropertyKind::ObjectProperty(p) = prop
				&& let Expression::Identifier(s) = &p.value
				&& UNSAFE_GLOBALS.contains(&s.name.to_string().as_str())
				&& p.shorthand
			{
				self.jschanges
					.add(rewrite!(s.span, ShorthandObj { name: s.name }));
				// Não percorrer ESTE prop: num shorthand a chave e o valor ocupam o mesmo span, e o
				// `$wrap` que `visit_identifier_reference` poria ali colidiria com o `ShorthandObj`
				// acima. Mas era um `return`, e ele cegava o objeto INTEIRO a partir do primeiro
				// shorthand perigoso — inclusive os props anteriores, que o laço só tinha
				// inspecionado. Medido: `({location, k: parent})` saía com `parent` cru, e
				// `({k: parent})` sozinho saía `({k: $wrap(parent)})`.
				continue;
			}

			walk::walk_object_property_kind(self, prop);
		}
	}

	#[coverage_checked(Function)]
	fn visit_function(
		&mut self,
		it: &oxc::ast::ast::Function<'data>,
		flags: oxc::syntax::scope::ScopeFlags,
	) {
		if !self.flags.destructure_rewrites {
			walk::walk_function(self, it, flags);
			return;
		}

		let mut restids: Vec<Atom<'data>> = Vec::new();
		let mut location_assigned: bool = false;
		for param in &it.params.items {
			// function params shadow global, don't rewrite temploc
			self.recurse_binding_pattern(
				&param.pattern,
				&mut restids,
				false,
				&mut location_assigned,
			);
		}

		if let Some(b) = &it.body {
		    // calling the actual visit method is neccesary here, walking isn't enough for some reason
			self.visit_function_body(b);
	    	if restids.len() > 0 || location_assigned {
				if let Some(stmt) = b.statements.get(0) {
					let span = stmt.span();
					self.jschanges.add(rewrite!(
						Span::new(span.start, span.start),
						CleanFunction {
							restids,
							expression: false,
							location_assigned,
							wrap: false,
							declare_local_location: false,
						}
					));
				}
			}
		}
	}

	#[coverage_checked(ArrowFunctionExpression)]
	fn visit_arrow_function_expression(
		&mut self,
		it: &oxc::ast::ast::ArrowFunctionExpression<'data>,
	) {
		if !self.flags.destructure_rewrites {
			walk::walk_arrow_function_expression(self, it);
			return;
		}

		let mut restids: Vec<Atom<'data>> = Vec::new();
		let mut location_assigned: bool = false;
		for param in &it.params.items {
			self.recurse_binding_pattern(
				&param.pattern,
				&mut restids,
				false,
				&mut location_assigned,
			);
		}

		self.visit_function_body(&it.body);
		if let Some(stmt) = &it.body.statements.get(0) {
			self.jschanges.add(rewrite!(
				stmt.span(),
				CleanFunction {
					restids,
					expression: it.expression,
					location_assigned,
					wrap: false,
					declare_local_location: false,
				}
			));
		}
	}

	#[coverage_checked(ForStatement)]
	fn visit_for_statement(&mut self, it: &ForStatement<'data>) {
		if !self.flags.destructure_rewrites {
			walk::walk_for_statement(self, it);
			return;
		}

		let mut restids: Vec<Atom<'data>> = Vec::new();
		let mut location_assigned: bool = false;
		if let Some(i) = &it.init {
			if let ForStatementInit::VariableDeclaration(d) = &i {
				self.handle_var_declarator(d, &mut restids, &mut location_assigned);

				if location_assigned || restids.len() > 0 {
					let declare_local_location = location_assigned;
					self.jschanges.add(rewrite!(
						d.span,
						CleanVariableDeclaration {
							restids,
							location_assigned,
							declare_local_location,
						}
					));
				}
			} else {
				// we've narrowed the for specific stuff so it's just a regular expression now
				walk::walk_for_statement_init(self, i);
			}
		}

		if let Some(t) = &it.test {
			walk::walk_expression(self, t);
		}

		if let Some(t) = &it.update {
			walk::walk_expression(self, t);
		}

		walk::walk_statement(self, &it.body);
	}

	#[coverage_checked(ForOfStatement)]
	fn visit_for_of_statement(&mut self, it: &oxc::ast::ast::ForOfStatement<'data>) {
    	self.handle_for_of_in(&it.left, &it.right, &it.body);
	}
	#[coverage_checked(ForInStatement)]
	fn visit_for_in_statement(&mut self, it: &oxc::ast::ast::ForInStatement<'data>) {
    	self.handle_for_of_in(&it.left, &it.right, &it.body);
	}

	#[coverage_checked(FunctionBody)]
	fn visit_function_body(&mut self, it: &FunctionBody<'data>) {
		// tag function for use in sourcemaps

		if self.flags.do_sourcemaps {
			self.jschanges
				.add(rewrite!(Span::new(it.span.start, it.span.start), SourceTag));
		}

		walk::walk_function_body(self, it);
	}

	#[coverage_checked(UnaryExpression)]
	fn visit_unary_expression(&mut self, it: &UnaryExpression<'data>) {
		// `delete x.postMessage` apaga a propriedade de `x`. Com o `$wrapPostMessage(x)` no lugar de
		// `x`, o `delete` apagaria a do objeto que o wrapper devolve, e a de `x` ficaria.
		//
		// O mesmo vale para `delete o.eval`, `o.location`, `o.top` e `o.parent`: com o nome trocado
		// por `$sj_eval`, o `delete` apagaria uma propriedade que não existe, e a do objeto ficaria.
		if matches!(it.operator, UnaryOperator::Delete) {
			let apaga = |nome: &str| nome == "postMessage" || UNSAFE_GLOBALS.contains(&nome);
			let mut alvo = &it.argument;
			while let Expression::ParenthesizedExpression(p) = alvo {
				alvo = &p.expression;
			}
			let objeto = match alvo {
				Expression::StaticMemberExpression(s) if apaga(s.property.name.as_str()) => {
					Some(&s.object)
				}
				Expression::ComputedMemberExpression(c) => match &c.expression {
					Expression::StringLiteral(lit) if apaga(lit.value.as_str()) => Some(&c.object),
					_ => None,
				},
				Expression::ChainExpression(c) => match &c.expression {
					ChainElement::StaticMemberExpression(s) if apaga(s.property.name.as_str()) => {
						Some(&s.object)
					}
					ChainElement::ComputedMemberExpression(c) => match &c.expression {
						Expression::StringLiteral(lit) if apaga(lit.value.as_str()) => Some(&c.object),
						_ => None,
					},
					_ => None,
				},
				_ => None,
			};
			if let Some(objeto) = objeto {
				walk::walk_expression(self, objeto);
				return;
			}
		}
		if matches!(it.operator, UnaryOperator::Typeof) {
			match it.argument {
				Expression::Identifier(_) => {
					// `typeof location` -> `typeof $wrap(location)` seems like a sane rewrite but it's incorrect
					// typeof has the special property of not caring whether the identifier is undefined
					// and this won't escape anyway, so don't rewrite
					audit_skip!(it.argument, "safe, identifier tree cannot expand into an escape");
					return;
				}
				_ => {
					// `typeof (location)` / `typeof location.href` / `typeof function()`
					// this is safe to rewrite
				}
			}
		}
		walk::walk_unary_expression(self, it);
	}

	#[coverage_checked(UpdateExpression)]
	fn visit_update_expression(&mut self, it: &UpdateExpression<'data>) {
		// this is like a ++ or -- operator
		match it.argument {
			SimpleAssignmentTarget::AssignmentTargetIdentifier(_) => {
				// if it's an identifier we cannot rewrite it
				// $wrap(location)++ is invalid syntax

				// so it's safer to assume that this "location" is a local
				// even if it's real location you can't escape with it anyway
				// unless you consider navigating to "https://proxy.com/NaN" escaping
				audit_skip!(it.argument, "ident++ would need $wrap(ident)++ which is invalid syntax; arithmetic on location coerces to NaN and assigns the string back, which navigates only to a non-attacker-controlled URL");
				return;
			}
			_ => {}
		}

		// if it's not a simple identifier it's probably a member expression which is safe
		walk::walk_update_expression(self, it);
	}

	#[coverage_checked(MetaProperty)]
	fn visit_meta_property(&mut self, it: &MetaProperty<'data>) {
		if it.meta.name == "import" {
			self.jschanges.add(rewrite!(it.span, MetaFn));
		}
	}

	#[coverage_checked(VariableDeclaration)]
	fn visit_variable_declaration(&mut self, it: &oxc::ast::ast::VariableDeclaration<'data>) {
		if !self.flags.destructure_rewrites {
			walk::walk_variable_declaration(self, it);
			return;
		}

		let mut restids: Vec<Atom<'data>> = Vec::new();
		let mut location_assigned: bool = false;
		self.handle_var_declarator(&it, &mut restids, &mut location_assigned);

		if location_assigned || restids.len() > 0 {
			let declare_local_location = location_assigned;
			self.jschanges.add(rewrite!(
				Span::new(it.span.end, it.span.end),
				CleanFunction {
					restids,
					expression: false,
					location_assigned,
					wrap: false,
					declare_local_location,
				}
			));
		}
	}

	/// ⚠ Este método deixa UM aviso de `coverage_checked` de pé, e ele é VERDADEIRO. A causa foi
	/// medida, não deduzida: tirando o `if self.flags.destructure_rewrites` dos dois braços de
	/// desestruturação abaixo, o aviso some. Um `if` sem `else` não cobre nada no caminho em que a
	/// condição é falsa — e é isso mesmo que acontece aqui: com o flag DESLIGADO,
	/// `({a: obj[location]} = x)` sai intocado, lendo a `location` real, enquanto o mesmo acesso
	/// fora da desestruturação (`obj[location] = x`) sai `obj[$prop(($wrap(location)))]`.
	///
	/// Não está silenciado de propósito. O flag é do upstream, descrito lá como "enable support for
	/// rewriting es6 destructure syntax (currently experimental)", e produção o liga
	/// (`packages/core/src/index.ts`). Fechar o aviso pede escolher um dos dois lados — ou o modo
	/// desligado passa a reescrever desestruturação (e o flag deixa de fazer o que promete), ou o
	/// `handle_for_of_in` passa a respeitá-lo (hoje ele NÃO respeita: medido, `for ({a: location}
	/// of y)` recebe o tratamento do `$temploc` com o flag desligado). As duas mudam a semântica de
	/// um flag do upstream, o que é decisão de quem o mantém, e não efeito colateral de calar um
	/// verificador.
	#[coverage_checked(AssignmentExpression)]
	fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'data>) {
		match &it.left {
			AssignmentTarget::AssignmentTargetIdentifier(s) => {
				// location = ...
				// location is the only unsafe global that has a setter
				if &s.name == "location" {
					self.jschanges.add(rewrite!(
						it.span,
						Assignment {
							name: s.name,
							rhs: it.right.span(),
							op: it.operator,
						}
					));
				}
			}
			AssignmentTarget::StaticMemberExpression(_) | AssignmentTarget::ComputedMemberExpression(_) => {
				self.handle_assignment_target_member(&it.left);
			}
			AssignmentTarget::ObjectAssignmentTarget(o) => {
				if self.flags.destructure_rewrites {
					let mut restids: Vec<Atom<'data>> = Vec::new();
					let mut location_assigned: bool = false;
					self.recurse_object_assignment_target(o, &mut restids, &mut location_assigned);

					if restids.len() > 0 || location_assigned {
						self.jschanges.add(rewrite!(
							it.span,
							WrapObjectAssignment {
								restids,
								location_assigned
							}
						));
					}
				}
			}
			AssignmentTarget::ArrayAssignmentTarget(a) => {
				if self.flags.destructure_rewrites {
					let mut restids: Vec<Atom<'data>> = Vec::new();
					let mut location_assigned: bool = false;
					self.recurse_array_assignment_target(a, &mut restids, &mut location_assigned);
					if restids.len() > 0 || location_assigned {
						self.jschanges.add(rewrite!(
							it.span,
							WrapObjectAssignment {
								restids,
								location_assigned
							}
						));
					}
				}
			}
			AssignmentTarget::PrivateFieldExpression(_) => {
				// `location.#p = x` — the private-field brand check throws
				// TypeError before the identifier value is exposed to the
				// program, so the bare `location` here cannot escape.
				audit_skip!("PrivateField LHS: brand check throws TypeError before exposure");
			}
			_ => {}
		}
		walk::walk_expression(self, &it.right);
	}
}
