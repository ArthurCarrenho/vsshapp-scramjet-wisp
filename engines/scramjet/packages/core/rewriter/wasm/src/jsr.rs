use std::error::Error;

use js::{
	RewriteResult, Rewriter,
	cfg::{Config, Flags, UrlRewriter},
};
use js_sys::{Function, Object, Uint8Array};
use oxc::allocator::StringBuilder;
use wasm_bindgen::{JsCast, JsValue, prelude::wasm_bindgen};
use web_sys::Url;

use crate::{
	error::{Result, RewriterError},
	 get_obj, get_str, set_obj,
};

// slightly modified https://github.com/ungap/random-uuid/blob/main/index.js
//
// vssh fork: os onze bytes saem de uma chamada só, pelo `getRandomValues` guardado quando o módulo
// carrega. Um por dígito eram onze chamadas a cada reescrita, e pelo `crypto` global, que o site
// pode ter trocado e onde ele veria o motor chamar.
#[wasm_bindgen(inline_js = r#"
const aleatorios = crypto.getRandomValues.bind(crypto);
export function scramtag() {
    const b = aleatorios(new Uint8Array(11));
    let i = 0;
    return (""+1e10).replace(/[018]/g,
      c => (c ^ b[i++] & 15 >> c / 4).toString(16)
    );
}
"#)]
extern "C" {
	pub fn scramtag() -> std::string::String;
}

#[wasm_bindgen(typescript_custom_section)]
const REWRITER_OUTPUT: &'static str = r#"
export type JsRewriterOutput = {
	js: Uint8Array,
	map: Uint8Array,
	scramtag: string,
	errors: string[],
};
"#;

#[wasm_bindgen]
extern "C" {
	#[wasm_bindgen(typescript_type = "JsRewriterOutput")]
	pub type JsRewriterOutput;
}


pub struct WasmUrlRewriter(Function);

/// As barras do caminho voltam a ser barras, como em `comBarras` de `shared/rewriters/url.ts`.
fn com_barras(codificado: &str) -> String {
	if !codificado.starts_with("http%3A%2F%2F") && !codificado.starts_with("https%3A%2F%2F") {
		return codificado.to_string();
	}
	let fim = codificado.find("%3F").unwrap_or(codificado.len());
	let mut saida = codificado[..fim].replace("%2F", "/");
	saida.push_str(&codificado[fim..]);
	saida
}

impl UrlRewriter for WasmUrlRewriter {
	fn rewrite(
		&self,
		_cfg: &Config,
		flags: &Flags,
		url: &str,
		builder: &mut StringBuilder,
		module: bool,
	) -> std::result::Result<(), Box<dyn Error + Sync + Send>> {
		let url = Url::new_with_base(url, &flags.base)
			.map_err(RewriterError::from)?
			.to_string();

		let mut rewritten = self
			.0
			.call1(&JsValue::NULL, &url.into())
			.map_err(RewriterError::from)?
			.as_string()
			.ok_or_else(|| RewriterError::not_str("url rewriter output"))?;

		if module {
			// O navegador identifica um módulo pelo endereço: o de um `import` estático tem de sair
			// byte a byte igual ao de `rewriteUrl` com `isModule` (`shared/rewriters/url.ts`), ou a
			// página roda duas cópias do mesmo módulo.
			rewritten = com_barras(&rewritten);
			rewritten.push_str("?%24module=module");
		}

		builder.push_str(&rewritten);

		Ok(())
	}
}

pub type JsRewriter = Rewriter;

pub fn create_js() -> Result<JsRewriter> {
	Ok(Rewriter::new())
}

pub fn get_url_rewriter(func: Object) -> Result<WasmUrlRewriter> {
	Ok(WasmUrlRewriter(
		func
			.dyn_into()
			.map_err(|_| RewriterError::not_fn("scramjet.codec.encode"))?,
	))
}

pub fn create_js_output(out: RewriteResult, url: String, src: String) -> Result<JsRewriterOutput> {
	let obj = Object::new();
	set_obj(&obj, "js", &Uint8Array::from(out.js.as_slice()).into())?;
	set_obj(
		&obj,
		"map",
		&Uint8Array::from(out.sourcemap.as_slice()).into(),
	)?;
	set_obj(&obj, "scramtag", &out.flags.sourcetag.into())?;

	#[cfg(feature = "debug")]
	{
		let src = std::sync::Arc::new(
			oxc::diagnostics::NamedSource::new(url, src).with_language("javascript"),
		);
		let errs: Vec<_> = out
			.errors
			.into_iter()
			.map(|x| format!("{}", x.with_source_code(src.clone())))
			.collect();
		set_obj(&obj, "errors", &errs.into())?;
	}
	#[cfg(not(feature = "debug"))]
	{
		let _ = (url, src);
		set_obj(&obj, "errors", &js_sys::Array::new())?;
	}

	Ok(JsRewriterOutput::from(JsValue::from(obj)))
}
