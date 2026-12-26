import type { ScramjetClient } from "@client/index";
import { Error } from "@/shared/snapshot";

const capturar = (Error as any).captureStackTrace as (alvo: object) => void;

/**
 * vssh fork: a `DOMException` que o navegador lançaria no lugar do motor.
 *
 * A exceção que o Blink lança leva a pilha de quem chamou, numa propriedade `stack` própria. A que
 * nasce do construtor não tem `stack`, e a página que confere a recusa lê `undefined` onde o Chrome
 * escreve `SecurityError: …`. O `captureStackTrace` é o que o Blink faz com a dele, e os quadros do
 * motor saem na formatação, como em toda pilha (ver `shared/error.ts`).
 */
export function excecaoDoNavegador(client: ScramjetClient, mensagem: string, nome: string) {
	const excecao = new client.global.DOMException(mensagem, nome);
	try {
		capturar(excecao);
	} catch {}

	return excecao;
}

/** O erro do navegador com o endereço do site onde a mensagem traz o do motor. */
export function comEnderecoDoSite(client: ScramjetClient, erro: any) {
	const prefixo = client.context.prefix.href;
	const mensagem = erro?.message;
	if (typeof mensagem !== "string" || !mensagem.includes(prefixo)) return erro;
	const doSite = mensagem
		.split(prefixo)
		.map((parte, i) => (i ? parte.replace(/^[^\s'"]+/, (fim) => client.unrewriteUrl(prefixo + fim)) : parte))
		.join("");

	return excecaoDoNavegador(client, doSite, erro.name);
}
