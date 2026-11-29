// Etapa 370: monta a página (prévia ou oficial) trocando os marcadores do modelo pelos dados da empresa.
// Funciona no servidor (rota /p/:slug) e no navegador (pré-visualização da tela Modelos).

import type { Avaliacao } from "@/lib/hype/places";
import { waDigits } from "@/lib/hype/slug";

export interface EmpresaRender {
  slug: string;
  nome: string;
  cidade: string;
  endereco: string | null;
  telefone: string | null;
  telefone_intl: string | null;
  nota: number | null;
  total_avaliacoes: number;
  horario: string[];
  avaliacoes: Avaliacao[];
}

export interface RenderOpts {
  modo: "previa" | "oficial";
  ofertaUrl: string; // página de oferta da HYPE (botão {{cta_oferta}})
  fotoUrls: string[];
  formAction: string; // pra onde o formulário envia
  enviado?: boolean; // depois de enviar o formulário
  semFormulario?: boolean; // plano Essencial: só o botão do WhatsApp
  voltarUrl?: string; // site publicado fora do Hub (Cloudflare): pra onde volta depois de enviar o formulário
}

export const MARCADORES: Array<{ k: string; desc: string; obrigatorio?: boolean }> = [
  { k: "nome", desc: "Nome da empresa", obrigatorio: true },
  { k: "cidade", desc: "Cidade" },
  { k: "endereco", desc: "Endereço completo" },
  { k: "nota", desc: "Nota no Google (ex.: 4,8)" },
  { k: "total_avaliacoes", desc: "Quantidade de avaliações" },
  { k: "horario", desc: "Lista com o horário de funcionamento" },
  { k: "whatsapp_link", desc: "Link do WhatsApp da empresa (use em href)" },
  { k: "mapa", desc: "Mapa do Google com o endereço" },
  { k: "fotos", desc: "Galeria com as fotos do Google" },
  { k: "avaliacoes", desc: "Cards com as avaliações reais" },
  { k: "formulario", desc: "Formulário de orçamento (ligado ao Hub)", obrigatorio: true },
  { k: "cta_oferta", desc: "Botão da oferta HYPE (só na prévia, some no site oficial)" },
];

export function marcadoresFaltando(html: string): string[] {
  return MARCADORES.filter((m) => m.obrigatorio && !new RegExp(`\\{\\{\\s*${m.k}\\s*\\}\\}`).test(html)).map((m) => m.k);
}

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const fmtNota = (n: number | null) => (n == null ? "" : n.toFixed(1).replace(".", ","));
const estrelas = (n: number | null) => "★★★★★".slice(0, Math.round(n ?? 5)).padEnd(5, "☆");

function blocoFotos(urls: string[], nome: string) {
  if (!urls.length) return "";
  const imgs = urls
    .map((u, i) => `<img src="${esc(u)}" alt="${esc(nome)} — foto ${i + 1}" loading="lazy" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px;display:block">`)
    .join("");
  return `<div class="hype-fotos" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">${imgs}</div><p style="font-size:11px;opacity:.6;margin-top:6px">Fotos: Google</p>`;
}

function blocoAvaliacoes(av: Avaliacao[]) {
  if (!av.length) return "";
  const cards = av
    .map(
      (a) =>
        `<div class="hype-avaliacao" style="border:1px solid rgba(127,127,127,.25);border-radius:12px;padding:16px"><div style="color:#f5b301;letter-spacing:2px">${estrelas(a.nota)}</div><p style="margin:8px 0">${esc(a.texto.length > 280 ? `${a.texto.slice(0, 277)}…` : a.texto)}</p><div style="font-size:13px;opacity:.7">${esc(a.autor)}${a.quando ? ` · ${esc(a.quando)}` : ""}</div></div>`,
    )
    .join("");
  return `<div class="hype-avaliacoes" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">${cards}</div><p style="font-size:11px;opacity:.6;margin-top:6px">Avaliações: Google</p>`;
}

function blocoHorario(h: string[]) {
  if (!h.length) return "";
  return `<ul class="hype-horario" style="list-style:none;padding:0;margin:0;line-height:1.8">${h.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
}

function blocoMapa(e: EmpresaRender) {
  const q = encodeURIComponent(`${e.nome} ${e.endereco ?? e.cidade}`);
  return `<iframe class="hype-mapa" title="Mapa" src="https://maps.google.com/maps?q=${q}&output=embed" style="width:100%;height:320px;border:0;border-radius:12px" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
}

function blocoFormulario(e: EmpresaRender, o: RenderOpts) {
  if (o.enviado) {
    return `<div class="hype-form-ok" id="contato" style="padding:16px;border-radius:12px;background:rgba(22,163,74,.12);color:inherit">Recebemos seu pedido! Em instantes falamos com você no WhatsApp.</div>`;
  }
  const campo = "width:100%;padding:12px 14px;border-radius:10px;border:1px solid rgba(127,127,127,.35);font:inherit;box-sizing:border-box;background:#fff;color:#111";
  return `<form class="hype-form" id="contato" method="post" action="${esc(o.formAction)}" style="display:grid;gap:10px;max-width:440px">
<input type="hidden" name="slug" value="${esc(e.slug)}">${o.voltarUrl ? `\n<input type="hidden" name="voltar" value="${esc(o.voltarUrl)}">` : ""}
<input type="text" name="site" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
<input name="nome" required placeholder="Seu nome" autocomplete="name" style="${campo}">
<input name="telefone" required placeholder="Seu WhatsApp com DDD" inputmode="tel" autocomplete="tel" style="${campo}">
<textarea name="mensagem" rows="3" placeholder="Do que você precisa?" style="${campo}"></textarea>
<button type="submit" style="padding:14px;border:0;border-radius:10px;background:#16a34a;color:#fff;font:inherit;font-weight:700;cursor:pointer">Pedir orçamento</button>
</form>`;
}

