import { ElementType, Parser } from "htmlparser2";
import { ChildNode, DomHandler, Element, Comment } from "domhandler";
import render from "dom-serializer";
import * as fluxo from "@/shared/htmlparser";
import { encodeXML } from "@/shared/htmlparser/serializer";
import { URLMeta, ehEnderecoDeModulo, rewriteUrl } from "@rewriters/url";
import { rewriteCss } from "@rewriters/css";
import { hashesDaPolitica, nonceDaPolitica, nonceDoMotor } from "@/fetch/headers";
import { sha256Hex } from "@/shared/sha256";
import { rewriteJs } from "@rewriters/js";
import { ScramjetContext } from "@/shared";
import { htmlRules } from "@/shared/htmlRules";
import { parseDeclarativeRefresh } from "@/shared/refresh";
import { base64Decode, bytesToBase64 } from "@/shared/util";
import { Tap } from "@/Tap";
import { RawHeaders } from "@mercuryworkshop/proxy-transports";
import { TrackedHistoryState } from "@/fetch";
import {
	Performance_now,
	JSON_parse,
	JSON_stringify,
	TextEncoder_encode,
	Array_from,
	String_fromCodePoint,
	btoa,
	_URL,
	_Map,
} from "@/shared/snapshot";
import { trazAlgumNome } from "@rewriters/triagem";
import { flagEnabled } from "..";
import {
	getScriptBlockTypeString,
	isModuleScriptType,
	isScriptType,
} from "@/shared/mime";

export type ForeignContext = "svg" | "math" | "html";

export type HtmlContext = {
	// should we inject scramjet scripts at the top of the document?
	loadScripts: boolean;
	// did the document come from the service worker, or from document.write/innerHTML?
	inline: boolean;
	// for worker originating documents, the source URL, otherwise the url of the page that triggered the rewrite
	source: string;
	// for api originating documents, the name of the api that triggered the rewrite
	apisource?: string;
	// response headers for worker originating documents
	headers?: RawHeaders;
	foreignContext?: ForeignContext;
	history?: TrackedHistoryState[];
};

const renderOptions = {
	encodeEntities: "utf8" as const,
	decodeEntities: false,
};
function serializeHtmlNode(node: ChildNode) {
	return render(node, renderOptions);
}

function isElementNode(node: ChildNode): node is Element {
	return (
		node.type === ElementType.Tag ||
		node.type === ElementType.Script ||
		node.type === ElementType.Style
	);
}

// O começo de cada linha do documento que `rewriteHtmlInner` está reescrevendo agora, para a linha
// e a coluna em que um script inline começa (ver `posicaoNoDocumento`).
let inicioDasLinhas: number[] | null = null;

function posicaoNoDocumento(no: any): [number, number] | undefined {
	const linhas = inicioDasLinhas;
	const pos = no?.startIndex;
	if (!linhas || typeof pos !== "number") return undefined;
	let lo = 0,
		hi = linhas.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (linhas[mid] <= pos) lo = mid;
		else hi = mid - 1;
	}

	return [lo + 1, pos - linhas[lo]];
}

export class IncrementalHtmlRewriter {
	private readonly handler: DomHandler;
	private readonly parser: Parser;
	private readonly completedElements = new WeakSet<Element>();
	private readonly emittedLengths = new WeakMap<ChildNode, number>();
	private readonly rewrittenNodes = new WeakMap<ChildNode, string>();
	private ended = false;

	constructor(
		private readonly context: ScramjetContext,
		private readonly meta: URLMeta,
		private readonly htmlcontext: HtmlContext
	) {
		this.handler = new DomHandler(undefined, undefined, (element) => {
			this.completedElements.add(element);
		});
		this.parser = new Parser(this.handler, {
			startingForeignContext: htmlcontext.foreignContext,
		});
	}

	write(html: string) {
		if (this.ended) {
			throw new Error("IncrementalHtmlRewriter stream already ended");
		}

		this.parser.write(html);

		return this.flush();
	}

	end(html = "") {
		if (this.ended) {
			return "";
		}

		if (html) {
			this.parser.write(html);
		}

		this.parser.end();
		this.ended = true;

		return this.flush();
	}

