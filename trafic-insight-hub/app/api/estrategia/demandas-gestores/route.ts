import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { conferirDemandas, criarDemandas, DEMANDA_COLS, type NovaDemanda } from "@/lib/estrategia/demandas-gestor";

// Dez/2026: Demandas aos gestores (Relacionamento → Demandas).
//   GET                                   → demandas dos últimos 60 dias (abertas primeiro)
//   POST { acao: "criar", itens }         → cria/atualiza as demandas de um aviso enviado
//   POST { acao: "conferir", ids? }       → a API da Meta confere as abertas (todas ou só ids); devolve "faltam"
//   POST { acao: "concluir" | "cancelar" | "reabrir", id }
export const maxDuration = 60;

const semTabela = (m: string) => (/estr_demandas_gestor/.test(m) ? "Rode o SQL supabase/migrations/0064_demandas_gestores.sql no Supabase." : m);

export async function GET() {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista vê as demandas." }, { status: 403 });
    const desde = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const { data, error } = await ctx.db
      .from("estr_demandas_gestor")
      .select(DEMANDA_COLS)
      .eq("user_id", ctx.ownerId)
      .or(`status.eq.aberta,updated_at.gte.${desde}`)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw new Error(semTabela(error.message));
    return NextResponse.json({ demandas: data ?? [] });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista mexe nas demandas." }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as { acao?: string; itens?: NovaDemanda[]; ids?: string[]; id?: string };

    if (b.acao === "criar") {
      const n = await criarDemandas(ctx.db, ctx.ownerId, Array.isArray(b.itens) ? b.itens : []);
      return NextResponse.json({ ok: true, criadas: n });
    }

    if (b.acao === "conferir") {
      const token = await ctx.token();
      const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string") : undefined;
      const r = await conferirDemandas(ctx.db, ctx.ownerId, token, { ids, deadlineMs: Date.now() + 40_000 });
      return NextResponse.json(r);
    }

    const id = String(b.id ?? "");
    if (!id) throw new Error("Demanda não informada.");
    const agora = new Date().toISOString();
    const patch =
      b.acao === "concluir"
        ? { status: "concluida", concluido_em: agora, concluido_por: "manual", updated_at: agora }
        : b.acao === "cancelar"
          ? { status: "cancelada", updated_at: agora }
          : b.acao === "reabrir"
            ? { status: "aberta", concluido_em: null, concluido_por: null, updated_at: agora }
            : null;
    if (!patch) throw new Error("Ação inválida.");
    const { error } = await ctx.db.from("estr_demandas_gestor").update(patch).eq("id", id).eq("user_id", ctx.ownerId);
    if (error) throw new Error(/unique|duplicate/i.test(error.message) ? "Já existe outra demanda aberta desse tipo pra essa conta." : semTabela(error.message));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
