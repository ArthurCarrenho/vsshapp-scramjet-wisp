import { ScramjetClient } from "@client/index";
import { excecaoDoNavegador } from "@client/shared/excecao";
import { Reflect_apply, String, _URL } from "@/shared/snapshot";
import { caminhoCru, soOFragmento } from "@/shared/rewriters/url";

/**
 * vssh fork: a Navigation API do Chrome, com os endereços do site.
 *
 * O objeto `navigation` e as classes dele são os nativos, e o navegador continua cuidando da
 * pilha do quadro. O que se traduz é o endereço: cada URL que a API devolve passa pela
 * desreescrita, e cada URL que a página entrega a `navigate` passa pela reescrita, como num
 * `location.assign`. Uma navegação para outro site não pode ser interceptada (`canIntercept` é
 * falso e `intercept` recusa, como no Chrome), mesmo que, pelo motor, as duas URLs estejam na
 * mesma origem.
 */
export default function (client: ScramjetClient, self: Self) {
	if (typeof (self as any).Navigation !== "function") return;

	const desreescrever = (url: unknown) =>
		url === null || url === undefined || url === ""
			? url
			: client.unrewriteUrl(String(url));

	corrigirNavegacoes(client, self);

	client.Proxy("Navigation.prototype.navigate", {
		apply(ctx) {
			if (ctx.args.length > 0) ctx.args[0] = client.enderecoDaNavegacao(String(ctx.args[0]));
		},
	});

	for (const alvo of [
		"NavigationHistoryEntry.prototype.url",
		"NavigationDestination.prototype.url",
	]) {
		client.Trap(alvo, {
			get(ctx) {
				return desreescrever(ctx.get());
			},
		});
	}

	const mesmaOrigem = (evento: any) => {
		try {
			const destino = new _URL(String(evento.destination.url));

			return destino.origin === client.urlInterna.origin;
		} catch {
			return false;
		}
	};

	client.Trap("NavigateEvent.prototype.canIntercept", {
		get(ctx) {
			return Boolean(ctx.get()) && mesmaOrigem(ctx.this);
		},
	});
	client.Proxy("NavigateEvent.prototype.intercept", {
		apply(ctx) {
			if (mesmaOrigem(ctx.this)) return;
			const destino = String((ctx.this as any).destination.url);
			throw excecaoDoNavegador(
				client,
				`Failed to execute 'intercept' on 'NavigateEvent': A navigation with URL '${destino}' cannot be intercepted by in a window with origin '${client.urlInterna.origin}'.`,
				"SecurityError"
			);
		},
	});
}

/**
 * Um link para um `#` da própria página muda o fragmento e mantém o documento. O endereço que o
 * motor escreve num atributo leva uma consulta que o do documento não tem, e o navegador vê neles
 * duas páginas. O `navigate` nativo, ouvido antes de qualquer ouvinte do site, troca essa navegação
 * pela do fragmento; ele pega também o `<area>`, o `target` de um quadro e o `src` de um iframe que
 * só muda o `#`. A página ouve só a segunda.
 *
 * O mesmo ouvinte leva ao site a navegação que saiu com o endereço cru (ver `caminhoCru`), que
 * abriria o portal na aba, com a sessão da pessoa.
 */
function corrigirNavegacoes(client: ScramjetClient, self: Self) {
	const navegacao = (self as any).navigation;
	if (!navegacao) return;

	const { get: destinoDe } = Object.getOwnPropertyDescriptor(
		(self as any).NavigateEvent.prototype,
		"destination"
	)!;
	const { get: enderecoDe } = Object.getOwnPropertyDescriptor(
		(self as any).NavigationDestination.prototype,
		"url"
	)!;
	const navegar = (self as any).Navigation.prototype.navigate;

	const ouvir = (tipo: string, fn: (evento: any) => void) =>
		client.natives.call("EventTarget.prototype.addEventListener", navegacao, tipo, fn);

	// A troca aborta a primeira navegação, e o navegador anuncia o aborto num `navigateerror`.
	let abortando = false;
	ouvir("navigateerror", (evento) => {
		if (!abortando) return;
		abortando = false;
		evento.stopImmediatePropagation();
	});

	ouvir("navigate", (evento) => {
		if (!evento.cancelable || evento.formData || evento.downloadRequest != null) return;
		const tipo = evento.navigationType;
		if ((tipo !== "push" && tipo !== "replace") || evento.destination.sameDocument) return;

		const destino = Reflect_apply(enderecoDe!, Reflect_apply(destinoDe!, evento, []), []);
		let endereco = soOFragmento(destino, self.location.href, client.context);
		if (endereco === null) {
			const caminho = caminhoCru(destino, client.context);
			if (caminho !== null) endereco = client.enderecoDaNavegacao(caminho);
		}
		if (endereco === null) return;

		evento.stopImmediatePropagation();
		evento.preventDefault();
		abortando = true;
		const { finished, committed } = Reflect_apply(navegar, navegacao, [endereco, { history: tipo }]);
		abortando = false;
		finished.catch(() => {});
		committed.catch(() => {});
	});
}
