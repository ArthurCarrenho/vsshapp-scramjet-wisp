import type { ScramjetClient } from "@client/index";

// vssh fork: um Chrome sem FedCM.
//
// No FedCM o próprio navegador fala com o provedor de identidade, a partir da origem do documento,
// que aqui é a do motor: o pedido sai sem os cookies do site, e o provedor recusa a origem. O
// "Continuar com o Google" que acha a interface na janela depende só dela, e o botão não faz nada.
// Sem as interfaces, a biblioteca do Google abre a janela de login e o cartão de sempre, como num
// navegador que não tem a API.
const INTERFACES = [
	"IdentityCredential",
	"IdentityCredentialError",
	"IdentityProvider",
	"IdentityUserInfo",
	"NavigatorLogin",
];

export default function (client: ScramjetClient, self: Self) {
	if (typeof (self as any).IdentityCredential !== "function") return;

	for (const nome of INTERFACES) delete (self as any)[nome];
	delete (self as any).Navigator?.prototype.login;

	// Um membro que o navegador não conhece é ignorado, sem que a leitura chegue a acontecer: é
	// lendo o `mode` que a biblioteca do Google descobre o FedCM dos botões.
	client.Proxy("CredentialsContainer.prototype.get", {
		apply(ctx) {
			const pedido = ctx.args[0] as any;
			if (!pedido || typeof pedido !== "object" || !("identity" in pedido)) return;
			const { identity: _ignorado, ...resto } = pedido;
			ctx.args[0] = resto;
		},
	});
}
