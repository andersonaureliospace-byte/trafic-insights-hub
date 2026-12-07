import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccountInsight } from "@/lib/meta/insights";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { decifrar, somarVendas } from "./api";
import { intervaloDoMes } from "./shared";

export const donoDe = (userId: string, conta: string) => `${userId}:${conta}`;

// Atualiza UM mês de UMA loja. Mês fechado é refeito até 7 dias depois de virar (pega cancelamento) e depois fica guardado:
// assim a Meta e o ssOtica não são consultados de novo à toa.
export async function syncMes(
  db: SupabaseClient,
  userId: string,
  conta: string,
  mes: string,
  metaToken: () => Promise<string>,
  opts: { deadline: number; force?: boolean; frescoHoras?: number },
): Promise<"ok" | "guardado" | "sem-meta"> {
  const per = intervaloDoMes(mes, todayBrt());
  if (!per) throw new Error("Mês inválido.");
  const [{ data: loja, error }, { data: ja }] = await Promise.all([
    db.from("ssotica_lojas").select("loja, token_enc").eq("user_id", userId).eq("ad_account_id", conta).maybeSingle(),
    db.from("ssotica_mes").select("ate, leads, updated_at").eq("user_id", userId).eq("ad_account_id", conta).eq("mes", mes).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!loja) throw new Error("Essa loja ainda não tem token.");
  if (ja && !opts.force && ja.ate === per.until && ja.leads != null) {
    const feito = todayBrt(new Date(ja.updated_at as string));
    const fechadoDeVez = !todayBrt().startsWith(mes) && feito > addDaysYmd(per.until, 7);
    const fresco = opts.frescoHoras != null && Date.now() - Date.parse(ja.updated_at as string) < opts.frescoHoras * 3600_000;
    if (fechadoDeVez || fresco) return "guardado";
  }

  const status = (last_error: string | null) =>
    db
      .from("ssotica_lojas")
      .update(last_error ? { last_error } : { last_error: null, last_sync_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("ad_account_id", conta);

  try {
    const soma = await somarVendas(decifrar(loja.token_enc as string, donoDe(userId, conta)), loja.loja as string, per.since, per.until, opts.deadline);
    // Meta fora do ar não impede o faturamento; métricas da Meta ficam vazias, sem reaproveitar valores de outro período.
    let meta: { leads: number; investimento: number } | null = null;
    try {
      const ins = await getAccountInsight(await metaToken(), conta, per, { skipBudget: true });
      if (!ins.insights_failed) meta = { leads: ins.results ?? 0, investimento: ins.spend };
    } catch {
      /* fica null */
    }
    const { error: e2 } = await db
      .from("ssotica_mes")
      .upsert({
        user_id: userId,
        ad_account_id: conta,
        mes,
        ate: per.until,
        ...soma,
        // Se a Meta falhar, não mantenha conversas/investimento de uma consulta anterior
        // associados ao novo período de vendas do ssOtica.
        leads: meta?.leads ?? null,
        investimento: meta?.investimento ?? null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,ad_account_id,mes" });
    if (e2) throw new Error(e2.message);
    await status(null);
    return meta ? "ok" : "sem-meta";
  } catch (e) {
    await status((e as Error).message.slice(0, 300));
    throw e;
  }
}
