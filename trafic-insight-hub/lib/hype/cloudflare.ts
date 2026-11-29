// Etapa 373: publicação dos sites dos clientes na Cloudflare (grátis).
// O Hub monta a página oficial e grava no KV (SITES); um Worker só (hype-sites) serve todos os domínios.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { HypeConfig } from "@/lib/hype/whatsapp";
import { appUrl } from "@/lib/hype/whatsapp";
import { renderPagina, MODELO_PADRAO, type EmpresaRender } from "@/lib/hype/render";
import { urlDaFoto, type Avaliacao } from "@/lib/hype/places";

const CF = "https://api.cloudflare.com/client/v4";

export const normalizarDominio = (d: string) =>
  d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");

function exigir(cfg: HypeConfig) {
  if (!cfg.cf_account_id || !cfg.cf_api_token || !cfg.cf_kv_id) throw new Error("Configure a Cloudflare em HYPE → Configurações (ID da conta, token e ID do KV).");
}

async function cf(cfg: HypeConfig, path: string, init: RequestInit) {
  const res = await fetch(`${CF}${path}`, { ...init, headers: { Authorization: `Bearer ${cfg.cf_api_token}`, ...(init.headers ?? {}) }, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; errors?: Array<{ message?: string }> };
  if (!res.ok || j.success === false) throw new Error(`Cloudflare: ${j.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`}`);
  return j;
}

export async function kvPut(cfg: HypeConfig, chave: string, corpo: string | ArrayBuffer, tipo = "text/plain") {
  exigir(cfg);
  await cf(cfg, `/accounts/${cfg.cf_account_id}/storage/kv/namespaces/${cfg.cf_kv_id}/values/${encodeURIComponent(chave)}`, {
    method: "PUT",
    headers: { "Content-Type": tipo },
    body: corpo,
  });
}

// Liga o domínio (e o www) ao Worker. O domínio já precisa estar adicionado na Cloudflare (nameservers trocados).
export async function ligarDominio(cfg: HypeConfig, dominio: string) {
  exigir(cfg);
  for (const hostname of [dominio, `www.${dominio}`]) {
    await cf(cfg, `/accounts/${cfg.cf_account_id}/workers/domains`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostname, service: cfg.cf_worker || "hype-sites", zone_name: dominio }),
    });
  }
}

// Monta e publica o site oficial de um cliente. Devolve avisos (ex.: domínio ainda não ligado).
export async function publicarSite(db: SupabaseClient, cfg: HypeConfig, clienteId: string): Promise<{ dominio: string; avisos: string[] }> {
  exigir(cfg);
  const { data: c } = await db.from("hype_clientes").select("id, user_id, empresa_id, plano, status, dominio").eq("id", clienteId).maybeSingle();
  if (!c) throw new Error("Cliente não encontrado.");
  const dominio = normalizarDominio(c.dominio ?? "");
  if (!dominio || !dominio.includes(".")) throw new Error("Preencha o domínio do cliente na ficha (ex.: marmorariasaojose.com.br).");
  if (!c.empresa_id) throw new Error("Cliente sem empresa de origem.");
  const { data: e } = await db
    .from("hype_empresas")
    .select("slug, nicho, cidade, nome, endereco, telefone, telefone_intl, nota, total_avaliacoes, horario, fotos, avaliacoes, html_proprio")
    .eq("id", c.empresa_id)
    .maybeSingle();
  if (!e) throw new Error("Empresa não encontrada.");
  const { data: modelo } = await db.from("hype_modelos").select("html").eq("user_id", c.user_id).eq("nicho", e.nicho).maybeSingle();

  const avisos: string[] = [];
  // Fotos: baixa do Google e grava no KV (o site não depende do Hub nem da cota do Google)
  const fotos = Array.isArray(e.fotos) ? (e.fotos as string[]) : [];
  const fotoUrls: string[] = [];
  for (let i = 0; i < fotos.length; i++) {
    try {
      const link = await urlDaFoto(fotos[i]);
      const img = link ? await fetch(link) : null;
      if (!img?.ok) continue;
      await kvPut(cfg, `foto:${dominio}:${fotoUrls.length}`, await img.arrayBuffer(), "application/octet-stream");
      fotoUrls.push(`/foto/${fotoUrls.length}`);
    } catch {
      avisos.push(`Foto ${i + 1} não foi publicada.`);
    }
  }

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
  const base = {
    modo: "oficial" as const,
    ofertaUrl: "",
    fotoUrls,
    formAction: `${appUrl()}/api/public/hype/lead`,
    voltarUrl: `https://${dominio}/`,
    semFormulario: c.plano === "essencial",
  };
  const html = e.html_proprio || modelo?.html || MODELO_PADRAO;
  await kvPut(cfg, `site:${dominio}`, renderPagina(html, empresa, base), "text/html");
  await kvPut(cfg, `site-ok:${dominio}`, renderPagina(html, empresa, { ...base, enviado: true }), "text/html");

  try {
    await ligarDominio(cfg, dominio);
  } catch (err) {
    avisos.push(`Página publicada, mas o domínio ainda não foi ligado: ${(err as Error).message}. Confira se ${dominio} já está ativo na Cloudflare e clique em Publicar de novo.`);
  }
  await db.from("hype_clientes").update({ dominio, publicado_em: new Date().toISOString(), publicacao_erro: avisos.join(" ") || null }).eq("id", c.id);
  return { dominio, avisos };
}