	private flush() {
		let output = "";

		for (const node of this.handler.root.childNodes) {
			const rewritten = this.getAvailableOutput(node);
			if (rewritten === null) {
				break;
			}

			const emittedLength = this.emittedLengths.get(node) ?? 0;
			if (rewritten.length > emittedLength) {
				output += rewritten.slice(emittedLength);
				this.emittedLengths.set(node, rewritten.length);
			}
		}

		return output;
	}

	private getAvailableOutput(node: ChildNode) {
		if (!isElementNode(node)) {
			return serializeHtmlNode(node);
		}

		if (!this.completedElements.has(node)) {
			return null;
		}

		let rewritten = this.rewrittenNodes.get(node);
		if (rewritten === undefined) {
			rewritten = rewriteHtmlInner(
				node,
				this.context,
				this.meta,
				this.htmlcontext
			);
			this.rewrittenNodes.set(node, rewritten);
		}

		return rewritten;
	}
}

/** Os elementos cujo texto a reescrita muda, e que por isso esperam fechar. */
const COM_TEXTO_REESCRITO = ["script", "style"];

/** Um script ou uma folha com a tag de abertura lida, à espera do resto do texto. */
type Retido = {
	element: fluxo.Element;
	inicio: number;
	fim: number;
	autoFechado: boolean;
	/**
	 * Em SVG e MathML um script não é texto cru: o texto dele chega decodificado do parser, e volta
	 * escapado. Fora deles é `null`, e o texto é o trecho do fonte.
	 */
	texto: string | null;
};

/**
 * vssh fork: o documento reescrito enquanto chega (do Scramjet, `StreamingHtmlRewriter`), para o
 * navegador analisar, pedir e pintar o começo da página com o resto ainda na rede.
 *
 * A saída é o fonte do site byte a byte, com três trocas: a tag de abertura cujos atributos a
 * reescrita mudou sai de novo; um script ou uma folha espera fechar, e o texto dele sai reescrito;
 * e os scripts do motor entram depois do `<head>`, ou na frente do que vier no lugar dele. O resto
 * (texto, comentário, doctype, espaço, a tag que o parser só subentendeu) fica como o site
 * escreveu, para o navegador ler.
 *
 * Cada elemento passa pelo mesmo `traverseParsedHtml` do documento inteiro, um por vez, e um
 * `<base>` vale do ponto em que aparece em diante. Um contexto com hooks de HTML recebe a árvore
 * inteira, e não passa por aqui (ver `temHooksDeHtml`).
 */
export class StreamingHtmlRewriter {
	private readonly parser: fluxo.Parser;
	/** O fonte de `base` em diante, que ainda não saiu. */
	private fonte = "";
	private base = 0;
	/** Até onde o fonte já teve destino. */
	private cursor = 0;
	/** Até onde os eventos do parser chegaram. */
	private coberto = 0;
	private saida = "";
	private injetado = false;
	private terminando = false;
	private comentarioFinal: { inicio: number; data: string } | null = null;
	private retido: Retido | null = null;
	/** O começo de cada linha do documento, para a posição dos scripts inline. */
	private readonly linhas: number[] = [0];

	constructor(
		private readonly context: ScramjetContext,
		private readonly meta: URLMeta,
		private readonly htmlcontext: HtmlContext
	) {
		this.parser = new fluxo.Parser(this, { cdataNaIntegracao: cdataNaIntegracao() });
	}

	write(pedaco: string): string {
		const inicio = this.base + this.fonte.length;
		for (let i = pedaco.indexOf("\n"); i >= 0; i = pedaco.indexOf("\n", i + 1))
			this.linhas.push(inicio + i + 1);
		this.fonte += pedaco;
		this.parser.write(pedaco);

		return this.escoar();
	}

	end(): string {
		// O que sobra depois do último token é uma tag ou um comentário que o fim cortou. A tag, o
		// navegador descarta, e os scripts entram antes dela, para não cair dentro. O comentário
		// ele mantém: sai fechado, com o mesmo texto, e os scripts entram depois.
		const ultimo = this.coberto;
		this.terminando = true;
		this.parser.end();
		if (!this.injetado && !this.retido) {
			const cauda = this.comentarioFinal;
			if (cauda !== null) {
				this.copiarAte(cauda.inicio);
				this.saida += "<!--" + cauda.data + "-->";
				this.cursor = this.base + this.fonte.length;
			} else {
				this.copiarAte(ultimo);
			}
			this.injetar();
		}
		this.coberto = this.base + this.fonte.length;
		if (!this.retido) this.copiarAte(this.coberto);
		this.injetar();

		return this.escoar();
	}

