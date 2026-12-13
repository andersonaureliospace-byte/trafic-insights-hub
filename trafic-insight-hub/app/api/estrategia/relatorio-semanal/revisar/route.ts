import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { loadCarteira } from "@/lib/estrategia/auditorias/run";
import { publicUrl } from "@/lib/feedbacks/core";
import { dadosDaSemana, type Dia } from "@/lib/estrategia/relatorio-semanal/dados";
import { salvarGraficoSemana } from "@/lib/estrategia/relatorio-semanal/grafico";

// Dez/2026: revisão dos Relatórios semanais pelo celular (/m/relatorios).
//   GET  → relatórios ainda não enviados (últimos 10 dias): texto, imagem do gráfico e se já está revisado
//   POST { id, acao: "texto", resumo }   → salva o texto editado
//   POST { id, acao: "revisado", on }    → marca/desmarca como revisado (é o mesmo "Aprovado" do computador)
//   POST { id, acao: "grafico" }         → (re)gera a imagem do gráfico dos 7 dias e anexa no feedback
export const maxDuration = 60;

type Row = {
  id: string;
  ad_account_id: string;
  client_name: string | null;
  titulo: string | null;
  resumo: string | null;
  status: string;
  created_at: string;
  verified_at?: string | null;
  prints?: Array<{ path: string; mime?: string }> | null;
  dados?: { porDia?: Dia[]; cpaIdeal?: number | null } | null;
};

const ymdSP = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export async function GET() {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista revisa os relatórios." }, { status: 403 });
    const desde = new Date(Date.now() - 10 * 86_400_000).toISOString();
    const { data, error } = await ctx.db
      .from("client_feedbacks")
      .select("id, ad_account_id, client_name, titulo, resumo, status, created_at, verified_at, prints")
      .eq("user_id", ctx.ownerId)
      .ilike("titulo", "%Relatório semanal%")
      .neq("status", "enviado")
      .gte("created_at", desde)
      .order("client_name", { ascending: true })
      .limit(300);
    if (error) throw new Error(error.message);
    const itens = ((data ?? []) as Row[]).map((r) => ({
      id: r.id,
      cliente: r.client_name ?? r.ad_account_id,
      titulo: r.titulo,
      texto: r.resumo ?? "",
      revisado: !!r.verified_at,
      imagem: r.prints?.length ? publicUrl(ctx.db as never, r.prints[0].path) : null,
    }));
    return NextResponse.json({ itens });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista revisa os relatórios." }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as { id?: string; acao?: string; resumo?: string; on?: boolean };
    const id = String(b.id ?? "");
    if (!id) throw new Error("Relatório não informado.");

    const first = await ctx.db
      .from("client_feedbacks")
      .select("id, ad_account_id, client_name, titulo, resumo, status, created_at, prints, dados")
      .eq("id", id)
      .eq("user_id", ctx.ownerId)
      .maybeSingle();
    let fb = first.data as Row | null;
    if (first.error) {
      const sem = await ctx.db.from("client_feedbacks").select("id, ad_account_id, client_name, titulo, resumo, status, created_at, prints").eq("id", id).eq("user_id", ctx.ownerId).maybeSingle();
      fb = sem.data as Row | null;
    }
    if (!fb) throw new Error("Relatório não encontrado.");
    if (fb.status === "enviado") throw new Error("Esse relatório já foi enviado.");
    const agora = new Date().toISOString();

    if (b.acao === "texto") {
      const resumo = String(b.resumo ?? "").trim();
      if (!resumo) throw new Error("O texto não pode ficar vazio.");
      const { error } = await ctx.db.from("client_feedbacks").update({ resumo, updated_at: agora }).eq("id", id).eq("user_id", ctx.ownerId);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    if (b.acao === "revisado") {
      const on = b.on === true;
      const { error } = await ctx.db.from("client_feedbacks").update({ verified_at: on ? agora : null }).eq("id", id).eq("user_id", ctx.ownerId);
      if (error) throw new Error(/verified_at/.test(error.message) ? "Rode a migration 0052_feedback_verificado.sql no Supabase." : error.message);
      return NextResponse.json({ ok: true, revisado: on });
    }

    if (b.acao === "grafico") {
      let dias = fb.dados?.porDia;
      let ideal = fb.dados?.cpaIdeal ?? null;
      if (!dias?.length || ideal == null) {
        const carteira = await loadCarteira(ctx.db, ctx.ownerId);
        const acc = carteira.find((a) => a.id === String(fb.ad_account_id).replace(/^act_/, ""));
        if (ideal == null) ideal = acc?.cpaTarget ?? null;
        if (!dias?.length) {
          const token = await ctx.token();
          dias = (await dadosDaSemana(token, String(fb.ad_account_id).replace(/^act_/, ""), ymdSP(fb.created_at))).porDia ?? [];
        }
      }
      const img = await salvarGraficoSemana(ctx.db, ctx.ownerId, { cliente: fb.client_name ?? "", dias, ideal });
      // troca só a imagem do gráfico (a primeira); prints manuais que estiverem depois continuam
      const atuais = (fb.prints ?? []).filter((p) => !/-relatorio\.png$/.test(p.path));
      const prints = [img, ...atuais];
      const { error } = await ctx.db.from("client_feedbacks").update({ prints, updated_at: agora }).eq("id", id).eq("user_id", ctx.ownerId);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true, imagem: publicUrl(ctx.db as never, img.path) });
    }

    throw new Error("Ação inválida.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
