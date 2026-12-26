import {
	BareRequestInit,
	BareResponse,
	RawHeaders,
} from "@mercuryworkshop/proxy-transports";
import {
	BodyType,
	ScramjetFetchHandler,
	ScramjetFetchParsed,
	ScramjetFetchRequest,
	ScramjetFetchResponse,
} from ".";
import { enderecoNaRede } from "@/fetch/sem-isolamento";
import { ehDoMotor, rewriteUrl, unrewriteBlob, unrewriteUrl } from "@rewriters/url";
import { QP, parseRequest } from "./parse";
import { siteRegistravel } from "@/shared/site";
import { ScramjetHeaders } from "@/shared";
import { isDocument, isRedirect, normalizeContentType, politicaDeReferenciador } from "./util";
import { rewriteBody } from "./body";
import { Tap } from "@/Tap";
import {
	computeFetchSite,
	rewriteRequestHeaders,
	rewriteResponseHeaders,
	worstFetchSite,
} from "./headers";
import { _URL } from "@/shared/snapshot";
import { MARCA_DE_REDE } from "@/shared/rede";
import { aprenderDicas, prepararDicas } from "./dicas";

const parametrosDaCadeia = () => [
	QP.topFrame,
	QP.parentFrame,
	QP.isIframe,
	QP.mode,
	QP.credentials,
	QP.destination,
	QP.isolado,
];

