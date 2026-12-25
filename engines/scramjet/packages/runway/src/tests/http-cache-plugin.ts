import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Frame } from "playwright";
import { playwrightTest } from "../testcommon.ts";

// HttpCachePlugin sits between the transport and the page's copy of a body, and
// between that and the Cache API. These run it in a harness page of its own.

const HOST = "cache.test";

function cacheTest(
	name: string,
	handler: http.RequestListener,
	fn: (frame: Frame) => Promise<void>
) {
	return playwrightTest({
		name: `http-cache-plugin-${name}`,
		fn: async ({ page: harness }) => {
			const server = http.createServer((req, res) => {
				if (req.url !== "/") return handler(req, res);
				res.writeHead(200, { "content-type": "text/html" });
				res.end("<!doctype html><title>up</title>");
			});
			await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
			const page = await harness.context().newPage();
			try {
				await page.goto(new URL("/?cache", harness.url()).href);
				await page.waitForFunction(() => (window as any).__runwayNavigate);
				await page.evaluate(
					([host, httpPort]) => {
						(window as any).__runwayCleartextSite = { roots: [host], httpPort };
						(window as any).__runwayNavigate(`https://${host}/`);
					},
					[HOST, (server.address() as AddressInfo).port] as const
				);
				const frame = (await (await page.$("#testframe"))!.contentFrame())!;
				await frame.waitForFunction(() => document.title === "up");
				await fn(frame);
			} finally {
				await page.close();
				server.closeAllConnections();
				server.close();
			}
		},
	});
}

function check(condition: unknown, message: string) {
	if (!condition) throw new Error(message);
}

let served = 0;
let revalidated = 0;
const seen: string[] = [];
const hits: Record<string, number> = {};
let endlessClosed: Promise<void>;

export default [
	// the page's copy of a body and the stored one finish separately
	cacheTest(
		"reload-replaces-entry",
		(_req, res) => {
			res.writeHead(200, { "cache-control": "max-age=3600" });
			res.end(String(++served).padEnd(4_000_000));
		},
		async (frame) => {
			const stale = await frame.evaluate(async () => {
				const read = async (init?: RequestInit) =>
					parseInt(await (await fetch("/versioned", init)).text());
				let stale = 0;
				for (let i = 0; i < 10; i++) {
					const reloaded = await read({ cache: "reload" });
					if ((await read()) !== reloaded) stale++;
				}
				return stale;
			});
			check(
				stale === 0,
				`${stale} of 10 reloads were followed by the old entry`
			);
		}
	),
	// a body with no end reaches the page, and stops when the page is done
	cacheTest(
		"endless-body",
		(_req, res) => {
			res.writeHead(200, { "content-type": "text/event-stream" });
			const timer = setInterval(() => res.write("data: x\n\n"), 50);
			endlessClosed = new Promise((r) =>
				res.on("close", () => {
					clearInterval(timer);
					r();
				})
			);
		},
		async (frame) => {
			const got = await frame.evaluate(async () => {
				const abort = new AbortController();
				const res = await fetch("/endless", { signal: abort.signal });
				const { value } = await res.body!.getReader().read();
				abort.abort();
				return value!.length;
			});
			check(got > 0, "nothing arrived");
			const closed = await Promise.race([
				endlessClosed.then(() => true),
				new Promise((r) => setTimeout(() => r(false), 5000)),
			]);
			check(closed, "the download went on after the page aborted it");
		}
	),
	// a stale entry asks whether it changed, and a 304 is answered with the stored body
	cacheTest(
		"revalidates-stale-entry",
		(req, res) => {
			seen.push(String(req.headers["if-none-match"]));
			const headers = { "cache-control": "max-age=0", etag: '"v1"', "x-n": String(seen.length) };
			if (req.headers["if-none-match"] === '"v1"') {
				res.writeHead(304, { ...headers, "set-cookie": "from304=1" });
				res.end();
			} else {
				res.writeHead(200, headers);
				res.end("the body");
			}
		},
		async (frame) => {
			const got = await frame.evaluate(async () => {
				await (await fetch("/etag")).text();
				const second = await fetch("/etag");
				// the page's own question gets the server's own answer
				const own = await fetch("/etag", { headers: { "If-None-Match": '"v1"' } });
				return [second.status, await second.text(), second.headers.get("x-n"),
					document.cookie, own.status].join("|");
			});
			check(got === "200|the body|2|from304=1|304", got);
			check(seen.join() === 'undefined,"v1","v1"', seen.join());
		}
	),
	// within stale-while-revalidate the stored body answers, and the next one is new
	cacheTest(
		"stale-while-revalidate",
		(_req, res) => {
			res.writeHead(200, { "cache-control": "max-age=0, stale-while-revalidate=60" });
			res.end(String(++revalidated));
		},
		async (frame) => {
			const got = await frame.evaluate(async () => {
				const read = async () => (await fetch("/swr")).text();
				const first = await read();
				const second = await read();
				await new Promise((r) => setTimeout(r, 500));
				return [first, second, await read()].join();
			});
			check(got === "1,1,2", got);
		}
	),
	// Google serves its scripts as attachments, which only means a download when navigating
	cacheTest(
		"attachment-script-and-permanent-redirect",
		(req, res) => {
			hits[req.url!] = (hits[req.url!] ?? 0) + 1;
			if (req.url === "/moved") {
				res.writeHead(301, { location: "/ad.js" });
				res.end();
			} else {
				res.writeHead(200, {
					"content-type": "text/javascript",
					"content-disposition": 'attachment; filename="f.txt"',
					"cache-control": "max-age=600",
				});
				res.end("window.ran = (window.ran ?? 0) + 1");
			}
		},
		async (frame) => {
			const ran = await frame.evaluate(async () => {
				for (let i = 0; i < 3; i++) {
					await new Promise((ok) => {
						const s = document.createElement("script");
						s.src = "/moved";
						s.onload = s.onerror = ok;
						document.body.append(s);
					});
					await new Promise((r) => setTimeout(r, 200));
				}
				return (window as any).ran;
			});
			check(ran === 3, `ran ${ran} times`);
			check(hits["/moved"] === 1 && hits["/ad.js"] === 1, JSON.stringify(hits));
		}
	),
	// a status the Response constructor refuses used to take the transport's Worker down,
	// and every request in flight with it
	cacheTest(
		"odd-status-spares-other-requests",
		(req, res) => {
			if (req.url === "/slow") {
				res.writeHead(200);
				res.write("slow ");
				setTimeout(() => res.end("done"), 700);
			} else {
				res.writeHead(Number(req.url!.slice(1)));
				res.end(req.url === "/304" ? undefined : "denied");
			}
		},
		async (frame) => {
			const got = await frame.evaluate(async () => {
				const slow = fetch("/slow").then((r) => r.text());
				const odd = await fetch("/999");
				const same = await fetch("/304", { headers: { "If-None-Match": '"x"' } });
				return [odd.ok, await odd.text(), same.status, await slow].join("|");
			});
			check(got === "false|denied|304|slow done", got);
		}
	),
];
