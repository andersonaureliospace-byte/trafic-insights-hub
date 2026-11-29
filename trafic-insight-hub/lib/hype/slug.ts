// Etapa 370: texto → pedaço de endereço ("Marmoraria São José" → "marmoraria-sao-jose").
export function slugify(t: string, max = 60): string {
  return t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

// Só os dígitos do telefone, com o 55 na frente (pro link do WhatsApp).
export function waDigits(intl: string | null | undefined, nacional?: string | null): string {
  const d = String(intl || nacional || "").replace(/\D/g, "");
  if (!d) return "";
  return d.startsWith("55") ? d : `55${d}`;
}
