import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta, registrarAcao } from "@/lib/hype/meta-api";
import { relatorioCliente } from "@/lib/hype/meta-relatorio";
import { whatsappDoHub } from "@/lib/hype/pente-fino";
import { waDigits } from "@/lib/hype/slug";
import { sendText } from "@/lib/whatsapp/client";

export const maxDuration = 60;

// Etapa 379: relatório pro cliente — GET monta o texto; POST envia o texto (já revisado na tela) pelo WhatsApp do Hub.
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const q = new URL(request.url).searchParams;
    const conta = await exigirConta(db, userId, q.get("conta"));
    const dias = Math.min(90, Math.max(1, Math.round(Number(q.get("dias")) || 7)));
    return NextResponse.json({ texto: await relatorioCliente(await credHype(db, userId), conta.conta_id, conta.cliente || conta.nome, dias) });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { conta?: string; destino?: string; texto?: string };
    const conta = await exigirConta(db, userId, b.conta);
    const texto = String(b.texto ?? "").trim();
    const bruto = String(b.destino ?? "").trim();
    const destino = bruto.endsWith("@g.us") ? bruto : waDigits(bruto);
    if (!texto) throw new Error("O relatório está vazio.");
    if (!destino.endsWith("@g.us") && destino.length < 12) throw new Error("Escolha o grupo ou informe o número com DDD.");
    await sendText(await whatsappDoHub(db, userId), destino, texto);
    await registrarAcao(db, userId, { conta_id: conta.conta_id, acao: "relatorio", resumo: "Relatório enviado no WhatsApp", detalhes: { destino, texto } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
