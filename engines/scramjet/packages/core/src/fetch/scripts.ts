import { ScramjetContext } from "@/shared";
import { flagsDe, rewriteJs, rewriteJsMapeado } from "@rewriters/js";
import type { URLMeta } from "@rewriters/url";
import { wasmDoRewriter } from "@rewriters/wasm";
import { Object_keys } from "@/shared/snapshot";

declare const COMMITHASH: string;
declare const BUILDDATE: string;

// vssh fork: a reescrita de um script que veio da rede, guardada pelo SHA-256 dos bytes.
//
// O cache HTTP do motor guarda o corpo antes da reescrita, e o rewriter anda a uns 40 ms por
// megabyte na thread do shell: o bundle que um site serve em todas as páginas dele custaria isso a
// cada navegação. A chave leva o que entra na saída além dos bytes: módulo ou não, os globais, as
// flags e o codec. O prefixo do quadro também entra na saída, e a entrada o carrega: servida a
// outro quadro, a cópia troca um prefixo pelo outro. O endereço base entra na saída só pelo
// `import()`, pelo `import.meta` e pelos `import` estáticos de um módulo, e a entrada guarda a base
// só nesses casos; um script clássico sem nenhum dos dois serve qualquer página. O hash é
// criptográfico porque o cache é de todos os sites: um script que colidisse com o de outro site
// rodaria no lugar dele, na origem dele.
type Entrada = {
	js: string | Uint8Array;
	base: string | null;
	prefixo: string;
};

const TETO_DA_MEMORIA = 32 * 1024 * 1024;
const naMemoria = new Map<string, Entrada>();
let tamanhoDaMemoria = 0;

function lembrar(chave: string, entrada: Entrada) {
	const tamanho = entrada.js.length;
	if (tamanho > TETO_DA_MEMORIA / 4) return;
	const anterior = naMemoria.get(chave);
	if (anterior) {
		naMemoria.delete(chave);
		tamanhoDaMemoria -= anterior.js.length;
	}
	naMemoria.set(chave, entrada);
	tamanhoDaMemoria += tamanho;
	while (tamanhoDaMemoria > TETO_DA_MEMORIA) {
		const [velha, saindo] = naMemoria.entries().next().value!;
		naMemoria.delete(velha);
		tamanhoDaMemoria -= saindo.js.length;
	}
}

/**
 * A saída da entrada para o quadro que pede, ou `null` quando ela não serve a ele. Os dois prefixos
 * têm de ter o mesmo comprimento, porque o mapa de posições conta caracteres da saída.
 */
function servir(entrada: Entrada, prefixo: string, base: string): string | Uint8Array | null {
	if (entrada.base !== null && entrada.base !== base) return null;
	if (entrada.prefixo === prefixo) return entrada.js;
	if (typeof entrada.js !== "string" || entrada.prefixo.length !== prefixo.length) return null;

	return entrada.js.replaceAll(entrada.prefixo, prefixo);
}

// ─── em disco ───────────────────────────────────────────────────────────────────────────────

// O nome do cache muda com o build e com o wasm: um rewriter novo não responde com a saída do velho.
const NOME_EM_DISCO = "$scramjet$rewrites:";
const TETO_DE_ENTRADAS = 1500;
const PODA_A_CADA = 100;
// Um script menor que isto se reescreve em menos tempo do que o disco leva para responder.
const MINIMO_PARA_O_DISCO = 16 * 1024;

let disco: Promise<Cache | null> | undefined;
let gravacoes = 0;

async function abrirDisco(): Promise<Cache | null> {
	const wasm = wasmDoRewriter();
	if (typeof caches === "undefined" || !wasm) return null;
	try {
		const atual = NOME_EM_DISCO + [COMMITHASH, BUILDDATE, await sha256(wasm)].join(":");
		for (const nome of await caches.keys())
			if (nome.startsWith(NOME_EM_DISCO) && nome !== atual) await caches.delete(nome);
		const cache = await caches.open(atual);
		void podar(cache);

		return cache;
	} catch {
		return null;
	}
}

/** Passado o teto, sai o quarto mais antigo: o CacheStorage devolve as chaves na ordem de gravação. */
async function podar(cache: Cache) {
	try {
		const chaves = await cache.keys();
		if (chaves.length <= TETO_DE_ENTRADAS) return;
		const saem = chaves.length - (TETO_DE_ENTRADAS * 3) / 4;
		await Promise.all(chaves.slice(0, saem).map((chave) => cache.delete(chave)));
	} catch {
		// a próxima poda alcança
	}
}

