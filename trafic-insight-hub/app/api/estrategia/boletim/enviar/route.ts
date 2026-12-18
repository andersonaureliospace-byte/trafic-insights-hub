import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { loadCarteira } from "@/lib/estrategia/auditorias/run";
import { enviarBoletimManual } from "@/lib/estrategia/boletim";

// 18/12/2026: Boletim diário — envio manual pra contas escolhidas (botão "Enviar boletim agora" da ficha do cliente).
// Só o estrategista (gestor não manda mensagem no grupo do cliente).
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode enviar o boletim." }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as { accountIds?: unknown };
    const ids = (Array.isArray(b.accountIds) ? b.accountIds : []).map((x) => String(x).replace(/^act_/, "").trim()).filter((x) => /^\d+$/.test(x) && canSee(ctx, x));
    if (!ids.length) throw new Error("Escolha pelo menos uma conta da carteira.");
    const carteira = await loadCarteira(ctx.db, ctx.ownerId);
    const contas = carteira.filter((a) => ids.includes(a.id));
    if (!contas.length) throw new Error("Conta fora da carteira (ou arquivada).");
    const r = await enviarBoletimManual(ctx.db, ctx.ownerId, await ctx.token(), contas, Date.now() + 45_000);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
