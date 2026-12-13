// Dez/2026: auditoria "Oferta faltando" — sem pedido à Meta. Usa o retrato das ofertas (hook offers-tick, ~05h20 e ~12h)
// e a regra de ofertas obrigatórias (lib/offers/obrigatorias.ts): GERAL e PROMO sempre, EXAME salvo marcação
// "não anuncia Exame", conta em Inauguração só INAUGURACAO. Retrato com mais de 26 h fica de fora.
// Cada conta avisa 1x por dia por combinação faltando.

import type { SupabaseClient } from "@supabase/supabase-js";
import { readOffersSnapshot } from "@/lib/offers/snapshot";
import { linhaFaltando, ofertasFaltando } from "@/lib/offers/obrigatorias";
import { calendarSP } from "@/lib/estrategia/calc";
import type { Acc, CheckResult, Finding } from "./checks";

const MAX_AGE_MS = 26 * 3600_000;

export async function runOfertasFaltando(db: SupabaseClient, userId: string, accounts: Acc[]): Promise<CheckResult> {
  const findings: Finding[] = [];
  const [snap, flagsRow] = await Promise.all([
    readOffersSnapshot(db as never, userId),
    db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", "offer_flags").maybeSingle(),
  ]);
  const flags = (flagsRow.data?.pref_value ?? {}) as Record<string, { exame?: boolean }>;
  const today = calendarSP().today;
  let checked = 0;

  for (const a of accounts) {
    const s = snap.accounts[a.id];
    if (!s || Date.now() - new Date(s.at).getTime() > MAX_AGE_MS) continue; // sem retrato (não IVS) ou retrato velho
    checked++;
    const { status, missing } = ofertasFaltando(s.summary, a.priority, flags[a.id]);
    if (!status || !missing.length) continue;
    findings.push({
      check: "ofertas",
      acc: a,
      line: `sem criativos ativos de ${linhaFaltando(missing, status)}`,
      dedupe: `ofertas:${a.id}:${today}:${missing.join("+")}`,
    });
  }
  return { findings, calls: 0, skipped: 0, errors: [], checked };
}
