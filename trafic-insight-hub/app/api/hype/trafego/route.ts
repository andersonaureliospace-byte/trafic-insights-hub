import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { getUserMetaToken } from "@/lib/current-user";
import { CONTA_CAMPOS, painelGoogle, painelMeta, type ContaAds } from "@/lib/hype/trafego";

// Etapa 375: painel de tráfego da HYPE — ?plataforma=meta|google. Adicionar (POST), editar/remover (PATCH).
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const plataforma = new URL(request.url).searchParams.get("plataforma") === "google" ? "google" : "meta";
    const { data, error } = await db.from("hype_contas_ads").select(CONTA_CAMPOS).eq("user_id", userId).eq("plataforma", plataforma).eq("ativo", true).order("cliente");
    if (error) throw error;
    const contas = (data ?? []) as ContaAds[];
    if (plataforma === "google") return NextResponse.json({ linhas: painelGoogle(contas) });
    if (!contas.length) return NextResponse.json({ linhas: [] });
    const token = await getUserMetaToken(db as never, userId);
    return NextResponse.json({ linhas: await painelMeta(token, contas) });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { plataforma?: string; conta_id?: string; nome?: string; cliente?: string };
    const plataforma = b.plataforma === "google" ? "google" : "meta";
    const conta = String(b.conta_id ?? "").replace(plataforma === "meta" ? /^act_/ : /\D/g, "").trim();
    if (!conta) throw new Error("Informe a conta.");
    const { error } = await db
      .from("hype_contas_ads")
      .upsert({ user_id: userId, plataforma, conta_id: conta, nome: String(b.nome ?? ""), cliente: String(b.cliente ?? b.nome ?? ""), ativo: true }, { onConflict: "user_id,plataforma,conta_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { id?: string; cliente?: string; verba_mensal?: number; cpa_meta?: number | null; ativo?: boolean; saldo_atual?: number | null; recarga?: number };
    const patch: Record<string, unknown> = {};
    if (b.cliente !== undefined) patch.cliente = String(b.cliente).trim();
    if (b.verba_mensal !== undefined) patch.verba_mensal = Math.max(0, Number(b.verba_mensal) || 0);
    if (b.cpa_meta !== undefined) patch.cpa_meta = b.cpa_meta == null || String(b.cpa_meta) === "" ? null : Math.max(0, Number(b.cpa_meta) || 0);
    if (b.ativo !== undefined) patch.ativo = !!b.ativo;
    // Etapa 376: saldo do Google (informado na mão) e recargas — o Hub desconta o gasto que o script manda
    if (b.saldo_atual !== undefined) {
      patch.saldo_estimado = b.saldo_atual == null || String(b.saldo_atual) === "" ? null : Number(b.saldo_atual);
      patch.saldo_atualizado_em = new Date().toISOString();
    }
    if (b.recarga) {
      const { data: cur } = await db.from("hype_contas_ads").select("saldo_estimado").eq("id", b.id ?? "").eq("user_id", userId).maybeSingle();
      patch.saldo_estimado = Number(cur?.saldo_estimado ?? 0) + Math.max(0, Number(b.recarga) || 0);
      patch.saldo_atualizado_em = new Date().toISOString();
    }
    const { error } = await db.from("hype_contas_ads").update(patch).eq("id", b.id ?? "").eq("user_id", userId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
