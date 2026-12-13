import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import type { EtapaSolicitacao, TipoSolicitacao } from "@/lib/estrategia/solicitacoes";

// Etapa 377: Solicitações dos clientes (arte / vídeo / copy).
//   GET                                   → abertas (pendente/aguardando) + enviadas dos últimos 30 dias
//   POST   { ad_account_id?, client_name, tipo }  → cria em "pendente"
//   PATCH  { id, etapa }                  → muda a etapa (reinicia a contagem do aviso)
//   DELETE ?id=                           → apaga
// Só estrategista/master (a regra do banco isola por login).
const TIPOS = new Set<TipoSolicitacao>(["arte", "video", "copy"]);
const ETAPAS = new Set<EtapaSolicitacao>(["pendente", "aguardando", "enviado"]);
const COLS = "id, ad_account_id, client_name, tipo, etapa, etapa_at, created_at";

async function ctxOuErro() {
  const ctx = await getHubCtx();
  if (ctx.isGestor) throw new Error("Sem permissão.");
  return ctx;
}

export async function GET() {
  try {
    const { db, ownerId } = await ctxOuErro();
    const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
    // Dez/2026: + contexto e solicitado_por (solicitação criada pela frase no grupo do cliente); sem as colunas, lê como antes
    const ler = (cols: string) => Promise.all([
      db.from("estr_solicitacoes").select(cols).eq("user_id", ownerId).neq("etapa", "enviado").order("created_at", { ascending: true }).limit(500),
      db.from("estr_solicitacoes").select(cols).eq("user_id", ownerId).eq("etapa", "enviado").gte("etapa_at", desde).order("etapa_at", { ascending: false }).limit(300),
    ]);
    let [abertas, enviadas] = await ler(`${COLS}, contexto, solicitado_por`);
    if (abertas.error && /contexto|solicitado_por/.test(abertas.error.message)) [abertas, enviadas] = await ler(COLS);
    if (abertas.error) {
      if (/estr_solicitacoes/.test(abertas.error.message)) throw new Error("Rode o SQL supabase/migrations/0059_solicitacoes_lembretes.sql no Supabase.");
      throw abertas.error;
    }
    return NextResponse.json({ solicitacoes: [...(abertas.data ?? []), ...(enviadas.data ?? [])] });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const b = (await request.json().catch(() => ({}))) as { ad_account_id?: string | null; client_name?: string; tipo?: string };
    const nome = String(b.client_name ?? "").trim();
    if (!nome) throw new Error("Escolha o cliente.");
    if (!TIPOS.has(b.tipo as TipoSolicitacao)) throw new Error("Tipo inválido.");
    const conta = b.ad_account_id ? String(b.ad_account_id).replace(/^act_/, "") : null;
    const { data, error } = await db
      .from("estr_solicitacoes")
      .insert({ user_id: ownerId, ad_account_id: conta, client_name: nome.slice(0, 200), tipo: b.tipo })
      .select(COLS)
      .single();
    if (error) throw error;
    return NextResponse.json({ solicitacao: data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const b = (await request.json().catch(() => ({}))) as { id?: string; etapa?: string };
    if (!b.id) throw new Error("Falta o id.");
    if (!ETAPAS.has(b.etapa as EtapaSolicitacao)) throw new Error("Etapa inválida.");
    const { data, error } = await db
      .from("estr_solicitacoes")
      .update({ etapa: b.etapa, etapa_at: new Date().toISOString() })
      .eq("id", b.id)
      .eq("user_id", ownerId)
      .select(COLS)
      .single();
    if (error) throw error;
    return NextResponse.json({ solicitacao: data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new Error("Falta o id.");
    const { error } = await db.from("estr_solicitacoes").delete().eq("id", id).eq("user_id", ownerId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
