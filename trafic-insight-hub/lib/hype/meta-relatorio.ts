// Etapa 379: relatório pro cliente (relatorio_cliente.py) e retratos do Instagram (meta.py perfil/historico).

import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { emLotes, infoErro, ler, listar, type MetaCred } from "@/lib/hype/meta-api";
import { infoConta, insights } from "@/lib/hype/meta-contas";
import { acao, dinheiro, inteiro, num, resultadosDe, type LinhaInsight } from "@/lib/hype/meta-resultados";

const segundos = (ymd: string) => Math.floor(Date.parse(`${ymd}T00:00:00-03:00`) / 1000);

async function instagramDaCampanha(cred: MetaCred, campanha: string): Promise<string | null> {
  const sets = await listar<{ promoted_object?: { page_id?: string } }>(cred, `${campanha}/adsets`, { fields: "promoted_object", limit: 5 }, 5);
  for (const s of sets) {
    if (!s.promoted_object?.page_id) continue;
    const p = await ler<{ instagram_business_account?: { id: string } }>(cred, s.promoted_object.page_id, { fields: "instagram_business_account" });
    if (p.instagram_business_account) return p.instagram_business_account.id;
  }
  return null;
}

async function novosSeguidores(cred: MetaCred, ig: string, ini: string, fim: string): Promise<number> {
  const r = await ler<{ data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values: string[]; value: number }> }> } }> }>(cred, `${ig}/insights`, {
    metric: "follows_and_unfollows",
    period: "day",
    metric_type: "total_value",
    breakdown: "follow_type",
    since: segundos(ini),
    until: segundos(addDaysYmd(fim, 1)),
  });
  const res = r.data?.[0]?.total_value?.breakdowns?.[0]?.results;
  if (!res) throw new Error("sem dado de seguidores");
  return res.find((x) => x.dimension_values[0] === "FOLLOWER")?.value ?? 0;
}

const FUNIL: Array<[string, string]> = [
  ["initiate_checkout", "Pedidos iniciados"],
  ["purchase", "Compras"],
  ["onsite_conversion.messaging_conversation_started_7d", "Conversas iniciadas"],
  ["lead", "Cadastros"],
];

async function bloco(cred: MetaCred, c: LinhaInsight, moeda: string, ini: string, fim: string): Promise<string> {
  const $ = (v: number) => dinheiro(v, moeda);
  const gasto = num(c.spend);
  const linhas = [`📌 *${c.campaign_name}*`, `💰 Investimento: ${$(gasto)}`];
  for (const [tipo, nome] of FUNIL) {
    const q = acao(c.actions, tipo);
    if (q) linhas.push(`   • ${nome}: ${inteiro(q)} (${$(gasto / q)} cada)`);
  }
  const valor = acao(c.action_values, "purchase");
  if (valor) linhas.push(`   • Faturamento rastreado: ${$(valor)}`);
  // resultado principal, quando não está no funil acima (visitas ao perfil etc.)
  const r = resultadosDe(c)[0];
  if (r && !FUNIL.some(([t]) => r.indicador.includes(t)) && !r.indicador.includes("purchase")) {
    if (r.qtd) linhas.push(`🎯 ${r.rotulo.charAt(0).toUpperCase()}${r.rotulo.slice(1)}: ${inteiro(r.qtd)} (${$(gasto / r.qtd)} cada)`);
    if (r.indicador.includes("visit") && c.campaign_id) {
      try {
        const ig = await instagramDaCampanha(cred, c.campaign_id);
        if (ig) {
          const novos = await novosSeguidores(cred, ig, ini, fim);
          const trafego = Math.trunc(num(c.instagram_profile_follow));
          linhas.push(`👤 Novos seguidores: ${inteiro(novos)}`);
          if (trafego) linhas.push(`   • Do tráfego: ${inteiro(trafego)} (${$(gasto / trafego)} cada)`, `   • Orgânicos: ${inteiro(Math.max(novos - trafego, 0))}`);
        }
      } catch {
        /* sem permissão de insights do Instagram: o relatório sai sem seguidores */
      }
    }
  }
  return linhas.join("\n");
}

