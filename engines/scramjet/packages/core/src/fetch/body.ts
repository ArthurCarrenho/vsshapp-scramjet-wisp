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
import { reescreverDocumento } from "./documento";
import type { Oficina } from "./oficina";
import { rewriteJsDaRede } from "./scripts";
import type { HtmlContext } from "@rewriters/html";
import { sniffEncoding } from "@/shared/sniffEncoding";
import { _TextDecoder } from "@/shared/snapshot";

/**
 * vssh fork: tenta a reescrita no Worker (ver `oficina.ts`) e, sem ele ou quando ele falha, faz na
 * página. O erro do Worker não chega ao site: a página tem o mesmo rewriter, com a mesma recusa de
 * servir o que não se reescreveu.
 */
async function naOficina<T>(
	oficina: Oficina | undefined,
	la: (oficina: Oficina) => Promise<T>,
	aqui: () => T | Promise<T>
): Promise<T> {
	if (oficina?.pronta) {
		try {
			return await la(oficina);
		} catch (e) {
			dbg.warn("a oficina falhou, e a reescrita segue na página", e);
		}
	}

	return aqui();
}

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
					// O corpo vai ao Worker por transferência, e não volta: aqui não há segunda tentativa.
					if (handler.oficina?.pronta)
						return handler.oficina.documento(
							response.body as ReadableStream<Uint8Array>,
							contentType,
							handler.context,
							parsed.meta,
							htmlcontext,
							medida,
							// marcada pelo HttpCachePlugin
							(response as { doCache?: boolean }).doCache
						);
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

				const fonte = new Uint8Array(await response.arrayBuffer());
				// O endereço de um blob é de uma página só, e o `no-store` do site vale também para o que
				// sai do script dele.
				const emDisco =
					handler.guardarScripts &&
					parsed.url.protocol !== "blob:" &&
					!/\bno-store\b/i.test(response.headers.get("cache-control") ?? "");
				let rewritten = await naOficina<string | Uint8Array | ArrayBuffer>(
					handler.oficina,
					(o) => o.script(fonte, response.url, handler.context, parsed.meta, parsed.isModule, emDisco),
					() =>
						rewriteJsDaRede(
							fonte,
							response.url,
							handler.context,
							parsed.meta,
							parsed.isModule,
							emDisco
						)
				);

				if (
					flagEnabled("debugSourceURL", handler.context, parsed.meta.origin)
				) {
					if (typeof rewritten !== "string") {
						rewritten = new TextDecoder().decode(rewritten);
					}
					rewritten += `\n//# sourceURL=${parsed.url.href}`;
				}

				return rewritten as unknown as ArrayBuffer;
			}
			return response.body;
		}
		case "style": {
			const css = await response.text();

			return naOficina(
				handler.oficina,
				(o) => o.css(css, handler.context, parsed.meta),
				() => rewriteCss(css, handler.context, parsed.meta)
			);
		}
		case "sharedworker":
		case "worker": {
			const fonte = new Uint8Array(await response.arrayBuffer());
			// O `sourceURL` de um worker de blob é o endereço que o site criou, que é o que o
			// Chrome mostra na pilha dele.
			const url = parsed.url.protocol === "blob:" ? parsed.url.href : response.url;

			return naOficina<string | ArrayBuffer>(
				handler.oficina,
				(o) => o.workerDoSite(fonte, url, handler.context, parsed.meta, parsed.isModule),
				() => rewriteWorkers(fonte, url, handler.context, parsed.meta, parsed.isModule)
			);
		}
		default:
			return response.body;
	}
}
