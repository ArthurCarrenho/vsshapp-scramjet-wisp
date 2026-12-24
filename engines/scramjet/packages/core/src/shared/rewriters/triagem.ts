// vssh fork: a triagem de um trecho de HTML antes da reescrita (do Scramjet, `fragmentscan.ts`).
import { String_charCodeAt, String_fromCharCode } from "../snapshot";

/**
 * `s[de..ate)` com as letras ASCII em minúsculas e o resto intocado, que é como o analisador de HTML
 * compara nomes. O `toLowerCase` faria do sinal de Kelvin um `k`.
 */
function minusculasAscii(s: string, de: number, ate: number): string {
	let saida = "";
	for (let i = de; i < ate; i++) {
		const c = String_charCodeAt(s, i);
		saida += String_fromCharCode(c >= 0x41 && c <= 0x5a ? c + 0x20 : c);
	}

	return saida;
}

const ESPACO = 1;
const COMECA = 2;
const TERMINA = 4;
// Pelo código do caractere: se ele é espaço, se um nome de atributo pode vir depois dele, e se ele
// encerra um nome. Todo espaço faz os dois.
const classes = new Uint8Array(128);
for (const c of [9, 10, 11, 12, 13, 32]) classes[c] = ESPACO | COMECA | TERMINA;
classes[0x2f /* / */] = COMECA | TERMINA;
classes[0x22 /* " */] = COMECA;
classes[0x27 /* ' */] = COMECA;
classes[0x3e /* > */] = TERMINA;
classes[0x3d /* = */] = TERMINA;

/** `<nome` em `em`, em qualquer caixa, seguido de espaço, `/`, `>` ou do fim. */
function tagEm(html: string, em: number, nome: string): boolean {
	const fim = em + 1 + nome.length;
	if (fim > html.length || minusculasAscii(html, em + 1, fim) !== nome) return false;
	if (fim === html.length) return true;
	const c = String_charCodeAt(html, fim);

	return c < 128 && ((classes[c] & ESPACO) !== 0 || c === 0x2f || c === 0x3e);
}

/**
 * Se `html` traz um atributo de `nomes` (em minúsculas, o maior com `maior` letras), um `<script>`
 * ou um `<style>`.
 *
 * O nome de uma tag e o de um atributo não têm escape em HTML: um atributo que o navegador acharia
 * está escrito por extenso no texto. O que só se parece com um conta também, e o custo do engano é a
 * reescrita de sempre. A varredura é à mão porque uma `RegExp` que casa deixa o trecho em
 * `RegExp.input` e `RegExp.$1`, que o site lê.
 */
export function trazAlgumNome(
	html: string,
	nomes: { has(nome: string): boolean },
	maior: number
): boolean {
	const tamanho = html.length;
	let podeComecar = true;
	for (let i = 0; i < tamanho; i++) {
		const c = String_charCodeAt(html, i);
		if (c === 0x3c /* < */ && (tagEm(html, i, "script") || tagEm(html, i, "style"))) return true;
		if (podeComecar) {
			let j = i;
			while (j < tamanho && j - i <= maior) {
				const d = String_charCodeAt(html, j);
				if (d < 128 && classes[d] & TERMINA) break;
				j++;
			}
			if (j > i && j - i <= maior && nomes.has(minusculasAscii(html, i, j))) return true;
		}
		podeComecar = c < 128 && (classes[c] & COMECA) !== 0;
	}

	return false;
}
