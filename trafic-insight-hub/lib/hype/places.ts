// Etapa 370: busca de empresas na Google Places API (New) — Text Search ("marmoraria em Araguaína").
// Chave na Vercel: GOOGLE_PLACES_API_KEY. A cobrança é pelos campos pedidos (field mask): só o necessário.

export interface Avaliacao {
  autor: string;
  nota: number | null;
  texto: string;
  quando: string;
}

export interface Lugar {
  place_id: string;
  nome: string;
  endereco: string | null;
  telefone: string | null;
  telefone_intl: string | null;
  nota: number | null;
  total_avaliacoes: number;
  site: string | null;
  maps_url: string | null;
  horario: string[];
  fotos: string[];
  avaliacoes: Avaliacao[];
  fechado: boolean;
}

interface GPlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  photos?: Array<{ name?: string }>;
  reviews?: Array<{
    rating?: number;
    text?: { text?: string };
    originalText?: { text?: string };
    authorAttribution?: { displayName?: string };
    relativePublishTimeDescription?: string;
  }>;
  businessStatus?: string;
}

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.rating",
  "places.userRatingCount",
  "places.websiteUri",
  "places.googleMapsUri",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.photos",
  "places.reviews",
  "places.businessStatus",
  "nextPageToken",
].join(",");

export function placesKey(): string {
  const k = process.env.GOOGLE_PLACES_API_KEY;
  if (!k) throw new Error("Falta a chave do Google: crie GOOGLE_PLACES_API_KEY nas variáveis da Vercel e faça Redeploy.");
  return k;
}

function normalizar(p: GPlace): Lugar {
  return {
    place_id: p.id,
    nome: p.displayName?.text?.trim() || "Sem nome",
    endereco: p.formattedAddress ?? null,
    telefone: p.nationalPhoneNumber ?? null,
    telefone_intl: p.internationalPhoneNumber ?? null,
    nota: typeof p.rating === "number" ? p.rating : null,
    total_avaliacoes: p.userRatingCount ?? 0,
    site: p.websiteUri ?? null,
    maps_url: p.googleMapsUri ?? null,
    horario: p.regularOpeningHours?.weekdayDescriptions ?? [],
    fotos: (p.photos ?? []).map((f) => f.name ?? "").filter(Boolean).slice(0, 6),
    avaliacoes: (p.reviews ?? [])
      .map((r) => ({
        autor: r.authorAttribution?.displayName ?? "Cliente",
        nota: typeof r.rating === "number" ? r.rating : null,
        texto: (r.text?.text ?? r.originalText?.text ?? "").trim(),
        quando: r.relativePublishTimeDescription ?? "",
      }))
      .filter((r) => r.texto && (r.nota ?? 5) >= 4)
      .slice(0, 5),
    fechado: p.businessStatus === "CLOSED_PERMANENTLY",
  };
}

// Até `paginas` páginas de 20 resultados (máx. 3 = 60 empresas por busca).
export async function buscarLugares(texto: string, paginas: number): Promise<Lugar[]> {
  const key = placesKey();
  const out: Lugar[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < Math.min(Math.max(paginas, 1), 3); i++) {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
      body: JSON.stringify({ textQuery: texto, languageCode: "pt-BR", regionCode: "BR", pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as { places?: GPlace[]; nextPageToken?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(`Google Places: ${json.error?.message ?? `HTTP ${res.status}`}`);
    out.push(...(json.places ?? []).map(normalizar));
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  return out.filter((l) => !l.fechado);
}

// URL temporária da foto (o Google devolve um link direto da imagem).
export async function urlDaFoto(nome: string, largura = 1200): Promise<string | null> {
  const key = placesKey();
  const res = await fetch(
    `https://places.googleapis.com/v1/${nome}/media?maxWidthPx=${largura}&skipHttpRedirect=true&key=${encodeURIComponent(key)}`,
    { cache: "no-store" },
  );
  if (!res.ok) return null;
  const j = (await res.json().catch(() => ({}))) as { photoUri?: string };
  return j.photoUri ?? null;
}
