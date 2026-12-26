import { criadorDe } from "@client/criador";
import { ajustarNomesDoIsolamento, esquecerIsolamento, isolamentoDoSite } from "@client/shared/isolamento";
import {
	BareCompatibleClient,
	ProxyTransport,
	RawHeaders,
} from "@mercuryworkshop/proxy-transports";
import { SCRAMJETCLIENT } from "@/symbols";
import { getOwnPropertyDescriptorHandler } from "@client/helpers";
import { createLocationProxy } from "@client/location";
import { createWrapFn } from "@client/shared/wrap";
import { LifecycleHooks } from "@client/events";
import {
	rewriteUrl,
	RewriteUrlOptions,
	rewriteBlob,
	unrewriteUrl,
	type URLMeta,
	soOFragmento,
} from "@rewriters/url";
import {
	flagEnabled,
	HtmlRewriterHooks,
	ScramjetContext,
	ScramjetHeaders,
} from "@/shared";
import { iswindow } from "./entry";
import { SingletonBox } from "./singletonbox";
import { cspRecusa, nonceDosScripts } from "./csp";
import { ScramjetConfig } from "@/types";
import { Tap } from "@/Tap";
import {
	type CookieSyncEntry,
	type CookieSyncOptions,
	TrackedHistoryState,
} from "@/fetch";
import { AnyFunction } from "@/types";
import {
	_URL,
	Error,
	String,
	Reflect_get,
	Array_isArray,
	Reflect_has,
	Reflect_apply,
	Reflect_construct,
	Object_getOwnPropertyDescriptor,
	Object_defineProperty,
	Object_defineProperties,
	_Map,
	_WeakMap, _ProxyNativo } from "@/shared/snapshot";
import { createIndirectEval } from "./shared/eval";
import { recusarCiclo } from "./shared/proto";

const protoDe = Object.getPrototypeOf;
const ehProtoDe = Object.prototype.isPrototypeOf;

// https://github.com/Microsoft/TypeScript/issues/27024#issuecomment-421529650
type IfEquals<T, U, Y = unknown, N = never> =
	(<G>() => G extends T ? 1 : 2) extends <G>() => G extends U ? 1 : 2 ? Y : N;
// thank you psm (https://github.com/psmpm) <3
type Traverse<
	O extends Record<any, any>,
	P extends string,
> = P extends `${infer K}.${infer R}` ? Traverse<O[K], R> : O[P];
type GlobalTraverse<P extends string> = Traverse<
	GlobalThis & Record<string, any>,
	P
>;
type ProxyApplyThis<T extends string> =
	unknown extends ThisParameterType<Extract<GlobalTraverse<T>, AnyFunction>>
		? T extends `${infer ClassName}.prototype.${string}`
			? GlobalTraverse<ClassName> extends { prototype: infer Proto }
				? Proto
				: unknown
			: unknown
		: ThisParameterType<Extract<GlobalTraverse<T>, AnyFunction>>;

export type ScramjetClientInit = {
	context: ScramjetContext;
	transport: ProxyTransport;
	sendSetCookie: (
		cookies: CookieSyncEntry[],
		options?: CookieSyncOptions
	) => Promise<void>;
	/** Uma porta nova para o transporte do controller, que vai a um worker que este cliente cria. */
	portaDoTransporte?: () => MessagePort | null;
	/** A rota do backend do motor que faz o pedido síncrono de um documento (ver `sincrono.ts`). */
	enderecoSincrono?: string;
	shouldBlockMessageEvent?: (ev: MessageEvent) => boolean;
	hookSubcontext: (self: Self, frame?: HTMLIFrameElement) => ScramjetClient;
	initHeaders: RawHeaders;
	history: TrackedHistoryState[];
};
type NativeStore = {
	store: Record<string, any>;
	construct: <T extends string>(
		target: T,
		...args: ConstructorParameters<GlobalTraverse<T>>
	) => InstanceType<GlobalTraverse<T>>;
	call: <T extends string>(
		target: T,
		that: ProxyApplyThis<T>,
		...args: Parameters<GlobalTraverse<T>>
	) => ReturnType<GlobalTraverse<T>>;
};
type DescriptorStore = {
	store: Record<string, PropertyDescriptor>;
	get: <T extends string>(target: T, that: any) => GlobalTraverse<T>;
	set: <T extends string>(
		target: T,
		that: any,
		value: GlobalTraverse<T>
	) => void;
};

export type ProxyCtx<
	T extends string = string,
	U extends "construct" | "apply" = "apply",
