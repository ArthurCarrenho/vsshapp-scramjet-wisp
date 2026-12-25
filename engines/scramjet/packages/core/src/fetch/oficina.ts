import { ScramjetContext } from "@/shared";
import type { ScramjetConfig } from "@/types";
import { StreamingHtmlRewriter } from "@rewriters/html";
import type { HtmlContext } from "@rewriters/html";
import { rewriteCss } from "@rewriters/css";
import type { URLMeta } from "@rewriters/url";
import { setWasm } from "@rewriters/wasm";
import { rewriteWorkers } from "@rewriters/worker";
import { _URL } from "@/shared/snapshot";
import { emLotes, reescreverDocumento } from "./documento";
import type { MedidaDoCorpo } from "./fetch";
import { aoEsquecer, esquecerScripts, rewriteJsDaRede } from "./scripts";

// vssh fork: a oficina é um Worker que reescreve o que vem da rede.
//
// O motor atende os pedidos na thread do shell, que é também a que desenha o ambiente e a que roda
// os sites, porque os quadros são da mesma origem. Reescrever ali segurava as três: um bundle de
// 1 MB custa uns 40 ms, e a abertura de um portal de notícias, segundos. Os hooks do shell, o
// cache de páginas e os cookies continuam na thread da página; vão ao Worker os bytes e o que a
// reescrita lê do contexto, e volta o resultado.
//
// O Worker carrega este mesmo bundle, e é o nome dele que o põe a servir. Enquanto ele não responde
// que está pronto, ou depois que ele cai, a reescrita acontece na página.

const NOME = "scramjet-oficina";

type Endereco = { [k in keyof URLMeta]?: unknown };

/** O que a reescrita lê do contexto e do endereço, em dados que atravessam o `postMessage`. */
type Bancada = {
	config: ScramjetConfig;
	prefixo: string;
	codecEncode: string;
	codecDecode: string;
	meta: Endereco;
};

type Pedido = { bancada: Bancada } & (
	| { tipo: "script"; bytes: Uint8Array; url: string; modulo: boolean; emDisco: boolean }
	| { tipo: "worker"; bytes: Uint8Array; url: string; modulo: boolean; injetados: string[] }
	| { tipo: "css"; texto: string }
	| {
			tipo: "documento";
			contentType: string | null;
			htmlcontext: HtmlContext;
			inteiro: boolean;
			injetados: string[];
	  }
);

type Resposta = { corpo: ArrayBuffer | ReadableStream<Uint8Array> | Blob | string; tamanho?: number | null };

type DaPagina =
	| { wasm: ArrayBuffer }
	| { id: number; pedido: Pedido }
	// O corpo de um documento vai em mensagens, à medida que chega. Um fluxo transferido pediria
	// cada pedaço de volta à página, e o documento esperaria um turno da thread dela por pedaço.
	| { id: number; pedaco: Uint8Array }
	| { id: number; fim: true; erro?: string }
	| { esquecer: true };
type DoWorker =
	| { pronta: true }
	| { id: number; cancelou: true }
	| { id: number; resposta: Resposta }
	| { id: number; erro: string };

function bancadaDe(context: ScramjetContext, meta: URLMeta): Bancada {
	return {
		config: context.config,
		prefixo: context.prefix.href,
		codecEncode: context.interface.codecEncode.toString(),
		codecDecode: context.interface.codecDecode.toString(),
		meta: {
			origin: meta.origin.href,
			base: meta.base.href,
			topFrameName: meta.topFrameName,
			parentFrameName: meta.parentFrameName,
			referrerPolicy: meta.referrerPolicy,
		} as Endereco,
	};
}

/** O lado da página. */
export class Oficina {
	pronta = false;
	private worker: Worker | null = null;
	private esperando = new Map<number, { ok: (r: Resposta) => void; falhou: (e: Error) => void }>();
	private corpos = new Map<number, ReadableStreamDefaultReader<Uint8Array>>();
	private proximo = 0;

	constructor(script: string, wasm: ArrayBuffer) {
		try {
			this.worker = new Worker(script, { name: NOME });
		} catch {
			return;
		}
		this.worker.onmessage = ({ data }: MessageEvent<DoWorker>) => {
			if ("pronta" in data) {
				this.pronta = true;

				return;
			}
			if ("cancelou" in data) {
				this.corpos.get(data.id)?.cancel().catch(() => {});

				return;
			}
			const quem = this.esperando.get(data.id);
			this.esperando.delete(data.id);
			if ("erro" in data) quem?.falhou(new Error(data.erro));
			else quem?.ok(data.resposta);
		};
		this.worker.onerror = (e) => {
			e.preventDefault();
			this.fechar(e.message || "o Worker da reescrita caiu");
		};
		this.mandar({ wasm });
		aoEsquecer.add(this.esquecer);
	}

