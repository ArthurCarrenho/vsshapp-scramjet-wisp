import { ScramjetContext } from "@/shared";
import { rewriteJs } from "@rewriters/js";
import { QP } from "@/fetch/parse";

import {
	TextEncoder_encode,
	_URL,
	_URLSearchParams,
	atob,
	String,
	String_startsWith,
	URL_createObjectURL,
} from "../snapshot";

// user: manually triggered navigation
// link: link clicked by the user. still user initiated, but doesn't wipe
// location: location = ...
export type NavigationType = "user" | "link" | "location";

export type RewriteUrlOptions = {
	referrerPolicy?: string;
	isModule?: boolean;
	navigateType?: NavigationType;
	topFrame?: string;
	parentFrame?: string;
	isIframe?: string;
	mode?: string;
	credentials?: string;
	destination?: RequestDestination;
	/** O worker deste endereço nasce de um documento que o site isolou (`client/shared/isolamento.ts`). */
	isolado?: boolean;
	/** O endereço como o autor o escreveu numa folha de estilo (ver `rewriters/css.ts`). */
	autor?: string;
};

export type URLMeta = {
	origin: _URL;
	base: _URL;
	topFrameName?: string;
	parentFrameName?: string;
	referrerPolicy?: string;
	/** No cliente: verdadeiro quando o `img-src` do site recusa o endereço (ver `client/csp.ts`). */
	recusaImagem?: (url: string) => boolean;
	/** O nonce que a CSP de um `<meta>` pede aos scripts, e que o `srcdoc` de um quadro herda. */
	nonce?: string;
	/** Os hashes que a mesma CSP aceita num script de dentro da página. */
	hashes?: string[];
};

function tryCanParseURL(url: string, origin?: string | URL): _URL | null {
	try {
		return new _URL(url, origin);
	} catch {
		return null;
	}
}

export function rewriteBlob(
	url: string,
	context: ScramjetContext,
	meta: URLMeta
) {
	const blob = new _URL(url.substring("blob:".length));

	return "blob:" + meta.origin.origin + blob.pathname;
}

export function unrewriteBlob(
	url: string,
	context: ScramjetContext,
	_meta: URLMeta
) {
	const blob = new _URL(url.substring("blob:".length));

	return "blob:" + context.prefix.origin + blob.pathname;
}

function dataToBlob(url: string) {
	const commaIndex = url.indexOf(",");
	if (commaIndex === -1) return null;

	const meta = url.slice("data:".length, commaIndex);
	const data = url.slice(commaIndex + 1);

	const metaParts = meta.split(";");
	const mediaType = metaParts.shift() || "";
	const isBase64 = metaParts.some((part) => part.toLowerCase() === "base64");
	const params = metaParts.filter(
		(part) => part && part.toLowerCase() !== "base64"
	);

	let type = mediaType || "text/plain";
	if (!mediaType) {
		const hasCharset = params.some((part) =>
			String_startsWith(part.toLowerCase(), "charset=")
		);
		if (!hasCharset) {
			params.push("charset=US-ASCII");
		}
	}
	if (params.length) type += ";" + params.join(";");

	let bytes: Uint8Array;
	if (isBase64) {
		let base64 = data.replace(/\s/g, "");
		base64 = base64.replace(/-/g, "+").replace(/_/g, "/");
		const binString = atob(base64);
		bytes = new Uint8Array(binString.length);
		for (let i = 0; i < binString.length; i++) {
			bytes[i] = binString.charCodeAt(i);
		}
	} else {
		let decoded = data;
		try {
			decoded = decodeURIComponent(data);
		} catch {
			// If decode fails, fall back to raw data.
		}
		bytes = TextEncoder_encode(decoded);
	}

	const blob = new Blob([bytes], { type });
	const objectUrl = URL_createObjectURL(blob);
	return { blob, objectUrl };
}

// O endereço que uma página escreve num atributo leva só a política de referrer e a origem de quem
// pediu, e as duas se repetem de um atributo para o outro.
let ultimosParametros: [string, string, string] = ["", "", ""];

