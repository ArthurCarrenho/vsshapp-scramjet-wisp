import { _URL } from "@/shared/snapshot";

// vssh fork: a versão que um site guarda para o navegador sem memória compartilhada.
//
// Fora de um documento isolado de outras origens não existe `SharedArrayBuffer`. O Google Earth
// escolhe no servidor, pelo User-Agent, entre a versão de várias threads, que para na abertura sem
// ela, e a de uma thread só, que ele serve ao Firefox e ao Safari e a quem pede `st=1`. O pedido
// que vai à rede leva o parâmetro; o endereço que a página vê e o da barra continuam sem ele.
export function enderecoNaRede(url: URL, destino: string, isolado: boolean): URL {
	if (isolado || (destino !== "document" && destino !== "iframe")) return url;
	if (url.hostname !== "earth.google.com" || !/^\/web(\/|$)/.test(url.pathname)) return url;
	if (url.searchParams.has("st")) return url;
	const naRede = new _URL(url.href);
	naRede.searchParams.set("st", "1");

	return naRede;
}
