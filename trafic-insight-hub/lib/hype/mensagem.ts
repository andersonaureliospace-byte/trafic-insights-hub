// Etapa 370: mensagem de abordagem — variáveis {nome}, {nota}, {avaliacoes}, {cidade}, {link}.
export const MENSAGEM_PADRAO =
  "Oi! Vi que a {nome} tem nota {nota} com {avaliacoes} avaliações no Google, mas ainda não tem site. Montei uma prévia pra vocês: {link}\n\nSe gostar, em 48h fica no ar com o seu domínio. Se não quiser receber mensagens, é só avisar.";

export function montarMensagem(
  modelo: string,
  e: { nome: string; nota: number | null; total_avaliacoes: number; cidade: string },
  link: string,
): string {
  return (modelo || MENSAGEM_PADRAO)
    .replaceAll("{nome}", e.nome)
    .replaceAll("{nota}", e.nota == null ? "" : e.nota.toFixed(1).replace(".", ","))
    .replaceAll("{avaliacoes}", String(e.total_avaliacoes))
    .replaceAll("{cidade}", e.cidade)
    .replaceAll("{link}", link);
}