	private trecho(de: number, ate: number) {
		return this.fonte.slice(de - this.base, ate - this.base);
	}

	private copiarAte(ate: number) {
		if (ate > this.cursor) {
			this.saida += this.trecho(this.cursor, ate);
			this.cursor = ate;
		}
	}

	private escoar(): string {
		if (!this.retido) this.copiarAte(this.coberto);
		this.fonte = this.fonte.slice(this.cursor - this.base);
		this.base = this.cursor;
		const saida = this.saida;
		this.saida = "";

		return saida;
	}

	private injetar() {
		if (this.injetado) return;
		this.injetado = true;
		if (!this.htmlcontext.loadScripts) return;
		const scripts = this.context.interface.getInjectScripts(
			this.meta,
			// Ninguém lê a raiz, e ainda não há uma.
			null as unknown as DomHandler,
			this.htmlcontext,
			(src: string) =>
				new fluxo.Element("script", scriptDoMotor(src, this.meta)) as unknown as Element
		);
		for (const script of scripts) this.saida += fluxo.render(script as unknown as fluxo.Element);
	}

	/** Uma reescrita com a tabela de linhas deste documento à vista de `posicaoNoDocumento`. */
	private reescrever(element: fluxo.Element) {
		const antes = inicioDasLinhas;
		inicioDasLinhas = this.linhas;
		try {
			traverseParsedHtml(element, this.context, this.meta);
		} finally {
			inicioDasLinhas = antes;
		}
	}

	// ─── Eventos do parser ───

	onopentag(name: string, attribs: Record<string, string>, implicita: boolean) {
		// A tag subentendida não tem fonte, e o navegador também a subentende.
		if (implicita) return;
		if (this.retido) this.soltar();
		const inicio = this.parser.startIndex;
		const fim = this.parser.endIndex + 1;
		const autoFechado = this.parser.selfClosing;

		// Os scripts do motor vão no começo do `<head>`, ou na frente do que abriria um. Na frente
		// do doctype, nunca: o documento viraria quirky.
		const noHead = !this.injetado && name === "head";
		if (!this.injetado && name !== "html" && !noHead) {
			this.copiarAte(inicio);
			this.injetar();
		}

		const element = new fluxo.Element(name, attribs);
		if (COM_TEXTO_REESCRITO.includes(name)) {
			this.copiarAte(inicio);
			this.retido = {
				element,
				inicio,
				fim,
				autoFechado,
				texto: this.parser.isInForeignContext() ? "" : null,
			};

			return;
		}

		const antes = listaDeAtributos(element);
		this.reescrever(element);
		if (listaDeAtributos(element) !== antes) {
			this.copiarAte(inicio);
			this.saida += fluxo.renderStartTag(element, autoFechado);
			this.cursor = fim;
		}
		if (noHead) {
			this.copiarAte(fim);
			this.injetar();
		}
		this.coberto = fim;
	}

	onclosetag(name: string) {
		const retido = this.retido;
		if (!retido || retido.element.name !== name) return;
		this.retido = null;
		// A tag de fechamento, ou o que a subentendeu, começa onde o texto parou.
		this.escreverRetido(
			retido,
			retido.autoFechado ? retido.fim : Math.max(this.parser.startIndex, retido.fim)
		);
	}

	onclosetagend() {
		this.coberto = this.parser.endIndex + 1;
	}

	/**
	 * Um elemento ou um comentário dentro de um script ou de uma folha, em SVG ou MathML: o texto
	 * de antes sai reescrito agora, e o resto como veio.
	 */
	private soltar() {
		const retido = this.retido!;
		this.retido = null;
		this.escreverRetido(retido, Math.max(this.parser.startIndex, retido.fim));
	}

