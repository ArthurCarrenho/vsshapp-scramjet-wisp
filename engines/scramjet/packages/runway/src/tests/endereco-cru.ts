import { serverTest } from "../testcommon.ts";

// Um endereço relativo à raiz que a página usa sem passar por um atributo reescrito. Sem a reescrita,
// o navegador o resolve contra a origem do motor, e quem responde é o portal, no lugar do site.
function chegaAoSite(name: string, script: string) {
	return serverTest({
		name: `endereco-cru-${name}`,
		autoPass: false,
		start: async (server, _port, { pass }) => {
			server.on("request", (req, res) => {
				if (req.url === "/") {
					res.writeHead(200, { "Content-Type": "text/html" });
					res.end(`<!doctype html><html><head></head><body><script>${script}</script></body></html>`);
					return;
				}
				if (req.url === "/goto?url=CAES") {
					res.writeHead(200, { "Content-Type": "text/html" });
					res.end("<!doctype html><html><body>destino</body></html>");
					pass("a navegação chegou ao site");
					return;
				}
				res.writeHead(404);
				res.end();
			});
		},
	});
}

export default [
	chegaAoSite("atribuicao-a-location", `location = "/goto?url=CAES";`),
	chegaAoSite("soma-a-location", `history.replaceState(null, "", "/goto"); location += "?url=CAES";`),
	chegaAoSite(
		"refresh-com-content-antes",
		`const m = document.createElement("meta");
		m.content = "0;url=/goto?url=CAES";
		m.httpEquiv = "refresh";
		document.head.append(m);`
	),
	chegaAoSite(
		"refresh-com-content-depois",
		`const m = document.createElement("meta");
		m.setAttribute("http-equiv", "refresh");
		m.setAttribute("content", "0;url=/goto?url=CAES");
		document.head.append(m);`
	),
	// O XHTML não passa pelo reescritor, e o \`Range.insertNode\` o põe no documento como veio.
	chegaAoSite(
		"link-sem-reescrita",
		`const xml = new DOMParser().parseFromString(
			'<a xmlns="http://www.w3.org/1999/xhtml" href="/goto?url=CAES">x</a>', "application/xhtml+xml");
		const faixa = document.createRange();
		faixa.selectNodeContents(document.body);
		faixa.insertNode(xml.documentElement);
		const link = document.querySelector("a");
		if (link.href === location.origin + "/goto?url=CAES") link.click();`
	),
];
