import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { createServiceClient } from "@/lib/supabase/server";
import { todayBrt } from "@/lib/meta/daily-range";
import { mesesDaTela } from "@/lib/ssotica/shared";
import { syncMes } from "@/lib/ssotica/sync";

// Um mês de uma loja por chamada (a tela chama em fila e mostra o progresso).
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
    const b = (await request.json()) as { conta?: string; mes?: string };
    const m = mesesDaTela(todayBrt());
    const mes = String(b.mes ?? "");
    if (mes !== m.atual && !m.fechados.includes(mes)) throw new Error("Mês fora do período da tela.");
    const status = await syncMes(createServiceClient(), ctx.ownerId, String(b.conta ?? "").replace(/\D/g, ""), mes, ctx.token, { deadline: Date.now() + 40_000 });
    return NextResponse.json({ ok: true, status });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
