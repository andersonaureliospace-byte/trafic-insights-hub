// Etapa 379: tabela da aba Tráfego (Meta) com o token PRÓPRIO da HYPE — saldo real da conta pré-paga e resultado de qualquer
// objetivo (compras, cadastros, visitas ao perfil…), não só conversas. Sem token da HYPE, segue o painel antigo (token da SPEED).

import type { SupabaseClient } from "@supabase/supabase-js";
import { credHypeOuNull, emLotes, ErroMeta, type MetaCred } from "@/lib/hype/meta-api";
import { contaAtiva, infoConta, insights, lerExtras, orcamentoDiario, saldoConta, situacaoConta, type ExtraConta } from "@/lib/hype/meta-contas";
import { agregar, custo, montarMetas, num, type LinhaInsight } from "@/lib/hype/meta-resultados";
import { base, horaBR, painelMeta, ritmo, tokenMetaHype, type ContaAds, type Linha } from "@/lib/hype/trafego";

const vazia = { saldo: null, saldo_rotulo: "", orcamento_diario: null, hoje: null, mes: null, cpa_mes: null, ritmo: null };

async function linha(cred: MetaCred, c: ContaAds, extra: ExtraConta | undefined): Promise<Linha> {
  try {
    const [info, hoje, mes, orc] = await Promise.all([
      infoConta(cred, c.conta_id),
      insights(cred, c.conta_id, "campaign", { date_preset: "today" }),
      insights(cred, c.conta_id, "campaign", { date_preset: "this_month" }),
      orcamentoDiario(cred, c.conta_id),
    ]);
    const alertas: string[] = [];
    const ativa = contaAtiva(info);
    const situacao = situacaoConta(info);
    if (!ativa) alertas.push(situacao);
    const saldo = saldoConta(info);
    if (saldo.acompanha && orc > 0 && (saldo.valor ?? 0) < orc * 2) alertas.push(`Saldo pra menos de 2 dias (orçamento ${orc.toFixed(2).replace(".", ",")}/dia)`);
    const gasto = (ls: LinhaInsight[]) => ls.reduce((n, l) => n + num(l.spend), 0);
    if (ativa && orc > 0 && gasto(hoje) === 0 && horaBR() >= 10) alertas.push("Sem gasto hoje com campanha ativa — pode ter parado de veicular");

    const porTipo = agregar(mes);
    const rotulo = extra?.resultado || porTipo.find((r) => r.qtd > 0)?.rotulo || porTipo[0]?.rotulo || "";
    const doMes = porTipo.find((r) => r.rotulo === rotulo);
    const cpa = doMes ? custo(doMes.gasto, doMes.qtd) : null;
    const metas = montarMetas(c.cpa_meta, extra);
    if (metas && cpa && cpa > metas.toleravel) alertas.push("CPA do mês acima da meta");
    const r = ritmo(Number(c.verba_mensal), gasto(mes));
    if (r && r.diferenca < -Math.max(50, Number(c.verba_mensal) * 0.1)) alertas.push("Investimento atrasado no mês");
    return {
      ...base(c),
      status: !ativa ? "problema" : alertas.length ? "atencao" : "ok",
      situacao,
      saldo: saldo.valor,
      saldo_rotulo: saldo.rotulo,
      orcamento_diario: orc,
      hoje: { gasto: gasto(hoje), conversoes: agregar(hoje).find((x) => x.rotulo === rotulo)?.qtd ?? 0 },
      mes: { gasto: gasto(mes), conversoes: doMes?.qtd ?? 0 },
      cpa_mes: cpa,
      ritmo: r,
      alertas,
      resultado_rotulo: rotulo,
      moeda: info.currency ?? "BRL",
    };
  } catch (e) {
    // Erro passageiro (limite, conexão) não é "sem acesso": só diz que não deu pra ler agora.
    const cod = e instanceof ErroMeta ? e.codigo : null;
    const semAcesso = cod === 100 || cod === 190 || cod === 200 || cod === 10 || cod === 803;
    return {
      ...base(c),
      ...vazia,
      status: semAcesso ? "problema" : "atencao",
      situacao: semAcesso ? "Sem acesso pelo token da HYPE" : "Não deu pra ler agora",
      alertas: [semAcesso ? `Sem acesso à conta: ${(e as Error).message}` : (e as Error).message],
    };
  }
}

export async function painelMetaAtual(db: SupabaseClient, userId: string, contas: ContaAds[]): Promise<Linha[]> {
  const cred = await credHypeOuNull(db, userId);
  if (!cred) return painelMeta(await tokenMetaHype(db, userId), contas);
  const extras = await lerExtras(db, userId);
  return emLotes(contas, 5, (c) => linha(cred, c, extras.get(c.conta_id)));
}