> = {
	fn: GlobalTraverse<T>;
	this: IfEquals<U, "construct", null, ProxyApplyThis<T>>;
	args: IfEquals<
		U,
		"construct",
		ConstructorParameters<GlobalTraverse<T>>,
		Parameters<GlobalTraverse<T>>
	>;
	newTarget: IfEquals<U, "construct", GlobalTraverse<T>, null>;
	return: (
		r: IfEquals<
			U,
			"construct",
			InstanceType<GlobalTraverse<T>>,
			ReturnType<GlobalTraverse<T>>
		>
	) => void;
	call: () => IfEquals<
		U,
		"construct",
		InstanceType<GlobalTraverse<T>>,
		ReturnType<GlobalTraverse<T>>
	>;
};
export type Proxy<T extends string = string> = {
	construct?(ctx: ProxyCtx<T, "construct">): any;
	apply?(ctx: ProxyCtx<T, "apply">): any;
};

export type TrapCtx<T extends string> = {
	this: any;
	get: () => GlobalTraverse<T>;
	set: (v: GlobalTraverse<T>) => void;
};
export type Trap<T extends string> = {
	writable?: boolean;
	value?: any;
	enumerable?: boolean;
	configurable?: boolean;
	get?: (ctx: TrapCtx<T>) => GlobalTraverse<T>;
	set?: (ctx: TrapCtx<T>, v: GlobalTraverse<T>) => void;
};

export type ScramjetModule = {
	enabled: (client: ScramjetClient) => boolean | undefined;
	disabled: (client: ScramjetClient, self: GlobalThis) => void | undefined;
	order: number | undefined;
	default: (client: ScramjetClient, self: GlobalThis) => void;
};

/**
 * O nome pelo qual o navegador acha o quadro: o do contexto, que a página troca por `window.name`, e
 * que uma janela aberta com `window.open(url, nome)` recebe. O atributo guarda o de quando nasceu.
 */
function nomeDoQuadro(quadro: any): string {
	try {
		const nome = nomeNativo?.call(quadro.contentWindow);
		if (nome) return nome;
	} catch {}

	return quadro.name;
}
const nomeNativo = Object.getOwnPropertyDescriptor(globalThis, "name")?.get;

function findBox(global: Window, seen: Window[]): SingletonBox | null {
	if (seen.includes(global)) return null;
	seen.push(global);

	try {
		if ((SCRAMJETCLIENT in global) as any) {
			return global[SCRAMJETCLIENT].box;
		}
	} catch {}

	try {
		const b = findBox(global.parent, seen);
		if (b) return b;
	} catch {}

	try {
		const b = findBox(global.top, seen);
		if (b) return b;
	} catch {}

	try {
		if (global.opener) {
			const b = findBox(global.opener, seen);
			if (b) return b;
		}
	} catch {}

	for (let i = 0; i < global.length; i++) {
		try {
			const b = findBox(global[i], seen);
			if (b) return b;
		} catch {}
	}

	return null;
}

export class ScramjetClient {
	locationProxy: any;
	indirectEval: any;
	bare: BareCompatibleClient;

	natives: NativeStore;
	/** O `Error.prepareStackTrace` que o site pôs (ver `shared/wrap.ts`). */
	pstDoSite: unknown = undefined;
	/** O formatador que o `cleanErrors` instala no `Error`, que nenhum site pode ler. */
	pstDoMotor: unknown = null;
	descriptors: DescriptorStore;
	wrapfn: (i: any, ...args: any) => any;

	/**
	 * Os ouvintes que este cliente embrulhou, indexados por alvo → tipo de evento → ouvinte
	 * ORIGINAL (função, ou objeto com `handleEvent` — ver `client/shared/event.ts`). É por esse
	 * ouvinte original que o `removeEventListener` casa, porque é o que o site tem em mãos.
	 *
	 * ⚠ `WeakMap` no primeiro nível, e não `Map`: a chave é o próprio `EventTarget`. Com um mapa
	 * forte, todo elemento que algum dia registrou um ouvinte ficava vivo enquanto o cliente
	 * vivesse — uma página que cria e descarta nós em laço nunca devolvia nenhum deles.
	 *
	 * ⚠ E indexado, não uma lista. A busca acontece a CADA `addEventListener`, para reaproveitar
	 * o embrulho e não quebrar a idempotência do registro; varrendo um array isso é quadrático no
	 * número de ouvintes do mesmo alvo, e `window` e `document` de site grande acumulam centenas.
	 *
	 * `contagem` existe porque um mesmo ouvinte pode estar registrado na fase de captura E na de
	 * borbulha: são dois registros para a plataforma e pedem duas remoções.
	 */
	eventcallbacks: WeakMap<
		any,
		Map<
			string,
			Map<
				AnyFunction | object,
				{ proxiedCallback: EventListener; contagem: number }
			>
		>
	> = new _WeakMap([]);

	meta: URLMeta;

	box: SingletonBox;

	context: ScramjetContext;

