import { ScramjetClient } from "@client/index";
import {
	Object_defineProperty,
	Object_getOwnPropertyDescriptor,
	Reflect_apply,
	Reflect_getPrototypeOf,
	Reflect_ownKeys,
	Reflect_setPrototypeOf,
} from "@/shared/snapshot";
import { cobrir } from "@client/shared/proto";

// vssh fork: os objetos sem protótipo.
//
// O reescritor troca `o.location` por `o.$scramjet__location`, e quem responde por esse nome é um
// acessor do `Object.prototype` (ver `wrap.ts`). Um `Object.create(null)` não o tem: a escrita cria
// uma chave com o nome do motor, que sai no `Object.keys` e no `JSON.stringify`, e a leitura de uma
// chave que entrou por um nome calculado devolve `undefined`. É a forma que uma biblioteca de query
// string, o GraphQL e o VS Code usam para um dicionário.
//
// Esses objetos recebem um protótipo do motor, que tem só os acessores, e quem pergunta o
// protótipo ouve `null`. O conjunto dos protótipos mora na caixa que os realms dividem, porque uma
// página pergunta pelo objeto de outro quadro.
//
// O reescritor escreve o protótipo no literal `{ __proto__: null }`, passa por aqui a expressão
// regular literal que dá um desses nomes a um grupo, e exporta com os dois nomes o que um módulo
// chama assim (ver `rewriter/js/src/visitor.rs`). Fica de fora a expressão montada em
// `new RegExp(texto)`.

const NOMES = ["location", "parent", "top", "eval", "prepareStackTrace"];

export const order = 5;
export default function (client: ScramjetClient, self: GlobalThis) {
	const base = client.config.globals.wrappropertybase;
	const nulo = self.Object.create(null);
	for (const nome of NOMES)
		Object_defineProperty(
			nulo,
			base + nome,
			Object_getOwnPropertyDescriptor(self.Object.prototype, base + nome)!
		);
	const { nulos } = client.box;
	nulos.add(nulo);

	const { exec } = self.RegExp.prototype;
	const matchAll = self.RegExp.prototype[Symbol.matchAll];
	const proxima = Reflect_getPrototypeOf("".matchAll(/a/g))!["next"];
	const comGrupos = (resultado: RegExpExecArray | null) => {
		if (resultado?.groups) Reflect_setPrototypeOf(resultado.groups, nulo);
		if (resultado?.indices?.groups) Reflect_setPrototypeOf(resultado.indices.groups, nulo);

		return resultado;
	};
	const propria = (dono: object, nome: PropertyKey, value: unknown) =>
		Object_defineProperty(dono, nome, { value, writable: true, configurable: true });
	Object_defineProperty(client.wrapfn, "nulo", { value: nulo });
	Object_defineProperty(client.wrapfn, "regexp", {
		value(re: RegExp) {
			propria(re, "exec", function (this: RegExp, texto: string) {
				return comGrupos(Reflect_apply(exec, this, [texto]));
			});
			// O `matchAll` procura com uma cópia da expressão, que não leva o `exec` acima.
			propria(re, Symbol.matchAll, function (this: RegExp, texto: string) {
				const achados = Reflect_apply(matchAll, this, [texto]);
				propria(achados, "next", () => {
					const passo = Reflect_apply(proxima, achados, []);
					comGrupos(passo.value ?? null);

					return passo;
				});

				return achados;
			});

			return re;
		},
	});

	// O objeto dos exports de um WebAssembly nasce congelado e sem protótipo. O que exporta um destes
	// nomes sai numa cópia igual, com o protótipo do motor.
	const copias = new WeakMap<object, object>();
	client.Trap("WebAssembly.Instance.prototype.exports", {
		get(ctx) {
			const exportados = ctx.get() as object;
			let copia = copias.get(exportados);
			if (!copia) {
				const chaves = Reflect_ownKeys(exportados) as string[];
				copia = exportados;
				if (chaves.some((k) => NOMES.includes(k))) {
					copia = self.Object.create(nulo) as object;
					for (const k of chaves)
						Object_defineProperty(copia, k, { value: exportados[k], enumerable: true });
					Object.freeze(copia);
				}
				copias.set(exportados, copia);
			}

			return copia;
		},
	});

	// O protótipo que `alvo` recebe no lugar de `null`. Um objeto congelado sem protótipo só aceita o
	// `null` que ele já tem.
	const trocado = (alvo: unknown) => {
		try {
			return Reflect_getPrototypeOf(alvo as object) === null ? null : nulo;
		} catch {
			return null;
		}
	};

	// Um Proxy leve, sem o contexto que o `client.Proxy` monta a cada chamada: são funções que um
	// site chama aos milhares.
	const trocar = (
		dono: any,
		nome: string,
		apply: (alvo: any, isto: any, args: any[]) => unknown
	) => {
		const nativa = dono[nome];
		if (typeof nativa !== "function") return;
		const proxy = cobrir(client, nativa, { apply });
		client.box.unproxy.set(proxy, nativa);
		Object_defineProperty(dono, nome, { value: proxy });
	};

	trocar(self.Object, "create", (alvo, isto, args) => {
		if (args[0] === null) args[0] = nulo;

		return Reflect_apply(alvo, isto, args);
	});
	for (const dono of [self.Object, self.Reflect]) {
		trocar(dono, "getPrototypeOf", (alvo, isto, args) => {
			const proto = Reflect_apply(alvo, isto, args);

			return proto !== null && nulos.has(proto) ? null : proto;
		});
		trocar(dono, "setPrototypeOf", (alvo, isto, args) => {
			if (args.length > 1 && args[1] === null) args[1] = trocado(args[0]);

			return Reflect_apply(alvo, isto, args);
		});
	}
	trocar(self.Object, "groupBy", (alvo, isto, args) => {
		const grupos = Reflect_apply(alvo, isto, args) as object;
		Reflect_setPrototypeOf(grupos, nulo);

		return grupos;
	});
}
