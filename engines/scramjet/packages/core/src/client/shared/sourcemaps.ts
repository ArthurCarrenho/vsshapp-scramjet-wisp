import {
	Object_defineProperty,
	Number_isSafeInteger,
	Error,
	Array_push,
	Math_max,
	Math_min,
	TextDecoder_decode,
	_Uint8Array,
} from "@/shared/snapshot";
import { base64ParaBytes } from "@/shared/util";
import { SCRAMJETCLIENT, SCRAMJETCLIENTNAME } from "@/symbols";
import { ProxyCtx, ScramjetClient } from "@client/index";
import { registrarDoServiceWorker } from "@client/posicoes";

enum RewriteType {
	Insert = 0,
	Replace = 1,
}

type Rewrite = {
	start: number;
} & (
	| {
			type: RewriteType.Insert;
			size: number;
	  }
	| {
			type: RewriteType.Replace;
			end: number;
			str: string;
	  }
);

/**
 * De cada tag às trocas do script, ou ao mapa como chegou até alguém precisar dele: a maioria dos
 * scripts nunca tem uma função lida como texto.
 */
export type SourceMaps = Record<string, Rewrite[] | string>;

function getEnd(rewrite: Rewrite): number {
	if (rewrite.type === RewriteType.Insert) {
		return rewrite.start + rewrite.size;
	} else if (rewrite.type === RewriteType.Replace) {
		return rewrite.end;
	}
	throw "unreachable";
}

function lerMapa(mapa: ArrayLike<number> | string): Rewrite[] {
	const buf = typeof mapa === "string" ? base64ParaBytes(mapa) : mapa;
	const sourcemap = buf instanceof Uint8Array ? buf : Uint8Array.from(buf);
	const byte = (em: number) => sourcemap[em] ?? 0;
	const u32 = (em: number) =>
		(byte(em) | (byte(em + 1) << 8) | (byte(em + 2) << 16) | (byte(em + 3) << 24)) >>> 0;

	// O mapa se lê depois que o site rodou, e ele pode ter trocado o `push` das listas, o `subarray`
	// dos bytes ou o `decode` do `TextDecoder`: daqui em diante só valem as cópias do motor.
	const rewrites: Rewrite[] = [];

	const rewritelen = u32(0);
	let cursor = 4;
	for (let i = 0; i < rewritelen; i++) {
		const start = u32(cursor);
		cursor += 4;
		const size = u32(cursor);
		cursor += 4;

		const type = byte(cursor) as RewriteType;
		cursor += 1;

		if (type == RewriteType.Insert) {
			Array_push(rewrites, { type, start, size });
		} else if (type == RewriteType.Replace) {
			const end = start + size;

			const oldLen = u32(cursor);
			cursor += 4;

			// Cortado no fim do mapa: um comprimento que passa dele traz só o que existe.
			const ha = Math_min(oldLen, Math_max(0, sourcemap.length - cursor));
			const trecho = new _Uint8Array(ha);
			for (let b = 0; b < ha; b++) trecho[b] = byte(cursor + b);
			const oldStr = TextDecoder_decode(trecho);

			Array_push(rewrites, { type, start, end, str: oldStr });
			cursor += oldLen;
		}
	}

	return rewrites;
}

/** As trocas do script de `tag`, lidas do mapa na primeira vez que alguém precisa delas. */
export function trocasDe(client: ScramjetClient, tag: string): Rewrite[] | undefined {
	const guardado = client.box.sourcemaps[tag];
	if (typeof guardado !== "string") return guardado;

	return (client.box.sourcemaps[tag] = lerMapa(guardado));
}

export const SCRAMTAG = "/*scramtag ";

function extractTag(fn: string): [string, number, number] | null {
	// every function rewritten will have a scramtag comment
	// it will look like this:
	// function name()[possible whitespace]/*scramtag [index] [tag]*/[possible whitespace]{ ... }

	const start = fn.indexOf(SCRAMTAG);
	// no scramtag, probably native function or stolen from scramjet
	if (start === -1) return null;

	const end = fn.indexOf("*/", start);
	if (end === -1) {
		dbg.error("unreachable", fn, start, end);
		throw new Error("unreachable");
	}

	const tag = fn.substring(start + 2, end).split(" ");

	if (
		tag.length !== 3 ||
		tag[0] !== "scramtag" ||
		!Number_isSafeInteger(+tag[1])
	) {
		dbg.error("invalid tag", fn, start, end, tag);
		throw new Error("invalid tag");
	}

	return [tag[2], start, +tag[1]];
}