	private escreverRetido(retido: Retido, fimDoTexto: number) {
		const texto = retido.texto !== null ? retido.texto : this.trecho(retido.fim, fimDoTexto);
		const filhos: fluxo.Text[] = [];
		if (texto) {
			const no = new fluxo.Text(texto);
			(no as any).startIndex = retido.fim;
			filhos.push(no);
		}
		const element = new fluxo.Element(retido.element.name, retido.element.attribs, filhos);
		this.reescrever(element);
		const filho = element.children[0];
		const data = filho && "data" in filho ? String(filho.data) : "";
		this.saida +=
			fluxo.renderStartTag(element, retido.autoFechado) +
			(retido.texto !== null ? encodeXML(data) : data);
		this.cursor = fimDoTexto;
	}

	ontext(data: string) {
		if (this.retido && this.retido.texto !== null) this.retido.texto += data;
		if (!this.retido && !this.injetado && /[^\t\n\f\r ]/.test(data)) {
			this.copiarAte(this.parser.startIndex);
			this.injetar();
		}
		this.coberto = this.parser.endIndex + 1;
	}

	oncomment(data: string) {
		if (this.retido) this.soltar();
		if (this.terminando && !this.injetado) {
			this.comentarioFinal = { inicio: this.parser.startIndex, data };
		}
		this.coberto = this.parser.endIndex + 1;
	}

	onprocessinginstruction() {
		this.coberto = this.parser.endIndex + 1;
	}

	oncdataend() {
		this.coberto = this.parser.endIndex + 1;
	}
}

/** Os atributos de um elemento num texto que se compara. */
function listaDeAtributos(element: fluxo.Element) {
	let lista = "";
	for (const nome in element.attribs) lista += nome + "\0" + element.attribs[nome] + "\0";

	return lista;
}

// Versões do Chrome divergem no CDATA dentro de um ponto de integração, e a reescrita tem de ler o
// documento como o navegador que vai analisá-lo: quem responde é o próprio analisador dele.
let respostaDoCdata: boolean | undefined;
function cdataNaIntegracao(): boolean {
	if (respostaDoCdata === undefined) {
		respostaDoCdata =
			typeof DOMParser === "undefined" ||
			new DOMParser()
				.parseFromString("<svg><desc><![CDATA[x]]></desc></svg>", "text/html")
				.querySelector("desc")?.textContent === "x";
	}

	return respostaDoCdata;
}

/** Os hooks de reescrita de HTML recebem a árvore e o fonte inteiros. */
export function temHooksDeHtml(context: ScramjetContext): boolean {
	const hooks = context.hooks?.rewriter.html as any;
	const ligado = (hook: any) => hook?.tap.callbacks[hook.key]?.length > 0;

	return !!hooks && (ligado(hooks.pre) || ligado(hooks.post));
}

