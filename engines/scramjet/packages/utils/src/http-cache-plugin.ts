// HTTP cache plugin for ScramjetFetchHandler.
//
// Service-worker `fetch` ignores the browser's HTTP cache, so without this
// every navigation re-runs the full network fetch even for unchanged
// resources. This plugin caches the **upstream** response (the BareResponse
// as received from the network, BEFORE rewriteResponseHeaders / rewriteBody
// run). On a hit we hand that same untouched response to the pipeline, which
// then re-rewrites with the current Frame's prefix.
//
// Storing pre-rewrite means:
//   - The cache is shared across Frames, Controllers, and page reloads --
//     one Frame's hit serves another Frame's request because the stored
//     bytes contain only the upstream's URLs, not any frame-bound prefix.
//   - Redirect Location / Content-Location and Link headers come out of
//     `rewriteResponseHeaders` correctly on each hit, because that runs
//     on the cache-derived response just like a fresh one.
//   - We don't skip the rewriter on hit; we only skip the network. That's
//     where the win actually is for service-worker proxying.
//
// Implementation aims for RFC 9111 (HTTP caching) compliance for a
// PRIVATE cache (browser-local, single-user):
//
//   - Only GET responses are stored; they answer GET and HEAD.
//   - Cacheable status codes per RFC 9110 §15.1: 200 203 204 300 301 308
//     404 405 410 414 501. Other statuses pass through. 206 is omitted
//     because the Cache API spec (Service Workers §cache-put) rejects
//     partial responses outright.
//   - `Cache-Control: no-store` and `Vary: *` opt out.
//   - Freshness:
//       1. `Cache-Control: max-age` (`s-maxage` is for shared caches),
//       2. `Expires`,
//       3. 300, 301, 308 and 410 without either stay fresh, as in Chrome,
//       4. heuristic 10% × (Date - Last-Modified) per RFC 9111 §4.2.2.
//   - `Cache-Control: no-cache` / `Pragma: no-cache` / `Cache-Control:
//     immutable` are honoured.
//   - `Vary` is honoured by storing one entry per (URL × selected-headers)
//     pair via the underlying Cache API's built-in matching.
//
// vssh fork: a stale entry with an `ETag` or a `Last-Modified` goes to the network
// as a conditional request, and a 304 is answered with the stored body. Within
// `stale-while-revalidate`, the stored body answers at once and the same
// conditional request runs behind it.

import {
	BareResponse,
	esquecerScripts,
	type ScramjetFetchRequest,
	type ScramjetHeaders,
} from "@mercuryworkshop/scramjet";
import { ManagedPlugin } from "@mercuryworkshop/scramjet-controller";
import type { Frame } from "@mercuryworkshop/scramjet-controller";

export const CACHE_NAME = "scramjet-http-cache-v2";

/** Header recording when this entry entered the cache (ms since epoch). */
const STORED_AT_HEADER = "x-sj-cached-at";

/**
 * Status codes RFC 9110 §15.1 marks as "cacheable by default", minus 206:
 * the Cache API rejects partial responses (cache.put throws TypeError on
 * any non-200/non-OK response with a Content-Range), so storing them is a
 * non-starter regardless of what HTTP allows.
 */
const DEFAULT_CACHEABLE_STATUSES = new Set([
	200, 203, 204, 300, 301, 308, 404, 405, 410, 414, 501,
]);

/** Permanent answers, which Chrome keeps for as long as nothing says otherwise. */
const IMPLICITLY_FRESH_STATUSES = new Set([300, 301, 308, 410]);

/**
 * Statuses for which the Fetch spec forbids a body. The Response constructor
 * throws TypeError if you pair any of these with a body -- even an empty
 * string or 0-byte buffer.
 */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

interface CacheControlDirectives {
	"no-store"?: boolean;
	"no-cache"?: boolean;
	"must-revalidate"?: boolean;
	"proxy-revalidate"?: boolean;
	private?: boolean;
	public?: boolean;
	"max-age"?: number;
	"s-maxage"?: number;
	"stale-while-revalidate"?: number;
	"stale-if-error"?: number;
	immutable?: boolean;
}

