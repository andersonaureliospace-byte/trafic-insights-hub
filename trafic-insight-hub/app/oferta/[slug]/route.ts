import { createServiceClient } from "@/lib/supabase/server";
import { PLANOS, PRAZO_EXPRESSO, PRAZO_NORMAL, type PlanoId } from "@/lib/hype/planos";
import { waDigits } from "@/lib/hype/slug";

export const dynamic = "force-dynamic";

// Etapa 374: página de oferta da HYPE, personalizada por empresa (/oferta/:slug).
//   padrão            → Profissional e Completo (sem taxa de implantação, prazo de 3 dias, entrega expressa opcional)
//   ?plano=essencial  → downsell do dia 5: "vamos apagar sua prévia em 24h", só o site por R$397/mês
// Cada botão abre o WhatsApp da HYPE com a mensagem pronta — o fechamento continua pelo WhatsApp.

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const brl = (v: number) => `R$${v.toLocaleString("pt-BR")}`;

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = createServiceClient();
  const { data: e } = await db.from("hype_empresas").select("user_id, slug, nome, nota, total_avaliacoes, cidade, previa_expirada").eq("slug", slug).maybeSingle();
  if (!e) return new Response("Página não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { data: cfg } = await db.from("hype_config").select("whatsapp_hype, ativacao_valor").eq("user_id", e.user_id).maybeSingle();
  const wa = waDigits(cfg?.whatsapp_hype ?? "");
  const expressa = Number(cfg?.ativacao_valor ?? 97);
  const downsell = new URL(request.url).searchParams.get("plano") === "essencial";
  const previa = `/p/${encodeURIComponent(e.slug)}`;

  const zap = (texto: string) => (wa ? `https://wa.me/${wa}?text=${encodeURIComponent(texto)}` : "#");
  const nota = e.nota == null ? "" : Number(e.nota).toFixed(1).replace(".", ",");

  const card = (id: PlanoId, destaque = false) => {
    const p = PLANOS[id];
    const msg = `Quero o plano ${p.nome} pro site da ${e.nome}!`;
    return `<div class="plano${destaque ? " destaque" : ""}">
  ${destaque ? '<div class="selo">Mais escolhido</div>' : ""}
  <h3>${p.nome}</h3>
  <div class="preco">${brl(p.preco)}<span>/mês</span></div>
  <ul>${p.itens.map((i) => `<li>✓ ${esc(i)}</li>`).join("")}</ul>
  <a class="bt" href="${esc(zap(msg))}">Quero o ${p.nome}</a>
  ${downsell ? "" : `<a class="bt2" href="${esc(zap(`${msg} Com a entrega expressa em ${PRAZO_EXPRESSO}.`))}">Quero com entrega em ${PRAZO_EXPRESSO} (+${brl(expressa)})</a>`}
</div>`;
  };

  const topo = downsell
    ? `<div class="alerta">⏳ A prévia do site da ${esc(e.nome)} será apagada em 24 horas</div>
<h1>Fique com o site da ${esc(e.nome)} no ar</h1>
<p class="sub">Só o site, no seu domínio, com o botão direto pro seu WhatsApp. Sem taxa de implantação.</p>`
    : `<h1>O site da ${esc(e.nome)} está pronto pra ir pro ar</h1>
<p class="sub">${nota ? `★ ${nota} no Google com ${e.total_avaliacoes} avaliações. ` : ""}Escolha o plano e a gente coloca no ar em até ${PRAZO_NORMAL}, no seu domínio. Sem taxa de implantação.</p>`;

  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Site da ${esc(e.nome)} — HYPE</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1020;color:#e8ecf5;line-height:1.5}
.wrap{max-width:960px;margin:0 auto;padding:48px 20px}h1{font-size:clamp(26px,5vw,40px);line-height:1.15;margin:0 0 12px}.sub{opacity:.8;font-size:18px;max-width:640px;margin:0 0 28px}
.alerta{display:inline-block;background:#7f1d1d;color:#fff;padding:8px 14px;border-radius:999px;font-weight:700;margin-bottom:16px}
.ver{display:inline-block;margin-bottom:28px;color:#93c5fd}.planos{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}
.plano{position:relative;background:#121a33;border:1px solid #24304f;border-radius:18px;padding:24px;display:flex;flex-direction:column;gap:12px}
.plano.destaque{border-color:#3b82f6;box-shadow:0 0 0 1px #3b82f6}.selo{position:absolute;top:-12px;left:24px;background:#3b82f6;color:#fff;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px}
h3{margin:0;font-size:20px}.preco{font-size:36px;font-weight:800}.preco span{font-size:16px;font-weight:500;opacity:.7}
ul{list-style:none;padding:0;margin:0;display:grid;gap:8px}.bt{display:block;text-align:center;background:#16a34a;color:#fff;font-weight:700;padding:14px;border-radius:12px;text-decoration:none;margin-top:auto}
.bt2{display:block;text-align:center;color:#93c5fd;font-size:14px;text-decoration:none;padding:6px}.rodape{margin-top:32px;font-size:13px;opacity:.6}
</style></head><body><div class="wrap">
${topo}
<a class="ver" href="${previa}">Ver a prévia do site →</a>
<div class="planos">${downsell ? card("essencial", true) : `${card("profissional", true)}${card("completo")}`}</div>
<p class="rodape">Pagamento mensal por Pix ou cartão. Sem fidelidade de implantação. Dúvidas? É só chamar no WhatsApp.</p>
</div></body></html>`;

  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
