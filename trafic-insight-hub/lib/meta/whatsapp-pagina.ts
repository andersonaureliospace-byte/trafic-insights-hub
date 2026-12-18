// Dez/2026 (17/12): quando o gestor não escolhe o número no conjunto ("Destinos das mensagens" no padrão), a Meta usa o
// WhatsApp PRINCIPAL da Página do anúncio e não grava nada no conjunto. Estas funções acham a Página e o número dela.
import { metaGet } from "@/lib/meta/client";

// Procura o page_id em qualquer nível do anúncio (object_story_spec.page_id, asset_feed_spec…).
export function acharPagina(obj: unknown, prof = 0): string | null {
  if (!obj || typeof obj !== "object" || prof > 8) return null;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k === "page_id" && (typeof v === "string" || typeof v === "number") && /^\d+$/.test(String(v))) return String(v);
  }
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === "object") {
      const n = acharPagina(v, prof + 1);
      if (n) return n;
    }
  }
  return null;
}

// WhatsApp principal da Página (campo whatsapp_number). Tenta com o token do Hub e, se a Meta pedir, com o token da Página.
export async function numeroDaPagina(token: string, pageId: string): Promise<{ numero: string | null; erro?: string }> {
  try {
    const p = await metaGet<{ whatsapp_number?: string }>(token, `/${pageId}`, { fields: "whatsapp_number" });
    if (p.whatsapp_number) return { numero: p.whatsapp_number };
  } catch {
    /* tenta com o token da Página abaixo */
  }
  try {
    const t = await metaGet<{ access_token?: string }>(token, `/${pageId}`, { fields: "access_token" });
    if (t.access_token) {
      const p = await metaGet<{ whatsapp_number?: string }>(t.access_token, `/${pageId}`, { fields: "whatsapp_number" });
      if (p.whatsapp_number) return { numero: p.whatsapp_number };
    }
    return { numero: null, erro: "A Página não tem WhatsApp principal informado pra Meta." };
  } catch (e) {
    return { numero: null, erro: (e as Error).message };
  }
}

// Página do anúncio de um conjunto (pelo 1º anúncio dele).
export async function paginaDoAnuncio(token: string, adId: string): Promise<string | null> {
  try {
    const ad = await metaGet<Record<string, unknown>>(token, `/${adId}`, { fields: "creative{object_story_spec,asset_feed_spec}" });
    return acharPagina(ad);
  } catch {
    return null;
  }
}
