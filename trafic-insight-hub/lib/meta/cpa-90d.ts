// Etapa 356: CPA médio dos últimos 90 dias por conta — aparece na ficha do cliente.
// Roda UMA vez por mês (dia 1, pelo n8n), com os 90 dias que terminam no último dia do mês anterior, e guarda em
// account_bindings (cpa_90d = arredondado pra cima no real inteiro; cpa_90d_exact = gasto ÷ resultados).
// Mesma regra do CPA das outras telas (getAccountInsight): fora [VAGA] e objetivos que não contam pra resultado.
// Custo: 1 pedido por conta por mês. O n8n chama algumas vezes seguidas; cada chamada continua de onde parou
// (conta que já tem o período do mês fica de fora, a não ser com force).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccountInsight } from "./insights";
import { addDaysYmd, todayBrt } from "./daily-range";

const CONCURRENCY = 3;

export function cpa90dPeriod(now: Date = new Date()): { since: string; until: string; key: string } {
  const today = todayBrt(now); // AAAA-MM-DD (Brasília)
  const until = addDaysYmd(`${today.slice(0, 8)}01`, -1); // último dia do mês anterior
  const since = addDaysYmd(until, -89); // 90 dias contando o "until"
  return { since, until, key: `${since}..${until}` };
}

// Arredonda pra cima no real inteiro (R$ 9,08 → R$ 10). A folga evita 6,0000001 virar 7.
export function ceilBRL(v: number): number {
  return Math.ceil(v - 1e-6);
}

export async function runCpa90d(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any, any, any>,
  userId: string,
  token: string,
  opts: { deadlineMs: number; force?: boolean },
): Promise<{ done: number; left: number; failed: string[] }> {
  const period = cpa90dPeriod();
  const { data, error } = await db
    .from("account_bindings")
    .select("ad_account_id, client_name, archived, cpa_90d_period")
    .eq("user_id", userId);
  if (error) throw new Error(`${error.message} (rode a migration 0051_cpa_90d.sql)`);
  const todo = ((data ?? []) as Array<{ ad_account_id: string; client_name: string | null; archived: boolean | null; cpa_90d_period: string | null }>).filter(
    (b) => !b.archived && (opts.force || b.cpa_90d_period !== period.key),
  );

  let done = 0;
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() < opts.deadlineMs) {
      const b = todo[next++];
      try {
        const ins = await getAccountInsight(token, b.ad_account_id, { since: period.since, until: period.until }, { skipBudget: true, skipStore: true });
        if (ins.insights_failed) throw new Error(ins.insights_error ?? "Meta não respondeu");
        const exact = ins.cost_per_result != null && ins.cost_per_result > 0 ? ins.cost_per_result : null;
        const { error: upErr } = await db
          .from("account_bindings")
          .update({
            cpa_90d: exact != null ? ceilBRL(exact) : null,
            cpa_90d_exact: exact != null ? Math.round(exact * 100) / 100 : null,
            cpa_90d_results: ins.results ?? null,
            cpa_90d_period: period.key,
            cpa_90d_at: new Date().toISOString(),
          })
          .eq("user_id", userId)
          .eq("ad_account_id", b.ad_account_id);
        if (upErr) throw new Error(upErr.message);
        done++;
      } catch (e) {
        failed.push(`${b.client_name ?? b.ad_account_id}: ${(e as Error).message.slice(0, 120)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
  return { done, left: Math.max(0, todo.length - done - failed.length), failed };
}
