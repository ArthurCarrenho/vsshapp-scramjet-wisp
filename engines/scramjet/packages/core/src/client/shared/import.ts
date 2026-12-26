import { ScramjetClient } from "@client/index";
import { ehEnderecoDeModulo } from "@rewriters/url";
import {
	Object_defineProperty,
	Reflect_apply,
	String,
	_URL,
	_WeakMap,
} from "@/shared/snapshot";

export default function (client: ScramjetClient, self: Self) {
	// O endereço que o `import()` do site leva ao navegador. A chamada fica no script do site (ver
	// `visit_import_expression` no rewriter), e um especificador que não se resolve volta como veio:
	// o `import()` o recusa pela promessa, como no Chrome.
	const enderecoDe = (base: string, especificador: unknown): unknown => {
		try {
			const texto = String(especificador);
			if (!ehEnderecoDeModulo(texto)) return texto;

			return client.rewriteUrl(new _URL(texto, base).href, { isModule: true });
		} catch {
			return especificador;
		}
	};

	Object_defineProperty(self, client.config.globals.importfn, {
		value: enderecoDe,
		writable: false,
		configurable: false,
		enumerable: false,
	});

	const metasVistos = new _WeakMap<object, true>();
	Object_defineProperty(self, client.config.globals.metafn, {
		value: function (metaobj: any, base: string) {
			if (metasVistos.has(metaobj)) return metaobj;
			metasVistos.set(metaobj, true);
			metaobj.url = base;
			// O `resolve` do navegador conhece o import map, e responde com o endereço do motor.
			const nativo = metaobj.resolve;
			metaobj.resolve = function resolve(especificador: unknown) {
				const texto = String(especificador);
				if (ehEnderecoDeModulo(texto) || !nativo) return new _URL(texto, base).href;

				return client.unrewriteUrl(Reflect_apply(nativo, metaobj, [texto]));
			};

			return metaobj;
		},
		writable: false,
		configurable: false,
		enumerable: false,
	});
}
