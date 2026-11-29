import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";

const STATUS = new Set(["encontrado", "abordado", "respondeu", "negociando", "fechado", "perdido"]);
const CAMPOS =
  "id, nicho, cidade, nome, endereco, telefone, telefone_intl, nota, total_avaliacoes, site, maps_url, qualificada, status, slug, visualizacoes, ultima_visualizacao, abordado_em, notas, created_at, html_proprio, na_fila, followups, precisa_humano, motivo_humano, ia_ativa, ultimo_erro, falhas, respondeu_em";

// Etapa 370: empresas do funil da HYPE (lista) e mudança de status/notas/HTML próprio.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const { data, error } = await db.from("hype_empresas").select(CAMPOS).eq("user_id", userId).order("created_at", { ascending: false }).limit(2000);
    if (error) throw error;
    const { data: clis } = await db.from("hype_clientes").select("id, empresa_id").eq("user_id", userId);
    const clienteDe = new Map((clis ?? []).map((c) => [c.empresa_id as string, c.id as string]));
    const empresas = (data ?? []).map(({ html_proprio, ...r }) => ({ ...r, tem_html_proprio: !!html_proprio, cliente_id: clienteDe.get(r.id as string) ?? null }));
    // Etapa 371: quantas abordagens/follow-ups saíram hoje (Brasília) — pro contador "enviadas hoje".
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const { count } = await db
      .from("hype_mensagens")
      .select("id, hype_empresas!inner(user_id)", { count: "exact", head: true })
      .eq("hype_empresas.user_id", userId)
      .in("tipo", ["abordagem", "followup1", "followup2"])
      .gte("created_at", new Date(`${hoje}T00:00:00-03:00`).toISOString());
    return NextResponse.json({ empresas, enviadas_hoje: count ?? 0 });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { id?: string; status?: string; notas?: string; html_proprio?: string | null };
    if (!body.id) throw new Error("Empresa não informada.");
    const patch: Record<string, unknown> = {};
    if (body.status !== undefined) {
      if (!STATUS.has(body.status)) throw new Error("Status inválido.");
      patch.status = body.status;
      if (body.status === "abordado") patch.abordado_em = new Date().toISOString();
    }
    if (body.notas !== undefined) patch.notas = String(body.notas);
    if (body.html_proprio !== undefined) patch.html_proprio = body.html_proprio ? String(body.html_proprio) : null;
    const { error } = await db.from("hype_empresas").update(patch).eq("id", body.id).eq("user_id", userId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
