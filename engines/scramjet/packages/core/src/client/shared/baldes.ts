import { ScramjetClient } from "@client/index";
import { String } from "@/shared/snapshot";

// Um balde de `navigator.storageBuckets` tem os próprios bancos, caches e arquivos, fora dos nomes
// que o motor separa por site. O nome de um balde só aceita minúsculas, números, `-` e `_`, com
// menos de 64 letras, e por isso a origem entra nele como um resumo. O perfil vai em claro na frente
// (`0` é o padrão), para quem apaga um perfil achar os baldes dele (`apagarPerfil` no controller).

/** Um resumo de 64 bits do texto (dois FNV-1a de bases diferentes), em base 36. */
function resumo(texto: string): string {
	const um = (base: number) => {
		let h = base;
		for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);

		return (h >>> 0).toString(36);
	};

	return `${um(0x811c9dc5)}-${um(0x2f0b4c47)}`;
}

export default function (client: ScramjetClient, _self: Self) {
	const prefixo = () => `${client.context.config.perfil || "0"}_${resumo(client.urlInterna.origin)}_`;

	for (const metodo of ["open", "delete"])
		client.Proxy(`StorageBucketManager.prototype.${metodo}`, {
			apply(ctx: { args: any[] }) {
				if (!ctx.args.length) return;
				const nome = String(ctx.args[0]);
				// Um nome que o navegador recusa vai como veio, e volta recusado pelo nome do site. O
				// primeiro caractere é o que ele mais restringe, e o prefixo o esconderia.
				ctx.args[0] = /^[a-z0-9][a-z0-9_-]*$/.test(nome) ? prefixo() + nome : nome;
			},
		});

	client.Proxy("StorageBucketManager.prototype.keys", {
		apply(ctx) {
			const p = prefixo();
			ctx.return(
				(ctx.call() as Promise<string[]>).then((nomes) =>
					nomes.filter((n) => n.startsWith(p)).map((n) => n.slice(p.length))
				)
			);
		},
	});

	client.Trap("StorageBucket.prototype.name", {
		get(ctx) {
			const nome = ctx.get() as string;
			const p = prefixo();

			return nome.startsWith(p) ? nome.slice(p.length) : nome;
		},
	});
}
