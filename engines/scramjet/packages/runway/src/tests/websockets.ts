import { serverTest } from "../testcommon.ts";
import { WebSocketServer } from "ws";
import { Server } from "http";

function echo(server: Server) {
	const wss = new WebSocketServer({ server });

	wss.on("connection", (socket) => {
		socket.on("message", (message, isBinary) => {
			socket.send(message, { binary: isBinary });
		});
	});

	return wss;
}

export default [
	serverTest({
		name: "websockets-sanity",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port);
			socket.addEventListener("open", () => {
				socket.send("Hello, server!");
			});
			socket.addEventListener("message", (event) => {
				assert(event.data === "Hello, server!", "Echoed message should match sent message");
				pass("WebSocket echo successful");
			});
			socket.addEventListener("error", (event) => {
				fail("WebSocket error: " + event.message);
			});
			socket.addEventListener("close", () => {
				console.log("WebSocket connection closed");
			});
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		// O Telegram Web fala com o servidor de dentro de um worker.
		name: "websockets-em-worker",
		autoPass: false,
		js: `
			const fonte = \`
				self.onmessage = (e) => {
					if (e.data !== "vai") { postMessage("veio uma mensagem que o site nao mandou"); return; }
					const s = new WebSocket("\${"ws://localhost:" + location.port}");
					s.onopen = (ev) => ev.target.send("oi");
					s.onmessage = (ev) => postMessage(ev.data);
					s.onerror = () => postMessage("erro");
				};
				const dentro = \\\`onmessage = () => {
					const s = new WebSocket("\${"ws://localhost:" + location.port}");
					s.onopen = () => s.send("neto");
					s.onmessage = (ev) => postMessage(ev.data);
				}\\\`;
				const neto = new Worker(URL.createObjectURL(new Blob([dentro])));
				neto.onmessage = (e) => postMessage(e.data);
				neto.postMessage("vai");
			\`;
			const w = new Worker(URL.createObjectURL(new Blob([fonte])));
			const vistas = [];
			w.onmessage = (e) => {
				vistas.push(e.data);
				if (vistas.length < 2) return;
				assertEqual(vistas.sort().join(), "neto,oi", "the echo of the worker and of the nested worker");
				pass();
			};
			w.postMessage("vai");
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		name: "websockets-eventos-e-fechamento",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port, ["a", "b"]);
			let erro;
			try { socket.send("x"); } catch (e) { erro = e; }
			assertEqual(erro && erro.name, "InvalidStateError", "send while connecting throws");
			socket.onopen = function (ev) {
				assertEqual(this, socket, "this in onopen");
				assertEqual(ev.target, socket, "target in onopen");
				assertEqual(socket.protocol, "b", "the protocol the server chose");
				const buf = new Uint8Array([1, 2, 3]).buffer;
				socket.send(buf);
				assertEqual(buf.byteLength, 3, "the buffer of the site is still its own");
				socket.close(4001, "tchau");
				assertEqual(socket.readyState, WebSocket.CLOSING, "closing");
			};
			socket.onclose = (ev) => {
				assertEqual(ev.code, 4001, "close code");
				assertEqual(ev.reason, "tchau", "close reason");
				assertEqual(ev.wasClean, true, "clean");
				assertEqual(socket.readyState, WebSocket.CLOSED, "closed");
				const morto = new WebSocket("ws://localhost:1/");
				const ordem = [];
				morto.onerror = () => ordem.push("error");
				morto.onclose = (e) => {
					ordem.push("close " + e.code + " " + e.wasClean);
					assertEqual(ordem.join(), "error,close 1006 false", "a refused connection errors and closes");
					pass();
				};
			};
		`,
		async start(server) {
			const wss = new WebSocketServer({ server, handleProtocols: () => "b" });
			wss.on("connection", () => {});
		},
	}),
	serverTest({
		name: "websockets-fechado-pelo-servidor",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port);
			const grandes = [];
			socket.onmessage = (ev) => grandes.push(ev.data.length);
			socket.onclose = (ev) => {
				assertEqual(grandes.join(), "65536,5,131072,300000,6", "message sizes, fragmented or not");
				assertEqual(ev.code + ev.reason, "4004sem acesso", "the code and the reason of the server");
				pass();
			};
		`,
		async start(server) {
			const wss = new WebSocketServer({ server });
			wss.on("connection", (s) => {
				s.send("x".repeat(65536));
				s.send("curta");
				s.send("y".repeat(131072));
				s.send("z".repeat(300000));
				s.send("abc", { fin: false });
				s.send("def", { fin: true });
				s.close(4004, "sem acesso");
			});
		},
	}),
	serverTest({
		// O socket leva os cookies do endereço dele. Os da página não vão a outro site.
		name: "websockets-cookies-do-destino",
		autoPass: false,
		js: `
			document.cookie = "da_pagina=1; path=/";
			const pedir = (host) => new Promise((ok) => {
				const s = new WebSocket("ws://" + host + ":" + location.port);
				s.onmessage = (e) => ok(e.data);
			});
			assertEqual(await pedir("localhost"), "da_pagina=1", "same host");
			assertEqual(await pedir("127.0.0.1"), "", "another site");
			pass();
		`,
		async start(server) {
			const wss = new WebSocketServer({ server });
			wss.on("connection", (s, req) => s.send(req.headers.cookie || ""));
		},
	}),
	serverTest({
		name: "websockets-binary",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port);
			socket.binaryType = "arraybuffer";
			socket.addEventListener("open", () => {
				const buffer = new ArrayBuffer(8);
				const view = new Uint8Array(buffer);
				for (let i = 0; i < view.length; i++) {
					view[i] = i;
				}
				socket.send(buffer);
			});
			socket.addEventListener("message", (event) => {
				const view = new Uint8Array(event.data);
				for (let i = 0; i < view.length; i++) {
					assert(view[i] === i, "Echoed binary data should match sent data");
				}
				pass("WebSocket binary echo successful");
			});
			socket.addEventListener("error", (event) => {
				fail("WebSocket error: " + event.message);
			});
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		name: "websockets-blob",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port);
			socket.binaryType = "blob";
			socket.addEventListener("open", () => {
				const blob = new Blob(["Hello, binary blob!"], { type: "text/plain" });
				socket.send(blob);
			});
			socket.addEventListener("message", (event) => {
				const reader = new FileReader();
				reader.onload = () => {
					assert(reader.result === "Hello, binary blob!", "Echoed blob data should match sent data");
					pass("WebSocket blob echo successful");
				};
				reader.readAsText(event.data);
			});
			socket.addEventListener("error", (event) => {
				fail("WebSocket error: " + event.message);
			});
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		name: "websockets-origin-header",
		autoPass: false,
		js: `
			const socket = new WebSocket("ws://localhost:" + location.port);
			socket.addEventListener("message", (event) => {
				assert(event.data === "http://localhost:" + location.port, "Origin header should match");
				pass("WebSocket Host header check successful");
			});
			socket.addEventListener("error", (event) => {
				fail("WebSocket error: " + event.message);
			});
		`,
		async start(server) {
			const wss = new WebSocketServer({ server });
			wss.on("connection", (socket, request) => {
				socket.send(request.headers.origin!);
			});
		},
	}),
	serverTest({
		name: "websockets-relative-url",
		autoPass: false,
		js: `
				const socket = new WebSocket("/");
				socket.addEventListener("open", () => {
					pass("WebSocket connected to server");
				});
				socket.addEventListener("error", (event) => {
					fail("WebSocket error: " + event.message);
				});
			`,
		async start(server) {
			const wss = new WebSocketServer({ server });
			wss.on("connection", () => {});
		},
	}),
	serverTest({
		name: "websocketstream-sanity",
		autoPass: false,
		js: `
			assert(typeof WebSocketStream === "function", "WebSocketStream should exist");

			const stream = new WebSocketStream("ws://localhost:" + location.port);
			const { readable, writable } = await stream.opened;

			const writer = writable.getWriter();
			await writer.write("Hello from WebSocketStream");
			writer.releaseLock();

			const reader = readable.getReader();
			const result = await reader.read();
			reader.releaseLock();

			assert(!result.done, "Readable stream should produce a message");
			assert(result.value === "Hello from WebSocketStream", "Echoed message should match sent data");

			stream.close({ closeCode: 1000, reason: "done" });
			const closeInfo = await stream.closed;
			assert(closeInfo.closeCode === 1000, "WebSocketStream should close with normal code");
			
			pass("WebSocketStream echo successful");
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		name: "websocketstream-binary",
		autoPass: false,
		js: `
			assert(typeof WebSocketStream === "function", "WebSocketStream should exist");

			const stream = new WebSocketStream("ws://localhost:" + location.port);
			const { readable, writable } = await stream.opened;

			const payload = new ArrayBuffer([0, 1, 2, 3, 4, 5, 6, 7]);
			const writer = writable.getWriter();
			await writer.write(payload);
			writer.releaseLock();

			const reader = readable.getReader();
			const result = await reader.read();
			reader.releaseLock();

			assert(!result.done, "Readable stream should produce a binary message");
			// TODO: this needs to be changed to uint8array later, chrome isnt following spec though so we are just going to do this
			assert(result.value instanceof ArrayBuffer, "Binary message should be ArrayBuffer");
			
			stream.close({ closeCode: 1000, reason: "done" });
			await stream.closed;
			pass("WebSocketStream binary echo successful");
		`,
		async start(server) {
			echo(server);
		},
	}),
	serverTest({
		name: "websocketstream-origin-header",
		autoPass: false,
		scramjetOnly: true,
		js: `
			assert(typeof WebSocketStream === "function", "WebSocketStream should exist");

			const stream = new WebSocketStream("ws://localhost:" + location.port);
			const { readable } = await stream.opened;

			const reader = readable.getReader();
			const result = await reader.read();
			reader.releaseLock();

			assert(!result.done, "Readable stream should produce an origin value");
			assert(result.value === "http://localhost:" + location.port, "Origin header should match");

			stream.close({ closeCode: 1000, reason: "done" });
			await stream.closed;
			pass("WebSocketStream origin header check successful");
		`,
		async start(server) {
			const wss = new WebSocketServer({ server });
			wss.on("connection", (socket, request) => {
				socket.send(request.headers.origin || "");
			});
		},
	}),
];