export async function doHandleFetch(
	handler: ScramjetFetchHandler,
	request: ScramjetFetchRequest
): Promise<ScramjetFetchResponse> {
	const parsed = parseRequest(request, handler);

	if (isBlobOrDataUrl(parsed.url)) {
		return handleBlobOrDataUrlFetch(handler, request, parsed);
	}

	const interceptCtx: typeof handler.hooks.fetch.intercept.context = {
		request,
		parsed,
	};
	const interceptProps: typeof handler.hooks.fetch.intercept.props = {};
	await Tap.dispatch(
		handler.hooks.fetch.intercept,
		interceptCtx,
		interceptProps
	);
	if (interceptProps.response) {
		return interceptProps.response;
	}

	if (parsed.hadExtraParams && isDocument(parsed)) {
		const location = rewriteUrl(parsed.url, handler.context, parsed.meta);
		if (location !== request.rawUrl.href) {
			const responseHeaders = new ScramjetHeaders();
			responseHeaders.set("location", location);
			return {
				body: "",
				headers: responseHeaders,
				status: 307,
				statusText: "Temporary Redirect",
			};
		}
	}

	await prepararDicas();
	let newheaders = rewriteRequestHeaders(request, handler, parsed);

	let responseBody: BodyType;
	let response = await doNetworkFetch(handler, request, parsed, newheaders);

	// set-cookie needs to take the raw headers. after this, we can flatten the headers into a ScramjetHeaders object
	await handleCookies(handler, request, parsed, response.rawHeaders);

	// vssh fork: o `Critical-CH` de uma navegação de nível de cima refaz o pedido uma vez, com os
	// hints que ela pediu (ver `fetch/dicas.ts`). O corpo da primeira resposta é descartado, e os
	// cookies dela já valem para a segunda, como na pilha de rede do Chrome.
	let reiniciou = false;
	const topo =
		parsed.destination === "document" ||
		(parsed.destination === "iframe" && !parsed.isIframe);
	if (topo && aprenderDicas(parsed.url, newheaders, response.rawHeaders)) {
		if (request.method === "GET" || request.method === "HEAD") {
			try {
				await (response.body as any)?.cancel?.();
			} catch {}
			newheaders = rewriteRequestHeaders(request, handler, parsed);
			response = await doNetworkFetch(handler, request, parsed, newheaders);
			await handleCookies(handler, request, parsed, response.rawHeaders);
			aprenderDicas(parsed.url, newheaders, response.rawHeaders);
			reiniciou = true;
		}
	}

	if (isDocument(parsed)) {
		// for document.referer
		parsed.trackedClient?.history.push({
			url: parsed.url.href,
			refererPolicy: ScramjetHeaders.fromRawHeaders(response.rawHeaders).get(
				"referrer-policy"
			),
			// vssh fork: o `document.referrer` é o `Referer` do pedido do documento, o que o motor
			// mandou acima. O de um quadro novo vem do documento que o abriu, e o histórico deste
			// cliente só tem a entrada dele.
			referer: newheaders.get("Referer") ?? "",
		});
	}

	const responseHeaders = await rewriteResponseHeaders(
		handler,
		request,
		parsed,
		response.rawHeaders
	);

	// O endereço de outro esquema (`mailto:`, o retorno de um login a um aplicativo) segue como o
	// servidor o escreveu.
	if (isRedirect(response) && ehDoMotor(new _URL(responseHeaders.get("location")), handler.context)) {
		const location = new _URL(responseHeaders.get("location"));
		const referer = newheaders.get("Referer");

		// Compute the page (initiator) URL once. The initiator never changes
		// through a redirect chain, so prefer the propagated `sj$io` value if
		// the chain has already started; otherwise fall back to rawClientUrl
		// or rawReferrer (which point at the page for the *first* hop).
		let initiatorOriginUrl: URL | undefined;
		if (parsed.fetchInitiatorOrigin) {
			try {
				initiatorOriginUrl = new URL(parsed.fetchInitiatorOrigin);
			} catch {
				initiatorOriginUrl = undefined;
			}
		}
		if (!initiatorOriginUrl) {
			const rawClient =
				request.rawClientUrl ||
				(request.rawReferrer ? new URL(request.rawReferrer) : undefined);
			initiatorOriginUrl =
				rawClient &&
				ehDoMotor(rawClient, handler.context)
					? new URL(unrewriteUrl(rawClient, handler.context))
					: undefined;
		}

		// Cross-site redirect poisoning (SameSite): if this hop was cross-site, or a
		// previous hop already was, propagate the flag so the final destination
		// enforces cross-site SameSite restrictions.
		const crossSiteRedirect =
			parsed.crossSiteRedirect ||
			(!!initiatorOriginUrl &&
				registrableDomainForRedirect(initiatorOriginUrl.hostname) !==
					registrableDomainForRedirect(parsed.url.hostname));

		// Sec-Fetch-Site chain state: combine the worst classification seen so
		// far with the relation between the initiator and *this* hop's URL.
		// Once "cross-site" appears, it sticks for the rest of the chain.
		let propagatedFetchSite: "same-site" | "cross-site" | undefined;
		if (initiatorOriginUrl) {
			const hopSite = computeFetchSite(initiatorOriginUrl, parsed.url);
			const propagated = parsed.fetchSiteState
				? worstFetchSite(parsed.fetchSiteState, hopSite)
				: hopSite;
			if (propagated !== "same-origin" && propagated !== "none") {
				propagatedFetchSite = propagated;
			}
		}

		location.searchParams.set(QP.referrerSource, referer ?? "");
		if (crossSiteRedirect) location.searchParams.set(QP.crossSiteRedirect, "1");
		if (propagatedFetchSite)
			location.searchParams.set(QP.fetchSite, propagatedFetchSite);
		// O `rewriteUrl` escreve a origem de quem redirecionou. Sem uma página que tenha pedido, o
		// destino é o de um endereço digitado, com `Sec-Fetch-Site: none`.
		if (initiatorOriginUrl)
			location.searchParams.set(QP.initiatorOrigin, initiatorOriginUrl.origin);
		else location.searchParams.delete(QP.initiatorOrigin);
		if (parsed.isModule) location.searchParams.set(QP.isModule, "module");

		// O que o cliente escreveu no endereço sobre o pedido vale até o fim da cadeia: o quadro em
		// que ela corre, o modo, as credenciais e o destino.
		for (const parametro of parametrosDaCadeia()) {
			const valor = request.rawUrl.searchParams.get(parametro);
			if (valor !== null) location.searchParams.set(parametro, valor);
		}

		const politica = politicaDeReferenciador(
			ScramjetHeaders.fromRawHeaders(response.rawHeaders).get("referrer-policy")
		);
		if (politica) location.searchParams.set(QP.referrerPolicy, politica);

		const destino = unrewriteUrl(location, handler.context);
		if (
			parsed.origemOpaca ||
			(initiatorOriginUrl &&
				initiatorOriginUrl.origin !== parsed.url.origin &&
				_URL.canParse(destino) &&
				new _URL(destino).origin !== parsed.url.origin)
		)
			location.searchParams.set(QP.origemOpaca, "1");

		responseHeaders.set("location", location.href);
	}

	if (response.body && !isRedirect(response)) {
		const medida = medirCorpo(response);
		responseBody = await rewriteBody(handler, request, parsed, response, medida);
		marcarRede(responseHeaders, response, medida.tamanho, parsed.meta.origin.origin, reiniciou);

		// After rewriting HTML, the body is a JS string which will be encoded as
		// UTF-8 by the Response constructor. Normalize the Content-Type charset so
		// the browser doesn't try to decode UTF-8 bytes with the original encoding.
		normalizeContentType(parsed, responseHeaders);
	}

	const respcontext: typeof handler.hooks.fetch.response.context = {
		request,
		parsed,
	};
	const respprops: typeof handler.hooks.fetch.response.props = {
		response: {
			body: responseBody,
			headers: responseHeaders,
			status: response.status,
			statusText: response.statusText,
		},
	};

	await Tap.dispatch(handler.hooks.fetch.response, respcontext, respprops);

	return respprops.response;
}

