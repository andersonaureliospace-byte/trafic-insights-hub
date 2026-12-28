// 28/12/2026: a mensagem de feedback vai picada em 2 ou 3 mensagens no WhatsApp, sempre cortando entre parágrafos.
// O Relatório semanal tem 6 ou 7 parágrafos e fica: (1) saudação + números, junto da imagem; (2) ofertas + o que foi
// feito; (3) próximos passos + fechamento. Texto curto ou de um parágrafo só continua numa mensagem.
// Usado no envio (core.ts) e na prévia do cartão — os dois cortam igual.
const CURTO = 250;

export function partesDaMensagem(texto: string | null | undefined): string[] {
  const t = String(texto ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) return [];
  const p = t.split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean);
  if (p.length < 2 || t.length < CURTO) return [t];
  const junta = (l: string[]) => l.join("\n\n");
  if (p.length < 5) {
    const meio = Math.ceil(p.length / 2);
    return [junta(p.slice(0, meio)), junta(p.slice(meio))];
  }
  const n = p.length;
  const fim = n > 7 ? Math.ceil(n / 3) : 2;
  return [junta(p.slice(0, n - 2 * fim)), junta(p.slice(n - 2 * fim, n - fim)), junta(p.slice(n - fim))];
}
