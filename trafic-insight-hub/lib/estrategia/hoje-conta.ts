import { metaGetAll } from "@/lib/meta/client";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { normAccountId } from "@/lib/meta/daily-store";
import { todayBrt } from "@/lib/meta/daily-range";

// Etapa 341: gasto e resultados de HOJE (ou de um dia) de uma conta — 1 pedido à Meta. Saiu de /api/estrategia/hoje pra
// automação das tarefas de Alerta (estr-tick) usar a mesma conta.
type Row = {
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};

const FIELDS = "campaign_name,objective,spend,results,actions";
const gastoDe = (rows: Array<{ spend?: string }>) => rows.reduce((t, r) => t + (Number(r.spend) || 0), 0);

// Mesma régua pro dia e pro mês: gasto sem as campanhas de emprego; conversas sem [VAGA] nem objetivos fora do CPA.
function somar(rows: Row[]): { spend: number; results: number } {
  let spend = 0;
  let results = 0;
  for (const r of rows) {
    if (isJobCampaign(r.campaign_name)) continue;
    spend += r.spend ? Number(r.spend) : 0;
    if (isVaga(r.campaign_name)) continue;
    const lr = leadResultOf(r.results, r.actions);
    // Dez/2026 (16/12): tráfego pro WhatsApp (resultado = conversas) CONTA; tráfego pro perfil/site (visita, clique) não.
    // Antes a campanha de Tráfego saía inteira e contas como Rio Branco e Fortaleza apareciam "sem conversa".
    const conversa = isMessagingConversationType(lr.type);
    if (!conversa && r.objective && EXCLUDED_OBJECTIVES.has(r.objective)) continue;
    if (!conversa && isNonLeadResultType(lr.type)) continue;
    if (lr.value != null) results += lr.value;
  }
  return { spend, results };
}

// dia = undefined → hoje; "YYYY-MM-DD" → aquele dia (usado só quando o backup ainda não tem ontem)
export async function hojeDaConta(token: string, id: string, dia?: string): Promise<{ spend: number; results: number }> {
  const conta = `/act_${normAccountId(id)}`;
  const ymd = dia ?? todayBrt();
  const intervalo = { time_range: JSON.stringify({ since: ymd, until: ymd }) };
  const periodo: Record<string, string> = dia ? intervalo : { date_preset: "today" };
  const porConjunto = (p: Record<string, string>) =>
    metaGetAll<Row>(token, `${conta}/insights`, {
      fields: FIELDS,
      ...p,
      // por conjunto: em CBO com otimizações diferentes o resultado da campanha vem misturado (Etapa 304)
      level: "adset",
      limit: "500",
      use_unified_attribution_setting: "true",
    });
  let rows = await porConjunto(periodo);
  // Dez/2026 (19 e 24/12, IVS Curitibanos): às vezes a Meta responde zero no resumo da conta (por conjunto E na conta
  // inteira) mesmo com a conta gastando. Zero só vale depois de perguntar de outras formas:
  //   1) o mesmo resumo com a data escrita, por dia;  2) os números de cada conjunto ligado, direto nele.
  // Conta parada de verdade gasta 3 pedidos a mais; as outras continuam com 1.
  if (gastoDe(rows) <= 0) {
    const porDia = await porConjunto({ ...intervalo, time_increment: "1" });
    if (gastoDe(porDia) > 0) rows = porDia;
    else {
      const conjuntos = await metaGetAll<{ insights?: { data?: Row[] } }>(token, `${conta}/adsets`, {
        fields: `insights.time_range(${intervalo.time_range}).use_unified_attribution_setting(true){${FIELDS}}`,
        effective_status: JSON.stringify(["ACTIVE"]),
        limit: "100",
      });
      const diretos = conjuntos.flatMap((c) => c.insights?.data ?? []);
      if (gastoDe(diretos) > 0) rows = diretos;
      else {
        const total = gastoDe(await metaGetAll<{ spend?: string }>(token, `${conta}/insights`, { fields: "spend", ...intervalo, level: "account" }));
        // A conta gastou, mas nenhum caminho trouxe os conjuntos: é falha da Meta (a tela mantém o número anterior).
        if (total > 0) throw new Error(`A Meta não devolveu os conjuntos (a conta gastou R$ ${total.toFixed(2)})`);
      }
    }
    if (gastoDe(rows) > 0) console.warn("hoje: a Meta respondeu zero no resumo e o gasto veio por outro caminho", id);
  }
  return somar(rows);
}

// Dez/2026: um período fechado inteiro (mês da Análise de performance), direto da Meta. O backup diário só guarda 40 dias:
// lido no fim do mês seguinte, ele devolvia só os últimos dias do mês. Normalmente é 1 pedido por conta.
export async function periodoDaConta(token: string, id: string, since: string, until: string): Promise<{ spend: number; results: number }> {
  const conta = `/act_${normAccountId(id)}`;
  const time_range = JSON.stringify({ since, until });
  const rows = await metaGetAll<Row>(token, `${conta}/insights`, { fields: FIELDS, time_range, level: "adset", limit: "500", use_unified_attribution_setting: "true" });
  if (gastoDe(rows) <= 0) {
    // zero só vale se a conta inteira também disser zero
    const total = gastoDe(await metaGetAll<{ spend?: string }>(token, `${conta}/insights`, { fields: "spend", time_range, level: "account" }));
    if (total > 0) throw new Error(`A Meta não devolveu os conjuntos (a conta gastou R$ ${total.toFixed(2)})`);
  }
  return somar(rows);
}
