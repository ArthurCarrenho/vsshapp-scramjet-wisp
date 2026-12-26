import { ScramjetClient } from "@client/index";
import { _URL, String } from "@/shared/snapshot";
import { bytesToBase64 } from "@/shared/util";
import { siteRegistravel } from "@/shared/site";
import { acceptLanguage } from "@/fetch/headers";
import { createReferrerString } from "@/fetch/util";

// O `XMLHttpRequest` síncrono de um documento.
//
// O Chrome manda o pedido síncrono de um documento direto à rede, sem passar pelo service worker, e
// o endereço reescrito cairia no portal. O transporte do motor também não serve: ele mora na thread
// que o pedido parou. O pedido vai então à rota `/sincrono` do backend do motor
// (`backend/sincrono.js`), por um `XMLHttpRequest` síncrono nativo, e sai do servidor. Cada chamada
// é um salto; o redirecionamento volta para cá, onde está o jar de cookies.
//
// O corpo que voltou vira um `blob:`, e o pedido do site é refeito sobre ele: os eventos, o
// `responseText`, o `responseXML`, a codificação e o `overrideMimeType` são os do navegador. O
// `status`, os cabeçalhos e o `responseURL` saem desta resposta (ver `xmlhttprequest.ts`).
//
// Num worker nada disto vale: o pedido síncrono dele passa pelo service worker.

export type RespostaSincrona = {
	status: number;
	texto: string;
	url: string;
	cabecalhos: [string, string][];
	corpo: Uint8Array;
};

const SALTOS = 20;
const REDIRECIONA = [301, 302, 303, 307, 308];
const PROIBIDOS =
	/^(accept-charset|accept-encoding|access-control-request-(headers|method|private-network)|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;

const etiqueta = (v: unknown) => Object.prototype.toString.call(v).slice(8, -1);

function pedir(client: ScramjetClient, metodo: string, url: string, corpo?: string): Uint8Array | null {
	const xhr = client.natives.construct("XMLHttpRequest");
	client.natives.call("XMLHttpRequest.prototype.open", xhr, metodo, url, false);
	// Um caractere por byte: num documento o pedido síncrono não aceita `responseType`.
	client.natives.call("XMLHttpRequest.prototype.overrideMimeType", xhr, "text/plain; charset=x-user-defined");
	if (corpo !== undefined) {
		client.natives.call("XMLHttpRequest.prototype.setRequestHeader", xhr, "Content-Type", "application/json");
		client.natives.call("XMLHttpRequest.prototype.setRequestHeader", xhr, "X-Vssh-Sincrono", "1");
	}
	client.natives.call("XMLHttpRequest.prototype.send", xhr, corpo ?? null);
	if (client.descriptors.get("XMLHttpRequest.prototype.status", xhr) !== 200) return null;
	const texto = client.descriptors.get("XMLHttpRequest.prototype.responseText", xhr) as string;
	const bytes = new Uint8Array(texto.length);
	for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i) & 0xff;

	return bytes;
}

function comBlob<T>(client: ScramjetClient, blob: Blob, fazer: (url: string) => T): T {
	const url = client.natives.call("URL.createObjectURL", null, blob) as string;
	try {
		return fazer(url);
	} finally {
		client.natives.call("URL.revokeObjectURL", null, url);
	}
}

function bytesDoBlob(client: ScramjetClient, blob: Blob): Uint8Array {
	return comBlob(client, blob, (url) => pedir(client, "GET", url)) ?? new Uint8Array(0);
}

