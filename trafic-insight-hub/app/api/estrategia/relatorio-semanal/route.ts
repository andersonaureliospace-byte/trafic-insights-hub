import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { loadCarteira } from "@/lib/estrategia/auditorias/run";
import { gerarRelatorios } from "@/lib/estrategia/relatorio-semanal/gerar";

// Dez/2026: botão "Gerar relatórios da semana" (aba Feedback). Cada chamada gera o que couber (~40 s) e devolve
// quais contas já foram tentadas; a tela chama de novo passando `pular` até não faltar nenhuma. Não duplica.
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode gerar os relatórios." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { pular?: unknown };
    const pular = Array.isArray(body.pular) ? body.pular.filter((x): x is string => typeof x === "string") : [];
    const [carteira, token] = await Promise.all([loadCarteira(ctx.db, ctx.ownerId), ctx.token()]);
    const r = await gerarRelatorios(ctx.db, ctx.ownerId, token, carteira, { deadlineMs: Date.now() + 45_000, pular, max: 1 } /* dez/2026 (14/12): uma conta por chamada — nunca estoura os 60 s da Vercel */);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