	initHeaders: ScramjetHeaders;

	history: TrackedHistoryState[];

	private flagCache = new _Map<keyof ScramjetConfig["flags"], boolean>();

	hooks = {
		rewriter: {
			html: Tap.create<HtmlRewriterHooks>(),
		},
		lifecycle: Tap.create<LifecycleHooks>(),
	};

	constructor(
		public global: GlobalThis,
		public init: ScramjetClientInit
	) {
		if (SCRAMJETCLIENT in global) {
			dbg.error(
				"attempted to initialize a scramjet client, but one is already loaded - this is very bad"
			);
			throw new Error();
		}

		if (iswindow) {
			const b = findBox(global as unknown as Window, []);
			if (b) {
				this.box = b;
			}
		}

		if (!this.box) {
			this.box = new SingletonBox(this);
		}

		this.box.registerClient(this, global as Self);

		this.context = init.context;
		if (init.initHeaders)
			this.initHeaders = ScramjetHeaders.fromRawHeaders(init.initHeaders);
		this.history = init.history;
		this.context.hooks = {
			rewriter: this.hooks.rewriter,
		};

		this.bare = new BareCompatibleClient(init.transport);


		if (iswindow) {
			global.document[SCRAMJETCLIENT] = this;
		}

		this.indirectEval = createIndirectEval(this);
		this.wrapfn = createWrapFn(this, global);
		// vssh fork: os nativos e os descritores ficam num objeto comum, e o `Proxy` em volta só
		// preenche o que falta. O `call` e o `get` leem o objeto direto: todo hook do motor passa por
		// eles, e o `Proxy` custava uma armadilha por chamada. A chamada vai por `Reflect.apply`; o
		// `.call` lido da função viria do `Function.prototype`, que o site pode trocar.
		const nativosGuardados: Record<string, any> = {};
		const descritoresGuardados: Record<string, any> = {};
		this.natives = {
			store: new _ProxyNativo(
				nativosGuardados,
				{
					get: (target, prop: string) => {
						if (prop in target) {
							return target[prop];
						}

						const split = prop.split(".");
						const realProp = split.pop();
						const realTarget = split.reduce((a, b) => a?.[b], this.global);

						if (!realTarget) return;

						const original = Reflect_get(realTarget, realProp);
						target[prop] = original;

						return target[prop];
					},
				}
			),
			construct(target, ...args) {
				const original = this.store[target];
				if (!original) return null;

				return new original(...args);
			},
			call(target, that, ...args) {
				const original = nativosGuardados[target] ?? this.store[target];
				if (!original) return null;

				return Reflect_apply(original, that, args);
			},
		};
		this.descriptors = {
			store: new _ProxyNativo(
				descritoresGuardados,
				{
					get: (target, prop: string) => {
						if (prop in target) {
							return target[prop];
						}

						const split = prop.split(".");
						const realProp = split.pop();
						const realTarget = split.reduce((a, b) => a?.[b], this.global);

						if (!realTarget) return;

						const original = client.natives.call(
							"Object.getOwnPropertyDescriptor",
							null,
							realTarget,
							realProp
						);
						target[prop] = original;

						return target[prop];
					},
				}
			),
			get(target, that) {
				const original = descritoresGuardados[target] ?? this.store[target];
				if (!original) return null;

				return Reflect_apply(original.get!, that, []);
			},
			set(target, that, value) {
				const original = descritoresGuardados[target] ?? this.store[target];
				if (!original) return null;

				Reflect_apply(original.set!, that, [value]);
			},
		};
		// eslint-disable-next-line @typescript-eslint/no-this-alias
		const client = this;
		// vssh fork: o `meta` é lido a cada endereço que o motor reescreve (um `setAttribute("href")`
		// passa por ele). O endereço do site, a base e a política de referrer ficam guardados enquanto
		// o que os determina não muda: o endereço nativo, o `href` do primeiro `<base>`, e o número de
		// `<meta>` do documento. Os `URL` daqui são do motor, e ninguém os altera.
		let bases: HTMLCollectionOf<Element> | null = null;
		let metas: HTMLCollectionOf<Element> | null = null;
		let metasContadas = -1;
		let metaDaPolitica: Element | null = null;
		let baseGuardada: [string, string, _URL] | null = null;
		// Lidos aqui, antes de as armadilhas do documento entrarem no lugar dos dois. Sem `<base>`, o
		// `baseURI` nativo é o próprio endereço do documento, e o navegador responde isso sem percorrer
		// a árvore. A coleção de `<base>` é refeita a cada mudança no documento.
		if (iswindow) {
			void this.descriptors.store["Node.prototype.baseURI"];
			void this.descriptors.store["Document.prototype.URL"];
		}
		this.meta = {
			get origin() {
				return client.urlInterna;
			},
			recusaImagem: (url: string) => cspRecusa(client, "img-src", url),
			get nonce() {
				return iswindow ? nonceDosScripts(client) : undefined;
			},
			get base() {
				const doSite = client.urlInterna;
				// Um `about:blank` e um `srcdoc` sem `<base>` resolvem pela base de quem os criou.
				const semBase = () => (doSite.protocol === "about:" && iswindow && criadorDe(client)?.meta.base) || doSite;
				if (
					iswindow &&
					client.descriptors.get("Node.prototype.baseURI", client.global.document) !==
						client.descriptors.get("Document.prototype.URL", client.global.document)
				) {
					bases ??= client.natives.call(
						"Document.prototype.getElementsByTagName",
						client.global.document,
						"base"
					);
					const base = bases.length ? bases[0] : null;
					if (base) {
						let url = client.natives.call("Element.prototype.getAttribute", base, "href") as string | null;
						if (!url) return semBase();
						const frag = url.indexOf("#");
						url = url.substring(0, frag === -1 ? undefined : frag);
						if (!url) return semBase();
						if (baseGuardada && baseGuardada[0] === url && baseGuardada[1] === doSite.origin)
							return baseGuardada[2];
						const resolvida = new _URL(url, doSite.protocol === "about:" ? semBase() : doSite.origin);
						baseGuardada = [url, doSite.origin, resolvida];

						return resolvida;
					}
				}

				return semBase();
			},
			// TODO: very bad assumptions made here, window.parent never throws
			get topFrameName() {
				if (!iswindow)
					throw new Error("topFrameName was called from a worker?");

				let currentWin = client.global;

				try {
					if (currentWin.parent.window == currentWin.window) {
						// we're top level & we don't have a frame name
						return null;
					}
				} catch {
					// accessing parent was blocked by CORS, we're in a frame but the parent is cross origin
				}

				try {
					// find the topmost frame that's controlled by scramjet, stopping before the real top frame
					while (currentWin.parent.window !== currentWin.window) {
						if (!currentWin.parent.window[SCRAMJETCLIENT]) break;
						currentWin = currentWin.parent.window;
					}
				} catch {
					// doesn't matter if it throws here just means we found the topmost one
				}

				const curclient = currentWin[SCRAMJETCLIENT];
				const frame = curclient.descriptors.get(
					"window.frameElement",
					currentWin
				);
				if (!frame) {
					// we're inside an iframe, but the top frame is scramjet-controlled and top level, so we can't get a top frame name
					// or we're cross-origin and frameElement doesn't exist. that's a TODO because this won't work
					return null;
				}
				if (!nomeDoQuadro(frame)) {
					// the top frame is scramjet-controlled, but it has no name. this is user error
					dbg.error(
						"YOU NEED TO USE `new ScramjetFrame()`! DIRECT IFRAMES WILL NOT WORK"
					);

					return null;
				}

				return nomeDoQuadro(frame);
			},
			get parentFrameName() {
				if (!iswindow)
					throw new Error("parentFrameName was called from a worker?");

				try {
					try {
						if (client.global.parent.window == client.global.window) {
							// we're top level & we don't have a frame name
							return null;
						}
					} catch {
						// accessing parent was blocked by CORS, we're in a frame but the parent is cross origin
						return null;
					}

					const parentWin = client.global.parent.window;
					if (parentWin[SCRAMJETCLIENT]) {
						// we're inside an iframe, and the parent is scramjet-controlled
						const parentClient = parentWin[SCRAMJETCLIENT];
						const frame = parentClient.descriptors.get(
							"window.frameElement",
							parentWin
						);

						if (!frame) {
							// parent is scramjet controlled and top-level. there is no parent frame name
							return null;
						}

						if (!nomeDoQuadro(frame)) {
							// the parent frame is scramjet-controlled, but it has no name. this is user error
							dbg.error(
								"YOU NEED TO USE `new ScramjetFrame()`! DIRECT IFRAMES WILL NOT WORK"
							);

							return null;
						}

						return nomeDoQuadro(frame);
					} else {
						// we're inside an iframe, and the parent is not scramjet-controlled
						// return our own frame name
						const frame = client.descriptors.get(
							"window.frameElement",
							client.global
						);
						if (!nomeDoQuadro(frame)) {
							// the parent frame is not scramjet-controlled, so we can't get a parent frame name
							dbg.error(
								"YOU NEED TO USE `new ScramjetFrame()`! DIRECT IFRAMES WILL NOT WORK"
							);

							return null;
						}

						return nomeDoQuadro(frame);
					}
				} catch {
					return null;
				}
			},
			get referrerPolicy(): string | undefined {
				if (client.initHeaders && client.initHeaders.has("referrer-policy")) {
					return client.initHeaders.get("referrer-policy");
				}
				if (!iswindow) return "";

				// TODO: need to nullify the actual meta tag so it still sends unsafe-url
				metas ??= client.natives.call(
					"Document.prototype.getElementsByTagName",
					client.global.document,
					"meta"
				);
				if (metas.length !== metasContadas) {
					metasContadas = metas.length;
					metaDaPolitica = null;
					// A última do documento vale, como no navegador.
					for (let i = metas.length - 1; i >= 0 && !metaDaPolitica; i--) {
						const m = metas[i];
						const nome = String(client.natives.call("Element.prototype.getAttribute", m, "name") ?? "").toLowerCase();
						const equiv = String(client.natives.call("Element.prototype.getAttribute", m, "http-equiv") ?? "").toLowerCase();
						if (nome === "referrer" || nome === "referrer-policy" || equiv === "referrer-policy") metaDaPolitica = m;
					}
				}
				if (metaDaPolitica) {
					return client.natives.call("Element.prototype.getAttribute", metaDaPolitica, "content");
				}

				return "";
			},
		};
		this.locationProxy = createLocationProxy(this, global);

		global[SCRAMJETCLIENT] = this;
	}