function parseCacheControl(value: string | null): CacheControlDirectives {
	const out: CacheControlDirectives = {};
	if (!value) return out;
	for (const raw of value.split(",")) {
		const part = raw.trim();
		if (!part) continue;
		const eq = part.indexOf("=");
		const name = (eq === -1 ? part : part.slice(0, eq))
			.trim()
			.toLowerCase() as keyof CacheControlDirectives;
		if (eq === -1) {
			(out as any)[name] = true;
			continue;
		}
		let v = part.slice(eq + 1).trim();
		if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
		if (
			name === "max-age" ||
			name === "s-maxage" ||
			name === "stale-while-revalidate" ||
			name === "stale-if-error"
		) {
			const n = parseInt(v, 10);
			if (Number.isFinite(n) && n >= 0) (out as any)[name] = n;
		} else {
			(out as any)[name] = true;
		}
	}
	return out;
}

/**
 * RFC 9111 §4.2.1 freshness lifetime calculation for a private cache, which
 * does not read s-maxage.
 */
function freshnessLifetimeSeconds(
	headers: Headers,
	cc: CacheControlDirectives,
	dateMs: number,
	status: number
): number | null {
	if (cc["max-age"] !== undefined) return cc["max-age"];

	const expires = headers.get("expires");
	if (expires) {
		const expMs = Date.parse(expires);
		if (Number.isFinite(expMs)) {
			return Math.max(0, (expMs - dateMs) / 1000);
		}
	}

	if (cc["must-revalidate"]) return null;
	if (IMPLICITLY_FRESH_STATUSES.has(status)) return Infinity;

	const lastModified = headers.get("last-modified");
	if (lastModified) {
		const lmMs = Date.parse(lastModified);
		if (Number.isFinite(lmMs) && lmMs <= dateMs) {
			// RFC 9111 §4.2.2 heuristic: 10% of the time since Last-Modified.
			return ((dateMs - lmMs) * 0.1) / 1000;
		}
	}

	return null;
}

/** Current age (seconds) of a stored response per RFC 9111 §4.2.3. */
function currentAgeSeconds(headers: Headers, storedAtMs: number): number {
	const ageHeader = headers.get("age");
	const initialAge = ageHeader ? parseInt(ageHeader, 10) || 0 : 0;
	const residentTime = (Date.now() - storedAtMs) / 1000;
	return initialAge + residentTime;
}

function isCacheableMethod(method: string): boolean {
	return method === "GET" || method === "HEAD";
}

/**
 * Whether a response (status + Cache-Control + Vary) is allowed to be stored.
 * RFC 9110 §15.1 + RFC 9111 §3. `headers` is the upstream's raw response
 * headers, not yet through scramjet's response-header rewriter.
 */
function responseIsStorable(
	status: number,
	headers: Headers,
	method: string
): boolean {
	// vssh fork: a entrada é chaveada como GET. A de um HEAD responderia ao GET seguinte sem corpo.
	if (method !== "GET") return false;
	if (!DEFAULT_CACHEABLE_STATUSES.has(status)) return false;

	const cc = parseCacheControl(headers.get("cache-control"));
	if (cc["no-store"]) return false;

	// "Vary: *" means "never reusable".
	const vary = headers.get("vary");
	if (vary && vary.split(",").some((v) => v.trim() === "*")) return false;

	return true;
}