/**
 * O tratador que o navegador compila de um atributo (`<a onclick="…">`) não leva a marca que aponta
 * para o mapa, porque a função em volta do código é do navegador. O texto dele volta ao do site
 * tirando o embrulho que o reescritor põe em cada nome global.
 */
function semEmbrulho(client: ScramjetClient, texto: string): string {
	const { wrapfn } = client.config.globals;
	if (!texto.startsWith("function on") || !texto.includes(wrapfn)) return texto;

	return texto.split(`${wrapfn}(`).map((parte, i) =>
		i === 0 ? parte : parte.replace(/^([\p{ID_Start}$_][\p{ID_Continue}$]*)\)/u, "$1"),
	).join("");
}

function doUnrewrite(
	client: ScramjetClient,
	ctx: ProxyCtx<"Function.prototype.toString", "apply">
) {
	const stringified: string = ctx.fn.call(ctx.this);

	const extracted = extractTag(stringified);
	if (!extracted) return ctx.return(semEmbrulho(client, stringified));
	const [tag, tagOffset, tagStart] = extracted;

	const fnStart = tagStart - tagOffset;
	const fnEnd = fnStart + stringified.length;
	const rewrites = trocasDe(client, tag);

	if (!rewrites) {
		dbg.warn("failed to get rewrites for tag", tag);

		return ctx.return(stringified);
	}

	let i = 0;
	// skip all rewrites in the file before the fn
	while (i < rewrites.length) {
		if (rewrites[i].start < fnStart) i++;
		else break;
	}

	let end = i;
	while (end < rewrites.length) {
		if (getEnd(rewrites[end]) <= fnEnd) end++;
		else break;
	}
	const fnrewrites = rewrites.slice(i, end);

	let newString = "";
	let lastpos = 0;

	for (const rewrite of fnrewrites) {
		newString += stringified.slice(lastpos, rewrite.start - fnStart);

		if (rewrite.type === RewriteType.Insert) {
			lastpos = rewrite.start + rewrite.size - fnStart;
		} else if (rewrite.type === RewriteType.Replace) {
			newString += rewrite.str;
			lastpos = rewrite.end - fnStart;
		} else {
			throw "unreachable";
		}
	}

	newString += stringified.slice(lastpos);
	newString = newString.replace(`${SCRAMTAG}${tagStart} ${tag}*/`, "");

	return ctx.return(newString);
}

export const enabled = (client: ScramjetClient) =>
	client.flagEnabled("sourcemaps");

export default function (client: ScramjetClient, self: Self) {
	// every script will push a sourcemap
	Object_defineProperty(self, client.config.globals.pushsourcemapfn, {
		value: (mapa: Array<number> | string, tag: string, linha?: number, coluna?: number) => {
			// const before = performance.now();
			// O service worker manda o mapa em base64; o cache de reescrita do cliente, como array.
			// A mesma reescrita pedida de novo (o cache de `rewriters/js.ts`) traz a mesma tag, e o
			// mapa dela já está registrado.
			client.box.sourcemaps[tag] ??= typeof mapa === "string" ? mapa : lerMapa(mapa);
			client.box.mapas.ultimaTag = tag;
			// A chamada que o service worker escreveu no começo do script diz qual script é este.
			if (linha !== -1 && client.flagEnabled("cleanErrors"))
				registrarDoServiceWorker(client, mapa, tag, linha ?? 1, coluna ?? 0);
			// if (client.flagEnabled("rewriterLogs")) {
			// 	dbg.time(client.meta, before, `scramtag parse for ${tag}`);
			// }
		},
		enumerable: false,
		writable: false,
		configurable: false,
	});

	// when we rewrite javascript it will make function.toString leak internals
	// this can lead to double rewrites which is bad
	client.Proxy("Function.prototype.toString", {
		apply(ctx) {
			const dinamica = client.box.fontesDinamicas.get(ctx.this);
			if (dinamica !== undefined) return ctx.return(dinamica);
			if (client.box.unproxy.has(ctx.this)) {
				// toString is being called on a proxy of a native function
				// `this` will then be the proxy, which has the wrong [[SourceText]]
				// unproxy so it passes through
				ctx.this = client.box.unproxy.get(ctx.this)!;
				// vssh fork: o alvo pode ser outro invólucro registrado (o `open` que o ambiente
				// troca, envolvido de novo pelo cliente); desce até a nativa.
				for (let i = 0; i < 8 && client.box.unproxy.has(ctx.this); i++)
					ctx.this = client.box.unproxy.get(ctx.this)!;
				// since we know it's a native function, no need to unrewrite
				return;
			}
			// const before = performance.now();
			doUnrewrite(client, ctx);
			// dbg.time(client.meta, before, `scramtag unrewrite for ${ctx.fn.name}`);
		},
	});
}
