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
    .select("id, user_id, slug, nicho, cidade, nome, endereco, telefone, telefone_intl, nota, total_avaliacoes, horario, fotos, avaliacoes, html_proprio, visualizacoes, previa_expirada")
    .eq("slug", slug)
    .maybeSingle();
  if (!e) {
    return new Response("<!DOCTYPE html><meta charset=utf-8><title>Página não encontrada</title><p style='font-family:sans-serif;padding:40px'>Página não encontrada.</p>", {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const [{ data: modelo }, { data: cfg }, { data: cliente }] = await Promise.all([
    db.from("hype_modelos").select("html").eq("user_id", e.user_id).eq("nicho", e.nicho).maybeSingle(),
    db.from("hype_config").select("oferta_url").eq("user_id", e.user_id).maybeSingle(),
    db.from("hype_clientes").select("status, plano").eq("empresa_id", e.id).maybeSingle(),
  ]);

  // Etapa 372: empresa que virou cliente → site oficial (sem o botão da oferta). Pausado/cancelado → fora do ar.
  if (cliente && (cliente.status === "pausado" || cliente.status === "cancelado")) {
    return new Response("<!DOCTYPE html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Site indisponível</title><p style='font-family:sans-serif;padding:40px'>Este site está temporariamente indisponível.</p>", {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  const oficial = !!cliente;
  // Etapa 374: prévia apagada (24h depois do downsell do dia 5, sem resposta). Volta se a empresa responder.
  if (!oficial && e.previa_expirada) {
    return new Response("<!DOCTYPE html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Prévia expirada</title><div style='font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:24px;text-align:center'><h1 style='font-size:22px'>Esta prévia expirou</h1><p style='opacity:.75'>A prévia do site foi apagada. Se ainda tiver interesse, é só responder a nossa mensagem no WhatsApp.</p></div>", {
      status: 410,
      headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex" },
    });
  }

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
    modo: oficial ? "oficial" : "previa",
    semFormulario: oficial && cliente?.plano === "essencial",
    ofertaUrl: cfg?.oferta_url ?? "",
    fotoUrls: fotos.map((_, i) => `/p/${e.slug}/foto/${i}`),
    formAction: "/api/public/hype/lead",
    enviado: url.searchParams.get("enviado") === "1",
  });

  // Conta a visita (quem abriu a prévia sobe na fila do follow-up). Visita do próprio painel (?painel=1) não conta.
  if (!oficial && url.searchParams.get("painel") !== "1") {
    await db
      .from("hype_empresas")
      .update({ visualizacoes: (e.visualizacoes ?? 0) + 1, ultima_visualizacao: new Date().toISOString() })
      .eq("id", e.id);
  }

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...(oficial ? {} : { "X-Robots-Tag": "noindex" }) },
  });
}
