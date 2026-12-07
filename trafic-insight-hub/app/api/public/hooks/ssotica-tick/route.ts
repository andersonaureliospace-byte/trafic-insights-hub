import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { inactiveAccountIds } from "@/lib/accounts/inactive";
import { getUserMetaToken } from "@/lib/current-user";
import { todayBrt } from "@/lib/meta/daily-range";
import { mesesDaTela } from "@/lib/ssotica/shared";
import { syncMes } from "@/lib/ssotica/sync";
import { withRunLog } from "@/lib/automation-runs";

// Aba Conversão: atualiza o mês atual e o anterior de cada loja com token. n8n: de madrugada, algumas chamadas seguidas;
// cada uma continua de onde a anterior parou (o que foi feito há menos de 6 h é pulado). Protegido por WHATSAPP_DISPATCH_SECRET.
export const maxDuration = 60;

export const POST = withRunLog("ssotica", async (request: Request) => {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const limite = Date.now() + 48_000;
  const db = createServiceClient();
  const { data, error } = await db.from("ssotica_lojas").select("user_id, ad_account_id").order("last_sync_at", { ascending: true, nullsFirst: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const m = mesesDaTela(todayBrt());
  const meses = [m.atual, m.fechados[0]].filter((x): x is string => !!x);

  const off = new Map<string, Set<string>>();
  const por = new Map<string, { updated: number; remaining: number; erros: string[] }>();
  for (const l of data ?? []) {
    const userId = l.user_id as string;
    const conta = l.ad_account_id as string;
    if (!off.has(userId)) off.set(userId, await inactiveAccountIds(db as never, userId));
    if (off.get(userId)!.has(conta) || off.get(userId)!.has(`act_${conta}`)) continue;
    const r = por.get(userId) ?? { updated: 0, remaining: 0, erros: [] };
    por.set(userId, r);
    for (const mes of meses) {
      if (Date.now() > limite - 15_000) {
        r.remaining++;
        continue;
      }
      try {
        const s = await syncMes(db, userId, conta, mes, () => getUserMetaToken(db as never, userId), { deadline: limite, frescoHoras: 6 });
        if (s !== "guardado") r.updated++;
      } catch (e) {
        r.erros.push(`${conta}: ${(e as Error).message}`);
        break;
      }
    }
  }
  // Loja com token recusado aparece na própria tela; aqui fica só no registro, sem mandar aviso no grupo.
  return NextResponse.json({ results: [...por].map(([userId, r]) => ({ userId, updated: r.updated, remaining: r.remaining, failed: r.erros })) });
});
