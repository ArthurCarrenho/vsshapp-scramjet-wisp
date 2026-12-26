import { ScramjetClient } from "@client/index";
import { prefixoDoPerfil } from "@client/perfil";
import { recusarOpaca } from "@client/opaca";
import { origemDe } from "@client/janela-cruzada";
import {
	Object_keys,
	Reflect_get,
	Reflect_getPrototypeOf,
	Reflect_has,
	Reflect_ownKeys,
	Reflect_set,
	String,
	_URL, _ProxyNativo } from "@/shared/snapshot";

// Toda leitura do storage pergunta a partição, e a origem quase nunca muda entre duas delas.
let ultimaParticao: [string, string] = ["", ""];

/**
 * O prefixo que separa, no storage da origem do motor, as chaves de cada site: o perfil (ver
 * `perfil.ts`), o host da origem que o site vê, mais `@`. Um quadro `about:blank` ou `srcdoc` herda a origem de quem o criou, e
 * usa a partição dela: uma página que lê `iframe.contentWindow.localStorage` acha os próprios
 * dados, e o evento `storage` de uma escrita chega ao quadro que o Chrome avisaria.
 */
export function particaoDoStorage(client: ScramjetClient, self: any): string {
	try {
		const origem = origemDe(self);
		if (origem) {
			if (ultimaParticao[0] !== origem)
				ultimaParticao = [origem, prefixoDoPerfil(client) + new _URL(origem).host + "@"];

			return ultimaParticao[1];
		}
	} catch {}

	return prefixoDoPerfil(client) + client.urlInterna.host + "@";
}

export default function (client: ScramjetClient, self: Self) {
	const particao = () => particaoDoStorage(client, self);
	const chavesDe = (target: Storage, p: string) =>
		Object_keys(target).filter((k) => k.startsWith(p));
	// O que o próprio `Storage` tem (os métodos, `length`, o que vem de `Object.prototype`) vence
	// uma chave guardada com o mesmo nome, como no navegador.
	const doPrototipo = (target: Storage, prop: string) =>
		Reflect_has(Reflect_getPrototypeOf(target)!, prop);

	// `localStorage.top` chega aqui com o nome que o reescritor deu.
	const base = client.config.globals.wrappropertybase;
	const doSite = (prop: string) => (prop.startsWith(base) ? prop.slice(base.length) : prop);

	const ler = (area: Storage, chave: string): string | null =>
		client.natives.call("Storage.prototype.getItem", area, chave);
	const gravar = (area: Storage, chave: string, valor: any) =>
		client.natives.call("Storage.prototype.setItem", area, chave, valor);
	const apagar = (area: Storage, chave: string) =>
		client.natives.call("Storage.prototype.removeItem", area, chave);

	// Os métodos moram no `Storage.prototype`, como no Chrome: a página os lê de lá, os chama com
	// `call` sobre o `localStorage` e troca um deles para vigiar o que se grava. A chamada sem os
	// argumentos que o navegador exige vai a ele como veio, e o TypeError é o dele.
	const { areas } = client.box;
	const metodos: Record<string, [number, (area: Storage, p: string, args: any[]) => unknown]> = {
		getItem: [1, (area, p, args) => ler(area, p + args[0])],
		setItem: [2, (area, p, args) => gravar(area, p + args[0], args[1])],
		removeItem: [1, (area, p, args) => apagar(area, p + args[0])],
		clear: [
			0,
			(area, p) => {
				for (const k of chavesDe(area, p)) apagar(area, k);
			},
		],
		key: [
			1,
			(area, p, args) => {
				const k = chavesDe(area, p)[args[0] >>> 0];

				return k === undefined ? null : k.substring(p.length);
			},
		],
	};
	for (const nome of Object_keys(metodos)) {
		const [exigidos, faz] = metodos[nome];
		client.Proxy(`Storage.prototype.${nome}`, {
			apply(ctx) {
				const area = areas.get(ctx.this);
				if (!area) return;
				ctx.return(
					ctx.args.length < exigidos
						? ctx.fn.apply(area.nativo, ctx.args)
						: faz(area.nativo, area.particao(), ctx.args)
				);
			},
		});
	}
	client.Trap("Storage.prototype.length", {
		get(ctx) {
			const area = areas.get(ctx.this);

			return area ? chavesDe(area.nativo, area.particao()).length : ctx.get();
		},
	});

	const handler: ProxyHandler<Storage> = {
		get(target, nome, receptor) {
			if (typeof nome === "symbol") return Reflect_get(target, nome);
			const prop = doSite(nome);
			if (doPrototipo(target, prop)) return Reflect_get(Reflect_getPrototypeOf(target)!, prop, receptor);
			// Uma chave que não existe lida como propriedade é `undefined`; `null` é a resposta do
			// `getItem`.
			const valor = ler(target, particao() + prop);

			return valor === null ? undefined : valor;
		},

		set(target, prop, value) {
			if (typeof prop === "symbol") return Reflect_set(target, prop, value);
			gravar(target, particao() + doSite(prop), value);

			return true;
		},

		deleteProperty(target, prop) {
			if (typeof prop === "symbol") return Reflect.deleteProperty(target, prop);
			apagar(target, particao() + prop);

			return true;
		},

		has(target, prop) {
			if (typeof prop === "symbol") return Reflect_has(target, prop);

			return ler(target, particao() + doSite(prop)) !== null || doPrototipo(target, doSite(prop));
		},

		ownKeys(target) {
			const p = particao();

			return Reflect_ownKeys(target)
				.filter((f) => typeof f === "string" && f.startsWith(p))
				.map((f) => (f as string).substring(p.length));
		},

		getOwnPropertyDescriptor(target, property) {
			if (typeof property === "symbol") return undefined;
			const valor = ler(target, particao() + property);
			if (valor === null) return undefined;

			return { value: valor, enumerable: true, configurable: true, writable: true };
		},

		defineProperty(target, property, attributes) {
			if (typeof property === "symbol") return false;
			gravar(target, particao() + property, String(attributes.value));

			return true;
		},
	};

	const localStorageProxy = new _ProxyNativo(self.localStorage, handler);
	const sessionStorageProxy = new _ProxyNativo(self.sessionStorage, handler);
	areas.set(localStorageProxy, { nativo: self.localStorage, particao });
	areas.set(sessionStorageProxy, { nativo: self.sessionStorage, particao });

	// vssh fork: os dois continuam acessores do global, como no Chrome, e o getter de cada um se
	// apresenta como o nativo (ver `RawTrap`). Uma propriedade de dado no lugar deles aparece em
	// `Object.getOwnPropertyDescriptor(window, "localStorage")`.
	client.Trap("localStorage", {
		get() {
			recusarOpaca(client, "Failed to read the 'localStorage' property from 'Window'", "storage");
			return localStorageProxy;
		},
	});
	client.Trap("sessionStorage", {
		get() {
			recusarOpaca(client, "Failed to read the 'sessionStorage' property from 'Window'", "storage");
			return sessionStorageProxy;
		},
	});
}
