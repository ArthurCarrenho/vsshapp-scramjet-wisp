import { ScramjetClient } from "@client/index";
import { recusarOpaca } from "@client/opaca";

export default function (client: ScramjetClient, self: Self) {
	const temLoja = typeof (self as any).CookieStore === "function";
	// O `change` da `cookieStore` sai depois da escrita, numa tarefa, com o que mudou e o que saiu.
	const avisar = (antes: ReturnType<typeof lista>, depois: ReturnType<typeof lista>) => {
		const Evento = (self as any).CookieChangeEvent;
		const loja = (self as any).cookieStore;
		if (!Evento || !loja) return;
		const chave = (c: (typeof antes)[number]) => `${c.domain}@${c.path}@${c.name}`;
		const velhos = new Map(antes.map((c) => [chave(c), c]));
		const mudou = depois.filter((c) => velhos.get(chave(c)) !== c);
		const novos = new Set(depois.map(chave));
		const saiu = antes.filter((c) => !novos.has(chave(c)));
		if (!mudou.length && !saiu.length) return;
		const evento = new Evento("change", {
			changed: mudou.map(item),
			deleted: saiu.map((c) => ({ ...item(c), value: undefined })),
		});
		client.natives.call("setTimeout", self, () => client.natives.call("EventTarget.prototype.dispatchEvent", loja, evento), 0);
	};
	const lista = () => client.context.cookieJar.listar(client.urlInterna, true);
	const gravar = (value: string) => {
		const antes = temLoja ? lista() : [];
		client.context.cookieJar.setCookies(value, client.urlInterna);
		if (temLoja) avisar(antes, lista());
		client.init.sendSetCookie([
			{
				url: client.urlInterna,
				cookie: value,
			},
		]);
	};

	client.Trap("Document.prototype.cookie", {
		get() {
			recusarOpaca(client, "Failed to read the 'cookie' property from 'Document'", "cookie");
			return client.context.cookieJar.getCookies(client.urlInterna, true);
		},
		set(ctx, value: string) {
			recusarOpaca(client, "Failed to set the 'cookie' property on 'Document'", "cookie");
			gravar(value);
		},
	});

	// ─── cookieStore pelo mesmo jar ───────────────────────────────────────────────────────
	//
	// O `cookieStore` nativo fala com o cookie jar do navegador, que guarda os cookies da
	// origem do motor. Os cookies da página proxiada moram no jar do Scramjet, e por isso cada
	// método nativo é trocado por um que lê e escreve nele, pelo mesmo caminho do
	// `document.cookie`. O objeto, o protótipo e o `toString` dos métodos continuam os do
	// navegador: um Chrome sem `cookieStore` é um Chrome que não existe, e o desafio do
	// Cloudflare grava cookie por ele.
	if (!temLoja) return;

	const item = (c: ReturnType<typeof lista>[number]) => ({
		domain: c.hostOnly || !c.domain ? null : c.domain.replace(/^\./, ""),
		expires: c.expires ?? null,
		name: c.name,
		partitioned: false,
		path: c.path ?? "/",
		sameSite: (c.sameSite ?? "lax").toLowerCase(),
		secure: !!c.secure,
		value: c.value,
	});
	const filtro = (args: any[]) => {
		const a = args[0];
		if (a === undefined) return null;
		if (typeof a === "object" && a !== null) return a.name ?? null;
		return String(a);
	};
	const ler = (args: any[]) => {
		const nome = filtro(args);
		const todos = lista();
		return nome === null ? todos : todos.filter((c) => c.name === nome);
	};
	const montar = (o: any) => {
		let s = `${o.name ?? ""}=${o.value ?? ""}`;
		if (o.expires !== undefined && o.expires !== null)
			s += `; Expires=${new Date(o.expires).toUTCString()}`;
		if (o.domain) s += `; Domain=${o.domain}`;
		s += `; Path=${o.path ?? "/"}`;
		s += `; SameSite=${o.sameSite ?? "strict"}`;
		s += "; Secure";
		if (o.partitioned) s += "; Partitioned";
		return s;
	};
	const tentar = (ctx: any, fn: () => any) => {
		try {
			ctx.return(Promise.resolve(fn()));
		} catch (e) {
			ctx.return(Promise.reject(e));
		}
	};

	client.Proxy("CookieStore.prototype.get", {
		apply(ctx) {
			tentar(ctx, () => {
				const c = ler(ctx.args)[0];
				return c ? item(c) : null;
			});
		},
	});
	client.Proxy("CookieStore.prototype.getAll", {
		apply(ctx) {
			tentar(ctx, () => ler(ctx.args).map(item));
		},
	});
	client.Proxy("CookieStore.prototype.set", {
		apply(ctx) {
			tentar(ctx, () => {
				const a = ctx.args[0];
				const o =
					typeof a === "object" && a !== null
						? a
						: { name: String(a), value: String(ctx.args[1]) };
				if (ctx.args.length < 1 || (typeof a !== "object" && ctx.args.length < 2))
					throw new TypeError(
						"Failed to execute 'set' on 'CookieStore': 2 arguments required, but only " +
							ctx.args.length +
							" present."
					);
				gravar(montar(o));
				return undefined;
			});
		},
	});
	client.Proxy("CookieStore.prototype.delete", {
		apply(ctx) {
			tentar(ctx, () => {
				const a = ctx.args[0];
				const o = typeof a === "object" && a !== null ? a : { name: String(a) };
				gravar(montar({ ...o, value: "", expires: 0 }));
				return undefined;
			});
		},
	});
}