function rewriteHtmlInner(
	html: string | ChildNode,
	context: ScramjetContext,
	meta: URLMeta,
	htmlcontext: HtmlContext
) {
	// Só um documento inteiro dá a linha e a coluna de um script no documento do site.
	const doDocumento = typeof html === "string";
	if (typeof html !== "string") {
		html = serializeHtmlNode(html);
	}

	const handler = new DomHandler((err, dom) => dom, { withStartIndices: true });
	const parser = new Parser(handler, {
		startingForeignContext: htmlcontext.foreignContext,
	});

	parser.write(html);
	parser.end();
	const linhasAntes = inicioDasLinhas;
	inicioDasLinhas = doDocumento ? [0] : null;
	if (inicioDasLinhas)
		for (let i = html.indexOf("\n"); i >= 0; i = html.indexOf("\n", i + 1))
			inicioDasLinhas.push(i + 1);
	Tap.dispatch(
		context.hooks!.rewriter.html.pre,
		{
			handler,
			meta,
			htmlcontext,
			origHtml: html,
		},
		undefined
	);
	try {
		traverseParsedHtml(handler.root, context, meta);
	} finally {
		inicioDasLinhas = linhasAntes;
	}

	let htmlRoot: Element | undefined;
	let headElement: Element | undefined;
	let bodyElement: Element | undefined;

	function detectQuirks() {
		for (const child of handler.root.childNodes) {
			if (
				child.type === ElementType.Directive ||
				child.type === ElementType.Comment ||
				child.type === ElementType.Text
			) {
				continue;
			}

			if (child.type === ElementType.Tag && child.name === "html") {
				htmlRoot = child as Element;
			} else {
				// there's a child of the root that isn't an html element or a doctype/comment/text
				return true;
			}
		}

		if (!htmlRoot) return true; // no html tag or it's somewhere else other than first child

		for (const child of htmlRoot.childNodes) {
			if (
				child.type === ElementType.Directive ||
				child.type === ElementType.Comment ||
				child.type === ElementType.Text
			) {
				continue;
			}

			if (child.type === ElementType.Tag && child.name === "head") {
				if (bodyElement) {
					// head comes after body
					return true;
				}
				headElement = child as Element;
			} else if (child.type === ElementType.Tag && child.name === "body") {
				bodyElement = child as Element;
			} else {
				// there's a child of html that isn't head or body
				// fine if head already exists, bad if it doesn't
				if (!headElement) {
					return true;
				}
			}

			return false;
		}
	}

	const isQuirky = detectQuirks();

	if (htmlcontext.loadScripts) {
		const script = (src: string) =>
			new Element("script", scriptDoMotor(src, meta));
		const injectScripts = context.interface.getInjectScripts(
			meta,
			handler,
			htmlcontext,
			script
		);

		if (isQuirky) {
			dbg.warn(
				`detected quirky document structure parsing @ ${meta.origin.href}!`
			);
			// there's weird stuff going on with the document that could result in page scripts being loaded before our inject scripts
			// so inject them at position 0
			handler.root.children.unshift(...injectScripts);
		} else {
			if (!headElement) {
				headElement = new Element("head", {}, []);
				htmlRoot.children.unshift(headElement);
			}

			headElement.children.unshift(...injectScripts);
		}
	}

	const props: typeof context.hooks.rewriter.html.post.props = {};
	Tap.dispatch(
		context.hooks!.rewriter.html.post,
		{
			handler,
			meta,
			htmlcontext,
			origHtml: html,
		},
		props
	);

	if (props.setRawHtml !== undefined) {
		return props.setRawHtml;
	}

	return render(handler.root, renderOptions);
}

export function rewriteHtml(
	html: string,
	context: ScramjetContext,
	meta: URLMeta,
	htmlcontext: HtmlContext
) {
	const before = Performance_now();
	const ret = rewriteHtmlInner(html, context, meta, htmlcontext);
	if (flagEnabled("rewriterLogs", context, meta.base)) {
		dbg.time(meta, before, "html rewrite");
	}

	return ret;
}

// type ParseState = {
// 	base: string;
// 	origin?: URL;
// };

let maiorNome = 0;

/**
 * vssh fork: `rewriteHtml` para o HTML que a página entrega inteiro (`innerHTML`, `DOMParser`,
 * `insertAdjacentHTML`). O modelo que um framework desenha quase nunca traz endereço, evento, script
 * ou folha, e esse vai ao navegador como o site o escreveu, sem análise nem serialização. O
 * `document.write` fica fora: um pedaço dele pode acabar no meio de um nome.
 */
export function rewriteFragmento(
	html: string,
	context: ScramjetContext,
	meta: URLMeta,
	htmlcontext: HtmlContext
): string {
	const nomes = regrasPorAtributo();
	if (maiorNome === 0)
		nomes.forEach((_, nome) => {
			if (nome.length > maiorNome) maiorNome = nome.length;
		});
	if (!temHooksDeHtml(context) && !trazAlgumNome(html, nomes, maiorNome)) return html;

	return rewriteHtml(html, context, meta, htmlcontext);
}

/** Se a reescrita pode ter trocado o atributo `nome`, e guardado o do site em `scramjet-attr-`. */
export function atributoReescrito(nome: string): boolean {
	return regrasPorAtributo().has(nome) || regrasPorAtributo().has(nome.toLowerCase());
}

