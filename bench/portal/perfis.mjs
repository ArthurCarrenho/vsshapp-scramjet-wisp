// Dois perfis abertos no mesmo site trocam alguma coisa?
//
// Cada perfil é um Controller com `perfil` próprio, na mesma página e sob o mesmo service worker.
// Todo documento do motor mora na mesma origem, então a separação é do motor: o navegador não
// ajuda. A sonda entra no site com um perfil e, com os três abertos (o padrão, `a` e `b`), lê nos
// outros dois o que o servidor recebeu e o que cada guarda da página mostra. O perfil `b` é
// volátil: nada dele pode sobrar no disco.
//
// Cada escrita é lida de volta no perfil que a fez. Sem isso, um motor que não guardasse nada
// passaria na sonda.
//
// Os Controllers são montados aqui, sem o ScramjetEngine, para a sonda valer com qualquer shell.

import { prazoDeMorte } from "../comum.mjs";
import { abrirNavegador } from "./navegador.mjs";
import { subirSites } from "./sites.mjs";
import { subirPortal } from "./servidor.mjs";

prazoDeMorte(Number(process.env.BENCH_LIMITE || 60000));

const sites = await subirSites();
const portal = await subirPortal({ portaSites: sites.porta });
const navegador = await abrirNavegador();
const pag = await (await navegador.newContext()).newPage();
await pag.goto(portal.base, { waitUntil: "load" });

const r = await pag.evaluate(async (site) => {
	await window.__bancada.iniciar();
	const { Controller, apagarPerfil } = window.$scramjetController;
	const { LibcurlClient } = window.LibcurlTransport;
	const base = location.origin + "/s/proxy/app/scramjet-wisp/";
	const reg = (await navigator.serviceWorker.getRegistrations())[0];
	const prefixo = new URL(reg.scope).pathname;
	const montar = async (perfil, volatil) => {
		const c = new Controller({
			serviceworker: reg.active,
			transport: new LibcurlClient({ websocket: base.replace("http", "ws") + "wisp/" }),
			perfil,
			volatil,
			config: {
				prefix: prefixo,
				scramjetPath: base + "scram/scramjet.js",
				injectPath: base + "controller/controller.inject.js",
				wasmPath: base + "scram/scramjet.wasm",
			},
		});
		await c.wait();
		const f = c.createFrame();
		document.body.appendChild(f.element);
		return { c, f };
	};
	const ir = (p, caminho) => new Promise((ok, falhou) => {
		p.f.element.addEventListener("load", () => ok(), { once: true });
		setTimeout(() => falhou(new Error("a página não carregou: " + caminho)), 15000);
		p.f.go(site + caminho);
	});
	const na = (p, fonte) => {
		const w = p.f.element.contentWindow;
		return new w.Function("return (async () => {" + fonte + "})()")();
	};
	const perfis = { padrao: await montar("", false), a: await montar("a", false), b: await montar("b", true) };
	for (const p of Object.values(perfis)) await ir(p, "/conta");

	const ESCREVER = (v) => `
		document.cookie = "js=${v}; path=/";
		localStorage.setItem("k", "${v}"); sessionStorage.setItem("k", "${v}");
		await new Promise((ok, no) => { const r = indexedDB.open("banco"); r.onupgradeneeded = () => r.result.createObjectStore("${v}");
			r.onsuccess = () => { r.result.close(); ok(); }; r.onerror = no; });
		await (await caches.open("cache-${v}")).put("/x", new Response("${v}"));
		const d = await navigator.storage.getDirectory(); await d.getFileHandle("arq-${v}", { create: true });
		await navigator.storageBuckets.open("balde-${v}");
		await new Promise((ok) => navigator.locks.request("trava-${v}", () => { ok(); return new Promise(() => {}); }));`;
	const LER = `
		const nomes = []; for await (const n of (await navigator.storage.getDirectory()).keys()) nomes.push(n);
		return { cookie: document.cookie, local: localStorage.getItem("k"), sessao: sessionStorage.getItem("k"),
			bancos: (await indexedDB.databases()).map((b) => b.name).join(), caches: (await caches.keys()).join(), arquivos: nomes.join(),
			baldes: (await navigator.storageBuckets.keys()).join(), travas: (await navigator.locks.query()).held.map((t) => t.name).join() };`;
	const OUVIR = `window.__ouvi = []; const c = new BroadcastChannel("sala"); c.onmessage = (e) => window.__ouvi.push(e.data);
		addEventListener("storage", (e) => window.__ouvi.push("storage:" + e.key)); window.__canal = c;`;
	for (const p of Object.values(perfis)) await na(p, OUVIR);

	// O login: um Set-Cookie do servidor, numa navegação e num fetch, e as guardas da página.
	const saida = {};
	for (const quem of ["a", "b"]) {
		const p = perfis[quem];
		await na(p, `await fetch("/entrar"); ${ESCREVER(quem)} window.__canal.postMessage("${quem}");`);
		await new Promise((ok) => setTimeout(ok, 400));
		saida["depois de " + quem] = {};
		for (const [nome, o] of Object.entries(perfis)) saida["depois de " + quem][nome] = {
			...(await na(o, LER)),
			ouviu: await na(o, "return window.__ouvi.join()"),
			servidor: await na(o, `return new DOMParser().parseFromString(await (await fetch("/conta")).text(), "text/html").getElementById("cookies").textContent`),
		};
	}

	const noDisco = async () => ({
		local: Object.keys(localStorage), sessao: Object.keys(sessionStorage),
		bancos: (await indexedDB.databases()).map((b) => b.name), caches: await caches.keys(),
		arquivos: await (async () => { const l = []; for await (const n of (await navigator.storage.getDirectory()).keys()) l.push(n); return l; })(),
		baldes: await navigator.storageBuckets.keys(),
	});
	saida.comTudo = await noDisco();
	perfis.b.f.element.remove();
	perfis.b.c.descartar();
	await apagarPerfil("b");
	saida.semB = await noDisco();
	saida.aContinua = await na(perfis.a, LER);
	return saida;
}, `http://site.teste:${sites.porta}`);

