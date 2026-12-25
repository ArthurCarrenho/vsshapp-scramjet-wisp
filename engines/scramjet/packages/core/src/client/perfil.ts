import { ScramjetClient } from "@client/index";

/**
 * O que separa os dados de um perfil dos de outro, na frente do prefixo do site.
 *
 * Todo documento do motor mora na mesma origem, e o que um site guarda se separa pelo nome. O
 * perfil padrão não tem prefixo: os dados que já estão no disco são dele. O `~` não aparece num
 * host nem num esquema, então a partição de um perfil nunca é o começo da de outro.
 */
export function prefixoDoPerfil(client: ScramjetClient): string {
	const perfil = client.context.config.perfil;

	return perfil ? `${perfil}~` : "";
}
