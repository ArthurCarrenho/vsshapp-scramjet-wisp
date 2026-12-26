import type {
	RawHeaders,
	ProxyTransport,
	TransferrableResponse,
} from "@mercuryworkshop/proxy-transports";

import { RpcHelper } from "@mercuryworkshop/rpc";
import type { Config } from ".";
import { CONTROLLERFRAME, NOMEGERADO } from "./symbols";
import type {
	SerializedCookieSyncEntry,
	ControllerToTransport,
	TransportToController,
	WebSocketMessage,
} from "./types";
import {
	CookieJar,
	SCRAMJETCLIENT,
	ScramjetClient,
	setWasm,
	Tap,
	type CookieSyncOptions,
	type ScramjetConfig,
	type ScramjetContext,
	type TrackedHistoryState,
} from "@mercuryworkshop/scramjet";

// Guardados na carga: o Worker do WebContainer (StackBlitz) apaga estes nomes do global e continua
// recebendo mensagens, e um ouvinte daqui que os lesse na hora derrubaria o Worker.
const Porta = MessagePort;
const Canal = MessageChannel;
const MessagePort_postMessage = MessagePort.prototype.postMessage;
const postMessage = (
	port: MessagePort,
	data: any,
	transfer?: Transferable[]
) => {
	MessagePort_postMessage.call(port, data, transfer as any);
};

class RemoteTransport implements ProxyTransport {
	private readyResolve!: () => void;
	private readyPromise: Promise<void> = new Promise((resolve) => {
		this.readyResolve = resolve;
	});

	public ready = false;
	async init() {
		await this.readyPromise;
		this.ready = true;
	}

	private rpc: RpcHelper<ControllerToTransport, TransportToController>;
	public port: MessagePort | null = null;
	private fila: [any, Transferable[] | undefined][] = [];

	/** A porta de um worker chega na primeira mensagem dele; o que sai antes disso fica na fila. */
	constructor(port?: MessagePort) {
		this.rpc = new RpcHelper<ControllerToTransport, TransportToController>(
			{
				ready: async () => {
					this.readyResolve();
				},
			},
			"transport",
			(data, transfer) => {
				if (this.port) postMessage(this.port, data, transfer);
				else this.fila.push([data, transfer]);
			}
		);
		if (port) this.conectar(port);
	}

	conectar(port: MessagePort) {
		this.port = port;
		for (const [data, transfer] of this.fila) postMessage(port, data, transfer);
		this.fila = [];
		port.onmessageerror = (ev) => {
			console.error("onmessageerror (this should never happen!)", ev);
		};
		port.onmessage = (ev) => {
			this.rpc.recieve(ev.data);
		};
		port.start();
	}

	/** Uma porta a mais para o mesmo transporte, que vai a um worker criado por este contexto. */
	novaPorta(): MessagePort {
		const canal = new Canal();
		void this.rpc.call("abrirPorta", canal.port2, [canal.port2]);

		return canal.port1;
	}

	connect(
		url: URL,
		protocols: string[],
		requestHeaders: RawHeaders,
		onopen: (protocol: string, extensions: string) => void,
		onmessage: (data: Blob | ArrayBuffer | string) => void,
		onclose: (code: number, reason: string) => void,
		onerror: (error: string) => void
	): [
		(data: Blob | ArrayBuffer | string) => void,
		(code: number, reason: string) => void,
	] {
		const channel = new Canal();
		const port = channel.port1;
		this.rpc
			.call(
				"connect",
				{
					url: url.href,
					protocols,
					requestHeaders,
					port: channel.port2,
				},
				[channel.port2]
			)
			.then((response) => {
				if (response.result === "success") {
					onopen(response.protocol, response.extensions);
				} else {
					onerror(response.error);
				}
			});
		port.onmessage = (ev) => {
			const message = ev.data as WebSocketMessage;
			if (message.type === "data") {
				onmessage(message.data);
			} else if (message.type === "close") {
				onclose(message.code, message.reason);
			}
		};
		port.onmessageerror = (ev) => {
			console.error("onmessageerror (this should never happen!)", ev);
			onerror("Message error in transport port");
		};

		return [
			(data) => {
				postMessage(
					port,
					{
						type: "data",
						data: data,
					},
					data instanceof ArrayBuffer ? [data] : []
				);
			},
			(code, reason) => {
				postMessage(port, {
					type: "close",
					code,
					reason,
				});
			},
		];
	}

