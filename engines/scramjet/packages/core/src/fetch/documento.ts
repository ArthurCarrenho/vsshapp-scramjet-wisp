import type { StreamingHtmlRewriter } from "@rewriters/html";
import { sniffEncoding } from "@/shared/sniffEncoding";
import { _TextDecoder, TextEncoder_encode } from "@/shared/snapshot";
import type { MedidaDoCorpo } from "./fetch";

// Um documento que chega inteiro dentro destes dois limites sai inteiro, com o tamanho do corpo
// original já conhecido quando os cabeçalhos saem (ver `marcarRede` em `fetch.ts`). É o caso de uma
// página pequena, como a de um desafio anti-robô, que não ganharia nada com o fluxo.
const ESPERA_PELO_INTEIRO_BYTES = 64 * 1024;
const ESPERA_PELO_INTEIRO_MS = 120;

// O máximo de um documento reescrito de uma vez. Um corpo que sai do cache chega num pedaço só, e a
// página é analisada na thread que o reescreve: a reescrita de um documento de 7 MB de uma vez
// seguraria a primeira pintura até o último byte.
const FATIA_DA_REESCRITA = 64 * 1024;

function juntar(pedacos: Uint8Array[]): Uint8Array {
	let total = 0;
	for (const p of pedacos) total += p.byteLength;
	const junto = new Uint8Array(total);
	let pos = 0;
	for (const p of pedacos) {
		junto.set(p, pos);
		pos += p.byteLength;
	}

	return junto;
}

/**
 * vssh fork: o corpo de um documento, reescrito enquanto chega.
 *
 * Resolve quando há o que mandar: um corpo que falha antes disso falha o fetch, e quem chamou ainda
 * pode responder com outra coisa. Uma falha depois disso corta o documento onde a reescrita parou, e
 * nada segue sem reescrita.
 */
export async function reescreverDocumento(
	corpo: ReadableStream<Uint8Array>,
	contentType: string | null,
	rewriter: StreamingHtmlRewriter,
	medida?: MedidaDoCorpo
): Promise<ReadableStream<Uint8Array> | string> {
	const leitor = corpo.getReader();
	const comeco: Uint8Array[] = [];
	let tamanho = 0;
	// A leitura em curso, que a espera pode deixar para o fluxo terminar.
	let lendo: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
	let prazo: Promise<null> | null = null;

	while (tamanho < ESPERA_PELO_INTEIRO_BYTES) {
		lendo ??= leitor.read();
		const lido: ReadableStreamReadResult<Uint8Array> | null = prazo
			? await Promise.race([lendo, prazo])
			: await lendo;
		// A codificação se decide pelos primeiros 1024 bytes, e o fluxo não começa sem eles.
		if (lido === null) {
			if (tamanho >= 1024) break;
			prazo = null;
			continue;
		}
		lendo = null;
		if (lido.done) {
			const bytes = juntar(comeco);
			if (medida) medida.tamanho = bytes.byteLength;
			const texto = new _TextDecoder(sniffEncoding(bytes, contentType)).decode(bytes);

			return rewriter.write(texto) + rewriter.end();
		}
		comeco.push(lido.value);
		tamanho += lido.value.byteLength;
		prazo ??= new Promise((ok) => setTimeout(() => ok(null), ESPERA_PELO_INTEIRO_MS));
	}

	const decoder = new _TextDecoder(sniffEncoding(juntar(comeco), contentType));

	/** O próximo pedaço do corpo, com no máximo uma fatia; `null` no fim dele. */
	const proximo = async (): Promise<Uint8Array | null> => {
		let pedaco = comeco.shift();
		if (!pedaco) {
			const { done, value } = await (lendo ?? leitor.read());
			lendo = null;
			if (done) return null;
			pedaco = value;
		}
		if (pedaco.byteLength > FATIA_DA_REESCRITA) {
			comeco.unshift(pedaco.subarray(FATIA_DA_REESCRITA));
			pedaco = pedaco.subarray(0, FATIA_DA_REESCRITA);
		}

		return pedaco;
	};

	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				for (;;) {
					const pedaco = await proximo();
					const texto = pedaco
						? rewriter.write(decoder.decode(pedaco, { stream: true }))
						: rewriter.write(decoder.decode()) + rewriter.end();
					if (texto) controller.enqueue(TextEncoder_encode(texto));
					if (!pedaco) controller.close();
					if (texto || !pedaco) return;
				}
			} catch (erro) {
				leitor.cancel(erro).catch(() => {});
				throw erro;
			}
		},
		cancel(motivo) {
			return leitor.cancel(motivo);
		},
	});
}

// O navegador desenha o documento a cada pedaço que recebe, e o custo de cada desenho cresce com o
// que já chegou. Aos pedaços de 64 KB, um artigo de 2 MB sairia do cache em mais de cem desenhos, e
// o último byte esperaria por todos. O primeiro lote sai na hora, para a página aparecer; os
// seguintes se espaçam cada vez mais, até o teto.
const PRIMEIRO_INTERVALO_MS = 100;
const MAIOR_INTERVALO_MS = 800;
// O que se junta num lote, e o que espera do outro lado antes de a leitura do corpo parar.
const MAIOR_LOTE = 4 * 1024 * 1024;

/** O mesmo fluxo, em lotes. Lê adiantado, e por isso é para o Worker, onde ler não custa à página. */
export function emLotes(corpo: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
	const leitor = corpo.getReader();
	let lote: Uint8Array[] = [];
	let tamanho = 0;
	let intervalo = 0;
	let ultimo = 0;
	let relogio: ReturnType<typeof setTimeout> | null = null;
	let acabou = false;
	let retomar: (() => void) | null = null;

	return new ReadableStream<Uint8Array>(
		{
			start(controller) {
				const mandar = () => {
					if (relogio !== null) clearTimeout(relogio);
					relogio = null;
					if (acabou || !tamanho) return;
					controller.enqueue(juntar(lote));
					lote = [];
					tamanho = 0;
					ultimo = performance.now();
					intervalo = intervalo
						? Math.min(intervalo * 2, MAIOR_INTERVALO_MS)
						: PRIMEIRO_INTERVALO_MS;
				};
				(async () => {
					try {
						for (;;) {
							const { done, value } = await leitor.read();
							if (acabou) return;
							if (done) break;
							lote.push(value);
							tamanho += value.byteLength;
							const falta = ultimo + intervalo - performance.now();
							if (falta <= 0 || tamanho > MAIOR_LOTE) mandar();
							else relogio ??= setTimeout(mandar, falta);
							// Com a fila cheia, o `pull` vem quando o outro lado a esvazia.
							if ((controller.desiredSize ?? 0) < -MAIOR_LOTE)
								await new Promise<void>((ok) => (retomar = ok));
						}
						mandar();
						acabou = true;
						controller.close();
					} catch (erro) {
						// O que já se reescreveu vai antes do erro, que corta o documento ali.
						if (acabou) return;
						mandar();
						acabou = true;
						controller.error(erro);
					}
				})();
			},
			pull() {
				retomar?.();
				retomar = null;
			},
			cancel(motivo) {
				acabou = true;
				if (relogio !== null) clearTimeout(relogio);
				retomar?.();

				return leitor.cancel(motivo);
			},
		},
		{ highWaterMark: 1, size: (pedaco) => pedaco.byteLength }
	);
}