	/** Apply document injection init when a client was already installed (e.g. early contentWindow). */
	syncDocumentInit(init: {
		initHeaders: RawHeaders;
		history: TrackedHistoryState[];
		cookies?: string;
	}) {
		this.initHeaders = ScramjetHeaders.fromRawHeaders(init.initHeaders);
		this.history = init.history;
		if (init.cookies !== undefined) {
			this.context.cookieJar.load(init.cookies);
		}
		esquecerIsolamento(this);
		ajustarNomesDoIsolamento(this);
	}

	/** Se o site isolou este documento de outras origens (`client/shared/isolamento.ts`). */
	get isolado(): boolean {
		return isolamentoDoSite(this);
	}

	hook() {
		const context = import.meta.webpackContext(".", {
			recursive: true,
		});

		const modules: ScramjetModule[] = [];

		for (const key of context.keys()) {
			const module = context(key) as ScramjetModule;
			if (!key.endsWith(".ts")) continue;
			if (
				(key.startsWith("./dom/") && "window" in this.global) ||
				(key.startsWith("./worker/") && "WorkerGlobalScope" in this.global) ||
				key.startsWith("./shared/")
			) {
				modules.push(module);
			}
		}

		modules.sort((a, b) => {
			const aorder = a.order || 0;
			const border = b.order || 0;

			return aorder - border;
		});

		// vssh fork: um módulo que falha não leva os outros junto. Num quadro em sandbox sem
		// `allow-scripts` o motor instala o cliente de fora, e o que precisa compilar código no
		// realm do quadro (o `eval` dele) é recusado pelo navegador. Os módulos seguintes, como os
		// acessores de `wrap.ts` que o código reescrito do pai usa para ler `eval`, `location`,
		// `top` e `parent` desse quadro, continuam valendo para ele.
		for (const module of modules) {
			// Um arquivo só de funções, como `shared/excecao.ts`, não tem o que instalar.
			if (typeof module.default !== "function") continue;
			try {
				if (!module.enabled || module.enabled(this))
					module.default(this, this.global);
				else if (module.disabled) module.disabled(this, this.global);
			} catch (e) {
				dbg.error("módulo do cliente falhou", e);
			}
		}
	}

