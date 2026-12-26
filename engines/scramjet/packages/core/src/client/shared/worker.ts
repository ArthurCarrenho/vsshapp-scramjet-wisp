import { comEnderecoDoSite } from "@client/shared/excecao";
import { ScramjetClient } from "@client/index";
import { prefixoDoPerfil } from "@client/perfil";
import { excecaoDoNavegador } from "@client/shared/excecao";
import { comoOriginal } from "@/shared/confiavel";
import { cspRecusa, enderecoRecusado } from "@client/csp";

// vssh fork: a URL reescrita de um worker vai ao navegador com o tipo que a do site teria. Num
// documento que exige Trusted Types, uma string aqui iria à política padrão do site, que não
// conhece a URL do motor; a do Turnstile a troca pelo endereço do próprio quadro, e o worker
// subia com o HTML da página no lugar do código.

export default function (client: ScramjetClient, _self: GlobalThis) {
	// O Chrome confere a origem do endereço antes da política: um worker de outra origem lança o
	// SecurityError na hora. Um da mesma origem que o `worker-src` do site recusa vai ao navegador
	// num endereço que a política do motor recusa (ver `enderecoRecusado`), e falha como no Chrome,
	// pelo evento `error`, com o `securitypolicyviolation` no endereço do site.
	const recusado = (texto: string): string | null => {
		const t = texto.trim();
		let url: URL;
		try {
			url = new URL(t, client.urlInterna.href);
		} catch {
			return null;
		}
		const deOrigem =
			url.protocol === "blob:"
				? (() => {
						try {
							return new URL(url.pathname).origin;
						} catch {
							return "null";
						}
					})()
				: url.origin;
		const minha = client.meta.origin.origin;
		if (url.protocol !== "data:" && deOrigem !== minha)
			throw excecaoDoNavegador(
				client,
				`Failed to construct 'Worker': Script at '${url.href}' cannot be accessed from origin '${minha}'.`,
				"SecurityError",
			);
		if (!cspRecusa(client, "worker-src", t)) return null;

		return enderecoRecusado(client, url.href);
	};

	// O worker não alcança o service worker do motor, e recebe do dono a porta por onde os WebSockets
	// dele saem. É a primeira mensagem dele, e o carregador do worker a tira da fila antes do site
	// (`esperarTransporte` em `controller/src/inject.ts`).
	const entregarTransporte = (
		destino: any,
		metodo: "Worker.prototype.postMessage" | "MessagePort.prototype.postMessage"
	) => {
		const porta = client.init.portaDoTransporte?.();
		if (porta) client.natives.call(metodo, destino, { $scramjet$transporte: porta }, [porta]);
	};

	client.Proxy("Worker", {
		construct(ctx) {
			ctx.args[0] = comoOriginal(
				client,
				"TrustedScriptURL",
				ctx.args[0],
				(texto) =>
					recusado(texto) ??
					client.rewriteUrl(texto, {
						destination: "worker",
						isModule: ctx.args[1]?.type === "module",
						isolado: client.isolado,
					}),
				"Worker constructor",
			);

			entregarTransporte(ctx.call(), "Worker.prototype.postMessage");
		},
	});

	// sharedworkers can only be constructed from window
	client.Proxy("SharedWorker", {
		construct(ctx) {
			const isModule =
				typeof ctx.args[1] === "object" && ctx.args[1]?.type === "module";

			ctx.args[0] = comoOriginal(
				client,
				"TrustedScriptURL",
				ctx.args[0],
				(texto) =>
					client.rewriteUrl(texto, {
						destination: "sharedworker",
						isModule,
						isolado: client.isolado,
					}),
				"SharedWorker constructor",
			);

			if (ctx.args[1] && typeof ctx.args[1] === "string")
				ctx.args[1] = `${prefixoDoPerfil(client)}${client.urlInterna.origin}@${ctx.args[1]}`;

			if (ctx.args[1] && typeof ctx.args[1] === "object") {
				if (ctx.args[1].name) {
					ctx.args[1].name = `${prefixoDoPerfil(client)}${client.urlInterna.origin}@${ctx.args[1].name}`;
				}
			}

			entregarTransporte((ctx.call() as SharedWorker).port, "MessagePort.prototype.postMessage");
		},
	});

	client.Proxy("Worklet.prototype.addModule", {
		apply(ctx) {
			if (ctx.args[0]) ctx.args[0] = client.rewriteUrl(ctx.args[0]);
			const promessa = ctx.call() as Promise<void>;
			ctx.return(
				client.natives.call("Promise.prototype.catch", promessa, (erro: unknown) => {
					throw comEnderecoDoSite(client, erro);
				}),
			);
		},
	});
}
