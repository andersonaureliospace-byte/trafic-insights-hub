import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { buscarLugares, type Lugar } from "@/lib/hype/places";
import { slugify } from "@/lib/hype/slug";

// Etapa 370: busca empresas de um nicho numa cidade (Google Places) e guarda no funil da HYPE.
// Empresa nova entra como "encontrado"; empresa já salva só tem os dados do Google atualizados (status fica).
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { nicho?: string; cidade?: string; minNota?: number; minAval?: number; paginas?: number };
    const nicho = String(body.nicho ?? "").trim();
    const cidade = String(body.cidade ?? "").trim();
    if (!nicho || !cidade) throw new Error("Informe o nicho e a cidade.");
    const minNota = Number(body.minNota ?? 4.5);
    const minAval = Number(body.minAval ?? 30);
    const paginas = Number(body.paginas ?? 1);

    const lugares = await buscarLugares(`${nicho} em ${cidade}`, paginas);
    const qualifica = (l: Lugar) => !l.site && !!(l.telefone || l.telefone_intl) && (l.nota ?? 0) >= minNota && l.total_avaliacoes >= minAval;

    const ids = lugares.map((l) => l.place_id);
    const { data: existentes, error: e1 } = ids.length
      ? await db.from("hype_empresas").select("id, place_id").eq("user_id", userId).in("place_id", ids)
      : { data: [], error: null };
    if (e1) throw e1;
    const jaTem = new Map((existentes ?? []).map((x) => [x.place_id as string, x.id as string]));

    const dadosGoogle = (l: Lugar) => ({
      nome: l.nome,
      endereco: l.endereco,
      telefone: l.telefone,
      telefone_intl: l.telefone_intl,
      nota: l.nota,
      total_avaliacoes: l.total_avaliacoes,
      site: l.site,
      maps_url: l.maps_url,
      horario: l.horario,
      fotos: l.fotos,
      avaliacoes: l.avaliacoes,
      qualificada: qualifica(l),
      atualizado_google_em: new Date().toISOString(),
    });

    // Atualiza as que já existiam
    for (const l of lugares.filter((x) => jaTem.has(x.place_id))) {
      await db.from("hype_empresas").update(dadosGoogle(l)).eq("id", jaTem.get(l.place_id)!);
    }

    // Insere as novas, com endereço da prévia único (nome + cidade; se já existir, ganha um final)
    const novas = lugares.filter((x) => !jaTem.has(x.place_id));
    const bases = novas.map((l) => slugify(`${l.nome} ${cidade.split(/[-,/]/)[0]}`) || "empresa");
    const { data: usados } = bases.length ? await db.from("hype_empresas").select("slug").in("slug", bases) : { data: [] };
    const tomados = new Set((usados ?? []).map((x) => x.slug as string));
    const linhas = novas.map((l, i) => {
      let slug = bases[i];
      if (tomados.has(slug)) slug = `${slug}-${l.place_id.replace(/[^a-z0-9]/gi, "").slice(-5).toLowerCase()}`;
      tomados.add(slug);
      return { user_id: userId, place_id: l.place_id, nicho, cidade, slug, ...dadosGoogle(l) };
    });
    if (linhas.length) {
      const { error: e2 } = await db.from("hype_empresas").insert(linhas);
      if (e2) throw e2;
    }

    const qualificadas = lugares.filter(qualifica).length;
    await db.from("hype_buscas").insert({ user_id: userId, nicho, cidade, encontradas: lugares.length, novas: linhas.length, qualificadas });
    return NextResponse.json({ encontradas: lugares.length, novas: linhas.length, qualificadas });
  } catch (e) {
    return hypeError(e);
  }
}
