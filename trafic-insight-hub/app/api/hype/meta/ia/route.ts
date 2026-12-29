import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta } from "@/lib/hype/meta-api";
import { lerExtra } from "@/lib/hype/meta-contas";
import { lerContexto, montarRascunho, pedirIA, type ArquivoPasta, type Contexto, type SaidaIA } from "@/lib/hype/meta-ia";

export const maxDuration = 60;

// Os dados da conta valem por 3 min: pedir ajuste não relê tudo na Meta.
const cache = new Map<string, { em: number; c: Contexto }>();

// Etapa 380: pedido em texto + arquivos da pasta → rascunho do anúncio. Não cria nada.
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { conta?: string; pedido?: string; arquivos?: ArquivoPasta[]; anterior?: { pedidos?: string[]; saida?: SaidaIA } | null };
    const conta = await exigirConta(db, userId, b.conta);
    const pedido = String(b.pedido ?? "").trim().slice(0, 4000);
    if (!pedido) throw new Error("Escreva o que você quer criar.");
    const arquivos = (Array.isArray(b.arquivos) ? b.arquivos : []).slice(0, 60).map((a): ArquivoPasta => ({ nome: String(a.nome).slice(0, 200), tipo: a.tipo === "video" ? "video" : "imagem", formato: a.formato ? String(a.formato).slice(0, 12) : undefined, marcado: !!a.marcado }));
    const k = `${userId}:${conta.conta_id}`;
    let c = cache.get(k);
    if (!c || Date.now() - c.em > 180_000) {
      const extra = await lerExtra(db, userId, conta.conta_id);
      c = { em: Date.now(), c: await lerContexto(await credHype(db, userId), conta.conta_id, extra.ig_id) };
      cache.set(k, c);
    }
    const anterior = b.anterior?.saida ? { pedidos: (b.anterior.pedidos ?? []).slice(-5).map((x) => String(x).slice(0, 1500)), saida: b.anterior.saida } : null;
    const saida = await pedirIA(c.c, { pedido, arquivos, anterior });
    if (saida.pergunta) return NextResponse.json({ pergunta: String(saida.pergunta), saida });
    return NextResponse.json({ resposta: String(saida.resposta ?? ""), saida, ...(await montarRascunho(saida, c.c, conta.conta_id, arquivos)) });
  } catch (e) {
    return hypeError(e);
  }
}
