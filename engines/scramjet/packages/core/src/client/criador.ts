import { SCRAMJETCLIENT } from "@/symbols";
import type { ScramjetClient } from "@client/index";

/**
 * O cliente do documento que criou este, quando este é um `about:blank` ou um `about:srcdoc`: o do
 * quadro de cima, e na falta dele o de quem abriu a janela. Do criador vêm a base dos endereços
 * relativos, o `referrer` e o `domain`, como no HTML. `null` para um documento com endereço próprio.
 */
export function criadorDe(client: ScramjetClient): ScramjetClient | null {
	if (client.urlInterna.protocol !== "about:") return null;
	const janela = client.global as any;
	for (const outra of [janela.parent, janela.opener]) {
		try {
			if (outra && outra !== janela && outra[SCRAMJETCLIENT]) return outra[SCRAMJETCLIENT];
		} catch {
			// de outra origem: daqui não se lê
		}
	}

	return null;
}
