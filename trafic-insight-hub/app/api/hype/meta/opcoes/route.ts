import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta, idMeta, listar } from "@/lib/hype/meta-api";
import { buscarCidades, buscarInteresses, formularios, modeloParaTela, publicosDaConta } from "@/lib/hype/meta-gestor";
import { perfis, postsInstagram } from "@/lib/hype/meta-relatorio";

export const maxDuration = 60;

// Etapa 379: listas pro formulário de criação — ?tipo=perfis|posts|cidade|interesse|publicos|pixels|estrutura|modelo|formularios
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const q = new URL(request.url).searchParams;
    const cred = await credHype(db, userId);
    const busca = (q.get("q") ?? "").trim();
    const conta = async () => (await exigirConta(db, userId, q.get("conta"))).conta_id;
    switch (q.get("tipo")) {
      case "perfis":
        return NextResponse.json({ itens: await perfis(cred) });
      case "posts":
        return NextResponse.json({ itens: await postsInstagram(cred, idMeta(q.get("ig")), 24) });
      case "cidade":
        return NextResponse.json({ itens: busca.length < 2 ? [] : (await buscarCidades(cred, busca)).map((c) => ({ id: String(c.key), nome: `${c.name}/${c.region ?? ""}` })) });
      case "interesse":
        return NextResponse.json({ itens: busca.length < 2 ? [] : (await buscarInteresses(cred, busca)).map((i) => ({ id: i.id, nome: i.name })) });
      case "publicos":
        return NextResponse.json({ itens: (await publicosDaConta(cred, await conta())).map((p) => ({ id: p.id, nome: p.name ?? p.id })) });
      case "pixels":
        return NextResponse.json({ itens: (await listar<{ id: string; name?: string }>(cred, `act_${await conta()}/adspixels`, { fields: "name" })).map((p) => ({ id: p.id, nome: p.name ?? p.id })) });
      case "formularios":
        return NextResponse.json({ itens: await formularios(cred, idMeta(q.get("pagina"))) });
      case "modelo":
        return NextResponse.json({ modelo: await modeloParaTela(cred, await conta(), idMeta(q.get("conjunto"))) });
      case "estrutura": {
        const act = `act_${await conta()}`;
        const st = ["ACTIVE", "PAUSED"];
        const [camps, sets] = await Promise.all([
          listar<{ id: string; name?: string; objective?: string; effective_status?: string; daily_budget?: string; lifetime_budget?: string }>(cred, `${act}/campaigns`, { fields: "name,objective,effective_status,daily_budget,lifetime_budget", effective_status: st, limit: 200 }),
          listar<{ id: string; name?: string; campaign_id?: string; effective_status?: string; destination_type?: string }>(cred, `${act}/adsets`, { fields: "name,campaign_id,effective_status,destination_type", effective_status: [...st, "CAMPAIGN_PAUSED"], limit: 200 }),
        ]);
        return NextResponse.json({
          campanhas: camps.map((c) => ({ id: c.id, nome: c.name ?? c.id, objetivo: c.objective, ativa: c.effective_status === "ACTIVE", cbo: Number(c.daily_budget) > 0 || Number(c.lifetime_budget) > 0 })),
          conjuntos: sets.map((s) => ({ id: s.id, nome: s.name ?? s.id, campanha: s.campaign_id, ativo: s.effective_status === "ACTIVE" })),
        });
      }
      default:
        throw new Error("Lista desconhecida.");
    }
  } catch (e) {
    return hypeError(e);
  }
}
