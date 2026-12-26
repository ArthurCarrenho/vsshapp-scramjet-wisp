import { SCRAMJETCLIENT } from "@/symbols";
import { licencaDoTopo, sandboxOpaco } from "@/shared/caixa";
import { _WeakMap } from "@/shared/snapshot";
import type { ScramjetClient } from "@client/index";
import { excecaoDoNavegador } from "@client/shared/excecao";

// A origem opaca, como o site a pediu: um quadro com `sandbox` sem `allow-same-origin`, um documento
// `data:`, e os quadros dentro de um deles. Para o navegador o documento tem a origem do motor (ver
// `shared/caixa.ts`), e a resposta do Chrome sai daqui.

// As marcas valem para o documento inteiro: o `sandbox` trocado depois só vale na navegação seguinte.
const decididas = new _WeakMap<Document, Window | null>([]);

/**
 * A janela que dá a `client` a origem opaca dele, ou `null` num documento de origem comum. Dois
 * documentos opacos têm a mesma origem só quando a janela é a mesma: um `about:blank` herda a do pai.
 */
export function raizOpaca(client: ScramjetClient): Window | null {
	const self = client.global as unknown as Window;
	let doc: Document;
	try {
		doc = self.document;
	} catch {
		return null;
	}
	if (!doc) return null;
	const guardada = decididas.get(doc);
	if (guardada !== undefined) return guardada;

	const raiz = decidir(client, self);
	decididas.set(doc, raiz);

	return raiz;
}

function decidir(client: ScramjetClient, self: Window): Window | null {
	const { protocol } = client.urlInterna;
	if (protocol === "data:") return self;

	let sandbox: string | null = null;
	let pai: ScramjetClient | undefined;
	try {
		const quadro = client.descriptors.get("window.frameElement", self) as Element | null;
		if (quadro) {
			sandbox = client.natives.call("Element.prototype.getAttribute", quadro, "scramjet-attr-sandbox");
			if (self.parent !== self) pai = (self.parent as any)[SCRAMJETCLIENT];
		}
	} catch {
		return null;
	}
	if (!pai) return null;
	if (sandbox !== null && sandboxOpaco(sandbox)) return self;
	const acima = raizOpaca(pai);

	return acima && protocol !== "about:" ? self : acima;
}

/**
 * Se o `sandbox` em volta de `client` o deixa navegar `alvo`. Um quadro em sandbox não navega quem o
 * contém, e o topo ele navega com a licença do `allow-top-navigation`, que na variante
 * `-by-user-activation` pede um gesto. É o que impede um anúncio de levar a página para outro site.
 */
export function podeNavegar(client: ScramjetClient, alvo: Window): boolean {
	const self = client.global as unknown as Window;
	let gesto = true;
	let atual: ScramjetClient | undefined = client;
	let janela = self;
	let preso = false;
	let liberado = true;
	try {
		while (atual && janela !== alvo && janela.parent !== janela) {
			const quadro = atual.descriptors.get("window.frameElement", janela) as Element | null;
			const sandbox: string | null =
				quadro && atual.natives.call("Element.prototype.getAttribute", quadro, "scramjet-attr-sandbox");
			if (sandbox !== null) {
				preso = true;
				const licenca = licencaDoTopo(sandbox);
				if (licenca === "nenhuma") liberado = false;
				else if (licenca === "gesto") gesto = false;
			}
			janela = janela.parent;
			atual = (janela as any)[SCRAMJETCLIENT];
		}
		// Quem não é ancestral deste quadro não chega aqui como `alvo`.
		if (!preso || janela !== alvo) return true;
		const ehTopo = alvo.parent === alvo || !(alvo.parent as any)[SCRAMJETCLIENT];

		return ehTopo && liberado && (gesto || self.navigator.userActivation?.isActive === true);
	} catch {
		return true;
	}
}

const SEM_MARCA = "sandboxed and lacks the 'allow-same-origin' flag.";
const GUARDA: Record<string, [string, string]> = {
	cookie: [`The document is ${SEM_MARCA}`, "Cookies are disabled inside 'data:' URLs."],
	storage: [`The document is ${SEM_MARCA}`, "Storage is disabled inside 'data:' URLs."],
	caches: [`Cache storage is disabled because the context is ${SEM_MARCA}`, "Cache storage is disabled inside 'data:' URLs."],
	serviceWorker: [`Service worker is disabled because the context is ${SEM_MARCA}`, "Service worker is disabled inside 'data:' URLs."],
	indexedDB: ["access to the Indexed Database API is denied in this context.", "access to the Indexed Database API is denied in this context."],
};

/** Lança o SecurityError do Chrome quando um documento de origem opaca pede o que ele não tem. */
export function recusarOpaca(client: ScramjetClient, acao: string, guarda: keyof typeof GUARDA) {
	const raiz = raizOpaca(client);
	if (!raiz) return;
	const doSandbox = raiz !== (client.global as unknown) || client.urlInterna.protocol !== "data:";
	throw excecaoDoNavegador(client, `${acao}: ${GUARDA[guarda][doSandbox ? 0 : 1]}`, "SecurityError");
}
