// Etapa 370: mensagem de abordagem — variáveis {nome}, {nota}, {avaliacoes}, {cidade}, {link}.
export const MENSAGEM_PADRAO =
  "Oi! Vi que a {nome} tem nota {nota} com {avaliacoes} avaliações no Google, mas ainda não tem site. Montei uma prévia pra vocês: {link}\n\nSe gostar, em até 3 dias fica no ar com o seu domínio. Se não quiser receber mensagens, é só avisar.";

export const FOLLOWUP_1_PADRAO =
  "Oi! Conseguiu dar uma olhada na prévia do site da {nome}? {link}\n\nOs clientes que te procuram no Google iam cair direto no seu WhatsApp.";
// Etapa 374: dia 5 = downsell (plano Essencial). A prévia é apagada de verdade 24h depois, se não houver resposta.
export const FOLLOWUP_2_PADRAO =
  "Oi! Como não tivemos retorno, vamos apagar a prévia do site da {nome} dentro de 24 horas: {link}\n\nSe quiser manter, garanta já só o site no ar por apenas R$397/mês: {oferta_essencial}";

export const IA_BASE_PADRAO = `Quem somos: HYPE, agência que cria sites (landing pages) pra negócios locais aparecerem no Google e receberem clientes pelo WhatsApp.
O que a pessoa recebeu: uma prévia gratuita do site da empresa dela, montada com as informações e avaliações do Google.
Domínio: sim, o site fica no domínio próprio da empresa (ex.: nomedaempresa.com.br), registrado no CPF ou CNPJ do dono.
Prazo: o site fica no ar em até 3 dias depois do pagamento. Quem quiser mais rápido pode contratar a entrega expressa, em 2 horas (valor à parte, informado pelo Anderson).
Taxa de implantação: não tem.
Alterações: dá pra trocar textos, fotos e serviços antes de publicar.
Precisa de reunião? Não, tudo é resolvido pelo WhatsApp.
Planos e valores: estão na página de oferta (link no botão "Quero esse site no ar" da prévia). Não negocie preço nem dê desconto.`;

export function montarMensagem(
  modelo: string,
  e: { nome: string; nota: number | null; total_avaliacoes: number; cidade: string },
  link: string,
  oferta = "",
): string {
  return (modelo || MENSAGEM_PADRAO)
    .replaceAll("{oferta_essencial}", oferta ? `${oferta}${oferta.includes("?") ? "&" : "?"}plano=essencial` : link)
    .replaceAll("{oferta}", oferta || link)
    .replaceAll("{nome}", e.nome)
    .replaceAll("{nota}", e.nota == null ? "" : e.nota.toFixed(1).replace(".", ","))
    .replaceAll("{avaliacoes}", String(e.total_avaliacoes))
    .replaceAll("{cidade}", e.cidade)
    .replaceAll("{link}", link);
}

// Etapa 373: cobrança da mensalidade (InfinitePay) — {empresa}, {valor}, {vencimento}, {link}.
export const COBRANCA_PADRAO =
  "Olá! Aqui é da HYPE 😊 Segue o link da mensalidade do site da {empresa} ({valor}, vence dia {vencimento}): {link}\n\nPode pagar no Pix ou no cartão.";
export const LEMBRETE_PADRAO = "Oi! Lembrando que a mensalidade do site da {empresa} ({valor}) vence hoje: {link}";
export const ATRASO_PADRAO = "Oi! A mensalidade do site da {empresa} venceu dia {vencimento} e ainda está em aberto. Segue o link pra pagar: {link}";