	// vssh fork: o endereço do site é lido a cada reescrita, e desfazer a reescrita do `location`
	// custa um decode do codec. O texto desfeito fica guardado enquanto o `location` nativo não muda;
	// cada leitura recebe um `URL` novo, que quem chama pode alterar.
	private urlLida: [string, string] | null = null;

	// O `URL` do site para o próprio motor, o mesmo objeto enquanto o endereço nativo não muda. Quem
	// o recebe não o altera; o site recebe uma cópia pelo `url`.
	private urlInternaGuardada: [string, _URL] | null = null;
	get urlInterna(): _URL {
		const nativo = this.global.location.href;
		if (this.urlInternaGuardada === null || this.urlInternaGuardada[0] !== nativo)
			this.urlInternaGuardada = [nativo, new _URL(this.unrewriteUrl(nativo))];

		return this.urlInternaGuardada[1];
	}

	get url(): _URL {
		const nativo = this.global.location.href;
		if (this.urlLida === null || this.urlLida[0] !== nativo)
			this.urlLida = [nativo, this.unrewriteUrl(nativo)];

		return new _URL(this.urlLida[1]);
	}

	set url(url: _URL | string) {
		url = String(url);

		Tap.dispatch(
			this.hooks.lifecycle.navigate,
			{
				type: "location",
			},
			{
				url,
			}
		);

		this.global.location.href = this.enderecoDaNavegacao(url);
	}

