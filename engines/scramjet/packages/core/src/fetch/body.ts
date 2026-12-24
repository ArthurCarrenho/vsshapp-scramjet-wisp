import { BareResponse } from "@mercuryworkshop/proxy-transports";
import {
	BodyType,
	ScramjetFetchHandler,
	ScramjetFetchParsed,
	ScramjetFetchRequest,
} from ".";
import {
	flagEnabled,
	isHtmlMimeType,
	isJavascriptMimeType,
	rewriteCss,
	rewriteHtml,
	rewriteWorkers,
} from "@/shared";
import { StreamingHtmlRewriter, temHooksDeHtml } from "@rewriters/html";
import type { MedidaDoCorpo } from "./fetch";
import { rewriteJsDaRede } from "./scripts";
import type { HtmlContext } from "@rewriters/html";
import { sniffEncoding } from "@/shared/sniffEncoding";
import { _TextDecoder, TextEncoder_encode } from "@/shared/snapshot";

export async function rewriteBody(
	handler: ScramjetFetchHandler,
	request: ScramjetFetchRequest,
	parsed: ScramjetFetchParsed,
	response: BareResponse,
	medida?: MedidaDoCorpo
): Promise<BodyType> {
	switch (parsed.destination) {
		case "iframe":
		case "document":
			if (isHtmlMimeType(response.headers.get("content-type") ?? "")) {
				const contentType = response.headers.get("content-type");
				const htmlcontext: HtmlContext = {
					loadScripts: true,
					inline: true,
					source: parsed.url.href,
					headers: response.rawHeaders,
					// reasonably confident that a document fetch is impossible without a client
					history: parsed.trackedClient!.history,
				};
				if (response.body && !temHooksDeHtml(handler.context)) {
					const rewriter = new StreamingHtmlRewriter(handler.context, parsed.meta, htmlcontext);

					return reescreverDocumento(
						response.body as ReadableStream<Uint8Array>,
						contentType,
						rewriter,
						medida
					);
				}
				const bytes = new Uint8Array(await response.arrayBuffer());
				const encoding = sniffEncoding(bytes, contentType);
				const htmlContent = new _TextDecoder(encoding).decode(bytes);

				return rewriteHtml(htmlContent, handler.context, parsed.meta, htmlcontext);
			} else {
				return response.body;
			}
		case "script": {
			// do not attempt to rewrite a 404 response
			if (response.ok) {
				const ct = response.headers.get("content-type");
				// don't rewrite invalid module scripts when the server declares a non-JS type
				if (parsed.isModule && ct && !isJavascriptMimeType(ct)) {
					return response.body;
				}

				let rewritten = await rewriteJsDaRede(
					new Uint8Array(await response.arrayBuffer()),
					response.url,
					handler.context,
					parsed.meta,
					parsed.isModule,
					// O endereço de um blob é de uma página só, e o `no-store` do site vale também para o
					// que sai do script dele.
					handler.guardarScripts &&
						parsed.url.protocol !== "blob:" &&
						!/\bno-store\b/i.test(response.headers.get("cache-control") ?? "")
				);

				if (
					flagEnabled("debugSourceURL", handler.context, parsed.meta.origin)
				) {
					if (rewritten instanceof Uint8Array) {
						rewritten = new TextDecoder().decode(rewritten);
					}
					rewritten += `\n//# sourceURL=${parsed.url.href}`;
				}

				return rewritten as unknown as ArrayBuffer;
			}
			return response.body;
		}
		case "style":
			return rewriteCss(await response.text(), handler.context, parsed.meta);
		case "sharedworker":
		case "worker":
			return rewriteWorkers(
				new Uint8Array(await response.arrayBuffer()),
				// O `sourceURL` de um worker de blob é o endereço que o site criou, que é o que o
				// Chrome mostra na pilha dele.
				parsed.url.protocol === "blob:" ? parsed.url.href : response.url,
				handler.context,
				parsed.meta,
				parsed.isModule
			);
		default:
			return response.body;
	}
}