/** A consulta que leva ao service worker o que o endereço sozinho não diz. */
function parametros(
	context: ScramjetContext,
	meta: URLMeta,
	options: RewriteUrlOptions | undefined
): string {
	const referrerPolicy =
		(!options?.isModule && (options?.referrerPolicy ?? meta.referrerPolicy)) || "";
	// specific tracking for sec-fetch-site
	// don't send for the top level controller calling it in go()
	//
	// vssh fork: o endereço de um módulo sai sem ela. O navegador identifica o módulo pelo endereço,
	// e o mesmo arquivo pedido pela página e por um módulo de uma CDN rodaria duas vezes. Quem pede
	// um módulo é sempre o documento, e o service worker o lê do cliente do pedido.
	const quemPede = meta.origin.origin;
	const iniciador =
		quemPede !== context.prefix.origin && !options?.isModule ? quemPede : "";
	const comum =
		!options ||
		(!options.isModule &&
			!options.topFrame &&
			!options.parentFrame &&
			!options.isIframe &&
			!options.mode &&
			!options.credentials &&
			!options.destination &&
			!options.isolado &&
			options.autor === undefined);
	if (
		comum &&
		ultimosParametros[0] === referrerPolicy &&
		ultimosParametros[1] === iniciador
	)
		return ultimosParametros[2];

	const params = new _URLSearchParams();
	if (referrerPolicy) params.set(QP.referrerPolicy, referrerPolicy);
	if (options?.isModule) params.set(QP.isModule, "module");
	if (options?.topFrame) params.set(QP.topFrame, options.topFrame);
	if (options?.parentFrame) params.set(QP.parentFrame, options.parentFrame);
	if (options?.isIframe) params.set(QP.isIframe, options.isIframe);
	if (options?.mode) params.set(QP.mode, options.mode);
	if (options?.credentials) params.set(QP.credentials, options.credentials);
	if (options?.destination) params.set(QP.destination, options.destination);
	if (options?.isolado) params.set(QP.isolado, "1");
	if (options?.autor !== undefined) params.set(QP.autor, options.autor);
	if (iniciador) params.set(QP.initiatorOrigin, iniciador);

	const texto = params.toString();
	const consulta = texto ? "?" + texto : "";
	if (comum) ultimosParametros = [referrerPolicy, iniciador, consulta];

	return consulta;
}

/**
 * A consulta do motor no endereço de um `blob:` ou `data:`: só o que o service worker precisa saber
 * de um worker. Sem ela, um worker de módulo receberia o carregador de um worker clássico.
 */
function parametrosDoLocal(options: RewriteUrlOptions | undefined): string {
	const params = new _URLSearchParams();
	if (options?.isModule) params.set(QP.isModule, "module");
	if (options?.destination) params.set(QP.destination, options.destination);
	if (options?.isolado) params.set(QP.isolado, "1");
	const texto = params.toString();

	return texto ? "?" + texto : "";
}

const FIM_DO_MOTOR = /\?(?:%24(?:dest|module|coi)=[a-z0-9]+&?)+$/;

/** A consulta que `parametrosDoLocal` pôs num endereço `data:`, ou "" quando ele não tem uma. */
export function consultaDoLocal(url: string): string {
	return FIM_DO_MOTOR.exec(url.split("#", 1)[0])?.[0] ?? "";
}

/** O endereço `data:` sem a consulta do motor. O `?` que o site escreveu faz parte do conteúdo. */
export function semParametrosDoLocal(url: string): string {
	const cerquilha = url.indexOf("#");
	if (cerquilha < 0) return url.replace(FIM_DO_MOTOR, "");

	return url.slice(0, cerquilha).replace(FIM_DO_MOTOR, "") + url.slice(cerquilha);
}

/**
 * O endereço codificado de um módulo com as barras do caminho de volta. O import map precisa delas:
 * o prefixo de um escopo e a chave que termina em barra (`three/addons/`) valem pelo caminho, e o
 * navegador só aceita um endereço de pasta que termine em barra. Vale para o codec padrão; a
 * `com_barras` do rewriter (`rewriter/wasm/src/jsr.rs`) faz a mesma conta.
 */
function comBarras(codificado: string): string {
	if (!/^https?%3A%2F%2F/.test(codificado)) return codificado;
	const fim = codificado.indexOf("%3F");
	if (fim < 0) return codificado.replace(/%2F/g, "/");

	return codificado.slice(0, fim).replace(/%2F/g, "/") + codificado.slice(fim);
}

/**
 * Um especificador de módulo que é endereço, e não um nome do import map (`react`, `node:fs`). A
 * mesma régua do `rewrite_specifier` do rewriter.
 */
export function ehEnderecoDeModulo(especificador: string): boolean {
	return /^(?:[/.]|(?:https?|data|blob):)/i.test(especificador);
}

/** O começo de um endereço que nenhuma base torna válido. */
const INVALIDO = "http://:";