	/** O endereço que uma navegação deste documento leva ao navegador (ver `soOFragmento`). */
	enderecoDaNavegacao(url: string | URL): string {
		const destino = this.rewriteUrl(url, { navigateType: "location" });

		return soOFragmento(destino, this.global.location.href, this.context) ?? destino;
	}

	// below are the utilities for proxying and trapping dom APIs
	// you don't have to understand this it just makes the rest easier
	// i'll document it eventually
	Proxy<T extends string>(name: T, handler: Proxy<T>): void;
	Proxy<const T extends readonly string[]>(
		name: T,
		handler: Proxy<T[number]>
	): void;
	Proxy(name: string | string[], handler: Proxy<any>): void {
		if (Array_isArray(name)) {
			for (const n of name) {
				this.Proxy(n, handler);
			}

			return;
		}

		const split = name.split(".");
		const prop = split.pop();
		const target = split.reduce((a, b) => a?.[b], this.global);
		if (!target) return;
		if (!prop) return;

		if (!(name in this.natives.store)) {
			const original = Reflect_get(target, prop);
			this.natives.store[name] = original;
		}

		this.RawProxy(target, prop, handler, name);
	}
	RawProxy(target: any, prop: string, handler: Proxy<any>, debugname?: string) {
		if (!target) return;
		if (!prop) return;
		if (!Reflect_has(target, prop)) return;
		let alcance: any;
		[target, alcance] = this.donoDe(target, prop);
		const fora = (t: any) =>
			alcance !== null &&
			t !== alcance &&
			!(t == null && alcance === this.global) &&
			!Reflect_apply(ehProtoDe, alcance, [t]);

		const value = Reflect_get(target, prop);
		const originalDescriptor = Object_getOwnPropertyDescriptor(target, prop);
		// vssh fork: a propriedade é redefinida no lugar, sem `delete` antes. Apagar e definir de
		// novo a manda para o fim da lista de chaves, onde o `Object.getOwnPropertyNames(window)`
		// mostraria em sequência os globais que o motor intercepta.

		const h: ProxyHandler<any> = {};

		let applyFn: typeof Reflect_apply;
		let constructFn: typeof Reflect_construct;
		if (this.flagEnabled("debugTrampolines")) {
			let fnName: string;
			if (debugname) {
				fnName = debugname;
			} else if (typeof value === "function" && value.name) {
				fnName = `Function ${value.name} -> ${prop}`;
			} else if (typeof value === "object" && value.constructor) {
				fnName = `Object ${value.constructor.name} -> ${prop}`;
			} else {
				fnName = `${typeof value} -> ${prop}`;
			}
			let windowName = this.descriptors.get("window.name", this.global);
			if (!windowName) windowName = "<unnamed window>";
			let location = this.url.href;

			// sanitize newlines just in case somehow
			location = location.replace(/\n/g, "\\n").replace(/\r/g, "\\r");
			windowName = windowName.replace(/\n/g, "\\n").replace(/\r/g, "\\r");
			fnName = fnName.replace(/\n/g, "\\n").replace(/\r/g, "\\r");
			const sourceURL = debugname ? `${debugname}.sj` : "rawproxy.sj";

			const { construct, apply } = this.natives.call(
				"Function",
				null,
				`"use strict";

// SCRAMJET FUNCTION INTERCEPT
// target: ${fnName}
// frame: ${windowName}
// location: ${location}

function apply(fn, that, args) {
	return Reflect.apply(fn, that, args);
}

function construct(fn, args, newTarget) {
	return Reflect.construct(fn, args, newTarget);
}

return { apply, construct };

//# sourceURL=${sourceURL}`
			)();

			applyFn = apply;
			constructFn = construct;
		} else {
			applyFn = Reflect_apply;
			constructFn = Reflect_construct;
		}

		if (handler.construct) {
			h.construct = function (
				constructor: any,
				args: any[],
				newTarget: AnyFunction
			) {
				let returnValue: any = undefined;
				let earlyreturn = false;

				const ctx: ProxyCtx<any, "construct"> = {
					fn: constructor,
					this: null,
					args,
					newTarget: newTarget,
					return: (r: any) => {
						earlyreturn = true;
						returnValue = r;
					},
					call: () => {
						earlyreturn = true;
						returnValue = constructFn(ctx.fn, ctx.args, ctx.newTarget);

						return returnValue;
					},
				};

				handler.construct(ctx);

				if (earlyreturn) {
					return returnValue;
				}

				return constructFn(ctx.fn, ctx.args, ctx.newTarget);
			};
		}

		if (handler.apply) {
			h.apply = (fn: any, that: any, args: any[]) => {
				if (fora(that)) return Reflect_apply(fn, that, args);
				let returnValue: any = undefined;
				let earlyreturn = false;

				const ctx: ProxyCtx<any, "apply"> = {
					fn,
					this: that,
					args,
					newTarget: null,
					return: (r: any) => {
						earlyreturn = true;
						returnValue = r;
					},
					call: () => {
						earlyreturn = true;
						returnValue = applyFn(ctx.fn, ctx.this, ctx.args);

						return returnValue;
					},
				};
				if (
					!this.flagEnabled("debugTrampolines") &&
					this.flagEnabled("allowFailedIntercepts")
				) {
					// fast path, no error detection
					handler.apply(ctx);

					if (earlyreturn) {
						return returnValue;
					}
					return applyFn(ctx.fn, ctx.this, ctx.args);
				}

				try {
					handler.apply(ctx);
				} catch (err) {
					// vssh fork: o V8 monta a pilha na primeira leitura do `stack`, e o formatador só
					// entra quando há erro. Trocá-lo a cada chamada custava mais que o hook.
					const pst = Error.prepareStackTrace;
					// eslint-disable-next-line @typescript-eslint/no-this-alias
					const client = this;
					Error.prepareStackTrace = function (err, s) {
						if (
							s[0].getFileName() &&
							!s[0].getFileName().startsWith(client.context.prefix.href)
						) {
							return { stack: err.stack };
						}
					};
					if (this.box.instanceof(err, "Error")) {
						if (this.box.instanceof(err.stack, "Object")) {
							//i'm not going to explain this
							err.stack = err.stack.stack;
							// eslint-disable-next-line scramjet-core/no-globals
							console.error("ERROR FROM SCRAMJET INTERNALS", err);
							if (!this.flagEnabled("allowFailedIntercepts")) {
								Error.prepareStackTrace = pst;
								throw err;
							}
						} else {
							Error.prepareStackTrace = pst;
							throw err;
						}
					} else {
						Error.prepareStackTrace = pst;
						throw err;
					}
					Error.prepareStackTrace = pst;
				}

				if (earlyreturn) {
					return returnValue;
				}

				return applyFn(ctx.fn, ctx.this, ctx.args);
			};
		}

		const proxy = new _ProxyNativo(value, h);
		this.box.unproxy.set(proxy, value);
		h.getOwnPropertyDescriptor = getOwnPropertyDescriptorHandler;
		h.setPrototypeOf = recusarCiclo(this, () => proxy);
		// Preserve original property descriptor (enumerable, configurable, etc.)
		Object_defineProperty(target, prop, {
			value: proxy,
			writable: originalDescriptor?.writable ?? true,
			enumerable: originalDescriptor?.enumerable ?? false,
			configurable: originalDescriptor?.configurable ?? true,
		});
	}
	Trap<T extends string>(name: T, handler: Trap<T>): void;
	Trap<const T extends readonly string[]>(
		name: T,
		handler: Trap<T[number]>
	): void;
	Trap(name: string | string[], descriptor: Trap<any>): void {
		if (Array_isArray(name)) {
			for (const n of name) {
				this.Trap(n, descriptor);
			}

			return;
		}

		const split = name.split(".");
		const prop = split.pop();
		const target = split.reduce((a, b) => a?.[b], this.global);
		if (!target) return;
		if (!prop) return;

		const original = this.natives.call(
			"Object.getOwnPropertyDescriptor",
			null,
			target,
			prop
		);
		this.descriptors.store[name] = original;

		this.RawTrap(target, prop, descriptor);
	}
	/**
	 * vssh fork: num worker, `setTimeout`, `fetch` e o resto do `WorkerGlobalScope` moram no
	 * protótipo do global, e a troca do motor fica lá.
	 *
	 * Onde a troca de `prop` mora, e a quem ela vale. No Chrome `Text.prototype` não
	 * tem `appendData` próprio, nem `Attr.prototype` tem `nodeValue`: os dois moram mais acima
	 * (`CharacterData`, `Node`). A troca fica no dono, como o nativo, e só vale para quem descende
	 * do alvo pedido; o resto recebe o nativo. A troca de um membro do global vale também para a
	 * chamada sem `this`, que é como o site chama `setTimeout(...)`.
	 */
	donoDe(target: any, prop: string): [any, any] {
		if (Object_getOwnPropertyDescriptor(target, prop)) return [target, null];
		let o = protoDe(target);
		while (o && !Object_getOwnPropertyDescriptor(o, prop)) o = protoDe(o);
		if (!o) return [target, null];

		return [o, target];
	}
	RawTrap(target: any, prop: string, descriptor: Trap<any>) {
		if (!target) return;
		if (!prop) return;
		if (!Reflect_has(target, prop)) return;
		let alcance: any;
		[target, alcance] = this.donoDe(target, prop);
		const fora = (t: any) =>
			alcance !== null &&
			t !== alcance &&
			!(t == null && alcance === this.global) &&
			!Reflect_apply(ehProtoDe, alcance, [t]);

		const oldDescriptor = this.natives.call(
			"Object.getOwnPropertyDescriptor",
			null,
			target,
			prop
		);

		const ctx: TrapCtx<any> = {
			this: null,
			get: function () {
				return oldDescriptor && oldDescriptor.get.call(this.this);
			},
			set: function (v: any) {
				// eslint-disable-next-line @typescript-eslint/no-unused-expressions
				oldDescriptor && oldDescriptor.set.call(this.this, v);
			},
		};

		// Redefinida no lugar, pela mesma razão do `RawProxy`.
		const desc: PropertyDescriptor = {};

		// vssh fork: o acessor que entra no lugar do nativo se apresenta como ele. Uma página lê o
		// `get` de `Document.prototype.cookie` e confere o `toString`, o `name`, o `length` e se a
		// função tem `prototype`, e o nativo responde `function get cookie() { [native code] }`,
		// `"get cookie"`, 0 e não. Por isso as funções nascem como métodos, que não têm
		// `prototype`, e entram no `unproxy`, que o `Function.prototype.toString` do motor já
		// consulta para mostrar o nativo no lugar do invólucro.
		const imitar = (novo: AnyFunction, nativo: AnyFunction | undefined) => {
			if (typeof nativo !== "function") return;
			this.box.unproxy.set(novo, nativo);
			Object_defineProperty(novo, "name", { value: nativo.name, configurable: true });
			Object_defineProperty(novo, "length", { value: nativo.length, configurable: true });
		};

		if (descriptor.get) {
			desc.get = {
				get() {
					if (fora(this)) return oldDescriptor?.get?.call(this);
					ctx.this = this;

					return descriptor.get(ctx);
				},
			}.get;
			imitar(desc.get, oldDescriptor?.get);
		} else if (oldDescriptor?.get) {
			desc.get = oldDescriptor.get;
		}

		// Um acessor nativo só de leitura (`Document.prototype.URL`, `referrer`, `baseURI`) continua
		// sem `set`: com um, a atribuição deixaria de ser ignorada, e o descritor mostraria uma
		// função que o navegador não tem.
		const soLeitura = !!oldDescriptor?.get && !oldDescriptor?.set;
		if (descriptor.set && !soLeitura) {
			desc.set = {
				set(v: any) {
					if (fora(this)) {
						oldDescriptor?.set?.call(this, v);

						return;
					}
					ctx.this = this;

					descriptor.set(ctx, v);
				},
			}.set;
			imitar(desc.set, oldDescriptor?.set);
		} else if (oldDescriptor?.set) {
			desc.set = oldDescriptor.set;
		}

		if (descriptor.enumerable) desc.enumerable = descriptor.enumerable;
		else if (oldDescriptor?.enumerable)
			desc.enumerable = oldDescriptor.enumerable;
		if (descriptor.configurable) desc.configurable = descriptor.configurable;
		else if (oldDescriptor?.configurable)
			desc.configurable = oldDescriptor.configurable;

		Object_defineProperty(target, prop, desc);
	}