// vssh fork: o que não vai ao cache mesmo sendo guardável pelo HTTP. Um download (`attachment`)
// vai ser pedido de novo pelo diálogo de salvar; a mídia é pedida em pedaços e relida pelo próprio
// player; e uma resposta acima do teto ocuparia a cota da origem inteira, que o Chrome despeja de
// uma vez quando o disco aperta (o `localStorage` junto). O tamanho declarado decide aqui; o que
// chega sem `Content-Length` é medido enquanto o cache lê (`guardar`).
//
// O `attachment` só é download numa navegação. O Google o manda nos scripts de anúncio
// (`filename="f.txt"`), e ali o navegador o ignora.
function foraDoCache(headers: Headers, tetoBytes: number, destino: string): boolean {
	if (
		!DESTINOS_SEM_DOWNLOAD.has(destino) &&
		/attachment/i.test(headers.get("content-disposition") ?? "")
	)
		return true;
	if (/^(video|audio)\//i.test(headers.get("content-type") ?? "")) return true;
	const declarado = Number(headers.get("content-length"));
	return Number.isFinite(declarado) && declarado > tetoBytes;
}

const DESTINOS_SEM_DOWNLOAD = new Set(["script", "style", "image", "font", "worker", "sharedworker"]);

// ─── a revalidação ──────────────────────────────────────────────────────────────────────────

/** Um pedido em que o próprio site pergunta se mudou: a resposta, o 304 inclusive, é dele. */
const CONDICIONAIS = [
	"if-none-match",
	"if-modified-since",
	"if-match",
	"if-unmodified-since",
	"if-range",
];

function siteRevalida(headers: ScramjetHeaders): boolean {
	return CONDICIONAIS.some((nome) => headers.has(nome));
}

/** Os cabeçalhos da pergunta "mudou desde esta cópia?"; `null` quando a cópia não tem validador. */
function perguntaDe(guardada: Response): [string, string][] | null {
	const etag = guardada.headers.get("etag");
	const data = guardada.headers.get("last-modified");
	const pergunta: [string, string][] = [];
	if (etag) pergunta.push(["If-None-Match", etag]);
	if (data) pergunta.push(["If-Modified-Since", data]);

	return pergunta.length ? pergunta : null;
}

// O que descreve o corpo é o da cópia guardada: o 304 não traz corpo, e um servidor que manda estes
// cabeçalhos nele descreve o corpo que não mandou.
const DO_CORPO = /^(content-(length|encoding|type|range)|transfer-encoding|connection|set-cookie)$/i;

/** Os cabeçalhos da cópia, atualizados pelos do 304 (RFC 9111 §3.2). */
function juntarCabecalhos(
	guardada: Response,
	do304: ReadonlyArray<readonly [string, string]>
): Headers {
	const juntos = strippedHeadersFromStored(guardada);
	const novos = nativeHeadersFromRaw(do304.filter(([nome]) => !DO_CORPO.test(nome)));
	juntos.delete("age");
	novos.forEach((valor, nome) => juntos.set(nome, valor));

	return juntos;
}

/** Build a synthetic cache-key Request keyed by the *underlying* URL. */
function buildCacheKeyRequest(
	parsedUrl: string,
	headers: ScramjetHeaders
): Request {
	const native = new Headers();
	for (const [k, v] of headers.toRawHeaders()) {
		try {
			native.append(k, v);
		} catch {}
	}
	const cacheKeyUrl =
		"https://sj-cache.invalid/" + encodeURIComponent(parsedUrl);
	return new Request(cacheKeyUrl, { method: "GET", headers: native });
}

/** Rebuild a Headers object from the BareResponse's rawHeaders array. */
function nativeHeadersFromRaw(
	raw: ReadonlyArray<readonly [string, string]>
): Headers {
	const h = new Headers();
	for (const [k, v] of raw) {
		try {
			h.append(k, v);
		} catch {
			// some upstream headers (e.g. malformed Set-Cookie) are rejected
			// by the native Headers; just drop them.
		}
	}
	return h;
}

/** Strip our internal bookkeeping from a stored Response's headers. */
function strippedHeadersFromStored(stored: Response): Headers {
	const out = new Headers();
	for (const [k, v] of stored.headers.entries()) {
		if (k.toLowerCase() === STORED_AT_HEADER) continue;
		try {
			out.append(k, v);
		} catch {}
	}
	return out;
}

/**
 * vssh fork: divide o corpo em duas cópias (`tee()`), uma para `guardar` e outra para a página, que
 * lê sem esperar o download acabar.
 *
 * A cópia da página só termina depois que o cache gravou: um pedido feito logo depois de ler uma
 * resposta encontra essa resposta, e não a que ela substituiu. Se a página desiste do corpo, o
 * download para, porque um corpo sem fim seguiria lido para o cache.
 */
function dividirCorpo(
	corpo: ReadableStream<Uint8Array>,
	guardar: (corpo: ReadableStream<Uint8Array>, desistiu: AbortSignal) => Promise<void>
): ReadableStream<Uint8Array> {
	const [paraAPagina, paraOCache] = corpo.tee();
	const leitor = paraAPagina.getReader();
	const desistencia = new AbortController();
	const guardado = guardar(paraOCache, desistencia.signal);

	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			const { done, value } = await leitor.read();
			if (done) {
				await guardado;
				controller.close();
			} else {
				controller.enqueue(value);
			}
		},
		cancel(motivo) {
			desistencia.abort(motivo);

			return leitor.cancel(motivo);
		},
	});
}

