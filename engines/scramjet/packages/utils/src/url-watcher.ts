import { ManagedPlugin } from "@mercuryworkshop/scramjet-controller";
import type { Frame } from "@mercuryworkshop/scramjet-controller";

export type UrlWatcherOptions = {};

// vssh fork: o que mudou a URL. `push` e `replace` são o `history` da página, `location` é uma
// atribuição a `location`, `hash` é a troca de fragmento, `volta` é o `popstate` do histórico, e
// `documento` é um documento novo no frame.
export type MudancaDeUrl = {
	tipo: "documento" | "push" | "replace" | "location" | "hash" | "volta";
};

/**
 * Runs a callback whenever the URL of a Frame changes.
 * Includes hash changes and history.pushState/replaceState.
 * For only true navigation events, use the Frame.hooks.init.post hook.
 */
export class UrlWatcherPlugin extends ManagedPlugin {
	constructor(
		private onUrlChange: (url: string, mudanca: MudancaDeUrl) => void,
		private options: UrlWatcherOptions = {}
	) {
		super("url-watcher", []);
	}

	install(frame: Frame): void {
		this.tap(frame.hooks.init.post, (context) => {
			if (!context.isTopLevel) return;

			this.onUrlChange(context.client.url.href, { tipo: "documento" });

			this.tap(context.client.hooks.lifecycle.navigate, (ctx, props) => {
				const tipo =
					ctx.type === "history" ? (ctx.historico ?? "push")
					: ctx.type === "hashchange" ? "hash"
					: "location";
				this.onUrlChange(props.url, { tipo });
			});

			// `location.hash = …` chega pelos dois lados, o tap e o evento, com a mesma URL.
			context.window.addEventListener(
				"hashchange",
				() => this.onUrlChange(context.client.url.href, { tipo: "hash" }),
				{ capture: true }
			);
			// O voltar e o avançar da própria página entre entradas de `pushState` não carregam nada
			// nem passam pelo tap.
			context.window.addEventListener(
				"popstate",
				() => this.onUrlChange(context.client.url.href, { tipo: "volta" }),
				{ capture: true }
			);
		});
	}
}
