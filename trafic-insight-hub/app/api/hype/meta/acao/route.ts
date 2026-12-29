import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta, registrarAcao } from "@/lib/hype/meta-api";
import { prepararAcao, type PedidoAcao } from "@/lib/hype/meta-gestor";

export const maxDuration = 60;

// Etapa 379: histórico do que foi alterado pelo Hub nesta conta.
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const conta = await exigirConta(db, userId, new URL(request.url).searchParams.get("conta"));
    const { data, error } = await db.from("hype_meta_acoes").select("id, acao, resumo, created_at").eq("user_id", userId).eq("conta_id", conta.conta_id).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return NextResponse.json({ acoes: data ?? [] });
  } catch (e) {
    return hypeError(e);
  }
}

// Sem `aplicar`: só devolve o que vai mudar. Com `aplicar: true`: executa na Meta e registra.
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as PedidoAcao & { conta?: string; aplicar?: boolean };
    const conta = await exigirConta(db, userId, b.conta);
    const p = await prepararAcao(await credHype(db, userId), conta.conta_id, b);
    if (b.aplicar !== true) return NextResponse.json({ resumo: p.resumo, avisos: p.avisos });
    const r = await p.aplicar();
    await registrarAcao(db, userId, { conta_id: conta.conta_id, acao: b.acao, objeto_id: b.id, resumo: p.resumo, detalhes: { ...p.detalhes, ...r } });
    return NextResponse.json({ ok: true, resumo: p.resumo, ...r });
  } catch (e) {
    return hypeError(e);
  }
}
