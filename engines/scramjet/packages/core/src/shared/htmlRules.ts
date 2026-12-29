import { rewriteCss } from "@rewriters/css";
import { rewriteHtml, rewriteSrcset } from "@rewriters/html";
import { rewriteUrl, unrewriteBlob, URLMeta } from "@rewriters/url";
import { ScramjetContext } from "@/shared";
import { _URL } from "./snapshot";
import { parseDeclarativeRefresh } from "@/shared/refresh";
import { sandboxNativo } from "@/shared/caixa";
import { politicaDoMeta } from "@/fetch/headers";
import { allowNativo } from "@/shared/permissoes";
import { rewriteJs } from "@rewriters/js";
import { ATRIBUTOS_DE_EVENTO } from "@/shared/eventos";

function todosOsElementos(nomes: string[]): Record<string, "*"> {
	const regra: Record<string, "*"> = {};
	for (const nome of nomes) regra[nome] = "*";

	return regra;
}

export const htmlRules: {
	[key: string]: "*" | string[] | ((...any: any[]) => string | null);
	fn: (
		value: string,
		context: ScramjetContext,
		meta: URLMeta,
		attrs?: Record<string, string | undefined>
	) => string | null;
}[] = [
	{
		fn: (value, context, meta) =>
			rewriteUrl(value, context, meta, { navigateType: "location" }),

		// url rewrites
		src: ["embed", "frame", "input", "track"],
		href: ["a", "area", "image"],
		data: ["object"],
		action: ["form"],
		formaction: ["button", "input", "textarea", "submit"],
		poster: ["video"],
		"xlink:href": ["image"],
	},
	{
		// vssh fork: uma imagem `data:` ou `blob:` não sai para a rede, e vai ao navegador como
		// está. Assim o `img-src` do site (ver `politicaDoMeta`) a recusa ou aceita como o Chrome:
		// pelo prefixo ela seria uma imagem da origem do motor, que o `'self'` deixa passar.
		fn: (value, context, meta) => {
			const texto = value.trim();
			if (/^data:/i.test(texto)) return value;
			if (/^blob:/i.test(texto)) return unrewriteBlob(texto, context, meta);
			// O que o `img-src` do site recusa vai com o endereço de verdade, que a política do
			// motor também recusa (ver `client/csp.ts`).
			if (meta.recusaImagem?.(texto)) {
				try {
					return new _URL(texto, meta.base).href;
				} catch {}
			}

			return rewriteUrl(value, context, meta, { navigateType: "location" });
		},
		src: ["img"],
	},
	{
		fn: (value, context, meta, attrs) => {
			const isModule =
				attrs?.type?.toLowerCase() === "module" ||
				attrs?.rel?.toLowerCase() === "modulepreload";

			return rewriteUrl(value, context, meta, {
				isModule,
			});
		},

		src: ["script"],
		// O `<script>` de SVG aponta para o código pelo `href` (ou o `xlink:href`), e não pelo `src`.
		href: ["link", "script"],
		"xlink:href": ["script"],
	},
	{
		fn: (value, context, meta) => {
			const url = rewriteUrl(value, context, meta, {
				topFrame: meta.topFrameName,
				parentFrame: meta.parentFrameName,
				isIframe: "1",
			});

			return url;
		},
		src: ["iframe"],
	},
	{
		fn: (value) => sandboxNativo(value),
		sandbox: ["iframe"],
	},
	{
		// vssh fork: os recursos que um quadro de outra origem não recebe sem pedir (ver
		// `shared/permissoes.ts`). A regra vem depois da do `src`, que já guardou o endereço do site.
		fn: (value, context, meta, attrs) =>
			allowNativo(value, attrs?.["scramjet-attr-src"] ?? attrs?.src, context, meta),
		allow: ["iframe"],
	},
	{
		fn: (value, context, meta) => {
			if (value.startsWith("blob:")) {
				// for media elements specifically they must take the original blob
				// because they can't be fetch'd
				return unrewriteBlob(value, context, meta);
			}

			return rewriteUrl(value, context, meta);
		},
		src: ["video", "audio", "source"],
	},
	{
		fn: () => "",

		integrity: ["script", "link"],
	},
	{
		fn: () => null,

		// csp stuff that must be deleted
		//
		// vssh fork: o `nonce` fica. A CSP de um `<meta>` chega ao navegador com os nonces dela
		// (`politicaDoMeta`), e um script sem o nonce dele não rodaria.
		csp: ["iframe"],
		credentialless: ["iframe"],
	},
	{
		fn: (value, context, meta) => rewriteSrcset(value, context, meta),

		// srcset
		srcset: ["img", "source"],
		imagesrcset: ["link"],
	},
	{
		fn: (value, context, meta) =>
			rewriteHtml(
				value,
				context,
				{
					// O `srcdoc` tem a origem e a base do documento em que o quadro está.
					origin: new _URL(meta.origin.origin),
					base: meta.base,
					topFrameName: meta.topFrameName,
					parentFrameName: meta.parentFrameName,
					referrerPolicy: meta.referrerPolicy,
					nonce: meta.nonce,
				},
				{
					loadScripts: true,
					inline: true,
					source: meta.origin.href,
					apisource: "set HTMLIFrameElement.prototype.srcdoc",
				}
			),

		// srcdoc
		srcdoc: ["iframe"],
	},
	{
		fn: (value, context, meta) => rewriteCss(value, context, meta),
		style: "*",
	},
	// vssh fork: um atributo de evento (`onclick`, `onerror`, ...) é código que o navegador compila
	// na página. Ele passa pelo reescritor no HTML e também quando o site o põe por `setAttribute`,
	// `setAttributeNS`, `setAttributeNode` ou `setNamedItem`; sem a reescrita, ele leria o `top`, o
	// `location` e os cookies da origem do motor.
	{
		fn: (value, context, meta) =>
			rewriteJs(value, "(atributo de evento)", context, meta) as string,
		...todosOsElementos(ATRIBUTOS_DE_EVENTO),
	},
	{
		fn: (value, context, meta) => {
			if (value === "_top" || value === "_unfencedTop")
				return meta.topFrameName;
			else if (value === "_parent") return meta.parentFrameName;
			else return value;
		},
		target: ["a", "base"],
	},
	{
		// vssh fork: a CSP de um `<meta http-equiv>` vai ao navegador traduzida por `politicaDoMeta`.
		// O elemento continua no documento, e `getAttribute("content")` e `.content` devolvem a
		// política do site. O quadro do Turnstile traz a CSP dele assim e confere que ela vale; sem
		// ela, o desafio responde `fail`. O endereço de um `refresh` é reescrito.
		fn: (value, context, meta, attrs) => {
			const equiv = attrs?.["http-equiv"]?.toLowerCase();
			if (equiv === "refresh") {
				const refresh = parseDeclarativeRefresh(value);
				if (!refresh?.url) return value;

				return (
					value.slice(0, refresh.urlStart) +
					rewriteUrl(refresh.url.trim(), context, meta) +
					value.slice(refresh.urlEnd)
				);
			}
			if (equiv !== "content-security-policy") return value;

			return politicaDoMeta(value, context.prefix.href, meta.nonce) ?? "";
		},
		content: ["meta"],
	},
	{
		// svg elements with an href property
		fn: (value, context, meta) => {
			// #id values are not rewritten
			if (value.startsWith("#")) return value;
			// O `baseVal` devolve o texto como o autor o escreveu, que vai no `$au` (ver
			// `rewriters/css.ts`).
			return rewriteUrl(value, context, meta, /^[a-z][a-z0-9+.-]*:/i.test(value) ? undefined : { autor: value });
		},
		href: [
			"use",
			"textPath",
			"mpath",
			"feImage",
			"animate",
			"animateMotion",
			"animateTransform",
			"set",
			"discard",
			"linearGradient",
			"radialGradient",
			"pattern",
			"filter",
		],
	},
];
