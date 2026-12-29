import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta } from "@/lib/hype/meta-api";
import { arvore, infoConta, lerExtra, saldoConta, situacaoConta } from "@/lib/hype/meta-contas";
import { montarMetas, RESULTADOS_META } from "@/lib/hype/meta-resultados";

export const maxDuration = 60;

// Etapa 379: conta da HYPE por dentro. ?conta=&periodo=&pausados=1 → árvore com resultado e decisão; ?so=ficha → só o cadastro (sem Meta).
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const q = new URL(request.url).searchParams;
    const conta = await exigirConta(db, userId, q.get("conta"));
    const extra = await lerExtra(db, userId, conta.conta_id);
    const ficha = { ...conta, cpa_meta: conta.cpa_meta == null ? null : Number(conta.cpa_meta), extra };
    if (q.get("so") === "ficha") return NextResponse.json({ ficha });
    const cred = await credHype(db, userId);
    const metas = montarMetas(conta.cpa_meta, extra);
    const [info, t] = await Promise.all([infoConta(cred, conta.conta_id), arvore(cred, conta.conta_id, q.get("periodo") ?? "7d", q.get("pausados") === "1", metas)]);
    return NextResponse.json({ ficha, metas, moeda: info.currency ?? "BRL", situacao: situacaoConta(info), saldo: saldoConta(info), ...t });
  } catch (e) {
    return hypeError(e);
  }
}

const numOuNull = (v: unknown) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error("Valor inválido.");
  return n || null;
};

// Metas de custo, limite da auditoria, Instagram e destino do relatório.
export async function PUT(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as Record<string, unknown>;
    const conta = await exigirConta(db, userId, b.conta);
    const row: Record<string, unknown> = { user_id: userId, conta_id: conta.conta_id, updated_at: new Date().toISOString() };
    if (b.resultado !== undefined) {
      const r = String(b.resultado);
      if (r && !RESULTADOS_META.includes(r)) throw new Error("Resultado inválido.");
      row.resultado = r;
    }
    if (b.toleravel !== undefined) row.toleravel = numOuNull(b.toleravel);
    if (b.gasto_minimo !== undefined) row.gasto_minimo = numOuNull(b.gasto_minimo);
    if (b.limite_custo !== undefined) row.limite_custo = numOuNull(b.limite_custo) ?? 30;
    for (const k of ["ig_id", "ig_usuario", "destino_relatorio", "destino_nome"]) if (b[k] !== undefined) row[k] = String(b[k] ?? "").trim();
    if (b.ideal !== undefined) {
      const ideal = numOuNull(b.ideal);
      const tol = numOuNull(b.toleravel);
      if (ideal && tol && tol < ideal) throw new Error("O tolerável precisa ser maior que o ideal.");
      const { error } = await db.from("hype_contas_ads").update({ cpa_meta: ideal }).eq("id", conta.id).eq("user_id", userId);
      if (error) throw error;
    }
    const { error } = await db.from("hype_meta_contas").upsert(row, { onConflict: "user_id,conta_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