export async function relatorioCliente(cred: MetaCred, conta: string, cliente: string, dias: number): Promise<string> {
  const fim = addDaysYmd(todayBrt(), -1);
  const ini = addDaysYmd(fim, -(dias - 1));
  const campos = "campaign_id,campaign_name,objective,spend,actions,action_values,results";
  const faixa = { time_range: { since: ini, until: fim } };
  const [info, linhas] = await Promise.all([
    infoConta(cred, conta),
    // seguidores vindos do anúncio é um campo novo: se a Meta recusar, busca sem ele
    insights(cred, conta, "campaign", faixa, `${campos},instagram_profile_follow`).catch((e) => {
      if (infoErro(e) !== 100) throw e;
      return insights(cred, conta, "campaign", faixa, campos);
    }),
  ]);
  const moeda = info.currency ?? "BRL";
  const com = linhas.filter((c) => num(c.spend) > 0).sort((a, b) => num(b.spend) - num(a.spend));
  const dm = (y: string) => `${y.slice(8, 10)}/${y.slice(5, 7)}`;
  const cab = `📊 *Relatório de anúncios | ${cliente}*\n🗓️ ${dm(ini)} a ${dm(fim)} (${dias} ${dias === 1 ? "dia" : "dias"})\n💰 Investimento total: ${dinheiro(com.reduce((n, c) => n + num(c.spend), 0), moeda)}`;
  const blocos = await emLotes(com, 4, (c) => bloco(cred, c, moeda, ini, fim));
  return [cab, ...blocos].join("\n\n");
}

// ------------------------------------------------------------------ Instagram

export interface Perfil {
  page_id: string;
  pagina: string;
  ig_id: string;
  usuario: string;
  seguidores: number | null;
  seguindo: number | null;
  posts: number | null;
}

export async function perfis(cred: MetaCred): Promise<Perfil[]> {
  type Pg = { id: string; name?: string; instagram_business_account?: { id: string; username?: string; followers_count?: number; follows_count?: number; media_count?: number } };
  const pgs = await listar<Pg>(cred, "me/accounts", { fields: "id,name,instagram_business_account{id,username,followers_count,follows_count,media_count}", limit: 100 });
  const vistos = new Set<string>();
  return pgs.flatMap((p) => {
    const ig = p.instagram_business_account;
    if (!ig || vistos.has(ig.id)) return [];
    vistos.add(ig.id);
    return [{ page_id: p.id, pagina: p.name ?? "", ig_id: ig.id, usuario: ig.username ?? "", seguidores: ig.followers_count ?? null, seguindo: ig.follows_count ?? null, posts: ig.media_count ?? null }];
  });
}

export async function retrato(cred: MetaCred, p: Perfil, dias = 28) {
  const hoje = todayBrt();
  const metricas = { reach: "alcance", profile_views: "visitas_perfil", accounts_engaged: "contas_engajadas", total_interactions: "interacoes" } as const;
  const out: Record<string, number | null> = {};
  await Promise.all(
    Object.entries(metricas).map(async ([m, nome]) => {
      out[nome] = await ler<{ data?: Array<{ total_value?: { value?: number } }> }>(cred, `${p.ig_id}/insights`, { metric: m, period: "day", metric_type: "total_value", since: addDaysYmd(hoje, -dias), until: hoje })
        .then((r) => r.data?.[0]?.total_value?.value ?? null)
        .catch(() => null);
    }),
  );
  return { ig_id: p.ig_id, usuario: p.usuario, seguidores: p.seguidores, seguindo: p.seguindo, posts: p.posts, periodo_dias: dias, ...out };
}

export interface PostIg {
  id: string;
  permalink?: string;
  caption?: string;
  media_type?: string;
  timestamp?: string;
  thumbnail_url?: string;
  media_url?: string;
}
export const postsInstagram = (cred: MetaCred, ig: string, maximo: number) =>
  listar<PostIg>(cred, `${ig}/media`, { fields: "id,permalink,caption,media_type,timestamp,thumbnail_url,media_url", limit: 50 }, maximo);
