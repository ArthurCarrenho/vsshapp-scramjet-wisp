import { ScramjetClient } from "@client/index";
import { _URL, String } from "@/shared/snapshot";

/**
 * A capa que o site mostra nos controles de mídia do sistema. O navegador resolve o endereço contra
 * a base do documento, que para ele é a do motor, e o site espera o dele de volta. O endereço
 * absoluto do site é o que o sistema busca, sem passar pelo motor.
 */
export default function (client: ScramjetClient) {
	client.Proxy("MediaMetadata", {
		construct(ctx) {
			const init = ctx.args[0] as MediaMetadataInit | undefined;
			if (!init?.artwork) return;
			ctx.args[0] = {
				...init,
				artwork: [...init.artwork].map((imagem) => {
					try {
						return { ...imagem, src: new _URL(String(imagem.src), client.meta.base).href };
					} catch {
						return imagem;
					}
				}),
			};
		},
	});
}
