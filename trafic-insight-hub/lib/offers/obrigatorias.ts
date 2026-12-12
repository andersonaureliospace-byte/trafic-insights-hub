// Dez/2026: quais ofertas cada conta é OBRIGADA a ter ativas — regra única usada pela aba Ofertas, pela ficha,
// pelo botão "Avisar gestor" e pela auditoria "Oferta faltando".
//   Conta em Inauguração (prioridade "inauguracao"): só INAUGURACAO.
//   Demais: GERAL e PROMO sempre; EXAME também, a não ser que a conta esteja marcada como "não anuncia Exame".

import { offerStatuses, type OffersSummary, type OfferStatus } from "@/lib/offers/rule";

export type ObrigKind = "geral" | "promo" | "exame" | "inauguracao";
export const OBRIG_LABEL: Record<ObrigKind, string> = { geral: "GERAL", promo: "PROMO", exame: "EXAME", inauguracao: "INAUGURACAO" };
export const STATUS_PT: Record<OfferStatus, string> = { ATIVO: "ativa", INATIVO: "desligada", INEXISTENTE: "não existe no mês" };

export const anunciaExame = (flags: { exame?: boolean } | undefined | null) => flags?.exame !== false; // padrão: anuncia

export function ofertasObrigatorias(priority: string | null | undefined, flags: { exame?: boolean } | undefined | null): ObrigKind[] {
  if (priority === "inauguracao") return ["inauguracao"];
  return anunciaExame(flags) ? ["geral", "promo", "exame"] : ["geral", "promo"];
}

export function ofertasFaltando(summary: OffersSummary | null | undefined, priority: string | null | undefined, flags: { exame?: boolean } | undefined | null) {
  if (!summary) return { status: null, missing: [] as ObrigKind[] };
  const status = offerStatuses(summary);
  return { status, missing: ofertasObrigatorias(priority, flags).filter((k) => status[k] !== "ATIVO") };
}

export function linhaFaltando(missing: ObrigKind[], status: Record<ObrigKind, OfferStatus>): string {
  return missing.map((k) => `${OBRIG_LABEL[k]} (${STATUS_PT[status[k]]})`).join(", ");
}