	private mandar(mensagem: DaPagina, transfere: Transferable[] = []) {
		this.worker?.postMessage(mensagem, transfere);
	}

	private pedir(pedido: Pedido, corpo?: ReadableStream<Uint8Array>): Promise<Resposta> {
		return new Promise((ok, falhou) => {
			const id = this.proximo++;
			this.esperando.set(id, { ok, falhou });
			try {
				this.mandar({ id, pedido });
				if (corpo) this.mandarCorpo(id, corpo.getReader());
			} catch (e) {
				this.esperando.delete(id);
				falhou(e as Error);
			}
		});
	}

	private async mandarCorpo(id: number, leitor: ReadableStreamDefaultReader<Uint8Array>) {
		this.corpos.set(id, leitor);
		try {
			for (;;) {
				const { done, value } = await leitor.read();
				if (done) break;
				this.mandar({ id, pedaco: value });
			}
			this.mandar({ id, fim: true });
		} catch (e) {
			this.mandar({ id, fim: true, erro: e instanceof Error ? e.message : String(e) });
		} finally {
			this.corpos.delete(id);
		}
	}

	/** Os bytes vão copiados: se o Worker falhar, quem chamou ainda os tem para reescrever na página. */
	async script(
		bytes: Uint8Array,
		url: string,
		context: ScramjetContext,
		meta: URLMeta,
		modulo: boolean,
		emDisco: boolean
	): Promise<ArrayBuffer> {
		const bancada = bancadaDe(context, meta);

		return (await this.pedir({ tipo: "script", bancada, bytes, url, modulo, emDisco }))
			.corpo as ArrayBuffer;
	}

	async workerDoSite(
		bytes: Uint8Array,
		url: string,
		context: ScramjetContext,
		meta: URLMeta,
		modulo: boolean
	): Promise<ArrayBuffer> {
		const injetados: string[] = [];
		context.interface.getWorkerInjectScripts?.(meta, modulo, (src) => {
			injetados.push(src);

			return "";
		});
		const bancada = bancadaDe(context, meta);

		return (await this.pedir({ tipo: "worker", bancada, bytes, url, modulo, injetados }))
			.corpo as ArrayBuffer;
	}

	async css(texto: string, context: ScramjetContext, meta: URLMeta): Promise<string> {
		return (await this.pedir({ tipo: "css", bancada: bancadaDe(context, meta), texto }))
			.corpo as string;
	}

	async documento(
		corpo: ReadableStream<Uint8Array>,
		contentType: string | null,
		context: ScramjetContext,
		meta: URLMeta,
		htmlcontext: HtmlContext,
		medida?: MedidaDoCorpo,
		inteiro = false
	): Promise<ReadableStream<Uint8Array> | Blob | string> {
		const injetados: string[] = [];
		context.interface.getInjectScripts(meta, null as any, htmlcontext, (src) => {
			injetados.push(src);

			return null as any;
		});
		const resposta = await this.pedir(
			{
				tipo: "documento",
				bancada: bancadaDe(context, meta),
				contentType,
				htmlcontext,
				inteiro,
				injetados,
			},
			corpo
		);
		if (medida && typeof resposta.tamanho === "number") medida.tamanho = resposta.tamanho;

		return resposta.corpo as ReadableStream<Uint8Array> | Blob | string;
	}

	private readonly esquecer = () => this.mandar({ esquecer: true });

	fechar(motivo = "a oficina fechou") {
		this.pronta = false;
		aoEsquecer.delete(this.esquecer);
		this.worker?.terminate();
		this.worker = null;
		for (const { falhou } of this.esperando.values()) falhou(new Error(motivo));
		this.esperando.clear();
		for (const leitor of this.corpos.values()) leitor.cancel().catch(() => {});
	}
}

// ─── o lado do Worker ───────────────────────────────────────────────────────────────────────

// O contexto montado de cada quadro. As flags e o objeto de configuração que vão ao rewriter ficam
// guardados pela identidade da configuração (ver `flagsDe` em `rewriters/js.ts`), e uma cópia nova
// a cada mensagem refaria os dois.
const contextos = new Map<string, ScramjetContext>();

function contextoDe(b: Bancada): ScramjetContext {
	const chave = b.prefixo + "\0" + b.codecEncode + "\0" + JSON.stringify(b.config);
	let context = contextos.get(chave);
	if (!context) {
		const funcao = (fonte: string) => (0, eval)(`(${fonte})`);
		context = {
			config: b.config,
			prefix: new _URL(b.prefixo),
			cookieJar: null as any,
			interface: {
				codecEncode: funcao(b.codecEncode),
				codecDecode: funcao(b.codecDecode),
				getInjectScripts: () => [],
			},
		};
		if (contextos.size >= 32) contextos.delete(contextos.keys().next().value!);
		contextos.set(chave, context);
	}

	return context;
}

