import { ScramjetContext } from "@/shared";
import { iswindow } from "@client/entry";
import { _URL } from "@/shared/snapshot";
import { unrewriteUrl } from "@rewriters/url";
import { excecaoDoNavegador } from "@client/shared/excecao";
import {
	cabecalho,
	cabecalhosEmTexto,
	entregar,
	guardarCabecalho,
	pedirSincrono,
	type RespostaSincrona,
} from "./sincrono";
import { ScramjetClient } from "@client/index";
import { blobNativo, ehUrlDeDados } from "./fetch";
import { enderecoDeConexao } from "@client/csp";
import { MARCA_DE_REDE } from "@/shared/rede";

export default function (client: ScramjetClient, self: Self) {
	// vssh fork: o que o motor guarda de um pedido fica fora dele. Uma chave no próprio objeto
	// apareceria em `Object.getOwnPropertySymbols(xhr)`, que num Chrome é vazio.
	//
	// O pedido síncrono de um documento sai por outro caminho (ver `sincrono.ts`), e só ele se guarda.
	const sincronos = new WeakMap<object, { metodo: string; url: string; cabecalhos: [string, string][] }>();
	const respostas = new WeakMap<object, RespostaSincrona>();

	client.Proxy("XMLHttpRequest.prototype.open", {
		apply(ctx) {
			const pedida = ctx.args[1];
			let peloMotor = false;
			if (pedida && !ehUrlDeDados(pedida)) {
				const blob = blobNativo(client, pedida);
				ctx.args[1] =
					blob ??
					enderecoDeConexao(client, String(pedida), () => {
						peloMotor = true;

						return client.rewriteUrl(pedida);
					});
			}
			if (ctx.args[2] === undefined) ctx.args[2] = true;
			sincronos.delete(ctx.this);
			respostas.delete(ctx.this);
			if (!iswindow || !peloMotor || ctx.args[2]) return;
			ctx.call();
			try {
				sincronos.set(ctx.this, {
					metodo: String(ctx.args[0]),
					url: new _URL(String(pedida), client.meta.base).href,
					cabecalhos: [],
				});
			} catch {}
		},
	});

	client.Proxy("XMLHttpRequest.prototype.setRequestHeader", {
		apply(ctx) {
			const pedido = sincronos.get(ctx.this);
			if (!pedido) return;
			ctx.call();
			guardarCabecalho(pedido.cabecalhos, String(ctx.args[0]), String(ctx.args[1]).trim());
		},
	});

	client.Proxy("XMLHttpRequest.prototype.send", {
		apply(ctx) {
			const pedido = sincronos.get(ctx.this);
			if (!pedido || !client.init.enderecoSincrono) return;
			sincronos.delete(ctx.this);
			const resposta = pedirSincrono(client, {
				...pedido,
				corpo: ctx.args[0],
				credenciais: client.descriptors.get("XMLHttpRequest.prototype.withCredentials", ctx.this),
			});
			if (resposta) respostas.set(ctx.this, resposta);
			ctx.args.length = 0;
			try {
				entregar(client, ctx.this, resposta, () => ctx.call());
			} catch (erro) {
				if (resposta) throw erro;
				throw excecaoDoNavegador(
					client,
					`Failed to execute 'send' on 'XMLHttpRequest': Failed to load '${pedido.url}'.`,
					"NetworkError",
				);
			}
		},
	});

	// O navegador entrega o corpo ao service worker de uma vez e só conta o `loadstart` do envio. Quem
	// mostra uma barra espera o `progress` até o total e o `load`, e eles saem quando a resposta
	// começa a chegar, que é quando o corpo inteiro já foi.
	const enviosVigiados = new WeakSet<object>();
	client.Trap("XMLHttpRequest.prototype.upload", {
		get(ctx) {
			const envio = ctx.get() as XMLHttpRequestUpload;
			if (!envio || enviosVigiados.has(envio)) return envio;
			enviosVigiados.add(envio);
			let total = -1;
			const ouvir = (alvo: object, tipo: string, faz: (e: ProgressEvent) => void) =>
				client.natives.call("EventTarget.prototype.addEventListener", alvo, tipo, faz);
			const fim = () => {
				total = -1;
			};
			ouvir(envio, "loadstart", (e) => {
				total = client.descriptors.get("ProgressEvent.prototype.total", e);
			});
			ouvir(envio, "loadend", fim);
			ouvir(ctx.this, "loadend", fim);
			ouvir(ctx.this, "readystatechange", () => {
				if (total < 0 || client.descriptors.get("XMLHttpRequest.prototype.readyState", ctx.this) !== 2) return;
				const medida = { lengthComputable: total > 0, loaded: total, total };
				for (const tipo of ["progress", "load", "loadend"])
					client.natives.call(
						"EventTarget.prototype.dispatchEvent",
						envio,
						client.natives.construct("ProgressEvent", tipo, medida),
					);
			});

			return envio;
		},
	});

	client.Trap("XMLHttpRequest.prototype.status", {
		get(ctx) {
			const status = ctx.get() as number;

			return status ? (respostas.get(ctx.this)?.status ?? status) : status;
		},
	});
	client.Trap("XMLHttpRequest.prototype.statusText", {
		get(ctx) {
			const texto = ctx.get() as string;

			return texto ? (respostas.get(ctx.this)?.texto ?? texto) : texto;
		},
	});

	client.Trap("XMLHttpRequest.prototype.responseURL", {
		get(ctx) {
			const url = ctx.get() as string;
			const resposta = url && respostas.get(ctx.this);

			return resposta ? resposta.url : client.unrewriteUrl(url);
		},
	});

	client.Proxy("XMLHttpRequest.prototype.getAllResponseHeaders", {
		apply(ctx) {
			const headerstring = ctx.fn.call(ctx.this) as string;
			const resposta = headerstring && respostas.get(ctx.this);
			if (resposta) return ctx.return(cabecalhosEmTexto(resposta));
			if (!headerstring) return headerstring;
			const headers = headerstring.split("\r\n");

			for (const [i, header] of headers.entries()) {
				const nome = header.slice(0, header.indexOf(":")).toLowerCase();
				if (nome === "link") {
					headers[i] = `${header.slice(0, 5)} ${unrewriteLinkHeader(
						header.slice(5).trim(),
						client.context
					)}`;
				} else if (nome === "server-timing" && header.includes(MARCA_DE_REDE)) {
					const limpo = semMarcaDeRede(header.slice(nome.length + 1));
					headers[i] = limpo ? `${header.slice(0, nome.length + 1)} ${limpo}` : "";
				}
			}

			ctx.return(headers.filter((h, i) => h || i === headers.length - 1).join("\r\n"));
		},
	});
	client.Proxy("XMLHttpRequest.prototype.getResponseHeader", {
		apply(ctx) {
			const header = ctx.fn.call(ctx.this, ctx.args[0]) as string | null;
			const resposta = respostas.get(ctx.this);
			if (resposta) return ctx.return(cabecalho(resposta, String(ctx.args[0])));
			if (!header) return header;
			// same as setAttribute: the header name is stringified by the platform, so it may
			// arrive as a non-string and .toLowerCase() would throw
			const nome = String(ctx.args[0]).toLowerCase();
			if (nome === "link") {
				ctx.return(unrewriteLinkHeader(header, client.context));
			} else if (nome === "server-timing" && header.includes(MARCA_DE_REDE)) {
				ctx.return(semMarcaDeRede(header) || null);
			}
		},
	});
}

/** O `Server-Timing` sem a entrada que o motor acrescenta (ver `marcarRede` em `fetch/fetch.ts`). */
export function semMarcaDeRede(valor: string): string {
	return valor
		.split(",")
		.filter((parte) => parte.trim().split(";")[0].trim() !== MARCA_DE_REDE)
		.join(",")
		.trim();
}

export function unrewriteLinkHeader(header: string, context: ScramjetContext) {
	return header.replace(
		/<([^>]+)>/gi,
		(_match, p1) => `<${unrewriteUrl(p1, context)}>`
	);
}