export async function doNetworkFetch(
	handler: ScramjetFetchHandler,
	request: ScramjetFetchRequest,
	parsed: ScramjetFetchParsed,
	newheaders: ScramjetHeaders
): Promise<BareResponse> {
	const init = {
		body: request.body,
		headers: newheaders.toRawHeaders(),
		method: request.method,
		redirect: "manual",
	} as BareRequestInit;

	const reqcontext: typeof handler.hooks.fetch.request.context = {
		client: handler.client,
		request,
		parsed,
	};
	const reqprops: typeof handler.hooks.fetch.request.props = {
		init,
		url: enderecoNaRede(parsed.url, parsed.destination, handler.crossOriginIsolated),
	};
	await Tap.dispatch(handler.hooks.fetch.request, reqcontext, reqprops);
	let earlyResponse: BareResponse;

	if (reqprops.earlyResponse) {
		const resp = reqprops.earlyResponse;
		if ("rawHeaders" in resp) {
			// it's a bare response
			earlyResponse = resp;
		} else {
			// it's a native response, convert it
			earlyResponse = BareResponse.fromNativeResponse(resp);
		}
	} else {
		earlyResponse = await handler.client.fetch(reqprops.url, reqprops.init);
	}

	const prerespcontext: typeof handler.hooks.fetch.preresponse.context = {
		request,
		parsed,
	};

	const prerespprops: typeof handler.hooks.fetch.preresponse.props = {
		response: earlyResponse,
	};

	await Tap.dispatch(
		handler.hooks.fetch.preresponse,
		prerespcontext,
		prerespprops
	);

	return prerespprops.response;
}

function isBlobOrDataUrl(url: _URL): boolean {
	return url.protocol === "blob:" || url.protocol === "data:";
}

/**
 * O Chrome roda como script um `blob:` ou `data:` sem tipo, ou de um tipo qualquer. Pelo service
 * worker o mesmo código chega de um endereço http, em que o navegador exige o tipo de JavaScript.
 */
function normalizarScriptDeBlob(parsed: ScramjetFetchParsed, headers: ScramjetHeaders) {
	if (parsed.isModule || !["script", "worker", "sharedworker"].includes(parsed.destination)) return;
	headers.set("content-type", "text/javascript");
	headers.delete("content-length");
}