/** Quem mais guarda reescritas e precisa saber que elas foram esquecidas (a oficina de cada controller). */
export const aoEsquecer = new Set<() => void>();

/** Esquece toda reescrita guardada, na memória e em disco. É parte de limpar os dados dos sites. */
export async function esquecerScripts(): Promise<void> {
	for (const avisar of aoEsquecer) avisar();
	naMemoria.clear();
	tamanhoDaMemoria = 0;
	disco = undefined;
	for (const nome of await caches.keys())
		if (nome.startsWith(NOME_EM_DISCO)) await caches.delete(nome);
}

async function lerDoDisco(cache: Cache, endereco: string): Promise<Entrada | null> {
	try {
		const guardada = await cache.match(endereco);
		const prefixo = guardada?.headers.get("x-prefixo");
		if (!guardada || !prefixo) return null;

		return { js: await guardada.text(), base: guardada.headers.get("x-base"), prefixo };
	} catch {
		return null;
	}
}

function gravarNoDisco(cache: Cache, endereco: string, entrada: Entrada) {
	const headers: Record<string, string> = {
		"content-type": "text/javascript; charset=utf-8",
		"x-prefixo": entrada.prefixo,
	};
	if (entrada.base !== null) headers["x-base"] = entrada.base;
	cache.put(endereco, new Response(entrada.js as string, { headers })).catch(() => {});
	if (++gravacoes % PODA_A_CADA === 0) void podar(cache);
}

// ─── a chave ────────────────────────────────────────────────────────────────────────────────

async function sha256(bytes: Uint8Array): Promise<string> {
	const resumo = new Uint8Array(
		await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)
	);
	let hex = "";
	for (const b of resumo) hex += (b < 16 ? "0" : "") + b.toString(16);

	return hex;
}

// O codec é uma função, e o que o identifica é o que ela faz de um endereço fixo.
const SONDA_DO_CODEC = "https://exemplo.invalid/a?b=c#d";

export async function rewriteJsDaRede(
	js: Uint8Array,
	url: string | null,
	context: ScramjetContext,
	meta: URLMeta,
	isModule = false,
	emDisco = false
): Promise<string | Uint8Array> {
	if (!globalThis.crypto?.subtle) return rewriteJs(js, url, context, meta, isModule);

	const flags = flagsDe(context, meta);
	const chave = [
		isModule ? "m" : "s",
		await sha256(js),
		JSON.stringify(context.config.globals),
		Object_keys(flags)
			.filter((flag) => flags[flag])
			.join(","),
		context.interface.codecEncode(SONDA_DO_CODEC),
	].join("\u0000");
	const prefixo = context.prefix.pathname;
	const base = meta.base.href;

	const lembrada = naMemoria.get(chave);
	const daMemoria = lembrada && servir(lembrada, prefixo, base);
	if (lembrada && daMemoria) {
		naMemoria.delete(chave);
		naMemoria.set(chave, lembrada);

		return daMemoria;
	}

	const cache =
		emDisco && js.length >= MINIMO_PARA_O_DISCO ? await (disco ??= abrirDisco()) : null;
	const endereco = cache
		? new URL(
				"/$scramjet$rewrites/" + (await sha256(new TextEncoder().encode(chave))),
				location.href
			).href
		: "";
	if (cache) {
		const lida = await lerDoDisco(cache, endereco);
		const doDisco = lida && servir(lida, prefixo, base);
		if (lida && doDisco) {
			lembrar(chave, lida);

			return doDisco;
		}
	}

	let saida: string | Uint8Array;
	try {
		saida = rewriteJsMapeado(js, url, context, meta, isModule);
	} catch {
		// A falha fica fora do cache e segue o caminho de sempre, com a segunda tentativa e a
		// recusa de rodar o que não se reescreveu.
		return rewriteJs(js, url, context, meta, isModule);
	}

	const { importfn, metafn } = context.config.globals;
	const usaBase =
		isModule ||
		typeof saida !== "string" ||
		saida.includes(importfn + "(") ||
		saida.includes(metafn + "(");
	const entrada = { js: saida, base: usaBase ? base : null, prefixo };
	lembrar(chave, entrada);
	if (cache && typeof saida === "string") gravarNoDisco(cache, endereco, entrada);

	return saida;
}
