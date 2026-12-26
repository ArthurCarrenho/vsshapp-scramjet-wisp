import { criadorDe } from "@client/criador";
import { IncrementalHtmlRewriter, rewriteFragmento } from "@rewriters/html";
import { metaDoWrite } from "@client/dom/base-inerte";
import { ScramjetClient } from "@client/index";
import { SCRAMJETCLIENT } from "@/symbols";
import { excecaoDoNavegador } from "@client/shared/excecao";
import { String, _URL } from "@/shared/snapshot";
import { createReferrerString } from "@/fetch/util";
import { comoOriginal, ehConfiavel, embrulhar } from "@/shared/confiavel";

export default function (client: ScramjetClient, _self: Self) {
	function resetDocumentWriter(document: Document) {
		client.box.writeRewriters.delete(document);
	}

	function getDocumentWriter(document: Document) {
		let writer = client.box.writeRewriters.get(document);
		if (!writer) {
			writer = new IncrementalHtmlRewriter(client.context, metaDoWrite(client), {
				loadScripts: false,
				inline: true,
				source: client.urlInterna.href,
				apisource: "Document.prototype.write",
			});
			client.box.writeRewriters.set(document, writer);
		}

		return writer;
	}

	client.Proxy("Document.prototype.open", {
		apply(ctx) {
			resetDocumentWriter(ctx.this);
		},
	});

	// vssh fork: o HTML reescrito vai ao navegador com o tipo que o do site teria. Num documento
	// que exige Trusted Types, o `write` aceita TrustedHTML, ou uma string que a política padrão do
	// site aprova; o navegador junta os argumentos e consulta a política uma vez, com o sink
	// "Document write" ou "Document writeln".
	function escrever(ctx: any, sink: string, fim: string) {
		const writer = getDocumentWriter(ctx.this);
		const args: unknown[] = ctx.args;
		const todosConfiaveis =
			args.length > 0 &&
			args.every((a) => ehConfiavel(client, a, "TrustedHTML"));
		const juntos = args.map((a) => String(a)).join("") + fim;
		// Com TrustedHTML o texto é a junção deles, e a política padrão não é consultada. Uma string
		// vai à política uma vez, e o texto é o que ela devolver.
		const original = todosConfiaveis ? args[0] : juntos;
		ctx.return(
			client.natives.call(
				"Document.prototype.write",
				ctx.this,
				comoOriginal(
					client,
					"TrustedHTML",
					original,
					(texto) => writer.write(todosConfiaveis ? juntos : texto),
					sink,
				),
			),
		);
	}

	client.Proxy("Document.prototype.write", {
		apply(ctx) {
			escrever(ctx, "Document write", "");
		},
	});

	client.Proxy("Document.prototype.writeln", {
		apply(ctx) {
			escrever(ctx, "Document writeln", "\n");
		},
	});

	client.Proxy("Document.prototype.close", {
		apply(ctx) {
			const writer = client.box.writeRewriters.get(ctx.this);
			if (!writer) {
				return;
			}

			try {
				const remaining = writer.end();
				if (remaining) {
					client.natives.call(
						"Document.prototype.write",
						ctx.this,
						embrulhar(client, "TrustedHTML", remaining),
					);
				}
			} finally {
				resetDocumentWriter(ctx.this);
			}
		},
	});

	client.Proxy("Document.parseHTMLUnsafe", {
		apply(ctx) {
			ctx.args[0] = comoOriginal(
				client,
				"TrustedHTML",
				ctx.args[0],
				(html) =>
					rewriteFragmento(html, client.context, client.meta, {
						loadScripts: false,
						inline: true,
						source: client.urlInterna.href,
						apisource: "Document.parseHTMLUnsafe",
					}),
				"Document parseHTMLUnsafe",
			);
		},
	});

	// vssh fork: o setter faz as conferências do Chrome na ordem dele. Um documento em sandbox
	// recusa qualquer valor, e quem sabe disso é o setter nativo: num agrupamento por origem, que
	// é o padrão, atribuir ao documento o domínio que ele já tem não muda nada, e só lança em
	// sandbox. Depois vem o sufixo, conferido contra o host do site. Passadas as duas, a
	// atribuição é ignorada, como num agrupamento por origem.
	// vssh fork: os acessores leem primeiro o nativo, que recusa um `this` que não é documento como o
	// Chrome. O documento desta janela responde com o endereço do site; o de outro quadro do motor,
	// com o dele; um documento inerte (`parseHTMLUnsafe`, `createHTMLDocument`) é `about:blank`, e
	// o do `DOMParser` herda o endereço de quem o criou.
	const doDocumento = <T,>(doc: any, nativo: T, doSite: (c: ScramjetClient) => T): T => {
		if (doc === client.global.document) return doSite(client);
		let dono: ScramjetClient | undefined;
		try {
			dono = doc?.[SCRAMJETCLIENT];
		} catch {}
		if (dono) return doSite(dono);
		if (typeof nativo === "string" && nativo.startsWith(client.context.prefix.href))
			return client.unrewriteUrl(nativo) as T;

		return nativo;
	};
	client.Trap("Document.prototype.domain", {
		get(ctx) {
			const nativo = ctx.get() as string;
			if (ctx.this === client.global.document) return (criadorDe(client) ?? client).urlInterna.hostname;

			return doDocumento(ctx.this, nativo, (c) => c.url.hostname);
		},
		set(ctx, valor) {
			if ((client.global as any).originAgentCluster === true) ctx.set(ctx.get());
			const host = client.urlInterna.hostname;
			const pedido = String(valor).toLowerCase();
			if (pedido !== host && !(pedido.includes(".") && host.endsWith(`.${pedido}`))) {
				throw excecaoDoNavegador(
					client,
					`Failed to set the 'domain' property on 'Document': '${String(valor)}' is not a suffix of '${host}'.`,
					"SecurityError"
				);
			}
		},
	});

	client.Trap("Document.prototype.documentURI", {
		get(ctx) {
			return doDocumento(ctx.this, ctx.get() as string, (c) => c.url.href);
		},
		set() {
			return false;
		},
	});

	client.Trap("Document.prototype.URL", {
		get(ctx) {
			return doDocumento(ctx.this, ctx.get() as string, (c) => c.url.href);
		},
		set() {
			return false;
		},
	});

	client.Trap("Document.prototype.referrer", {
		get() {
			// O documento em branco tem por referenciador o endereço inteiro de quem o criou. O do `srcdoc`
			// segue a política padrão, com um destino que não é HTTPS: vazio numa página HTTPS, e a origem
			// numa página HTTP.
			const criador = criadorDe(client);
			if (criador) {
				const url = criador.urlInterna;
				if (client.urlInterna.href !== "about:srcdoc") return url.href;

				return url.protocol === "http:" ? `${url.origin}/` : "";
			}
			if (!client.history) return "";
			const atual = client.history[client.history.length - 1];
			if (atual && typeof atual.referer === "string" && atual.url === client.urlInterna.href.split("#")[0])
				return atual.referer;
			if (client.history.length < 2) return "";
			const lastState = client.history[client.history.length - 2];
			const referrerURL = new _URL(lastState.url);
			return createReferrerString(
				referrerURL,
				client.url,
				lastState.refererPolicy,
			);
		},
	});

}