/**
 * Build a `Response` to put in the Cache API. Tags it with our internal
 * STORED_AT_HEADER so freshness can be computed on later lookups.
 */
function buildStorableResponse(
	body: ArrayBuffer | null,
	status: number,
	statusText: string,
	rawHeaders: ReadonlyArray<readonly [string, string]>
): Response {
	const native = nativeHeadersFromRaw(rawHeaders);
	native.set(STORED_AT_HEADER, String(Date.now()));
	return new Response(NULL_BODY_STATUSES.has(status) ? null : body, {
		status,
		statusText,
		headers: native,
	});
}

export interface HttpCachePluginOptions {
	/** Name of the underlying Cache API entry. Defaults to CACHE_NAME. */
	cacheName?: string;
	/** vssh fork: o maior corpo guardado, em bytes. O padrão é 8 MiB. */
	maxEntryBytes?: number;
	/** vssh fork: quantas entradas o cache guarda. Passado disso, saem as guardadas há mais tempo. */
	maxEntries?: number;
}

const TETO_POR_ENTRADA = 8 * 1024 * 1024;
const TETO_DE_ENTRADAS = 400;
// A poda olha a lista de chaves, que custa uma ida ao CacheStorage inteiro; uma a cada N gravações.
const PODA_A_CADA = 25;

/**
 * RFC-9111-ish HTTP cache for ScramjetFetchHandler.
 *
 * One instance can be installed onto multiple Frames -- the WeakMap of
 * "did this request come from cache?" book-keeping is per-instance, not
 * per-Frame, so nothing leaks across installs.
 */
export class HttpCachePlugin extends ManagedPlugin {
	readonly cacheName: string;
	readonly maxEntryBytes: number;
	readonly maxEntries: number;

	private cachePromise: Promise<Cache> | null = null;
	private gravacoesDesdeAPoda = PODA_A_CADA;
	// Marks requests whose `earlyResponse` we sourced from the cache, so the
	// preresponse hook below knows not to re-store them. WeakMap keys are
	// the request objects so entries clean themselves up automatically.
	private cameFromCache = new WeakMap<ScramjetFetchRequest, true>();
	/** vssh fork: a cópia de cada pedido que foi à rede perguntando se ela mudou. */
	private perguntando = new WeakMap<ScramjetFetchRequest, { guardada: Response; chave: Request }>();
	/** As entradas que se atualizam por trás de uma resposta já dada. */
	private porTras = new Set<string>();

	constructor(options: HttpCachePluginOptions = {}) {
		super("scramjet-http-cache", []);
		this.cacheName = options.cacheName ?? CACHE_NAME;
		this.maxEntryBytes = options.maxEntryBytes ?? TETO_POR_ENTRADA;
		this.maxEntries = options.maxEntries ?? TETO_DE_ENTRADAS;
	}

	/**
	 * vssh fork: lê a cópia do corpo que é do cache e a guarda, se couber no teto. Corre junto com a
	 * página, que lê a outra cópia do `tee()`. Passou do teto, ou a página desistiu do corpo, a
	 * leitura é cancelada e nada é guardado.
	 */
	private async guardar(
		chave: Request,
		corpo: ReadableStream<Uint8Array> | null,
		status: number,
		statusText: string,
		rawHeaders: ReadonlyArray<readonly [string, string]>,
		desistiu?: AbortSignal
	): Promise<void> {
		let bytes: ArrayBuffer | null = null;
		if (corpo) {
			const leitor = corpo.getReader();
			desistiu?.addEventListener("abort", () => leitor.cancel().catch(() => {}));
			const pedacos: Uint8Array[] = [];
			let total = 0;
			for (;;) {
				const { done, value } = await leitor.read();
				if (done) break;
				total += value.byteLength;
				if (total > this.maxEntryBytes) {
					leitor.cancel().catch(() => {});
					return;
				}
				pedacos.push(value);
			}
			const junto = new Uint8Array(total);
			let pos = 0;
			for (const p of pedacos) {
				junto.set(p, pos);
				pos += p.byteLength;
			}
			bytes = junto.buffer;
			if (desistiu?.aborted) return;
		}
		const cache = await this.openCache();
		await cache.put(chave, buildStorableResponse(bytes, status, statusText, rawHeaders));
		if (++this.gravacoesDesdeAPoda >= PODA_A_CADA) {
			this.gravacoesDesdeAPoda = 0;
			await this.podar(cache);
		}
	}

