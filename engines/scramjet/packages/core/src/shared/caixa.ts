// O `sandbox` de um `<iframe>`, traduzido para o motor.
//
// Todo quadro do motor mora na origem do motor, atrás do service worker dele, e um quadro sem
// `allow-same-origin` teria origem opaca: o service worker não o atenderia, e o quadro abriria a
// página de erro do servidor. Por isso o navegador recebe sempre o `allow-same-origin`, e quem dá ao
// documento a origem opaca que o site pediu é o cliente (ver `client/opaca.ts`). As outras marcas
// vão como o site escreveu: sem `allow-scripts` nenhum código do quadro roda, que é a garantia de
// uma página que mostra um HTML de terceiro, como o corpo de um e-mail.
//
// Com `allow-scripts` e licença para navegar o topo, o atributo fica de fora. O topo do site é o
// quadro da aba, que para o navegador é um ancestral comum, e o `sandbox` impediria a navegação que
// o site permitiu.

const marcasDe = (valor: string) => valor.toLowerCase().split(/[\t\n\f\r ]+/).filter(Boolean);

/** O `sandbox` que vai ao navegador, ou `null` quando o quadro fica sem um. */
export function sandboxNativo(valor: string): string | null {
	const marcas = marcasDe(valor);
	if (marcas.includes("allow-scripts") && marcas.some((m) => m.startsWith("allow-top-navigation"))) return null;
	if (!marcas.includes("allow-same-origin")) marcas.push("allow-same-origin");

	return marcas.join(" ");
}

/** Se um quadro com este `sandbox` tem origem opaca. */
export function sandboxOpaco(valor: string): boolean {
	return !marcasDe(valor).includes("allow-same-origin");
}

/** A licença que este `sandbox` dá ao quadro para navegar o topo. */
export function licencaDoTopo(valor: string): "livre" | "gesto" | "nenhuma" {
	const marcas = marcasDe(valor);
	if (marcas.includes("allow-top-navigation")) return "livre";

	return marcas.includes("allow-top-navigation-by-user-activation") ? "gesto" : "nenhuma";
}