	rewriteUrl(url: string | URL, options?: RewriteUrlOptions): string {
		return rewriteUrl(url, this.context, this.meta, options);
	}

	// vssh fork: os últimos endereços desfeitos. O `href` de um link e o `src` de uma imagem são lidos
	// em laço, e a resposta depende só do endereço. Um endereço longo (`data:`) não fica guardado.
	private enderecosDesfeitos = new _Map<string, string>([]);

	unrewriteUrl(url: string | URL): string {
		const texto = String(url);
		// Um blob da página mora na origem do motor, e o endereço que o site conhece leva a dele.
		if (texto.startsWith("blob:" + this.context.prefix.origin + "/"))
			return rewriteBlob(texto, this.context, this.meta);
		if (texto.length > 2048) return unrewriteUrl(texto, this.context);
		let desfeito = this.enderecosDesfeitos.get(texto);
		if (desfeito === undefined) {
			desfeito = unrewriteUrl(texto, this.context);
			if (this.enderecosDesfeitos.size >= 512) this.enderecosDesfeitos.clear();
			this.enderecosDesfeitos.set(texto, desfeito);
		}

		return desfeito;
	}

	flagEnabled(flag: keyof ScramjetConfig["flags"]): boolean {
		const cached = this.flagCache.get(flag);
		if (cached !== undefined) return cached;

		const result = flagEnabled(flag, this.context, this.url);
		this.flagCache.set(flag, result);
		return result;
	}

	get config(): ScramjetConfig {
		return this.context.config;
	}
}