export function rewriteUrl(
	url: string | URL,
	context: ScramjetContext,
	meta: URLMeta,
	options?: RewriteUrlOptions
) {
	url = String(url);

	if (String_startsWith(url, "javascript:")) {
		return (
			"javascript:" +
			rewriteJs(
				url.slice("javascript:".length),
				"(javascript: url)",
				context,
				meta
			)
		);
	} else if (String_startsWith(url, "blob:")) {
		return context.prefix.href + url + parametrosDoLocal(options);
	} else if (String_startsWith(url, "data:")) {
		const URL_MAX_LENGTH = 1024 * 1024 * 2;
		const BUFFER = 1024;
		// chrome will explode if you make a request to a service worker with a 2MB+ URL
		// there's an okayish workaround which is just Pretending It's a Blob
		if (url.length + context.prefix.href.length + BUFFER > URL_MAX_LENGTH) {
			const { objectUrl } = dataToBlob(url);
			return (
				context.prefix.href +
				rewriteBlob(objectUrl, context, meta) +
				"?" +
				QP.fakeDataURL +
				"=1"
			);
		}

		const cerquilha = url.indexOf("#");

		return (
			context.prefix.href +
			(cerquilha < 0 ? url : url.slice(0, cerquilha)) +
			parametrosDoLocal(options) +
			(cerquilha < 0 ? "" : url.slice(cerquilha))
		);
	} else if (
		String_startsWith(url, "mailto:") ||
		String_startsWith(url, "about:")
	) {
		return url;
	} else {
		let base = meta.base.href;

		if (String_startsWith(base, "about:"))
			base = unrewriteUrl(self.location.href, context); // jank!!!!! weird jank!!!
		const realUrl = tryCanParseURL(url, base);
		// Um endereço relativo não vale contra uma base opaca, a de um worker ou documento de `blob:`
		// ou `data:`. Entregue cru, o navegador o resolveria contra o portal, e o pedido sairia para
		// lá com a sessão da pessoa.
		if (!realUrl) return url && _URL.canParse(url, context.prefix.href) ? INVALIDO + url : url;

		if (realUrl.protocol != "http:" && realUrl.protocol != "https:") {
			// custom protocol. best thing to do is pass it through so it can open an app etc
			// there's also extension:// pages we might need to worry about later
			return url;
		}

		// Tirar o fragmento faz o navegador analisar o endereço de novo, e a maioria não tem um. Ele
		// segue como o site o escreveu, sem o codec, e nunca chega ao servidor: é por ele que o
		// navegador acha o elemento, aplica o `:target` e lê um `#:~:text=`. O `#` sozinho também
		// conta, porque leva ao topo da página sem carregá-la de novo.
		let realHash = "";
		const inteiro = realUrl.href;
		const cerquilha = inteiro.indexOf("#");
		if (cerquilha >= 0) {
			realHash = inteiro.slice(cerquilha);
			realUrl.hash = "";
		}

		const paramstring = parametros(context, meta, options);
		const codificado = context.interface.codecEncode(realUrl.href);

		return (
			context.prefix.href +
			(options?.isModule ? comBarras(codificado) : codificado) +
			paramstring +
			realHash
		);
	}
}

// O prefixo de um endereço do motor: o do contexto, ou o de outra aba do mesmo motor. Os dois só
// diferem no último trecho, o id do quadro. O endereço de outra aba aparece numa janela aberta por
// uma página: ela herda o endereço de quem a abriu quando esta escreve nela com `document.write`.
function prefixoDoEndereco(href: string, prefixo: string): string | null {
	if (String_startsWith(href, prefixo)) return prefixo;
	const raiz = prefixo.slice(0, prefixo.lastIndexOf("/", prefixo.length - 2) + 1);
	if (!String_startsWith(href, raiz)) return null;
	const fim = href.indexOf("/", raiz.length);
	if (fim < 0 || fim - raiz.length !== prefixo.length - 1 - raiz.length) return null;

	return href.slice(0, fim + 1);
}

/** Verdadeiro para um endereço deste motor, do quadro do contexto ou do quadro de outra aba. */
export function ehDoMotor(url: URL, context: ScramjetContext): boolean {
	return prefixoDoEndereco(url.href, context.prefix.href) !== null;
}

/**
 * O caminho de um endereço que o navegador resolveu contra a origem do motor, ou `null` para os
 * outros. Um `/busca` que chega ao navegador sem reescrita, por um caminho que o motor não cobre,
 * vira um endereço do portal; quem o recebe resolve este caminho contra a base do site.
 */