function blocoCta(e: EmpresaRender, o: RenderOpts) {
  if (o.modo !== "previa") return "";
  const href = o.ofertaUrl ? `${o.ofertaUrl}${o.ofertaUrl.includes("?") ? "&" : "?"}empresa=${encodeURIComponent(e.slug)}` : `/oferta/${encodeURIComponent(e.slug)}`;
  return `<a class="hype-cta" href="${esc(href)}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#2563eb;color:#fff;font-weight:700;text-decoration:none">Quero esse site no ar</a>`;
}

export function renderPagina(modelo: string, e: EmpresaRender, o: RenderOpts): string {
  const wa = waDigits(e.telefone_intl, e.telefone);
  const valores: Record<string, string> = {
    nome: esc(e.nome),
    cidade: esc(e.cidade),
    endereco: esc(e.endereco ?? ""),
    nota: fmtNota(e.nota),
    total_avaliacoes: String(e.total_avaliacoes ?? 0),
    horario: blocoHorario(e.horario),
    whatsapp_link: wa ? `https://wa.me/${wa}` : "#contato",
    mapa: blocoMapa(e),
    fotos: blocoFotos(o.fotoUrls, e.nome),
    avaliacoes: blocoAvaliacoes(e.avaliacoes),
    formulario: o.semFormulario ? "" : blocoFormulario(e, o),
    cta_oferta: blocoCta(e, o),
  };
  let html = modelo.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => valores[k] ?? "");
  // Prévia sem o botão da oferta no modelo: entra uma faixa fixa no topo.
  if (o.modo === "previa" && !/\{\{\s*cta_oferta\s*\}\}/.test(modelo)) {
    const faixa = `<div style="position:sticky;top:0;z-index:9999;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px;background:#0f172a;color:#fff;font:14px system-ui,sans-serif">Prévia criada para ${esc(e.nome)} ${valores.cta_oferta}</div>`;
    html = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => `${m}${faixa}`) : faixa + html;
  }
  return html;
}

// Empresa de exemplo pra pré-visualizar um modelo na tela Modelos.
export const EXEMPLO: EmpresaRender = {
  slug: "exemplo",
  nome: "Marmoraria São José",
  cidade: "Araguaína - TO",
  endereco: "Av. Cônego João Lima, 1200 - Centro, Araguaína - TO",
  telefone: "(63) 99999-0000",
  telefone_intl: "+55 63 99999-0000",
  nota: 4.8,
  total_avaliacoes: 57,
  horario: ["segunda-feira: 08:00–18:00", "terça-feira: 08:00–18:00", "quarta-feira: 08:00–18:00", "quinta-feira: 08:00–18:00", "sexta-feira: 08:00–18:00", "sábado: 08:00–12:00", "domingo: Fechado"],
  avaliacoes: [
    { autor: "Maria Souza", nota: 5, texto: "Atendimento excelente, a bancada ficou perfeita e entregaram antes do prazo.", quando: "há 2 semanas" },
    { autor: "João Pedro", nota: 5, texto: "Preço justo e acabamento caprichado. Recomendo!", quando: "há 1 mês" },
    { autor: "Ana Lima", nota: 4, texto: "Fizeram a pia da cozinha e a soleira, tudo muito bem feito.", quando: "há 3 meses" },
  ],
};

export const FOTOS_EXEMPLO = [0, 1, 2].map(
  (i) =>
    `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${["#cbd5e1", "#94a3b8", "#e2e8f0"][i]}"/><text x="400" y="310" font-family="sans-serif" font-size="36" text-anchor="middle" fill="#334155">Foto ${i + 1}</text></svg>`)}`,
);

// Modelo padrão: usado quando o nicho ainda não tem modelo próprio — assim toda empresa já tem prévia.
export const MODELO_PADRAO = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{nome}} — {{cidade}}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;background:#f8fafc;line-height:1.5}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}section{padding:56px 0}h1{font-size:clamp(28px,5vw,44px);line-height:1.15;margin:0 0 12px}h2{font-size:26px;margin:0 0 20px}
.hero{background:#0f172a;color:#fff;padding:72px 0}.hero p{opacity:.85;font-size:18px;max-width:620px}.selo{display:inline-block;background:rgba(255,255,255,.12);padding:6px 12px;border-radius:999px;font-size:14px;margin-bottom:16px}
.acoes{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}.bt{display:inline-block;padding:14px 22px;border-radius:999px;background:#16a34a;color:#fff;font-weight:700;text-decoration:none}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:32px;align-items:start}footer{padding:32px 0;text-align:center;font-size:13px;opacity:.6}
</style></head><body>
<header class="hero"><div class="wrap">
<span class="selo">★ {{nota}} no Google · {{total_avaliacoes}} avaliações</span>
<h1>{{nome}}</h1>
<p>Atendimento de confiança em {{cidade}}. Peça seu orçamento agora e fale direto com a gente pelo WhatsApp.</p>
<div class="acoes"><a class="bt" href="{{whatsapp_link}}">Chamar no WhatsApp</a>{{cta_oferta}}</div>
</div></header>
<section><div class="wrap"><h2>Nossos trabalhos</h2>{{fotos}}</div></section>
<section style="background:#fff"><div class="wrap"><h2>O que os clientes dizem</h2>{{avaliacoes}}</div></section>
<section><div class="wrap grid2"><div><h2>Peça um orçamento</h2>{{formulario}}</div><div><h2>Onde estamos</h2><p>{{endereco}}</p>{{horario}}</div></div></section>
<section style="padding-top:0"><div class="wrap">{{mapa}}</div></section>
<footer>{{nome}} · {{cidade}}</footer>
</body></html>`;
