import { metaGetAll } from "@/lib/meta/client";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { normAccountId } from "@/lib/meta/daily-store";

// Etapa 341: gasto e resultados de HOJE (ou de um dia) de uma conta — 1 pedido à Meta. Saiu de /api/estrategia/hoje pra
// automação das tarefas de Alerta (estr-tick) usar a mesma conta.
type Row = {
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};

// dia = undefined → hoje; "YYYY-MM-DD" → aquele dia (usado só quando o backup ainda não tem ontem)
export async function hojeDaConta(token: string, id: string, dia?: string): Promise<{ spend: number; results: number }> {
  const periodo: Record<string, string> = dia ? { time_range: JSON.stringify({ since: dia, until: dia }) } : { date_preset: "today" };
  const buscar = () =>
    metaGetAll<Row>(token, `/act_${normAccountId(id)}/insights`, {
      fields: "campaign_name,objective,spend,results,actions",
      ...periodo,
      // por conjunto: em CBO com otimizações diferentes o resultado da campanha vem misturado (Etapa 304)
      level: "adset",
      limit: "500",
      use_unified_attribution_setting: "true",
    });
  let rows = await buscar();
  // Dez/2026 (19/12): às vezes a Meta devolve a lista VAZIA por conjunto mesmo com a conta gastando (IVS Curitibanos às
  // 10h38: R$ 0 no Hub, ~R$ 17 na Meta) — e o zero ficava guardado por 2 horas. Lista vazia agora é conferida: tenta de
  // novo e, se continuar vazia, pergunta o gasto da conta inteira. Se a conta gastou, é falha da Meta: dá erro (a tela
  // mantém o número anterior e nada é guardado). Se a conta não gastou mesmo, o zero vale.
  if (rows.length === 0) {
    rows = await buscar();
    if (rows.length === 0) {
      const conta = await metaGetAll<{ spend?: string }>(token, `/act_${normAccountId(id)}/insights`, { fields: "spend", ...periodo, level: "account" });
      const gasto = conta.reduce((t, r) => t + (r.spend ? Number(r.spend) : 0), 0);
      if (gasto > 0) throw new Error(`A Meta não devolveu os conjuntos (a conta gastou R$ ${gasto.toFixed(2)})`);
      return { spend: 0, results: 0 };
    }
  }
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

