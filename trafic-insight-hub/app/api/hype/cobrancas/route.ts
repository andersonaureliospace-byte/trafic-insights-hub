import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { lerConfig } from "@/lib/hype/whatsapp";
import { COBRANCA_CAMPOS, enviarCobranca, garantirCobranca, hojeBrasilia, type Cobranca } from "@/lib/hype/financeiro";

// Etapa 373: Financeiro — lista de cobranças, gerar cobrança (ativação ou mensalidade), reenviar, dar baixa manual, cancelar.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const [{ data: cobs, error }, { data: clis }] = await Promise.all([
      db.from("hype_cobrancas").select(COBRANCA_CAMPOS).eq("user_id", userId).order("vencimento", { ascending: false }).limit(500),
      db.from("hype_clientes").select("id, nome, status, mensalidade, plano").eq("user_id", userId),
    ]);
    if (error) throw error;
    return NextResponse.json({ cobrancas: cobs ?? [], clientes: clis ?? [], hoje: hojeBrasilia() });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    // Etapa 374: "primeira" = 1ª mensalidade (vence hoje, paga no fechamento); "ativacao" = entrega expressa (2h).
    const b = (await request.json()) as { cliente_id?: string; tipo?: "ativacao" | "mensalidade" | "primeira"; enviar?: boolean };
    const { data: cli } = await db
      .from("hype_clientes")
      .select("id, nome, whatsapp, mensalidade, vencimento_dia, status, ativado_em")
      .eq("id", b.cliente_id ?? "")
      .eq("user_id", userId)
      .maybeSingle();
    if (!cli) throw new Error("Cliente não encontrado.");
    const cfg = await lerConfig(db, userId);
    const hoje = hojeBrasilia();
    const cob =
      b.tipo === "primeira"
        ? await garantirCobranca(db, cfg, userId, cli, "mensalidade", hoje.slice(0, 7), Number(cli.mensalidade), hoje)
        : b.tipo === "mensalidade"
        ? await garantirCobranca(db, cfg, userId, cli, "mensalidade", hoje.slice(0, 7), Number(cli.mensalidade), `${hoje.slice(0, 7)}-${String(cli.vencimento_dia).padStart(2, "0")}`)
        : await garantirCobranca(db, cfg, userId, cli, "ativacao", "ativacao", cfg.ativacao_valor, hoje);
    if (b.enviar) await enviarCobranca(db, cfg, cli, cob);
    return NextResponse.json({ cobranca: cob });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { id?: string; acao?: "pago" | "cancelar" | "reenviar" };
    const { data: cob } = await db.from("hype_cobrancas").select(COBRANCA_CAMPOS).eq("id", b.id ?? "").eq("user_id", userId).maybeSingle();
    if (!cob) throw new Error("Cobrança não encontrada.");
    if (b.acao === "pago") await db.from("hype_cobrancas").update({ status: "pago", pago_em: new Date().toISOString(), capture_method: "manual" }).eq("id", cob.id);
    else if (b.acao === "cancelar") await db.from("hype_cobrancas").update({ status: "cancelado" }).eq("id", cob.id);
    else if (b.acao === "reenviar") {
      const { data: cli } = await db.from("hype_clientes").select("id, nome, whatsapp, mensalidade, vencimento_dia, status, ativado_em").eq("id", cob.cliente_id).maybeSingle();
      if (!cli) throw new Error("Cliente não encontrado.");
      const cfg = await lerConfig(db, userId);
      const c = await garantirCobranca(db, cfg, userId, cli, (cob as Cobranca).tipo, cob.referencia, Number(cob.valor), cob.vencimento);
      await enviarCobranca(db, cfg, cli, c);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