// Um documento que chega inteiro dentro destes dois limites sai inteiro, com o tamanho do corpo
// original já conhecido quando os cabeçalhos saem (ver `marcarRede` em `fetch.ts`). É o caso de uma
// página pequena, como a de um desafio anti-robô, que não ganharia nada com o fluxo.
const ESPERA_PELO_INTEIRO_BYTES = 64 * 1024;
const ESPERA_PELO_INTEIRO_MS = 120;

// O máximo de um documento reescrito de uma vez. Um corpo que sai do cache chega num pedaço só, e a
// página é analisada na thread que o reescreve: a reescrita de um documento de 7 MB de uma vez
// seguraria a primeira pintura até o último byte.
const FATIA_DA_REESCRITA = 64 * 1024;

function juntar(pedacos: Uint8Array[]): Uint8Array {
	let total = 0;
	for (const p of pedacos) total += p.byteLength;
	const junto = new Uint8Array(total);
	let pos = 0;
	for (const p of pedacos) {
		junto.set(p, pos);
		pos += p.byteLength;
	}

	return junto;
}

/**
 * vssh fork: o corpo de um documento, reescrito enquanto chega.
 *
 * Resolve quando há o que mandar: um corpo que falha antes disso falha o fetch, e quem chamou ainda
 * pode responder com outra coisa. Uma falha depois disso corta o documento onde a reescrita parou, e
 * nada segue sem reescrita.
 */
async function reescreverDocumento(
	corpo: ReadableStream<Uint8Array>,
	contentType: string | null,
	rewriter: StreamingHtmlRewriter,
	medida?: MedidaDoCorpo
): Promise<ReadableStream<Uint8Array> | string> {
	const leitor = corpo.getReader();
	const comeco: Uint8Array[] = [];
	let tamanho = 0;
	// A leitura em curso, que a espera pode deixar para o fluxo terminar.
	let lendo: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
	let prazo: Promise<null> | null = null;

	while (tamanho < ESPERA_PELO_INTEIRO_BYTES) {
		lendo ??= leitor.read();
		const lido: ReadableStreamReadResult<Uint8Array> | null = prazo
			? await Promise.race([lendo, prazo])
			: await lendo;
		// A codificação se decide pelos primeiros 1024 bytes, e o fluxo não começa sem eles.
		if (lido === null) {
			if (tamanho >= 1024) break;
			prazo = null;
			continue;
		}
		lendo = null;
		if (lido.done) {
			const bytes = juntar(comeco);
			if (medida) medida.tamanho = bytes.byteLength;
			const texto = new _TextDecoder(sniffEncoding(bytes, contentType)).decode(bytes);

			return rewriter.write(texto) + rewriter.end();
		}
		comeco.push(lido.value);
		tamanho += lido.value.byteLength;
		prazo ??= new Promise((ok) => setTimeout(() => ok(null), ESPERA_PELO_INTEIRO_MS));
	}

	const decoder = new _TextDecoder(sniffEncoding(juntar(comeco), contentType));

	/** O próximo pedaço do corpo, com no máximo uma fatia; `null` no fim dele. */
	const proximo = async (): Promise<Uint8Array | null> => {
		let pedaco = comeco.shift();
		if (!pedaco) {
			const { done, value } = await (lendo ?? leitor.read());
			lendo = null;
			if (done) return null;
			pedaco = value;
		}
		if (pedaco.byteLength > FATIA_DA_REESCRITA) {
			comeco.unshift(pedaco.subarray(FATIA_DA_REESCRITA));
			pedaco = pedaco.subarray(0, FATIA_DA_REESCRITA);
		}

		return pedaco;
	};

	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				for (;;) {
					const pedaco = await proximo();
					const texto = pedaco
						? rewriter.write(decoder.decode(pedaco, { stream: true }))
						: rewriter.write(decoder.decode()) + rewriter.end();
					if (texto) controller.enqueue(TextEncoder_encode(texto));
					if (!pedaco) controller.close();
					if (texto || !pedaco) return;
				}
			} catch (erro) {
				leitor.cancel(erro).catch(() => {});
				throw erro;
			}
		},
		cancel(motivo) {
			return leitor.cancel(motivo);
		},
	});
}
