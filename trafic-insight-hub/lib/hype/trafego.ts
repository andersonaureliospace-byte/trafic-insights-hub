// Etapa 375: painel de tráfego da HYPE (clientes pessoais) — Meta Ads (pela API, mesmo token do Hub) e
// Google Ads (foto mandada 1 vez por dia, de manhã, pelo script do Google Ads).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdAccounts, getAccountInsight, type AdAccount } from "@/lib/meta/insights";
import { availableFunds } from "@/lib/meta/funds";
import { paymentReason } from "@/lib/alerts/payment";
import { getUserMetaToken } from "@/lib/current-user";
import { lerConfig } from "@/lib/hype/whatsapp";

// Etapa 378: token da Meta da HYPE (app próprio) — se não tiver, usa o do Hub (SPEED).
export async function tokenMetaHype(db: SupabaseClient, userId: string): Promise<string> {
  const cfg = await lerConfig(db, userId);
  return cfg.meta_token || getUserMetaToken(db as never, userId);
}

export interface ContaAds {
  id: string;
  plataforma: "meta" | "google";
  conta_id: string;
  nome: string;
  cliente: string;
  verba_mensal: number;
  cpa_meta: number | null;
  ativo: boolean;
  google: GoogleFoto | null;
  google_sync_em: string | null;
  saldo_estimado: number | null;
  saldo_atualizado_em: string | null;
  alerta_assinatura: string | null;
  alerta_enviado_em: string | null;
}
export const CONTA_CAMPOS =
  "id, plataforma, conta_id, nome, cliente, verba_mensal, cpa_meta, ativo, google, google_sync_em, saldo_estimado, saldo_atualizado_em, alerta_assinatura, alerta_enviado_em";

export interface Metricas {
  gasto: number;
  conversoes: number | null;
  cliques?: number;
  impressoes?: number;
}

export interface GoogleFoto {
  nome?: string;
  moeda?: string;
  status?: string; // ENABLED | SUSPENDED | CANCELED | CLOSED
  hoje?: Metricas;
  ontem?: Metricas;
  mes?: Metricas;
  campanhas_ativas?: number;
  campanhas_sem_impressao_hoje?: number;
  orcamento_diario?: number;
  limite?: { status?: string; aprovado?: number | null; gasto?: number | null } | null;
  hora_conta?: number; // hora local da conta quando o script rodou
}

export interface Linha {
  id: string;
  conta_id: string;
  nome: string;
  cliente: string;
  verba_mensal: number;
  cpa_meta: number | null;
  status: "ok" | "atencao" | "problema";
  situacao: string; // texto do status/pagamento
  saldo: number | null; // Meta: fundo disponível · Google: limite restante (fatura mensal)
  saldo_rotulo: string;
  orcamento_diario: number | null;
  hoje: Metricas | null;
  mes: Metricas | null;
  cpa_mes: number | null;
  ritmo: { devia: number; diferenca: number } | null; // verba proporcional até hoje × gasto do mês
  alertas: string[];
  sync_em?: string | null;
  saldo_estimado_em?: string | null;
  resultado_rotulo?: string; // Etapa 379: a que resultado o CPA se refere (compras, visitas ao perfil…)
  moeda?: string;
}

