import { createServiceClient } from "@/lib/supabase/server";
import { renderPagina, MODELO_PADRAO, type EmpresaRender } from "@/lib/hype/render";
import type { Avaliacao } from "@/lib/hype/places";

export const dynamic = "force-dynamic";

// Etapa 370: prévia pública do site de uma empresa prospectada (HYPE). Abre sem login.
// Modelo usado: HTML próprio da empresa → modelo do nicho → modelo padrão.
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = createServiceClient();
  const { data: e } = await db
    .from("hype_empresas")
    .select("id, user_id, slug, nicho, cidade, nome, endereco, telefone, telefone_intl, nota, total_avaliacoes, horario, fotos, avaliacoes, html_proprio, visualizacoes")
    .eq("slug", slug)
    .maybeSingle();
  if (!e) {
    return new Response("<!DOCTYPE html><meta charset=utf-8><title>Página não encontrada</title><p style='font-family:sans-serif;padding:40px'>Página não encontrada.</p>", {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const [{ data: modelo }, { data: cfg }] = await Promise.all([
    db.from("hype_modelos").select("html").eq("user_id", e.user_id).eq("nicho", e.nicho).maybeSingle(),
    db.from("hype_config").select("oferta_url").eq("user_id", e.user_id).maybeSingle(),
  ]);

  const url = new URL(request.url);
  const fotos = Array.isArray(e.fotos) ? (e.fotos as string[]) : [];
  const empresa: EmpresaRender = {
    slug: e.slug,
    nome: e.nome,
    cidade: e.cidade,
    endereco: e.endereco,
    telefone: e.telefone,
    telefone_intl: e.telefone_intl,
    nota: e.nota == null ? null : Number(e.nota),
    total_avaliacoes: e.total_avaliacoes ?? 0,
    horario: Array.isArray(e.horario) ? (e.horario as string[]) : [],
    avaliacoes: Array.isArray(e.avaliacoes) ? (e.avaliacoes as Avaliacao[]) : [],
  };
  const html = renderPagina(e.html_proprio || modelo?.html || MODELO_PADRAO, empresa, {
    modo: "previa",
    ofertaUrl: cfg?.oferta_url ?? "",
    fotoUrls: fotos.map((_, i) => `/p/${e.slug}/foto/${i}`),
    formAction: "/api/public/hype/lead",
    enviado: url.searchParams.get("enviado") === "1",
  });

  // Conta a visita (quem abriu a prévia sobe na fila do follow-up). Visita do próprio painel (?painel=1) não conta.
  if (url.searchParams.get("painel") !== "1") {
    await db
      .from("hype_empresas")
      .update({ visualizacoes: (e.visualizacoes ?? 0) + 1, ultima_visualizacao: new Date().toISOString() })
      .eq("id", e.id);
  }

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
