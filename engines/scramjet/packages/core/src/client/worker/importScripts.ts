import { ScramjetClient } from "@client/index";
import { _URL, String } from "@/shared/snapshot";
import { comEnderecoDoSite, excecaoDoNavegador } from "@client/shared/excecao";
import { comoOriginal } from "@/shared/confiavel";

export default function (client: ScramjetClient) {
	client.Proxy("importScripts", {
		apply(ctx) {
			for (const i in ctx.args) {
				const original = ctx.args[i];
				const url = String(original);
				if (!_URL.canParse(url, client.meta.base.href))
					throw excecaoDoNavegador(
						client,
						`Failed to execute 'importScripts' on 'WorkerGlobalScope': The URL '${url}' is invalid.`,
						"SyntaxError",
					);
				// vssh fork: um TrustedScriptURL do site volta embrulhado pela política do motor.
				ctx.args[i] = comoOriginal(
					client,
					"TrustedScriptURL",
					original,
					(texto) => client.rewriteUrl(texto),
				);
			}
			try {
				ctx.call();
			} catch (erro) {
				throw comEnderecoDoSite(client, erro);
			}
		},
	});
}