	async request(
		remote: URL,
		method: string,
		body: BodyInit | null,
		headers: RawHeaders,
		_signal: AbortSignal | undefined
	): Promise<TransferrableResponse> {
		return await this.rpc.call("request", {
			remote: remote.href,
			method,
			body,
			headers,
		});
	}

	async sendSetCookie(
		cookies: Array<{ url: URL; cookie: string }>,
		options: CookieSyncOptions = {}
	): Promise<void> {
		await this.rpc.call("sendSetCookie", {
			cookies: cookies.map(({ url, cookie }) => ({
				url: url.href,
				cookie,
			})),
			options,
		});
	}
}

// Um worker não tem `navigator.serviceWorker`.
const servico = navigator.serviceWorker;
const sw = servico?.controller;

type Init = {
	config: Config;
	sjconfig: ScramjetConfig;
	prefix: URL;
	cookies: string;
	yieldGetInjectScripts: (
		config: Config,
		sjconfig: ScramjetConfig,
		prefix: URL,
		cookieJar: CookieJar,
		codecEncode: (input: string) => string,
		codecDecode: (input: string) => string
	) => any;
	codecEncode: (input: string) => string;
	codecDecode: (input: string) => string;
	initHeaders: RawHeaders;
	history: TrackedHistoryState[];
};

export function load(init: Init) {
	if (SCRAMJETCLIENT in globalThis) {
		((globalThis as any)[SCRAMJETCLIENT] as ScramjetClient).syncDocumentInit({
			initHeaders: init.initHeaders,
			history: init.history,
			cookies: init.cookies,
		});
		return;
	}
	if (!("WASM" in self)) {
		throw new Error("WASM not found in global scope!");
	}
	setWasm(wasmDoGlobal());

	new ExecutionContextWrapper(globalThis, init);
}

/** O cliente de um worker. O dono dele manda a porta do transporte logo depois de criá-lo. */
export function loadWorker(init: {
	sjconfig: ScramjetConfig;
	prefix: URL;
	codecEncode: (input: string) => string;
	codecDecode: (input: string) => string;
}) {
	setWasm(wasmDoGlobal());
	const transport = new RemoteTransport();
	esperarTransporte(transport);

	new ScramjetClient(globalThis, {
		context: {
			config: init.sjconfig,
			prefix: init.prefix,
			interface: {
				codecEncode: init.codecEncode,
				codecDecode: init.codecDecode,
			},
		} as ScramjetContext,
		transport,
		portaDoTransporte: () => transport.novaPorta(),
	} as any).hook();
}

// O ouvinte entra antes de o código do site rodar, e por isso é o primeiro da fila: a mensagem com
// a porta morre aqui. Num SharedWorker cada página que se liga manda a dela, e a primeira basta.
function esperarTransporte(transport: RemoteTransport) {
	const tirar = (ev: MessageEvent) => {
		const porta = ev.data?.$scramjet$transporte;
		if (!(porta instanceof Porta)) return;
		ev.stopImmediatePropagation();
		if (transport.port) porta.close();
		else transport.conectar(porta);
	};
	if ("SharedWorkerGlobalScope" in globalThis)
		addEventListener("connect", (ev) => {
			(ev as MessageEvent).ports[0]?.addEventListener("message", tirar);
		});
	else addEventListener("message", tirar);
}

// vssh fork: o wasm chega em base64 a cada documento reescrito; o decodificador nativo
// (`Uint8Array.fromBase64`) evita um callback por caractere, e o `atob` fica para o navegador
// que não o tem.
function wasmDoGlobal(): Uint8Array {
	const fromBase64 = (Uint8Array as any).fromBase64;
	const wasm: Uint8Array =
		typeof fromBase64 === "function"
			? fromBase64.call(Uint8Array, self.WASM)
			: Uint8Array.from(atob(self.WASM), (c) => c.charCodeAt(0));
	delete (self as any).WASM;

	return wasm;
}

function createFrameId() {
	return `${Array(8)
		.fill(0)
		.map(() => Math.floor(Math.random() * 36).toString(36))
		.join("")}`;
}

