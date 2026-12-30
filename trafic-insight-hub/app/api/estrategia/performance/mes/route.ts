import { NextResponse } from "next/server";
import { getHubCtx, allowedIds } from "@/lib/hub-context";
import { periodoDaConta } from "@/lib/estrategia/hoje-conta";
import { todayBrt } from "@/lib/meta/daily-range";
import { toObj, withLiveCache } from "@/lib/meta/live-cache";

// Dez/2026: gasto e conversas de um MÊS FECHADO inteiro, por conta, pra Análise de performance (bonificação).
// Vem da Meta (o backup diário só tem 40 dias) e fica guardado por 6 horas, pra não gastar pedido a cada abertura.
export const maxDuration = 60;

type Total = { spend: number; results: number };

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.access.role !== "master") return NextResponse.json({ error: "Só o master vê a análise de performance." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { mes?: unknown; accountIds?: unknown; force?: unknown };
    const mes = String(body.mes ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || mes >= todayBrt().slice(0, 7)) throw new Error("Escolha um mês já fechado.");
    const [ano, m] = mes.split("-").map(Number);
    const until = `${mes}-${String(new Date(Date.UTC(ano, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const ids = allowedIds(ctx, (Array.isArray(body.accountIds) ? body.accountIds : []).map(String)).slice(0, 12);
    const token = await ctx.token();
    let erro: string | null = null;
    const live = await withLiveCache<Total>(ctx.db, ctx.ownerId, `mes-${mes}`, ids, body.force === true ? 3 * 60_000 : 6 * 3600_000, async (faltam) => {
      const data = new Map<string, Total>();
      const failed: string[] = [];
      let next = 0;
      const worker = async () => {
        while (next < faltam.length) {
          const id = faltam[next++];
          try {
            data.set(id, await periodoDaConta(token, id, `${mes}-01`, until));
          } catch (e) {
            failed.push(id);
            erro = (e as Error).message;
            console.error("performance mes err", id, erro);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, faltam.length) }, worker));
      return { data, failed };
    });
    return NextResponse.json({ totais: toObj(live.data), failed: live.failed, erro });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
