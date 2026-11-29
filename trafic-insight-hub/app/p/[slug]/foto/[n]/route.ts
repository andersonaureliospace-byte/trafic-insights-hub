import { createServiceClient } from "@/lib/supabase/server";
import { urlDaFoto } from "@/lib/hype/places";

// Etapa 370: foto da empresa (Google) servida pela prévia. Fica guardada no cache da CDN por 30 dias,
// pra não gastar a cota de fotos do Google a cada visita.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; n: string }> }) {
  const { slug, n } = await params;
  const db = createServiceClient();
  const { data: e } = await db.from("hype_empresas").select("fotos").eq("slug", slug).maybeSingle();
  const fotos = Array.isArray(e?.fotos) ? (e.fotos as string[]) : [];
  const nome = fotos[Number(n)];
  if (!nome) return new Response("Foto não encontrada", { status: 404 });
  try {
    const link = await urlDaFoto(nome);
    if (!link) return new Response("Foto indisponível", { status: 404 });
    const img = await fetch(link);
    if (!img.ok || !img.body) return new Response("Foto indisponível", { status: 404 });
    return new Response(img.body, {
      headers: {
        "Content-Type": img.headers.get("content-type") ?? "image/jpeg",
        "Cache-Control": "public, max-age=2592000, s-maxage=2592000, immutable",
      },
    });
  } catch {
    return new Response("Foto indisponível", { status: 404 });
  }
}