// vssh fork: **UM ouvinte por documento, não um por contexto de execução.**
//
// Cada `ExecutionContextWrapper` registrava o próprio `addEventListener("message", …)` em
// `navigator.serviceWorker` e nunca o removia. `hookSubcontext` cria um wrapper por realm aninhado
// (todo iframe mesma-origem que a página abrir), então uma página que cria frames em laço acumulava
// ouvintes sem teto — e cada ouvinte mantinha vivo o wrapper inteiro, com o `CookieJar` dele.
//
// E o custo não era só memória: com N ouvintes, CADA lote de cookies do controller era processado N
// vezes e respondido com N acks. O trabalho crescia junto com o vazamento.
//
// Agora o ouvinte é um, e ele distribui para os contextos vivos — que continuam precisando do lote,
// porque cada um tem o próprio jar. O `Set` morre com o documento, junto com tudo que ele guarda.
const contextosDoDocumento = new Set<ExecutionContextWrapper>();
let ouvinteDeCookieInstalado = false;

function instalarOuvinteDeCookie() {
	if (ouvinteDeCookieInstalado) return;
	ouvinteDeCookieInstalado = true;

	servico?.addEventListener("message", (event: MessageEvent) => {
		if (
			!event.data?.$controller$setCookie ||
			typeof event.data.$controller$setCookie !== "object"
		) {
			return;
		}
		// O recado é do motor. A página que ouve o próprio service worker (o Telegram Web) não o vê.
		event.stopImmediatePropagation();

		const payload = event.data.$controller$setCookie as {
			cookies?: SerializedCookieSyncEntry[];
			options?: CookieSyncOptions;
			id?: string;
			perfil?: string;
		};
		const [algum] = contextosDoDocumento;
		if (algum && (payload.perfil ?? "") !== (algum.init.sjconfig.perfil ?? "")) return;

		for (const contexto of contextosDoDocumento) {
			try {
				contexto.aplicarLoteDeCookies(payload);
			} catch (e) {
				// Um contexto que falhe não pode impedir os outros de receberem o lote, nem impedir o
				// ack — sem ack, o handler de fetch do SW espera o teto inteiro.
				console.error("Failed to apply cookie batch", e);
			}
		}

		// UM ack, não um por contexto. O resolvedor do lado do SW some no primeiro, então os demais
		// eram trabalho jogado fora.
		if (typeof payload.id === "string") {
			const targetSw = servico?.controller ?? sw;
			targetSw?.postMessage({ $sw$setCookieDone: { id: payload.id } });
		}
	});

	// **Sem esta linha o ouvinte acima não recebe nada durante a carga da página** — e é justamente
	// durante a carga que o SW mais precisa do ack.
	//
	// A fila de mensagens do `ServiceWorkerContainer` nasce DESABILITADA e só é liberada por
	// `startMessages()` ou por atribuir `onmessage`; `addEventListener` não libera. Sem liberar, a
	// fila só sai sozinha depois que o documento termina de ser carregado e analisado.
	//
	// O que isso custava: o handler de fetch do SW dá `await` no ack do Set-Cookie com teto de
	// 1000 ms ANTES de devolver a resposta. Todo recurso que setasse cookie durante a carga — o
	// próprio documento, e cada script/CSS do `<head>` — esperava o segundo inteiro e terminava em
	// `timed out waiting for set cookie`. Não era rede lenta: era a resposta parada esperando um ack
	// que não tinha por onde chegar. E `document.cookie = ...` paga a mesma espera, pelo mesmo
	// caminho.
	servico?.startMessages?.();
}

/** A rota `/sincrono` fica na raiz do backend que serve o motor (`<raiz>/[v/<versao>/]scram/scramjet.js`). */
function rotaDoPedidoSincrono(caminhoDoMotor: string, origem: string): string | undefined {
	const raiz = /^(.*\/)(?:v\/[0-9a-f]{16}\/)?scram\/[^/]+$/.exec(caminhoDoMotor)?.[1];

	return raiz === undefined ? undefined : new URL(`${raiz}sincrono`, origem).href;
}

class ExecutionContextWrapper {
	client!: ScramjetClient;
	cookieJar: CookieJar;
	transport: RemoteTransport;