const emBytes = (js: string | Uint8Array): ArrayBuffer => {
	if (typeof js === "string") return new TextEncoder().encode(js).buffer as ArrayBuffer;

	return js.byteLength === js.buffer.byteLength
		? (js.buffer as ArrayBuffer).slice(0)
		: (js.slice().buffer as ArrayBuffer);
};

async function atender(p: Pedido, chegando?: ReadableStream<Uint8Array>): Promise<Resposta> {
	const base = contextoDe(p.bancada);
	const { origin, base: enderecoBase, ...resto } = p.bancada.meta as any;
	const meta: URLMeta = { ...resto, origin: new _URL(origin), base: new _URL(enderecoBase) };

	switch (p.tipo) {
		case "script":
			return {
				corpo: emBytes(await rewriteJsDaRede(p.bytes, p.url, base, meta, p.modulo, p.emDisco)),
			};
		case "worker": {
			const context: ScramjetContext = {
				...base,
				interface: {
					...base.interface,
					getWorkerInjectScripts: (_meta, _modulo, script) => p.injetados.map(script).join(""),
				},
			};

			return { corpo: emBytes(rewriteWorkers(p.bytes, p.url, context, meta, p.modulo)) };
		}
		case "css":
			return { corpo: rewriteCss(p.texto, base, meta) };
		case "documento": {
			const context: ScramjetContext = {
				...base,
				interface: {
					...base.interface,
					getInjectScripts: (_meta, _raiz, _html, script) => p.injetados.map(script),
				},
			};
			const medida: MedidaDoCorpo = { tamanho: null };
			const corpo = await reescreverDocumento(
				chegando!,
				p.contentType,
				new StreamingHtmlRewriter(context, meta, p.htmlcontext),
				medida
			);

			if (typeof corpo === "string") return { corpo, tamanho: medida.tamanho };
			// O service worker entrega um fluxo ao navegador em fatias de 64 KB, uma por turno da thread
			// da página, que desenha entre elas. Um documento que já está todo aqui, porque saiu do
			// cache, vai num `Blob`, que o navegador lê de uma vez.
			if (p.inteiro) return { corpo: await new Response(corpo).blob() };

			return { corpo: emLotes(corpo), tamanho: medida.tamanho };
		}
	}
}

/** Põe este realm a servir, se ele é o Worker que a `Oficina` abriu. */
export function servirOficina() {
	const escopo = globalThis as any;
	// O Worker de um site também carrega este bundle, e pode ter qualquer nome. O endereço dele é o
	// do site, atrás do prefixo do motor, e o desta oficina é o do próprio bundle.
	if (
		typeof escopo.document !== "undefined" ||
		escopo.name !== NOME ||
		typeof escopo.importScripts !== "function" ||
		!/\/scramjet\.js$/.test(escopo.location?.pathname ?? "")
	)
		return;

	const responder = (m: DoWorker, transfere: Transferable[] = []) =>
		escopo.postMessage(m, transfere);
	const corpos = new Map<number, ReadableStreamDefaultController<Uint8Array>>();
	const receberCorpo = (id: number) =>
		new ReadableStream<Uint8Array>({
			start(controller) {
				corpos.set(id, controller);
			},
			cancel() {
				corpos.delete(id);
				responder({ id, cancelou: true });
			},
		});
	escopo.onmessage = async ({ data }: MessageEvent<DaPagina>) => {
		if ("wasm" in data) {
			setWasm(data.wasm);
			responder({ pronta: true });
		} else if ("esquecer" in data) {
			await esquecerScripts();
		} else if ("pedaco" in data) {
			corpos.get(data.id)?.enqueue(data.pedaco);
		} else if ("fim" in data) {
			const corpo = corpos.get(data.id);
			corpos.delete(data.id);
			if (data.erro === undefined) corpo?.close();
			else corpo?.error(new Error(data.erro));
		} else {
			try {
				const resposta = await atender(
					data.pedido,
					data.pedido.tipo === "documento" ? receberCorpo(data.id) : undefined
				);
				responder(
					{ id: data.id, resposta },
					typeof resposta.corpo === "string" || resposta.corpo instanceof Blob ? [] : [resposta.corpo as unknown as Transferable]
				);
			} catch (e) {
				responder({ id: data.id, erro: e instanceof Error ? e.message : String(e) });
			}
		}
	};
}
