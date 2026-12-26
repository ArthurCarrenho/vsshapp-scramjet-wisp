import { ScramjetClient } from "@client/index";
import { prefixoDoPerfil } from "@client/perfil";
import { String } from "@/shared/snapshot";

// As travas (`navigator.locks`) valem para a origem inteira, e todos os sites do motor moram na
// mesma, junto do shell que o carrega. O nome que vai ao navegador leva o perfil e a origem do site
// na frente: um site não espera pela trava de outro, não a rouba com `steal`, e não a lê na lista.
export default function (client: ScramjetClient, _self: Self) {
	const prefixo = () => `${prefixoDoPerfil(client)}${client.urlInterna.origin}@`;

	client.Proxy("LockManager.prototype.request", {
		apply(ctx) {
			if (ctx.args.length < 2) return;
			const nome = String(ctx.args[0]);
			// O navegador recusa um nome que começa por `-`, e o recusa pelo nome do site.
			ctx.args[0] = nome[0] === "-" ? nome : prefixo() + nome;
		},
	});

	client.Proxy("LockManager.prototype.query", {
		apply(ctx) {
			const p = prefixo();
			const doSite = (lista?: LockInfo[]) =>
				(lista ?? [])
					.filter((t) => t.name?.startsWith(p))
					.map((t) => ({ ...t, name: t.name!.slice(p.length) }));
			ctx.return(
				(ctx.call() as Promise<LockManagerSnapshot>).then(({ held, pending }) => ({
					held: doSite(held),
					pending: doSite(pending),
				}))
			);
		},
	});

	client.Trap("Lock.prototype.name", {
		get(ctx) {
			const nome = ctx.get() as string;

			return nome.slice(nome.indexOf("@") + 1);
		},
	});
}
