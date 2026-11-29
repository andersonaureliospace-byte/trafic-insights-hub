// Etapa 374: planos da HYPE. Essencial = só downsell (follow-up do dia 5), não aparece na página de oferta.
export const PLANOS = {
  essencial: { nome: "Essencial", preco: 397, itens: ["Site no ar no seu domínio", "Botão direto pro seu WhatsApp", "Fotos e avaliações do Google"] },
  profissional: {
    nome: "Profissional",
    preco: 799,
    itens: [
      "Site no ar no seu domínio",
      "Formulário de orçamento",
      "Cliente chamado no SEU WhatsApp na hora",
      "CRM pra acompanhar cada pedido",
      "Pedido de avaliação no Google automático",
    ],
  },
  completo: {
    nome: "Completo",
    preco: 997,
    itens: ["Tudo do Profissional", "Anúncios no Google (Google Ads) gerenciados", "Nova mensagem automática se o cliente não responder em 15 min"],
  },
} as const;
export type PlanoId = keyof typeof PLANOS;
export const PRAZO_NORMAL = "3 dias";
export const PRAZO_EXPRESSO = "2 horas";
