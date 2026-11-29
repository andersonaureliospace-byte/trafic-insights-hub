// Etapa 373: código do Worker da Cloudflare que serve TODOS os sites dos clientes da HYPE.
// Colar uma vez em Cloudflare → Workers → hype-sites → Editar código. Precisa da ligação de KV com o nome SITES.
export const WORKER_CODE = `// HYPE — sites dos clientes (gerado pelo Trafic Insight Hub)
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase().replace(/^www\\./, "");
    const foto = url.pathname.match(/^\\/foto\\/(\\d+)$/);
    if (foto) {
      const img = await env.SITES.get("foto:" + host + ":" + foto[1], "arrayBuffer");
      if (!img) return new Response("Não encontrado", { status: 404 });
      return new Response(img, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=2592000" } });
    }
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\\nAllow: /\\n", { headers: { "Content-Type": "text/plain" } });
    if (url.pathname !== "/" && url.pathname !== "/index.html") return Response.redirect(url.origin + "/", 302);
    const ok = url.searchParams.get("enviado") === "1";
    const html = (ok && (await env.SITES.get("site-ok:" + host))) || (await env.SITES.get("site:" + host));
    if (!html) return new Response("Site não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120" } });
  },
};
`;