	/**
	 * vssh fork: o teto de entradas, e a cota da origem. O CacheStorage devolve as chaves na ordem
	 * em que foram gravadas, e uma regravação vai para o fim; saem as do começo. Com a origem acima
	 * de metade da cota (`navigator.storage.estimate()`), sai a metade mais antiga do cache.
	 */
	private async podar(cache: Cache): Promise<void> {
		const chaves = await cache.keys();
		let excesso = chaves.length - this.maxEntries;
		try {
			const estimativa = await navigator.storage?.estimate?.();
			if (estimativa?.quota && (estimativa.usage ?? 0) > estimativa.quota / 2) {
				excesso = Math.max(excesso, Math.ceil(chaves.length / 2));
			}
		} catch {
			// sem estimativa, vale só o teto de entradas
		}
		for (let i = 0; i < excesso; i++) await cache.delete(chaves[i]);
	}

	/**
	 * vssh fork: o 304 renova a cópia. Uma que nasce vencida (`max-age=0`, `no-cache`) não ganha nada
	 * com a regravação, e a de um documento custaria o corpo inteiro a cada visita.
	 */
	private async renovar(chave: Request, status: number, cabecalhos: Headers): Promise<void> {
		const cc = parseCacheControl(cabecalhos.get("cache-control"));
		const agora = Date.now();
		const vale = freshnessLifetimeSeconds(cabecalhos, cc, agora, status);
		if (cc["no-store"] || cc["no-cache"] || !vale) return;
		const guardavel = new Headers(cabecalhos);
		guardavel.set(STORED_AT_HEADER, String(agora));
		const cache = await this.openCache();
		// O corpo vem do cache: o da cópia em mãos é da página, e um `clone()` o seguraria na memória.
		const copia = await cache.match(chave);
		if (!copia || NULL_BODY_STATUSES.has(copia.status)) return;
		await cache.put(
			chave,
			new Response(copia.body, {
				status: copia.status,
				statusText: copia.statusText,
				headers: guardavel,
			})
		);
	}

	/** vssh fork: atualiza a cópia que já respondeu (`stale-while-revalidate`). */
	private async atualizarPorTras(
		frame: Frame,
		client: { fetch(url: URL, init: any): Promise<BareResponse> },
		url: URL,
		init: any,
		destino: string,
		chave: Request,
		// Só os cabeçalhos dela são lidos: o corpo está com a página.
		copia: Response
	): Promise<void> {
		if (this.porTras.has(chave.url)) return;
		this.porTras.add(chave.url);
		try {
			const resposta = await client.fetch(url, {
				...init,
				headers: [...init.headers, ...(perguntaDe(copia) ?? [])],
			});
			const { fetchHandler } = frame;
			const cookies = resposta.rawHeaders
				.filter(([nome]) => nome.toLowerCase() === "set-cookie")
				.map(([, cookie]) => ({ url, cookie }));
			for (const { cookie } of cookies)
				fetchHandler.context.cookieJar.setCookies(cookie, url);
			if (cookies.length)
				await fetchHandler.sendSetCookie(cookies, { destination: destino as RequestDestination });

			if (resposta.status === 304) {
				await this.renovar(chave, copia.status, juntarCabecalhos(copia, resposta.rawHeaders));

				return;
			}
			const cabecalhos = nativeHeadersFromRaw(resposta.rawHeaders);
			if (
				!responseIsStorable(resposta.status, cabecalhos, "GET") ||
				foraDoCache(cabecalhos, this.maxEntryBytes, destino)
			) {
				await resposta.body?.cancel();

				return;
			}
			await this.guardar(
				chave,
				resposta.body,
				resposta.status,
				resposta.statusText,
				resposta.rawHeaders
			);
		} catch {
			// A cópia já respondeu; o próximo pedido tenta de novo.
		} finally {
			this.porTras.delete(chave.url);
		}
	}

