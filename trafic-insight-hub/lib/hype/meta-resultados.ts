// Etapa 379: leitura de resultado das campanhas da HYPE — qualquer objetivo (conversas, compras, cadastros, visitas ao perfil…).
// Portado do pente_fino.py. Sem chamada à Meta: só contas e textos (dá pra testar isolado).

export interface LinhaInsight {
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  objective?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  frequency?: string;
  ctr?: string;
  cpm?: string;
  actions?: Array<{ action_type?: string; value?: string }>;
  action_values?: Array<{ action_type?: string; value?: string }>;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  instagram_profile_follow?: string;
}

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const ROTULOS: Array<[string, string]> = [
  ["messaging_conversation_started", "conversas"],
  ["purchase", "compras"],
  ["profile_visit", "visitas ao perfil"],
  ["complete_registration", "cadastros"],
  ["lead", "leads"],
  ["landing_page_view", "visualizações da página"],
  ["link_click", "cliques no link"],
  ["add_to_cart", "adições ao carrinho"],
  ["initiate_checkout", "checkouts"],
  ["thruplay", "ThruPlays"],
  ["video_view", "visualizações de vídeo"],
  ["post_engagement", "engajamentos"],
  ["follow", "seguidores"],
  ["like", "curtidas"],
  ["reach", "alcance"],
  ["impressions", "impressões"],
];
export const RESULTADOS_META = ["conversas", "compras", "leads", "cadastros", "visitas ao perfil", "visualizações da página", "cliques no link"];

export function rotulo(indicador: string | undefined): string {
  const ind = (indicador ?? "").replace("actions:", "");
  for (const [chave, nome] of ROTULOS) if (ind.includes(chave)) return nome;
  return (ind.split(".").pop() ?? "").replace(/_/g, " ") || "resultados";
}

export const acao = (lista: LinhaInsight["actions"], tipo: string) => num(lista?.find((a) => a.action_type === tipo)?.value);

export function resultadosDe(l: LinhaInsight): Array<{ indicador: string; rotulo: string; qtd: number }> {
  const rs = l.results ?? [];
  // A API às vezes devolve `results` vazio em campanha de cadastro — aí vale a ação "lead".
  if (!rs.some((r) => r.values?.length) && l.objective === "OUTCOME_LEADS") {
    return [{ indicador: "actions:lead", rotulo: "leads", qtd: acao(l.actions, "lead") }];
  }
  return rs.map((r) => ({ indicador: r.indicator ?? "", rotulo: rotulo(r.indicator), qtd: (r.values ?? []).reduce((n, v) => n + num(v.value), 0) }));
}

export interface Agregado {
  rotulo: string;
  qtd: number;
  gasto: number;
}
// Soma resultado e gasto por tipo de resultado, do maior gasto pro menor.
export function agregar(linhas: LinhaInsight[]): Agregado[] {
  const total = new Map<string, Agregado>();
  for (const l of linhas) {
    for (const r of resultadosDe(l)) {
      const a = total.get(r.rotulo) ?? { rotulo: r.rotulo, qtd: 0, gasto: 0 };
      a.qtd += r.qtd;
      a.gasto += num(l.spend);
      total.set(r.rotulo, a);
    }
  }
  return [...total.values()].sort((a, b) => b.gasto - a.gasto);
}

export const custo = (gasto: number, qtd: number): number | null => (qtd > 0 ? gasto / qtd : null);

const SIMBOLO: Record<string, string> = { BRL: "R$ ", USD: "US$ ", EUR: "€ " };
export const dinheiro = (v: number, moeda = "BRL") =>
  `${SIMBOLO[moeda] ?? `${moeda} `}${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const inteiro = (v: number) => Math.trunc(v).toLocaleString("pt-BR");
export const umaCasa = (v: number) => v.toFixed(1).replace(".", ",");

// Extrai o número de textos como "Saldo disponível (R$89,95 BRL)".
export function lerValor(texto: string | undefined): number | null {
  const achados = (texto ?? "").match(/\d[\d.,]*\d|\d/g);
  if (!achados) return null;
  let bruto = achados[achados.length - 1];
  bruto = bruto.includes(",") && bruto.lastIndexOf(",") > bruto.lastIndexOf(".") ? bruto.replace(/\./g, "").replace(",", ".") : bruto.replace(/,/g, "");
  const n = Number(bruto);
  return Number.isFinite(n) ? n : null;
}

// ---- metas de custo (metas_neuvira.py, agora pra qualquer conta)
export interface Metas {
  ideal: number;
  toleravel: number;
  gastoMinimo: number;
  resultado: string; // "" = o principal da conta
}
export function montarMetas(ideal: number | null | undefined, extra?: { toleravel?: number | null; gasto_minimo?: number | null; resultado?: string } | null): Metas | null {
  const i = num(ideal);
  if (i <= 0) return null;
  const toleravel = num(extra?.toleravel) > 0 ? num(extra?.toleravel) : i * 1.2; // régua padrão: até 20% acima ainda é tolerável
  return { ideal: i, toleravel, gastoMinimo: num(extra?.gasto_minimo) > 0 ? num(extra?.gasto_minimo) : toleravel * 2, resultado: extra?.resultado ?? "" };
}

export type Decisao = "aguardar" | "caro" | "observar" | "ideal";
export function decidir(gasto: number, qtd: number, m: Metas): Decisao {
  if (gasto < m.gastoMinimo) return "aguardar";
  const c = custo(gasto, qtd);
  if (c === null || c > m.toleravel) return "caro";
  return c > m.ideal ? "observar" : "ideal";
}