export function unrewriteHtml(html: string, foreignContext?: ForeignContext) {
	// Sem atributo guardado não há o que desfazer, e a serialização do navegador é a do site.
	if (html.indexOf("scramjet-attr-") < 0) return html;

	const handler = new DomHandler((err, dom) => dom);
	const parser = new Parser(handler, {
		startingForeignContext: foreignContext,
	});

	parser.write(html);
	parser.end();

	function traverse(node: ChildNode) {
		if ("attribs" in node) {
			for (const key in node.attribs) {
				// O texto original do script volta para dentro dele, e o atributo que o guardava sai: ele
				// traz o script inteiro em base64, e o `outerHTML` do script ficava com mais que o dobro
				// do tamanho.
				if (key == "scramjet-attr-script-source-src") {
					if (node.children[0] && "data" in node.children[0])
						node.children[0].data = base64Decode(node.attribs[key]);
					delete node.attribs[key];
					continue;
				}

				if (key.startsWith("scramjet-attr-")) {
					node.attribs[key.slice("scramjet-attr-".length)] = node.attribs[key];
					delete node.attribs[key];
				}
			}
		}

		if ("childNodes" in node) {
			for (const child of node.childNodes) {
				traverse(child);
			}
		}
	}

	traverse(handler.root);

	// O Chrome serializa um atributo vazio como `nonce=""`, e nunca como `nonce` sozinho.
	return render(handler.root, {
		...renderOptions,
		emptyAttrs: true,
	});
}

// i need to add the attributes in during rewriting

/**
 * O import map com os endereços do motor. Uma chave ou um escopo que é endereço vira o endereço que
 * o motor dá ao mesmo módulo. O que termina em barra vale para a pasta toda e vai sem a consulta: o
 * navegador acrescenta o resto do nome, e o service worker reconhece o módulo que chega sem ela
 * (`fetch/parse.ts`). Um JSON que não se lê sai como veio, e o navegador o recusa como recusaria o
 * do site.
 */