export function caminhoCru(url: string, context: ScramjetContext): string | null {
	const { href, origin } = context.prefix;
	if (String_startsWith(url, href) || !String_startsWith(url, origin + "/")) return null;

	return ehDoMotor(new _URL(url), context) ? null : url.slice(origin.length);
}

export function unrewriteUrl(url: string | URL, context: ScramjetContext) {
	url = String(url);
	if (String_startsWith(url, INVALIDO)) return url.slice(INVALIDO.length);
	if (String_startsWith(url, "javascript:")) {
		//TODO
		return url;
	} else if (String_startsWith(url, "blob:")) {
		// realistically this shouldn't happen
		return url;
	} else if (String_startsWith(url, context.prefix.href + "blob:")) {
		// Um endereço `blob:` não tem consulta: a que aparece aqui é do motor (`QP`).
		return url.substring(context.prefix.href.length).replace(/\?[^#]*/, "");
	} else if (String_startsWith(url, context.prefix.href + "data:")) {
		return semParametrosDoLocal(url.substring(context.prefix.href.length));
	} else if (
		String_startsWith(url, "mailto:") ||
		String_startsWith(url, "about:")
	) {
		return url;
	} else if (
		String_startsWith(url, "http:") ||
		String_startsWith(url, "https:")
	) {
		const realUrl = tryCanParseURL(url);
		if (!realUrl) return url;
		if (realUrl.protocol != "http:" && realUrl.protocol != "https:") {
			// custom protocol
			return url;
		}
		const prefixo = prefixoDoEndereco(realUrl.href, context.prefix.href);
		if (!prefixo) {
			dbg.error("unrewriteurl: unexpected url", url);
			return url;
		}
		const cerquilha = realUrl.href.indexOf("#");
		const realHash = cerquilha >= 0 ? realUrl.href.slice(cerquilha) : "";
		realUrl.hash = "";
		realUrl.search = "";

		return (
			context.interface.codecDecode(
				realUrl.href.slice(prefixo.length)
			) + realHash
		);
	} else if (url == "") {
		return url;
	} else if (tryCanParseURL(url)) {
		// Um esquema que não é http/https, mas é uma URL válida: `tel:`, `sms:`, `intent:`,
		// `ftp:`, `whatsapp:` — o que um `<a href>` de página real carrega o tempo todo.
		//
		// ⚠ Isto NÃO é "inesperado", e chamá-lo assim deixa o par assimétrico consigo mesmo:
		// `rewriteUrl`, algumas dezenas de linhas acima, deixa passar exatamente estes de
		// PROPÓSITO — "custom protocol. best thing to do is pass it through so it can open an app
		// etc". O que a reescrita decide não tocar não pode ser erro na desreescrita.
		//
		// O retorno já era este; o que sai é só o `dbg.error`. E ele não era barato: `dbg` monta o
		// rótulo lançando um Error e lendo o `.stack`, que passa pelo sanitizador de pilha — o
		// mesmo caminho descrito em `client/shared/error.ts`.
		return url;
	} else {
		// Aqui sim: uma string que não é URL nenhuma chegou onde se esperava um endereço. Isso é
		// defeito de quem chamou, e é o que este aviso sempre quis dizer.
		dbg.error("unrewriteurl: unexpected url", url);
		return url;
	}
}

/**
 * O endereço, já reescrito, que uma navegação para `destino` leva ao navegador quando ela só muda o
 * fragmento do documento em `atual`. A consulta que o motor põe no endereço (`parametros`) difere de
 * um pedido para outro, e com ela o navegador carregaria a página de novo por causa de um `#`. Os
 * dois endereços chegam reescritos, e a resposta é `null` quando a navegação troca de documento.
 */
export function soOFragmento(
	destino: string,
	atual: string,
	context: ScramjetContext
): string | null {
	const cerquilha = destino.indexOf("#");
	if (cerquilha < 0 || !String_startsWith(destino, context.prefix.href)) return null;
	if (!String_startsWith(atual, context.prefix.href)) return null;
	// Um `data:` vai sem o codec, e o `?` dele faz parte do conteúdo.
	if (String_startsWith(destino, context.prefix.href + "data:")) return null;

	const semFragmento = atual.split("#", 1)[0];
	const mesmo =
		destino.slice(0, cerquilha).split("?", 1)[0] === semFragmento.split("?", 1)[0];

	return mesmo ? semFragmento + destino.slice(cerquilha) : null;
}