function formulario(client: ScramjetClient, dados: FormData): { bytes: Uint8Array; tipo: string } {
	const divisa = `----WebKitFormBoundary${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
	const escapa = (s: string) => s.replace(/\r\n|\r|\n/g, "%0D%0A").replace(/"/g, "%22");
	const partes: BlobPart[] = [];
	dados.forEach((valor, nome) => {
		if (typeof valor === "string") {
			partes.push(
				`--${divisa}\r\nContent-Disposition: form-data; name="${escapa(nome)}"\r\n\r\n${valor.replace(/\r\n|\r|\n/g, "\r\n")}\r\n`,
			);
		} else {
			partes.push(
				`--${divisa}\r\nContent-Disposition: form-data; name="${escapa(nome)}"; filename="${escapa(valor.name)}"\r\nContent-Type: ${valor.type || "application/octet-stream"}\r\n\r\n`,
				valor,
				"\r\n",
			);
		}
	});
	partes.push(`--${divisa}--\r\n`);

	return {
		bytes: bytesDoBlob(client, client.natives.construct("Blob", partes)),
		tipo: `multipart/form-data; boundary=${divisa}`,
	};
}

function corpoDe(client: ScramjetClient, corpo: any): { bytes: Uint8Array; tipo: string | null } | null {
	if (corpo === undefined || corpo === null) return null;
	const nome = etiqueta(corpo);
	if (nome === "Blob" || nome === "File") return { bytes: bytesDoBlob(client, corpo), tipo: corpo.type || null };
	if (nome === "FormData") return formulario(client, corpo);
	if (nome === "ArrayBuffer") return { bytes: new Uint8Array(corpo).slice(), tipo: null };
	if (ArrayBuffer.isView(corpo))
		return { bytes: new Uint8Array(corpo.buffer, corpo.byteOffset, corpo.byteLength).slice(), tipo: null };
	const texto = (s: string, tipo: string) => ({ bytes: new TextEncoder().encode(s), tipo });
	if (nome === "URLSearchParams") return texto(String(corpo), "application/x-www-form-urlencoded;charset=UTF-8");
	if (nome === "HTMLDocument") return texto(new XMLSerializer().serializeToString(corpo), "text/html;charset=UTF-8");
	if (nome === "XMLDocument" || nome === "Document")
		return texto(new XMLSerializer().serializeToString(corpo), "application/xml;charset=UTF-8");

	return texto(String(corpo), "text/plain;charset=UTF-8");
}

/** Os cabeçalhos que o site pôs, já com os repetidos juntos e sem os que o navegador proíbe. */
export function guardarCabecalho(lista: [string, string][], nome: string, valor: string) {
	if (PROIBIDOS.test(nome)) return;
	const igual = lista.find(([n]) => n.toLowerCase() === nome.toLowerCase());
	if (igual) igual[1] += `, ${valor}`;
	else lista.push([nome, valor]);
}

/** Faz o pedido até a resposta final. `null` é o erro de rede do navegador. */
export function pedirSincrono(
	client: ScramjetClient,
	pedido: { metodo: string; url: string; cabecalhos: [string, string][]; corpo: any; credenciais: boolean },
): RespostaSincrona | null {
	const rota = client.init.enderecoSincrono;
	if (!rota) return null;
	const pagina = client.meta.origin;
	let url: URL = new _URL(pedido.url);
	let metodo = /^(get|head|post|put|delete|options)$/i.test(pedido.metodo) ? pedido.metodo.toUpperCase() : pedido.metodo;
	let corpo = metodo === "GET" || metodo === "HEAD" ? null : corpoDe(client, pedido.corpo);
	let foraDaOrigem = false;

	for (let salto = 0; salto <= SALTOS; salto++) {
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		const deFora = url.origin !== pagina.origin;
		foraDaOrigem ||= deFora;
		const mesmoSite = siteRegistravel(url.hostname) === siteRegistravel(pagina.hostname);
		const leva = !foraDaOrigem || pedido.credenciais;

		const cabecalhos: [string, string][] = pedido.cabecalhos.filter(
			([n]) => corpo || !/^content-(type|encoding|language|location)$/i.test(n) || salto === 0,
		);
		const por = (nome: string, valor: string | null | undefined) => {
			if (valor && !cabecalhos.some(([n]) => n.toLowerCase() === nome.toLowerCase())) cabecalhos.push([nome, valor]);
		};
		const navegador = client.global.navigator as any;
		const marcas = navegador.userAgentData?.brands as { brand: string; version: string }[] | undefined;
		if (marcas?.length) {
			por("sec-ch-ua", marcas.map((m) => `"${m.brand}";v="${m.version}"`).join(", "));
			por("sec-ch-ua-mobile", navegador.userAgentData.mobile ? "?1" : "?0");
			por("sec-ch-ua-platform", `"${navegador.userAgentData.platform}"`);
		}
		por("User-Agent", navegador.userAgent);
		por("Accept", "*/*");
		if (corpo?.tipo) por("Content-Type", corpo.tipo);
		if (deFora || (metodo !== "GET" && metodo !== "HEAD")) por("Origin", pagina.origin);
		por("Sec-Fetch-Site", !deFora ? "same-origin" : mesmoSite ? "same-site" : "cross-site");
		por("Sec-Fetch-Mode", "cors");
		por("Sec-Fetch-Dest", "empty");
		por("Referer", createReferrerString(pagina, url, (client.meta.referrerPolicy as any) || null));
		por("Accept-Language", acceptLanguage(navegador.languages));
		if (leva) por("Cookie", client.context.cookieJar.getCookies(url, false, mesmoSite ? "strict" : "cross-site"));

		const semFragmento = new _URL(url.href);
		semFragmento.hash = "";
		let bruto: Uint8Array | null;
		try {
			bruto = pedir(
				client,
				"POST",
				rota,
				JSON.stringify({ url: semFragmento.href, metodo, cabecalhos, corpo: corpo ? bytesToBase64(corpo.bytes) : undefined }),
			);
		} catch {
			return null;
		}
		if (!bruto || bruto.length < 4) return null;
		const tamanho = new DataView(bruto.buffer).getUint32(0);
		const dados = JSON.parse(new TextDecoder().decode(bruto.subarray(4, 4 + tamanho)));
		if (dados.erro) return null;
		const recebidos: [string, string][] = dados.cabecalhos;

		if (leva) {
			const novos = recebidos.filter(([n]) => n.toLowerCase() === "set-cookie").map(([, v]) => v);
			for (const cookie of novos) client.context.cookieJar.setCookies(cookie, url);
			if (novos.length) void client.init.sendSetCookie(novos.map((cookie) => ({ url, cookie })));
		}

		const destino = recebidos.find(([n]) => n.toLowerCase() === "location")?.[1];
		if (destino !== undefined && REDIRECIONA.includes(dados.status)) {
			let seguinte: URL;
			try {
				seguinte = new _URL(destino, url);
			} catch {
				return null;
			}
			if (!seguinte.hash) seguinte.hash = url.hash;
			if ((dados.status === 303 && metodo !== "HEAD") || (dados.status < 303 && metodo === "POST")) {
				metodo = "GET";
				corpo = null;
			}
			url = seguinte;
			continue;
		}

		return {
			status: dados.status,
			texto: dados.texto,
			url: url.href.replace(/#.*$/s, ""),
			cabecalhos: recebidos.filter(([n]) => !/^set-cookie2?$/i.test(n)),
			corpo: bruto.subarray(4 + tamanho),
		};
	}

	return null;
}

/** Refaz sobre o corpo recebido o pedido do site, que já passou pelo `open`, e o envia. */
export function entregar(client: ScramjetClient, xhr: XMLHttpRequest, resposta: RespostaSincrona | null, enviar: () => void) {
	const tipo = resposta?.cabecalhos.find(([n]) => n.toLowerCase() === "content-type")?.[1] ?? "";
	const blob = client.natives.construct("Blob", resposta ? [resposta.corpo as BlobPart] : [], { type: tipo });
	comBlob(client, blob, (url) => {
		// Sem resposta, o `blob:` já não existe, e o navegador falha como na rede.
		if (!resposta) client.natives.call("URL.revokeObjectURL", null, url);
		client.natives.call("XMLHttpRequest.prototype.open", xhr, "GET", url, false);
		enviar();
	});
}

export function cabecalhosEmTexto(resposta: RespostaSincrona): string {
	const juntos = new Map<string, string>();
	for (const [nome, valor] of resposta.cabecalhos) {
		const n = nome.toLowerCase();
		juntos.set(n, juntos.has(n) ? `${juntos.get(n)}, ${valor}` : valor);
	}

	return [...juntos]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([n, v]) => `${n}: ${v}\r\n`)
		.join("");
}

export function cabecalho(resposta: RespostaSincrona, nome: string): string | null {
	const valores = resposta.cabecalhos.filter(([n]) => n.toLowerCase() === nome.toLowerCase()).map(([, v]) => v);

	return valores.length ? valores.join(", ") : null;
}