async function handleBlobOrDataUrlFetch(
	handler: ScramjetFetchHandler,
	request: ScramjetFetchRequest,
	parsed: ScramjetFetchParsed
): Promise<ScramjetFetchResponse> {
	let dataUrl =
		parsed.url.protocol === "data:"
			? parsed.url.href
			: request.rawUrl.pathname.substring(handler.context.prefix.pathname.length);
	let response: BareResponse;

	if (dataUrl.startsWith("blob:")) {
		dataUrl = unrewriteBlob(dataUrl, handler.context, parsed.meta);
		response = BareResponse.fromNativeResponse(
			await handler.fetchBlobUrl(dataUrl)
		);
	} else {
		response = BareResponse.fromNativeResponse(
			await handler.fetchDataUrl(dataUrl)
		);
	}

	let body: BodyType;
	if (response.body) {
		body = await rewriteBody(
			handler,
			request,
			parsed,
			response as BareResponse
		);
	}
	const headers = ScramjetHeaders.fromRawHeaders(response.rawHeaders);

	// blob urls actually *can* set charsets, so we need to normalize them if it goes down the html path
	normalizeContentType(parsed, headers);
	normalizarScriptDeBlob(parsed, headers);

	if (handler.crossOriginIsolated) {
		headers.set("Cross-Origin-Opener-Policy", "same-origin");
		headers.set("Cross-Origin-Embedder-Policy", "require-corp");
	}

	if (parsed.isFakeDataURL) URL.revokeObjectURL(dataUrl);

	return {
		body,
		status: response.status,
		statusText: response.statusText,
		headers: headers,
	};
}

// vssh fork: era a SEGUNDA cópia do mesmo `slice(-2)` (a outra estava em `headers.ts`), e
// tinha o mesmo defeito: entre dois `.com.br` a detecção de redirect cross-site nunca
// disparava. Agora as duas perguntam ao mesmo lugar. O nome exportado fica, porque é o que os
// chamadores usam.
export function registrableDomainForRedirect(hostname: string): string {
	return siteRegistravel(hostname);
}

async function handleCookies(
	handler: ScramjetFetchHandler,
	request: ScramjetFetchRequest,
	parsed: ScramjetFetchParsed,
	rawHeaders: RawHeaders
) {
	const cookies = [];

	for (const [key, value] of rawHeaders) {
		if (key.toLowerCase() !== "set-cookie") continue;

		handler.context.cookieJar.setCookies(value, parsed.url);
		cookies.push({
			url: parsed.url,
			cookie: value,
		});
	}

	if (cookies.length === 0) {
		return;
	}

	await handler.sendSetCookie(cookies, {
		destination: parsed.destination,
	});
}

// vssh fork: o que o navegador mediria do pedido de verdade, para a linha do tempo da página.
//
// A resposta que a página recebe vem do service worker, com o corpo reescrito e já descomprimido,
// e o registro dela em `performance` diz isso: `transferSize` 0, `deliveryType` "cache", o
// `decodedBodySize` do HTML reescrito. O motor manda numa entrada `Server-Timing` própria o tamanho
// do corpo original, o `Content-Length` e a codificação do servidor, e se o `Timing-Allow-Origin`
// dele deixa a página ver os detalhes; o cliente (ver
// `client/dom/performance.ts`) a tira da lista e responde com esses números.

export type MedidaDoCorpo = { tamanho: number | null };

function medirCorpo(response: BareResponse): MedidaDoCorpo {
	const medida: MedidaDoCorpo = { tamanho: null };
	try {
		const ler = response.arrayBuffer.bind(response);
		response.arrayBuffer = async () => {
			const corpo = await ler();
			medida.tamanho = corpo.byteLength;

			return corpo;
		};
		response.text = async () => new TextDecoder().decode(await response.arrayBuffer());
	} catch {}

	return medida;
}

function marcarRede(
	headers: ScramjetHeaders,
	response: BareResponse,
	tamanho: number | null,
	origem: string,
	reiniciou: boolean
) {
	const original = ScramjetHeaders.fromRawHeaders(response.rawHeaders);
	const comprimento = Number(original.get("content-length"));
	const codificacao = (original.get("content-encoding") || "").replace(/[^a-z0-9,-]/gi, "");
	const tao = original.get("timing-allow-origin");
	const permitido =
		!!tao &&
		tao.split(",").some((o) => {
			const t = o.trim();

			return t === "*" || t === origem;
		});
	const partes = [
		`t${permitido ? 1 : 0}`,
		`d${tamanho ?? ""}`,
		`e${Number.isFinite(comprimento) && comprimento > 0 ? comprimento : ""}`,
		`c${codificacao}`,
		`r${reiniciou ? 1 : 0}`,
	];
	const marca = `${MARCA_DE_REDE};desc="${partes.join(" ")}"`;
	const existente = headers.get("server-timing");
	headers.set("server-timing", existente ? `${existente}, ${marca}` : marca);
}