	/** Lazy-open the underlying Cache. Memoized for the plugin's lifetime. */
	private openCache(): Promise<Cache> {
		if (!this.cachePromise) {
			this.cachePromise = caches.open(this.cacheName);
		}
		return this.cachePromise;
	}

	install(frame: Frame): void {
		super.install(frame);
		// vssh fork: a reescrita dos scripts vai ao disco junto com o que eles eram na rede.
		frame.fetchHandler.guardarScripts = true;

		const hooks = frame.fetchHandler.hooks.fetch;

		// ----- request: cache lookup --------------------------------------
		this.tap(hooks.request, async (ctx, props) => {
			const req = ctx.request;
			if (!isCacheableMethod(req.method)) return;
			const reqCache = req.cache as string;
			// Honour the request's own cache mode where it asks for fresh data.
			if (reqCache === "no-store" || reqCache === "reload") return;
			// Don't undo an earlyResponse another plugin already set.
			if (props.earlyResponse) return;
			if (siteRevalida(req.initialHeaders)) return;

			const cache = await this.openCache();
			const chave = buildCacheKeyRequest(ctx.parsed.url.href, req.initialHeaders);
			const stored = await cache.match(chave);
			if (!stored) {
				return;
			}

			const storedAt = parseInt(
				stored.headers.get(STORED_AT_HEADER) ?? "0",
				10
			);
			const cc = parseCacheControl(stored.headers.get("cache-control"));

			const pragmaNoCache = (stored.headers.get("pragma") ?? "")
				.toLowerCase()
				.includes("no-cache");
			const mustRevalidateBeforeUse =
				cc["no-cache"] === true || pragmaNoCache || reqCache === "no-cache";

			const dateMs = (() => {
				const d = stored.headers.get("date");
				if (d) {
					const v = Date.parse(d);
					if (Number.isFinite(v)) return v;
				}
				return storedAt || Date.now();
			})();

			const lifetime = freshnessLifetimeSeconds(
				stored.headers,
				cc,
				dateMs,
				stored.status
			);
			const age = currentAgeSeconds(stored.headers, storedAt);
			const fresh =
				!mustRevalidateBeforeUse && lifetime !== null && age < lifetime;

			// `immutable` short-circuits the freshness check (RFC 8246)
			// provided the client hasn't asked for a forced revalidation.
			const immutable =
				cc.immutable === true &&
				reqCache !== "no-cache" &&
				reqCache !== "reload";

			if (!fresh && !immutable) {
				const tolera = cc["stale-while-revalidate"] ?? 0;
				const documento = ["document", "iframe", "frame"].includes(ctx.parsed.destination);
				if (
					mustRevalidateBeforeUse ||
					documento ||
					req.method !== "GET" ||
					lifetime === null ||
					age >= lifetime + tolera
				) {
					// Vencida: a rede responde, e um 304 devolve esta cópia no `preresponse`.
					const pergunta = req.method === "GET" ? perguntaDe(stored) : null;
					if (pergunta) {
						props.init.headers = [...(props.init.headers as [string, string][]), ...pergunta];
						this.perguntando.set(req, { guardada: stored, chave });
					}

					return;
				}
				void this.atualizarPorTras(
					frame,
					ctx.client,
					props.url,
					props.init,
					ctx.parsed.destination,
					chave,
					stored
				);
			}

			// Build a BareResponse around the stored bytes/headers and hand
			// it to doNetworkFetch via earlyResponse. The pipeline will then
			// run rewriteResponseHeaders/rewriteBody/etc. as if we'd just
			// fetched it.
			const headers = strippedHeadersFromStored(stored);
			// Recompute Age the consumer sees so it isn't stuck at storage
			// time.
			if (storedAt) {
				headers.set("age", String(Math.floor((Date.now() - storedAt) / 1000)));
			}

			const isNullBody = NULL_BODY_STATUSES.has(stored.status);
			// vssh fork: o corpo guardado segue em fluxo, porque o documento se reescreve enquanto chega.
			const earlyBody = isNullBody ? null : stored.body;

			const earlyResponse = BareResponse.fromNativeResponse(
				new Response(earlyBody, {
					status: stored.status,
					statusText: stored.statusText,
					headers,
				})
			);

			(earlyResponse as { doCache?: boolean }).doCache = true;
			this.cameFromCache.set(req, true);
			props.earlyResponse = earlyResponse;
		});

		// ----- preresponse: cache store -----------------------------------
		this.tap(hooks.preresponse, async (ctx, props) => {
			const req = ctx.request;
			// Skip if this body came back via cache.match -- restoring it
			// would just rewrite the same bytes with a fresh STORED_AT_HEADER
			// (resetting the freshness clock).
			if (this.cameFromCache.has(req)) {
				this.cameFromCache.delete(req);
				return;
			}

			const pergunta = this.perguntando.get(req);
			this.perguntando.delete(req);
			if (pergunta && props.response.status === 304) {
				const { guardada, chave } = pergunta;
				const do304 = props.response;
				const cabecalhos = juntarCabecalhos(guardada, do304.rawHeaders);
				const vazio = NULL_BODY_STATUSES.has(guardada.status);
				void this.renovar(chave, guardada.status, cabecalhos).catch((err) =>
					console.warn("[scramjet-http-cache] cache.put failed:", err)
				);
				const copia = BareResponse.fromNativeResponse(
					new Response(vazio ? null : guardada.body, {
						status: guardada.status,
						statusText: guardada.statusText,
						headers: cabecalhos,
					})
				);
				copia.url = do304.url;
				(copia as { doCache?: boolean }).doCache = true;
				// Um `Response` não aceita `Set-Cookie`, e o 304 pode trazer um.
				copia.rawHeaders = [
					...copia.rawHeaders,
					...do304.rawHeaders.filter(([nome]) => nome.toLowerCase() === "set-cookie"),
				];
				props.response = copia;

				return;
			}

			if ((req.cache as string) === "no-store") return;
			if (!isCacheableMethod(req.method)) return;
			if (siteRevalida(req.initialHeaders)) return;

			const original = props.response;
			const headers = nativeHeadersFromRaw(original.rawHeaders);
			if (!responseIsStorable(original.status, headers, req.method)) return;
			if (foraDoCache(headers, this.maxEntryBytes, ctx.parsed.destination)) return;

			const cacheKey = buildCacheKeyRequest(
				ctx.parsed.url.href,
				req.initialHeaders
			);

			const guardar = (
				corpo: ReadableStream<Uint8Array> | null,
				desistiu?: AbortSignal
			) =>
				this.guardar(
					cacheKey,
					corpo,
					original.status,
					original.statusText,
					original.rawHeaders,
					desistiu
				).catch((err) => {
					// Cache.put can fail on opaque or oddly-headered responses;
					// don't let a cache write failure break the actual fetch.
					if (!desistiu?.aborted)
						console.warn("[scramjet-http-cache] cache.put failed:", err);
				});

			if (NULL_BODY_STATUSES.has(original.status) || !original.body) {
				void guardar(null);
				return;
			}

			const replacement = BareResponse.fromNativeResponse(
				new Response(dividirCorpo(original.body, guardar), {
					status: original.status,
					statusText: original.statusText,
					headers,
				})
			);
			replacement.url = original.url;
			replacement.redirected = original.redirected;
			replacement.rawHeaders = original.rawHeaders;
			props.response = replacement;
		});
	}

	/**
	 * Drop every entry in the HTTP cache. Returns whether the underlying
	 * Cache existed and was deleted.
	 */
	async bust(): Promise<boolean> {
		try {
			// Drop the memoized handle too; the next install will re-open
			// against a fresh empty cache.
			this.cachePromise = null;
			await esquecerScripts();
			return await caches.delete(this.cacheName);
		} catch (err) {
			console.error("[scramjet-http-cache] bust failed:", err);
			return false;
		}
	}
}
