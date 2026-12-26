import { type BareCompatibleWebSocket } from "@mercuryworkshop/proxy-transports";
import { ScramjetClient } from "@client/index";
import { cspRecusa } from "@client/csp";
import { excecaoDoNavegador } from "@client/shared/excecao";
import {
	Object_setPrototypeOf,
	Reflect_apply,
	Reflect_get,
	String,
	_URL,
	_WeakMap, _ProxyNativo } from "@/shared/snapshot";

type FakeWebSocketState = {
	protocol: string;
	extensions: string;
	url: string;
	binaryType: string;
	barews: BareCompatibleWebSocket;

	/** O estado que o site lê: o do transporte não passa por `CLOSING`. */
	estado: number;
	fechar?: (code: number, reason: string) => void;

	onopen: (ev: Event) => any | null;
	onmessage: (ev: MessageEvent) => any | null;
	onclose: (ev: CloseEvent) => any | null;
	onerror: (ev: Event) => any | null;
};
type FakeWebSocketStreamState = {
	protocol: string;
	extensions: string;
	url: string;
	barews: BareCompatibleWebSocket;

	opened: any;
	closed: any;
	readable: ReadableStream;
	writable: WritableStream;
};
export default function (client: ScramjetClient, self: GlobalThis) {
	const socketmap: WeakMap<WebSocket, FakeWebSocketState> =
		new _WeakMap() as WeakMap<WebSocket, FakeWebSocketState>;
	const socketstreammap: WeakMap<WebSocketStream, FakeWebSocketStreamState> =
		new _WeakMap() as WeakMap<WebSocketStream, FakeWebSocketStreamState>;
	client.Proxy("WebSocket", {
		construct(ctx) {
			// websockets can take relative URLs
			if (!_URL.canParse(ctx.args[0], client.urlInterna.href))
				throw excecaoDoNavegador(
					client,
					`Failed to construct 'WebSocket': The URL '${ctx.args[0]}' is invalid.`,
					"SyntaxError"
				);
			let rawurl = new _URL(ctx.args[0], client.urlInterna.href);
			if (rawurl.protocol === "http:") {
				rawurl = new _URL(
					"ws:" + rawurl.href.substring(rawurl.protocol.length)
				);
			} else if (rawurl.protocol === "https:") {
				rawurl = new _URL(
					"wss:" + rawurl.href.substring(rawurl.protocol.length)
				);
			}
			const url = rawurl.href;
			if (rawurl.protocol !== "ws:" && rawurl.protocol !== "wss:") {
				throw excecaoDoNavegador(
					client,
					`Failed to construct 'WebSocket': The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '${rawurl.protocol.slice(0, -1)}' is not allowed.`,
					"SyntaxError"
				);
			}
			if (url.includes("#")) {
				throw excecaoDoNavegador(
					client,
					`Failed to construct 'WebSocket': The URL contains a fragment identifier ('${rawurl.hash.slice(1)}'). Fragment identifiers are not allowed in WebSocket URLs.`,
					"SyntaxError"
				);
			}
			// vssh fork: o `connect-src` do site que recusa o endereço recusa o socket nativo, como
			// no Chrome: o socket nasce fechado, com o `error`, o `close` e a violação da política.
			if (cspRecusa(client, "connect-src", url)) {
				ctx.args[0] = url;

				return;
			}

			const fakeWebSocket = new EventTarget() as WebSocket;
			Object_setPrototypeOf(fakeWebSocket, ctx.fn.prototype);

			const trustEvent = (ev: Event) =>
				new _ProxyNativo(ev, {
					get(target, prop) {
						if (prop === "isTrusted") return true;

						return Reflect_get(target, prop);
					},
				});

			// Os cookies quem põe é o controller, que tem o jar inteiro e sabe quais são do endereço do
			// socket (`cookiesDoSocket` em `shared/cookie.ts`). Um worker não tem jar nenhum.
			const barews = client.bare.createWebSocket(url, ctx.args[1], [
				["User-Agent", self.navigator.userAgent],
				["Origin", client.urlInterna.origin],
			]);

			const state: FakeWebSocketState = {
				protocol: "",
				extensions: "",
				url,
				binaryType: "blob",
				barews,
				estado: 0,

				onopen: null,
				onmessage: null,
				onclose: null,
				onerror: null,
			};

			// O `on...` do site entra como um ouvinte do próprio socket: o evento chega a ele com o
			// `target` e o `this` no socket, como no Chrome.
			for (const tipo of ["open", "message", "close", "error"])
				client.natives.call(
					"EventTarget.prototype.addEventListener",
					fakeWebSocket,
					tipo,
					(ev: Event) => {
						const doSite = state["on" + tipo];
						if (typeof doSite === "function")
							Reflect_apply(doSite, fakeWebSocket, [trustEvent(ev)]);
					}
				);

			function fakeEventSend(fakeev: Event) {
				fakeWebSocket.dispatchEvent(fakeev);
			}
			function fechar(code: number, reason: string) {
				if (state.estado === 3) return;
				state.estado = 3;
				// 1006 é o fechamento sem o aperto de mão do protocolo, e o Chrome anuncia o erro antes.
				if (code === 1006) fakeEventSend(new Event("error"));
				fakeEventSend(new CloseEvent("close", { code, reason, wasClean: code !== 1006 }));
			}
			state.fechar = fechar;

			barews.addEventListener("open", () => {
				// O site fechou antes de a conexão abrir, e já ouviu o `close`.
				if (state.estado === 3) return barews.close(1000, "");
				state.estado = 1;
				state.protocol = barews.protocol;
				state.extensions = barews.extensions;
				fakeEventSend(new Event("open"));
			});
			barews.addEventListener("close", (ev) => {
				fechar(ev.code || 1005, ev.reason);
			});
			barews.addEventListener("message", async (ev) => {
				if (state.estado !== 1) return;
				let payload = ev.data;
				if (typeof payload === "string") {
					// DO NOTHING
				} else if ("byteLength" in payload) {
					// arraybuffer, convert to blob if needed or set the proper prototype
					if (state.binaryType === "blob") {
						payload = new Blob([payload]);
					} else {
						Object_setPrototypeOf(payload, ArrayBuffer.prototype);
					}
				} else if ("arrayBuffer" in payload) {
					// blob, convert to arraybuffer if neccesary.
					if (state.binaryType === "arraybuffer") {
						payload = await payload.arrayBuffer();
						Object_setPrototypeOf(payload, ArrayBuffer.prototype);
					}
				}

				const fakeev = new MessageEvent("message", {
					data: payload,
					origin: ev.origin,
					lastEventId: ev.lastEventId,
					source: ev.source,
					ports: ev.ports,
				});

				fakeEventSend(fakeev);
			});
			barews.addEventListener("error", () => {
				fechar(1006, "");
			});

			socketmap.set(fakeWebSocket, state);
			ctx.return(fakeWebSocket);
		},
	});
	client.Trap("WebSocket.prototype.binaryType", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.binaryType;
		},
		set(ctx, v: string) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.set(v);
			if (v === "blob" || v === "arraybuffer") ws.binaryType = v;
		},
	});

	client.Trap("WebSocket.prototype.bufferedAmount", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return 0;
		},
	});

	client.Trap("WebSocket.prototype.extensions", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.extensions;
		},
	});

	client.Trap("WebSocket.prototype.onopen", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.onopen;
		},
		set(ctx, v: (ev: Event) => any) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.set(v);

			ws.onopen = v;
		},
	});

	client.Trap("WebSocket.prototype.onmessage", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.onmessage;
		},
		set(ctx, v: (ev: MessageEvent) => any) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.set(v);

			ws.onmessage = v;
		},
	});

	client.Trap("WebSocket.prototype.onclose", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.onclose;
		},
		set(ctx, v: (ev: CloseEvent) => any) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.set(v);

			ws.onclose = v;
		},
	});

	client.Trap("WebSocket.prototype.onerror", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.onerror;
		},
		set(ctx, v: (ev: Event) => any) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.set(v);

			ws.onerror = v;
		},
	});

	client.Trap("WebSocket.prototype.url", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.url;
		},
	});

	client.Trap("WebSocket.prototype.protocol", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.protocol;
		},
	});

	client.Trap("WebSocket.prototype.readyState", {
		get(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return ctx.get();

			return ws.estado;
		},
	});

	client.Proxy("WebSocket.prototype.send", {
		apply(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return;
			if (ws.estado === 0)
				throw excecaoDoNavegador(
					client,
					"Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.",
					"InvalidStateError"
				);
			let dado: any = ctx.args[0];
			// O transporte leva o ArrayBuffer embora (`transfer`), e o do site continua com ele. Uma
			// vista já sai copiada de `BareCompatibleWebSocket.send`.
			if (dado && typeof dado === "object") {
				if (typeof dado.slice === "function" && "byteLength" in dado && !("buffer" in dado))
					dado = dado.slice(0);
			} else dado = String(dado);
			if (ws.estado === 1) ws.barews.send(dado);
			ctx.return(undefined);
		},
	});

	client.Proxy("WebSocket.prototype.close", {
		apply(ctx) {
			const ws = socketmap.get(ctx.this);
			if (!ws) return;

			const [code, reason] = ctx.args;
			if (code !== undefined && Number(code) !== 1000 && !(Number(code) >= 3000 && Number(code) <= 4999))
				throw excecaoDoNavegador(
					client,
					`Failed to execute 'close' on 'WebSocket': The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`,
					"InvalidAccessError"
				);
			ctx.return(undefined);
			if (ws.estado > 1) return;
			if (ws.estado === 0) {
				ws.estado = 2;
				client.natives.call("setTimeout", null, () => ws.fechar(1006, ""), 0);

				return;
			}
			ws.estado = 2;
			ws.barews.close(code === undefined ? 1000 : Number(code), String(reason ?? ""));
		},
	});

	client.Proxy("WebSocketStream", {
		construct(ctx) {
			const fakeWebSocket = {};
			Object_setPrototypeOf(fakeWebSocket, ctx.fn.prototype);

			const barews = client.bare.createWebSocket(ctx.args[0], ctx.args[1]?.protocols ?? [], [
				["User-Agent", self.navigator.userAgent],
				["Origin", client.urlInterna.origin],
			]);
			ctx.args[1]?.signal?.addEventListener("abort", () => {
				barews.close(1000, "");
			});
			const state: FakeWebSocketStreamState = {
				protocol: "",
				extensions: "",
				url: ctx.args[0],
				barews,

				opened: new Promise((resolve, reject) => {
					barews.addEventListener("open", () => {
						state.protocol = barews.protocol;
						state.extensions = barews.extensions;
						resolve({
							readable: state.readable,
							writable: state.writable,
							protocol: state.protocol,
							extensions: state.extensions,
						});
					});
					barews.addEventListener("error", (ev: Event) => {
						reject(ev);
					});
				}),
				closed: new Promise((resolve) => {
					barews.addEventListener("close", (ev: CloseEvent) => {
						resolve({ closeCode: ev.code, reason: ev.reason });
					});
				}),
				readable: new ReadableStream({
					start(controller) {
						barews.addEventListener("message", async (ev: MessageEvent) => {
							let payload = ev.data;
							// TODO: this needs to be changed to uint8array later
							// chrome isnt following spec though so we are just going to do this
							if (typeof payload === "string") {
								// DO NOTHING
							} else if ("byteLength" in payload) {
								// arraybuffer, set the realms prototype so its recognized
								Object.setPrototypeOf(payload, ArrayBuffer.prototype);
							} else if ("arrayBuffer" in payload) {
								// blob, convert to arraybuffer
								payload = await payload.arrayBuffer();
								Object.setPrototypeOf(payload, ArrayBuffer.prototype);
							}
							controller.enqueue(payload);
						});
					},
					cancel(info) {
						barews.close(info?.closeCode ?? 1000, info?.reason ?? "");
					},
				}),
				writable: new WritableStream({
					write(chunk) {
						barews.send(chunk);
					},
					abort() {
						barews.close(1000, "");
					},
					close(info) {
						barews.close(info?.closeCode ?? 1000, info?.reason ?? "");
					},
				}),
			};

			socketstreammap.set(fakeWebSocket, state);
			ctx.return(fakeWebSocket);
		},
	});

	client.Trap("WebSocketStream.prototype.opened", {
		get(ctx) {
			const ws = socketstreammap.get(ctx.this);

			return ws.opened;
		},
	});

	client.Trap("WebSocketStream.prototype.closed", {
		get(ctx) {
			const ws = socketstreammap.get(ctx.this);

			return ws.closed;
		},
	});

	client.Trap("WebSocketStream.prototype.url", {
		get(ctx) {
			const ws = socketstreammap.get(ctx.this);

			return ws.url;
		},
	});

	client.Proxy("WebSocketStream.prototype.close", {
		apply(ctx) {
			const ws = socketstreammap.get(ctx.this);
			if (ctx.args[0]) {
				if (ctx.args[0].closeCode === undefined) ctx.args[0].closeCode = 1000;
				if (ctx.args[0].reason === undefined) ctx.args[0].reason = "";

				return ctx.return(
					ws.barews.close(ctx.args[0].closeCode, ctx.args[0].reason)
				);
			}

			return ctx.return(ws.barews.close(1000, ""));
		},
	});
}
