import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";

const STATUS = new Set(["encontrado", "abordado", "respondeu", "negociando", "fechado", "perdido"]);
const CAMPOS =
  "id, nicho, cidade, nome, endereco, telefone, telefone_intl, nota, total_avaliacoes, site, maps_url, qualificada, status, slug, visualizacoes, ultima_visualizacao, abordado_em, notas, created_at, html_proprio";

// Etapa 370: empresas do funil da HYPE (lista) e mudança de status/notas/HTML próprio.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const { data, error } = await db.from("hype_empresas").select(CAMPOS).eq("user_id", userId).order("created_at", { ascending: false }).limit(2000);
    if (error) throw error;
    const empresas = (data ?? []).map(({ html_proprio, ...r }) => ({ ...r, tem_html_proprio: !!html_proprio }));
    return NextResponse.json({ empresas });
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