export function rewriteImportMap(json: string, context: ScramjetContext, meta: URLMeta): string {
	let map: any;
	try {
		map = JSON_parse(json);
	} catch {
		return json;
	}
	if (!map || typeof map !== "object") return json;
	const endereco = (valor: unknown, pasta: boolean) => {
		if (typeof valor !== "string" || !ehEnderecoDeModulo(valor)) return valor;
		const novo = rewriteUrl(valor, context, meta, { isModule: true });

		return pasta ? novo.replace(/\?[^#]*$/, "") : novo;
	};
	const enderecos = (tabela: any) => {
		if (!tabela || typeof tabela !== "object") return tabela;
		const nova: Record<string, unknown> = {};
		for (const chave in tabela) {
			const pasta = chave.endsWith("/");
			nova[endereco(chave, pasta) as string] = endereco(tabela[chave], pasta);
		}

		return nova;
	};
	map.imports = enderecos(map.imports);
	if (map.scopes && typeof map.scopes === "object") {
		const escopos: Record<string, unknown> = {};
		// A chave de um escopo é sempre um endereço, com ou sem o `./` na frente.
		for (const escopo in map.scopes) {
			const novo = rewriteUrl(escopo, context, meta, { isModule: true });
			escopos[escopo.endsWith("/") ? novo.replace(/\?[^#]*$/, "") : novo] = enderecos(
				map.scopes[escopo]
			);
		}
		map.scopes = escopos;
	}
	// O módulo chega reescrito, e o resumo do site não bateria com ele.
	delete map.integrity;

	return JSON_stringify(map);
}

let indiceDeRegras: InstanceType<typeof _Map<string, [number, number][]>> | null = null;

/** De cada nome de atributo para as regras de `htmlRules` que o reescrevem: [regra, posição da chave]. */
function regrasPorAtributo() {
	if (indiceDeRegras) return indiceDeRegras;
	const indice = new _Map<string, [number, number][]>([]);
	htmlRules.forEach((rule, i) => {
		let k = 0;
		for (const attr in rule) {
			if (typeof rule[attr] !== "function") {
				const nome = attr.toLowerCase();
				let lista = indice.get(nome);
				if (!lista) indice.set(nome, (lista = []));
				lista.push([i, k]);
			}
			k++;
		}
	});

	return (indiceDeRegras = indice);
}

/** A regra de `htmlRules` que reescreve o atributo `nome` num elemento `tag`, ou nenhuma. */
export function regraDoAtributo(nome: string, tag: string) {
	const lista = regrasPorAtributo().get(nome.toLowerCase());
	if (!lista) return undefined;
	for (const [i] of lista) {
		const seletor = htmlRules[i][nome.toLowerCase()];
		if (seletor === "*" || (typeof seletor === "object" && seletor.includes(tag)))
			return htmlRules[i];
	}

	return undefined;
}

/**
 * vssh fork: um documento `srcdoc` nasce debaixo da CSP de quem o criou, e um `script-src` com nonce
 * barraria os scripts do motor nele. O quadro ficaria só com o que o motor do pai põe por fora.
 */
function scriptDoMotor(src: string, meta: URLMeta): Record<string, string> {
	const attribs: Record<string, string> = { src, "scramjet-injected": "true" };
	if (meta.nonce) attribs.nonce = meta.nonce;

	return attribs;
}

/** A política aceita, pelo hash, o texto deste script? O motor só calcula o SHA-256. */
function aceitoPeloHash(texto: string, hashes: string[]): boolean {
	if (hashes.some((h) => !h.startsWith("sha256-"))) return true;
	const hex = sha256Hex(texto.replace(/\r\n?/g, "\n"));
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);

	return hashes.includes("sha256-" + bytesToBase64(bytes));
}

/**
 * Num script clássico, o `<!--` do começo e o `-->` da última linha comentam o resto da linha, e só
 * ela: é a forma de esconder o código de um navegador antigo. O analisador não os conhece, e eles
 * viram `//` com a mesma largura, para as posições do código não mudarem.
 */
function semMarcaDeComentario(js: string): string {
	return js
		.replace(/^(\s*)<!--/, "$1//--")
		.replace(/((?:^|[\r\n])[^\S\r\n]*)-->([^\r\n]*\s*)$/, "$1//>$2");
}

function traverseParsedHtml(
	node: any,
	context: ScramjetContext,
	meta: URLMeta
) {
	if (node.name === "base" && node.attribs.href !== undefined) {
		// Um `<base>` que não se interpreta não muda a base, como no navegador.
		try {
			meta.base = new _URL(node.attribs.href, meta.origin);
		} catch {}
	}
	if (
		node.name === "meta" &&
		!("nonce" in meta) &&
		node.attribs?.["http-equiv"]?.toLowerCase() === "content-security-policy"
	) {
		const politica = node.attribs.content ?? "";
		const hashes = hashesDaPolitica(politica);
		const nonce = nonceDaPolitica(politica) ?? (hashes.length ? nonceDoMotor() : undefined);
		if (nonce) meta.nonce = nonce;
		if (hashes.length) meta.hashes = hashes;
	}

	if (node.attribs) {
		// As regras que o nó pede, na ordem de `htmlRules` (a do `allow` lê o `src` que a anterior
		// guardou). O índice vai do nome do atributo às regras, e o nó comum, sem atributo de regra,
		// não percorre as regras.
		const indice = regrasPorAtributo();
		let pares: [number, number, string][] | null = null;
		for (const attr in node.attribs) {
			const lista = indice.get(attr);
			if (!lista) continue;
			if (!pares) pares = [];
			for (const [i, k] of lista) pares.push([i, k, attr]);
		}
		if (pares) {
			if (pares.length > 1) pares.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
			for (const [i, , attr] of pares) {
				const rule = htmlRules[i];
				const sel = rule[attr];
				if (typeof sel === "function") continue;
				if (sel !== "*" && !sel.includes(node.name)) continue;
				if (node.attribs[attr] === undefined) continue;
				const value = node.attribs[attr];
				const v = rule.fn(value, context, meta, node.attribs);

				if (v === null) delete node.attribs[attr];
				else node.attribs[attr] = v;
				node.attribs[`scramjet-attr-${attr}`] = value;
			}
		}
	}

	if (node.name === "style" && node.children[0] !== undefined)
		node.children[0].data = rewriteCss(node.children[0].data, context, meta);

	if (
		node.name === "script" &&
		node.attribs.type?.toLowerCase() === "importmap" &&
		node.children[0] !== undefined
	) {
		node.children[0].data = rewriteImportMap(node.children[0].data, context, meta);
	}
	if (
		node.name === "script" &&
		node.attribs &&
		node.children[0] !== undefined
	) {
		const scriptBlockType = getScriptBlockTypeString(
			"type" in node.attribs ? node.attribs.type : undefined,
			"language" in node.attribs ? node.attribs.language : undefined,
			"type" in node.attribs,
			"language" in node.attribs
		);
		if (isScriptType(scriptBlockType)) {
			let js = node.children[0].data;
			const module = isModuleScriptType(scriptBlockType);
			node.attribs["scramjet-attr-script-source-src"] = bytesToBase64(
				TextEncoder_encode(js)
			);
			if (meta.hashes && meta.nonce && aceitoPeloHash(js, meta.hashes))
				node.attribs.nonce = meta.nonce;
			if (!module) js = semMarcaDeComentario(js);
			node.children[0].data = rewriteJs(
				js,
				"(inline script element)",
				context,
				meta,
				module,
				posicaoNoDocumento(node.children[0])
			);
		}
	}

	if (node.name === "meta" && node.attribs["http-equiv"] !== undefined) {
		// A CSP de um `<meta>` é traduzida pela regra de `content` em `htmlRules`.
		if (node.attribs["http-equiv"].toLowerCase() === "refresh") {
			const refresh = parseDeclarativeRefresh(node.attribs.content || "");
			if (refresh && refresh.url !== null && refresh.url.length > 0) {
				const rewritten = rewriteUrl(refresh.url.trim(), context, meta);
				node.attribs.content =
					node.attribs.content.slice(0, refresh.urlStart) +
					rewritten +
					node.attribs.content.slice(refresh.urlEnd);
			}
		}
	}

	if (node.childNodes) {
		for (const childNode in node.childNodes) {
			node.childNodes[childNode] = traverseParsedHtml(
				node.childNodes[childNode],
				context,
				meta
			);
		}
	}

	return node;
}

export function rewriteSrcset(
	srcset: string,
	context: ScramjetContext,
	meta: URLMeta
) {
	// vssh fork: o split original `/ .*,/` usava `.*` GANANCIOSO — casava do 1º espaço até a ÚLTIMA
	// vírgula do srcset inteiro, engolindo todas as imagens do meio e sobrando só a 1ª URL + uma
	// entrada vazia (rewriteUrl resolvia como a própria página → <img> quebrado). Split simples por
	// vírgula tampouco serve: quebra data: URLs (`data:...;base64,AAAA 1x`) que contêm vírgula.
	// Seguimos o algoritmo de parsing de srcset da WHATWG: candidatos separados por vírgula, mas a
	// URL é uma sequência de não-espaços (a vírgula interna do data: fica dentro dela), com a forma
	// sem-espaço `urlA,urlB` tratada por vírgulas à direita da URL.
	const isWs = (c: string) =>
		c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
	const candidates: { url: string; descriptor: string }[] = [];
	let pos = 0;
	const len = srcset.length;
	while (pos < len) {
		while (pos < len && (isWs(srcset[pos]) || srcset[pos] === ",")) pos++;
		if (pos >= len) break;
		const urlStart = pos;
		while (pos < len && !isWs(srcset[pos])) pos++;
		let url = srcset.slice(urlStart, pos);
		let descriptor = "";
		if (url.endsWith(",")) {
			// forma `urlA,urlB` sem espaço: as vírgulas à direita são separadores
			url = url.replace(/,+$/, "");
		} else {
			while (pos < len && isWs(srcset[pos])) pos++;
			const descStart = pos;
			let parenDepth = 0;
			while (pos < len) {
				const c = srcset[pos];
				if (parenDepth === 0 && c === ",") break;
				if (c === "(") parenDepth++;
				else if (c === ")" && parenDepth > 0) parenDepth--;
				pos++;
			}
			descriptor = srcset.slice(descStart, pos).trim();
		}
		if (url) candidates.push({ url, descriptor });
	}

	const rewrittenSources = candidates.map(({ url, descriptor }) => {
		const rewrittenUrl = rewriteUrl(url, context, meta);
		return descriptor ? `${rewrittenUrl} ${descriptor}` : rewrittenUrl;
	});

	return rewrittenSources.join(", ");
}

// function base64ToBytes(base64) {
// 	const binString = atob(base64);

// 	return Uint8Array.from(binString, (m) => m.codePointAt(0));
// }