	constructor(
		public global: typeof globalThis,
		public init: Init
	) {
		const channel = new Canal();
		this.transport = new RemoteTransport(channel.port1);
		sw?.postMessage(
			{
				$sw$initRemoteTransport: {
					port: channel.port2,
					prefix: this.init.prefix.href,
				},
			},
			[channel.port2]
		);

		this.cookieJar = new CookieJar();
		this.cookieJar.load(this.init.cookies);

		contextosDoDocumento.add(this);
		instalarOuvinteDeCookie();

		this.injectScramjet();
	}

	// Aplica um lote de cookies vindo do controller a ESTE jar. Cada contexto de execução tem o
	// seu, então o lote precisa chegar a todos — o que mudou é quem escuta (ver o ouvinte único
	// logo acima da classe).
	aplicarLoteDeCookies(payload: {
		cookies?: SerializedCookieSyncEntry[];
		options?: CookieSyncOptions;
	}) {
		if (payload.options?.clear) {
			this.cookieJar.clear();
		}

		if (!Array.isArray(payload.cookies)) return;
		for (const cookie of payload.cookies) {
			if (typeof cookie?.url !== "string" || typeof cookie.cookie !== "string") {
				continue;
			}
			try {
				this.cookieJar.setCookies(cookie.cookie, new URL(cookie.url));
			} catch {
				console.error("Failed to set cookie", cookie);
			}
		}
	}

	injectScramjet() {
		const frame = this.global.frameElement as HTMLIFrameElement | null;
		if (frame && !frame.name) {
			// O nome vai ao contexto do quadro (`this.global`). Num quadro filho instalado de fora, o
			// `window` deste código é o do pai, que ficava com o nome do filho.
			this.global.name = frame.name = createFrameId();
			(frame as any)[NOMEGERADO] = frame.name;
		}
		let controllerFrame = frame?.[CONTROLLERFRAME];
		let isTopLevel = true;
		if (!controllerFrame) {
			isTopLevel = false;
			let currentwin = this.global.window;
			while (currentwin.parent !== currentwin) {
				const currentclient = currentwin[SCRAMJETCLIENT];
				if (!currentclient) {
					currentwin = currentwin.parent.window;
					continue;
				}
				const currentFrame = currentclient.descriptors.get(
					"window.frameElement",
					currentwin
				);
				if (currentFrame && currentFrame[CONTROLLERFRAME]) {
					controllerFrame = currentFrame[CONTROLLERFRAME];
					break;
				}
				currentwin = currentwin.parent.window;
			}
		}
		// A janela em branco que uma página abriu nasce com o contexto de quem a abriu, e mora no quadro de
		// outra aba. Os endereços dela saem pelo prefixo desse quadro, que é o que a aba dela vigia.
		const doQuadro = isTopLevel && controllerFrame ? new URL(controllerFrame.prefix, this.init.prefix) : null;
		if (doQuadro && doQuadro.href !== this.init.prefix.href) this.init = { ...this.init, prefix: doQuadro };
		const context: ScramjetContext = {
			config: this.init.sjconfig,
			prefix: this.init.prefix,
			cookieJar: this.cookieJar,
			interface: {
				getInjectScripts: this.init.yieldGetInjectScripts(
					this.init.config,
					this.init.sjconfig,
					this.init.prefix,
					this.cookieJar,
					this.init.codecEncode,
					this.init.codecDecode
				),
				codecEncode: this.init.codecEncode,
				codecDecode: this.init.codecDecode,
			},
		};
		this.client = new ScramjetClient(this.global, {
			context,
			transport: this.transport,
			sendSetCookie: async (cookies, options) => {
				await this.transport.sendSetCookie(cookies, options);
			},
			portaDoTransporte: () => this.transport.novaPorta(),
			enderecoSincrono: rotaDoPedidoSincrono(this.init.config.scramjetPath, this.init.prefix.origin),
			shouldBlockMessageEvent: () => {
				return false;
			},
			hookSubcontext: (frameself) => {
				const context = new ExecutionContextWrapper(frameself, {
					...this.init,
					cookies: this.cookieJar.dump(),
				});
				return context.client;
			},
			initHeaders: this.init.initHeaders,
			history: this.init.history,
		});
		const frameInitContext = {
			window: this.global.window,
			client: this.client,
			isTopLevel,
		};
		if (controllerFrame)
			Tap.dispatch(controllerFrame.hooks.init.pre, frameInitContext, {});
		this.client.hook();
		if (controllerFrame)
			Tap.dispatch(controllerFrame.hooks.init.post, frameInitContext, {});
	}
}
