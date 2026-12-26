import { _URL } from "@/shared/snapshot";
import type { URLMeta } from "@rewriters/url";
import { SCRAMJETCLIENT } from "@/symbols";
import type { ScramjetClient } from "@client/index";

// A base dos endereços num documento sem janela: o do `DOMParser` e o de
// `document.implementation.createHTMLDocument`. Um leitor de artigos, um saneador de HTML ou um
// resolvedor de endereços põe ali o `<base>` de outro site e lê o `href` já resolvido por ele. A
// base da página não vale nesses documentos.

/** A base que o `<base href>` de `doc` dá, contra `semElemento`, ou `null` sem um que se interprete. */
export function baseDoElemento(client: ScramjetClient, doc: Document, semElemento: string): _URL | null {
	const base = client.natives.call("Document.prototype.querySelector", doc, "base[href]") as Element | null;
	if (!base) return null;
	const href = (client.natives.call("Element.prototype.getAttribute", base, "scramjet-attr-href") ??
		client.natives.call("Element.prototype.getAttribute", base, "href")) as string;
	try {
		return new _URL(href, semElemento);
	} catch {
		return null;
	}
}

/** A `meta` com a base trocada. Os outros campos seguem lidos do cliente na hora. */
export function metaComBase(client: ScramjetClient, base: URL): URLMeta {
	return Object.create(client.meta, { base: { value: base, writable: true, enumerable: true, configurable: true } });
}

/** A `meta` que vale para um nó: a do cliente, ou a do documento sem janela que tem um `<base>`. */
export function metaDoNo(client: ScramjetClient, no: Node): URLMeta {
	const doc = client.descriptors.get("Node.prototype.ownerDocument", no) as Document | null;
	if (!doc || doc === client.global.document || (doc as any)[SCRAMJETCLIENT]) return client.meta;
	const base = baseDoElemento(client, doc, client.urlInterna.href);

	return base ? metaComBase(client, base) : client.meta;
}

/**
 * A `meta` de um `document.write`. O `<base>` que o texto traz vale para o que vem depois dele no
 * mesmo texto, antes de o navegador o pôr no documento; um documento que já tem uma base fica com ela.
 */
export function metaDoWrite(client: ScramjetClient): URLMeta {
	let doTexto: URL | null = null;

	return Object.create(client.meta, {
		base: {
			get: () => doTexto ?? client.meta.base,
			set(base: URL) {
				if (client.meta.base.href === client.urlInterna.href || client.urlInterna.protocol === "about:") doTexto ??= base;
			},
			enumerable: true,
			configurable: true,
		},
	});
}
