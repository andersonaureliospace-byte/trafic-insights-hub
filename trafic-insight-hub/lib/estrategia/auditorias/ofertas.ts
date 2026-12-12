// Dez/2026: auditoria "Oferta faltando" — sem pedido à Meta. Usa o retrato das ofertas (hook offers-tick, ~05h20 e ~12h)
// e o que cada conta ANUNCIA (offer_flags: a mesma marcação da ficha do cliente e da aba Ofertas → Ofertas de cada conta).
//   Conta em Inauguração (prioridade "inauguracao"): cobra SÓ a INAUGURACAO.
//   Demais: GERAL sempre; EXAME e PROMO só se a conta estiver marcada como anunciando.
// Retrato com mais de 26 h fica de fora (não acusa com dado velho). Cada conta avisa 1x por dia por combinação faltando.

import type { SupabaseClient } from "@supabase/supabase-js";
import { readOffersSnapshot } from "@/lib/offers/snapshot";
import { offerStatuses, type OfferStatus } from "@/lib/offers/rule";
import { calendarSP } from "@/lib/estrategia/calc";
import type { Acc, CheckResult, Finding } from "./checks";

type Kind = "geral" | "exame" | "promo" | "inauguracao";
const LABEL: Record<Kind, string> = { geral: "GERAL", exame: "EXAME", promo: "PROMO", inauguracao: "INAUGURACAO" };
const WHY: Record<OfferStatus, string> = { ATIVO: "", INATIVO: "desligada", INEXISTENTE: "não existe no mês" };
const MAX_AGE_MS = 26 * 3600_000;

export async function runOfertasFaltando(db: SupabaseClient, userId: string, accounts: Acc[]): Promise<CheckResult> {
  const findings: Finding[] = [];
  const [snap, flagsRow] = await Promise.all([
    readOffersSnapshot(db as never, userId),
    db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", "offer_flags").maybeSingle(),
  ]);
  const flags = (flagsRow.data?.pref_value ?? {}) as Record<string, { exame?: boolean; promo?: boolean }>;
  const today = calendarSP().today;
  let checked = 0;

  for (const a of accounts) {
    const s = snap.accounts[a.id];
    if (!s || Date.now() - new Date(s.at).getTime() > MAX_AGE_MS) continue; // sem retrato (não IVS) ou retrato velho
    checked++;
    const st = offerStatuses(s.summary);
    const f = flags[a.id];
    const wants: Kind[] = a.priority === "inauguracao"
      ? ["inauguracao"]
      : (["geral", ...(f?.exame ? ["exame"] : []), ...(f?.promo ? ["promo"] : [])] as Kind[]);
    const missing = wants.filter((k) => st[k] !== "ATIVO");
    if (!missing.length) continue;
    findings.push({
      check: "ofertas",
      acc: a,
      line: `Oferta faltando: ${missing.map((k) => `${LABEL[k]} (${WHY[st[k]]})`).join(", ")}`,
      dedupe: `ofertas:${a.id}:${today}:${missing.join("+")}`,
    });
  }
  return { findings, calls: 0, skipped: 0, errors: [], checked };
}
