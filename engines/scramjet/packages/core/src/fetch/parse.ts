import { Object_entries, Object_keys, _URL, Error } from "@/shared/snapshot";
import { consultaDoLocal, ehDoMotor, unrewriteUrl, URLMeta } from "@rewriters/url";
import {
	ScramjetFetchHandler,
	ScramjetFetchParsed,
	ScramjetFetchRequest,
	ScramjetFetchTrackedClient,
} from ".";

export const QP = {
	referrerPolicy: "$rfp",
	referrerSource: "$rfs",
	isModule: "$module",
	topFrame: "$tf",
	parentFrame: "$pf",
	isIframe: "$iframe",
	mode: "$mode",
	credentials: "$cred",
	destination: "$dest",
	initiatorOrigin: "$io",
	fetchSite: "$fs",
	crossSiteRedirect: "$csr",
	origemOpaca: "$onull",
	fakeDataURL: "$fakedataurl",
	isolado: "$coi",
	autor: "$au",
} as const;

export type QueryParamKey = keyof typeof QP;

export type QueryParams = Partial<Record<QueryParamKey, string>>;

const QP_INVERSE: Record<string, QueryParamKey> = (() => {
	const inv: Record<string, QueryParamKey> = {};
	for (const key of Object_keys(QP) as QueryParamKey[]) {
		inv[QP[key]] = key;
	}
	return inv;
})();

export function parseQueryParams(searchParams: URLSearchParams): {
	params: QueryParams;
	extras: Record<string, string>;
} {
	const params: QueryParams = {};
	const extras: Record<string, string> = {};
	for (const [key, value] of [...searchParams.entries()]) {
		const logical = QP_INVERSE[key];
		if (logical) {
			params[logical] = value;
		} else {
			dbg.warn(
				`extraneous query parameter ${key}=${value}. Assuming <form> element`
			);
			extras[key] = value;
		}
	}
	return { params, extras };
}

export function parseRequest(
	request: ScramjetFetchRequest,
	handler: ScramjetFetchHandler
): ScramjetFetchParsed {
	const strippedUrl = new _URL(request.rawUrl.href);
	// O `?` de um endereço `data:` faz parte do conteúdo, e só o fim dele é do motor.
	const deDados = strippedUrl.href.startsWith(handler.context.prefix.href + "data:");
	const consulta = deDados ? consultaDoLocal(strippedUrl.href) : strippedUrl.search;
	const { params, extras } = parseQueryParams(
		deDados ? new URLSearchParams(consulta) : request.rawUrl.searchParams
	);
	if (!deDados) strippedUrl.search = "";

	const hadExtraParams = Object_keys(extras).length > 0;

	if (!_URL.canParse(unrewriteUrl(strippedUrl, handler.context))) {
		throw new Error(`unable to parse rewritten url: ${strippedUrl.href}`);
	}
	const url = new _URL(unrewriteUrl(strippedUrl, handler.context));

	if (url.origin === new _URL(request.rawUrl).origin) {
		// uh oh!
		throw new Error(
			"attempted to fetch from same origin - this means the site has obtained a reference to the real origin, aborting"
		);
	}

	for (const [key, value] of Object_entries(extras)) {
		url.searchParams.set(key, value);
	}

	const clientId = request.clientId;
	let trackedClient: ScramjetFetchTrackedClient | undefined;
	if (clientId) {
		trackedClient = handler.trackedClients.get(clientId);
		if (!trackedClient) {
			trackedClient = new ScramjetFetchTrackedClient(clientId);
			handler.trackedClients.set(clientId, trackedClient);
		}
	}

	const referrerSourceUrl =
		params.referrerSource === undefined
			? undefined
			: params.referrerSource
				? new _URL(params.referrerSource)
				: null;

	const fetchSiteState =
		params.fetchSite === "same-origin" ||
		params.fetchSite === "same-site" ||
		params.fetchSite === "cross-site"
			? params.fetchSite
			: undefined;

	const fetchMode = ["cors", "no-cors", "same-origin", "navigate"].includes(
		params.mode
	)
		? params.mode
		: undefined;
	// vssh fork: o módulo que um worker de módulo importa chega com o destino do worker, e sem o
	// `$dest` que o cliente põe no endereço do script de entrada. Ele é um módulo comum: com o
	// carregador do worker na frente, o cliente subiria de novo e os `export` ficariam num módulo
	// de dentro, fora do alcance de quem importou.
	const dependenciaDeWorker =
		!params.destination &&
		params.isModule === "module" &&
		(request.rawDestination === "worker" || request.rawDestination === "sharedworker");
	const destination =
		(params.destination as RequestDestination | undefined) ||
		(dependenciaDeWorker ? "script" : request.rawDestination);

	// vssh fork: o módulo achado por uma chave de pasta do import map (`three/addons/`) chega sem a
	// consulta do motor, porque o navegador monta o fim do endereço. Todo script que o motor
	// escreve num documento leva alguma, e um script clássico pedido assim chega em `no-cors`.
	const isModule =
		params.isModule === "module" ||
		(request.rawDestination === "script" &&
			request.mode === "cors" &&
			consulta === "");

	const meta: URLMeta = {
		origin: url,
		base: url,
		topFrameName: params.topFrame,
		parentFrameName: params.parentFrame,
		referrerPolicy: params.referrerPolicy,
	};

	const parsed: ScramjetFetchParsed = {
		meta,
		url,
		isModule,
		referrerPolicy: params.referrerPolicy,
		referrerSourceUrl,
		trackedClient,
		hadExtraParams,
		crossSiteRedirect: params.crossSiteRedirect === "1",
		origemOpaca: params.origemOpaca === "1",
		fetchSiteState,
		fetchInitiatorOrigin: params.initiatorOrigin || undefined,
		// TODO: should really just be a boolean
		fetchCredentialsInclude: params.credentials === "include",
		fetchMode,
		destination,
		isIframe: params.isIframe === "1",
		isFakeDataURL: params.fakeDataURL === "1",
	};

	// Numa navegação o cliente do pedido é o documento que o quadro mostra, e não quem navega. Um
	// endereço digitado na barra, ou um quadro que o pai leva a outro lugar, sairia com o `Referer`,
	// o `Sec-Fetch-Site` e os cookies de um pedido da página que estava ali. Quem navega é o
	// referenciador. Sem um do motor, o cliente vale só quando a origem que o endereço leva é a dele.
	if (request.mode === "navigate" && request.rawClientUrl) {
		const doMotor = !!request.rawReferrer && ehDoMotor(new _URL(request.rawReferrer), handler.context);
		let proprio = false;
		try {
			proprio =
				!!params.initiatorOrigin &&
				new _URL(unrewriteUrl(request.rawClientUrl, handler.context)).origin === params.initiatorOrigin;
		} catch {}
		if (doMotor || !proprio) request.rawClientUrl = undefined;
	}

	if (request.rawClientUrl) {
		parsed.clientUrl = new _URL(
			unrewriteUrl(request.rawClientUrl, handler.context)
		);
	}

	return parsed;
}