await navegador.close();
await portal.fechar();
await sites.fechar();

const falhas = [];
const vazio = (o) => !o.cookie && !o.local && !o.sessao && !o.bancos && !o.caches && !o.arquivos && !o.baldes && !o.travas && !o.ouviu && !o.servidor;
const cheio = (o, v) => /sid=/.test(o.servidor) && /sess=/.test(o.servidor) && o.servidor.includes(`js=${v}`) && o.cookie.includes(`js=${v}`)
	&& o.local === v && o.sessao === v && o.bancos === "banco" && o.caches === `cache-${v}` && o.arquivos === `arq-${v}`
	&& o.baldes === `balde-${v}` && o.travas === `trava-${v}`;
const conferir = (fase, quem, ok, o) => { if (!ok) falhas.push(`${fase}, perfil ${quem}: ${JSON.stringify(o)}`); };
const p1 = r["depois de a"], p2 = r["depois de b"];
conferir("a entrou", "a", cheio(p1.a, "a"), p1.a);
conferir("a entrou", "padrao", vazio(p1.padrao), p1.padrao);
conferir("a entrou", "b", vazio(p1.b), p1.b);
conferir("b entrou", "b", cheio(p2.b, "b"), p2.b);
conferir("b entrou", "a", cheio(p2.a, "a") && !p2.a.ouviu, p2.a);
conferir("b entrou", "padrao", vazio(p2.padrao), p2.padrao);
const deB = (d) => Object.values(d).flat().filter((n) => n.startsWith("b~") || n.startsWith("b_") || n.endsWith("~b"));
if (deB(r.comTudo).length < 6) falhas.push(`a leitura do disco não vê as guardas de b: ${JSON.stringify(r.comTudo)}`);
if (r.comTudo.bancos.some((n) => n.endsWith("~b"))) falhas.push("os cookies do perfil volátil foram para o disco");
if (deB(r.semB).length) falhas.push(`sobrou no disco depois de apagar b: ${deB(r.semB)}`);
if (!cheio({ ...r.aContinua, servidor: p2.a.servidor }, "a")) falhas.push(`apagar b mexeu em a: ${JSON.stringify(r.aContinua)}`);

console.log("=== veredito ===");
for (const f of falhas) console.log(`  ✗ ${f}`);
if (falhas.length) process.exitCode = 1;
else console.log("  ✓ nenhum cookie, armazenamento, canal ou evento passa de um perfil para outro, e apagar um não toca nos demais");