const diaDoMes = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", day: "numeric" }).format(new Date()));
export const horaBR = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(new Date()));
const diasNoMes = () => {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export function ritmo(verba: number, gastoMes: number | undefined) {
  if (!verba || gastoMes == null) return null;
  const devia = (verba / diasNoMes()) * diaDoMes();
  return { devia, diferenca: gastoMes - devia };
}

const META_STATUS: Record<number, string> = {
  1: "Ativa",
  2: "Desabilitada",
  3: "Pagamento pendente",
  7: "Em análise de risco",
  8: "Aguardando liquidação",
  9: "Em período de carência",
  100: "Encerramento pendente",
  101: "Encerrada",
};

export async function painelMeta(token: string, contas: ContaAds[]): Promise<Linha[]> {
  const lista = await getAdAccounts(token).catch(() => [] as AdAccount[]);
  const porId = new Map(lista.map((a) => [a.account_id, a]));
  return Promise.all(
    contas.map(async (c) => {
      const acc = porId.get(c.conta_id);
      const alertas: string[] = [];
      if (!acc) {
        return {
          ...base(c),
          status: "problema" as const,
          situacao: "Sem acesso a esta conta pelo token do Hub",
          saldo: null,
          saldo_rotulo: "",
          orcamento_diario: null,
          hoje: null,
          mes: null,
          cpa_mes: null,
          ritmo: null,
          alertas: ["Confira se a conta está no seu Business / login do Hub."],
        };
      }
      const [hoje, mes] = await Promise.all([
        getAccountInsight(token, c.conta_id, "today").catch(() => null),
        getAccountInsight(token, c.conta_id, "this_month", { skipBudget: true }).catch(() => null),
      ]);
      const pagamento = paymentReason(acc);
      const fundos = availableFunds(acc);
      const orc = hoje && !hoje.budget_failed ? hoje.daily_budget : null;
      if (pagamento) alertas.push(pagamento);
      else if (acc.account_status !== 1) alertas.push(META_STATUS[acc.account_status] ?? `Status ${acc.account_status}`);
      if (fundos.fromCap && orc && fundos.amount < orc * 2) alertas.push(`Saldo pra menos de 2 dias (orçamento ${orc.toFixed(2).replace(".", ",")}/dia)`);
      if (hoje && !hoje.insights_failed && hoje.spend === 0 && (orc ?? 0) > 0 && horaBR() >= 10) alertas.push("Sem gasto hoje com campanha ativa — pode ter parado de veicular");
      const cpaMes = mes?.results ? mes.spend / mes.results : null;
      if (c.cpa_meta && cpaMes && cpaMes > c.cpa_meta) alertas.push(`CPA do mês acima da meta`);
      const r = ritmo(Number(c.verba_mensal), mes?.spend);
      if (r && r.diferenca < -Math.max(50, Number(c.verba_mensal) * 0.1)) alertas.push("Investimento atrasado no mês");
      return {
        ...base(c),
        status: pagamento || acc.account_status !== 1 ? ("problema" as const) : alertas.length ? ("atencao" as const) : ("ok" as const),
        situacao: pagamento ?? META_STATUS[acc.account_status] ?? `Status ${acc.account_status}`,
        saldo: fundos.amount,
        saldo_rotulo: fundos.fromCap ? "saldo" : "a pagar",
        orcamento_diario: orc,
        hoje: hoje ? { gasto: hoje.spend, conversoes: hoje.results } : null,
        mes: mes ? { gasto: mes.spend, conversoes: mes.results } : null,
        cpa_mes: cpaMes,
        ritmo: r,
        alertas,
      };
    }),
  );
}

export function base(c: ContaAds) {
  return { id: c.id, conta_id: c.conta_id, nome: c.nome, cliente: c.cliente, verba_mensal: Number(c.verba_mensal), cpa_meta: c.cpa_meta == null ? null : Number(c.cpa_meta) };
}

export function painelGoogle(contas: ContaAds[]): Linha[] {
  return contas.map((c) => {
    const g = c.google ?? {};
    const alertas: string[] = [];
    const syncMin = c.google_sync_em ? (Date.now() - Date.parse(c.google_sync_em)) / 60_000 : Infinity;
    // Etapa 377: script roda 1x por dia — atrasado só depois de ~26h sem enviar
    if (syncMin > 26 * 60) alertas.push(c.google_sync_em ? "Script sem enviar há mais de 1 dia — confira o agendamento no Google Ads" : "Script ainda não enviou dados");
    const status = g.status ?? "";
    if (status && status !== "ENABLED") alertas.push(`Conta ${status === "SUSPENDED" ? "suspensa" : status === "CANCELED" ? "cancelada" : status.toLowerCase()}`);
    const ativas = g.campanhas_ativas ?? 0;
    // Etapa 377: com o script rodando de manhã, o sinal principal é o dia anterior inteiro sem gasto
    if (ativas > 0 && g.ontem && (g.ontem.gasto ?? 0) === 0)
      alertas.push("Campanhas ativas sem gasto ontem — saldo/pagamento acabou ou parou de veicular");
    else if (ativas > 0 && (g.hoje?.gasto ?? 0) === 0 && (g.hora_conta ?? 0) >= 10)
      alertas.push("Campanhas ativas sem gasto hoje — saldo/pagamento acabou ou parou de veicular");
    else if (ativas > 0 && (g.campanhas_sem_impressao_hoje ?? 0) === ativas && (g.hora_conta ?? 0) >= 10) alertas.push("Nenhuma campanha com impressão hoje");
    let saldo: number | null = null;
    let rotulo = "informe o saldo (editar)";
    if (c.saldo_estimado != null) {
      // Etapa 376: saldo estimado = saldo informado/recargas − gasto mandado pelo script
      saldo = Number(c.saldo_estimado);
      rotulo = "saldo estimado";
      if (saldo <= 0) alertas.push("Saldo estimado zerado — recarregue a conta");
      else if (g.orcamento_diario && saldo < g.orcamento_diario * 2) alertas.push(`Saldo estimado pra menos de 2 dias (${saldo.toFixed(2).replace(".", ",")})`);
    } else if (g.limite?.aprovado != null && g.limite.gasto != null) {
      saldo = g.limite.aprovado - g.limite.gasto;
      rotulo = "limite restante";
      if (g.orcamento_diario && saldo < g.orcamento_diario * 3) alertas.push("Limite do orçamento da conta perto do fim");
    }
    const cpaMes = g.mes?.conversoes ? (g.mes.gasto ?? 0) / g.mes.conversoes : null;
    if (c.cpa_meta && cpaMes && cpaMes > Number(c.cpa_meta)) alertas.push("Custo por conversão do mês acima da meta");
    const r = ritmo(Number(c.verba_mensal), g.mes?.gasto);
    if (r && r.diferenca < -Math.max(50, Number(c.verba_mensal) * 0.1)) alertas.push("Investimento atrasado no mês");
    const problema = (status && status !== "ENABLED") || alertas.some((a) => a.startsWith("Campanhas ativas sem gasto") || a.startsWith("Saldo estimado zerado"));
    return {
      ...base(c),
      nome: c.nome || g.nome || c.conta_id,
      status: problema ? ("problema" as const) : alertas.length ? ("atencao" as const) : ("ok" as const),
      situacao: !status ? "Aguardando script" : status === "ENABLED" ? (ativas ? `Ativa · ${ativas} campanha${ativas === 1 ? "" : "s"}` : "Ativa · sem campanha ligada") : status,
      saldo,
      saldo_rotulo: rotulo,
      saldo_estimado_em: c.saldo_atualizado_em,
      orcamento_diario: g.orcamento_diario ?? null,
      hoje: g.hoje ?? null,
      mes: g.mes ?? null,
      cpa_mes: cpaMes,
      ritmo: r,
      alertas,
      sync_em: c.google_sync_em,
    };
  });
}

// Grava a foto mandada pelo script (cria a conta na primeira vez).
export async function gravarGoogle(db: SupabaseClient, userId: string, fotos: Array<GoogleFoto & { conta_id?: string }>) {
  let gravadas = 0;
  for (const f of fotos) {
    const id = String(f.conta_id ?? "").replace(/\D/g, "");
    if (!id) continue;
    const { conta_id: _c, ...foto } = f;
    void _c;
    const { data: ja } = await db
      .from("hype_contas_ads")
      .select("id, nome, saldo_estimado, google_ultimo_mes, google_ultimo_gasto_mes")
      .eq("user_id", userId)
      .eq("plataforma", "google")
      .eq("conta_id", id)
      .maybeSingle();
    const agora = new Date().toISOString();
    const mes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
    const gastoMes = Number(foto.mes?.gasto ?? 0);
    if (ja) {
      // Etapa 376: desconta do saldo estimado o que foi gasto desde a última foto
      const patch: Record<string, unknown> = { google: foto, google_sync_em: agora, nome: ja.nome || foto.nome || "", google_ultimo_mes: mes, google_ultimo_gasto_mes: gastoMes };
      if (ja.saldo_estimado != null) {
        const delta = ja.google_ultimo_mes === mes ? Math.max(0, gastoMes - Number(ja.google_ultimo_gasto_mes ?? 0)) : gastoMes;
        patch.saldo_estimado = Number(ja.saldo_estimado) - delta;
      }
      await db.from("hype_contas_ads").update(patch).eq("id", ja.id);
    }
    else
      await db.from("hype_contas_ads").insert({
        user_id: userId,
        plataforma: "google",
        conta_id: id,
        nome: foto.nome ?? "",
        cliente: foto.nome ?? "",
        google: foto,
        google_sync_em: agora,
        google_ultimo_mes: mes,
        google_ultimo_gasto_mes: gastoMes,
      });
    gravadas++;
  }
  return gravadas;
}
