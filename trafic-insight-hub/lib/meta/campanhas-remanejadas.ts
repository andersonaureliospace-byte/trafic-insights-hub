// Dez/2026: campanha que roda numa conta de anúncio mas é de OUTRO cliente. Os números dela (investimento, conversas,
// custo por conversa) saem da conta onde ela roda e entram na conta do cliente certo — em todo o Hub, porque a troca é
// feita direto nas buscas de métricas da Meta (lib/meta/client.ts):
//   - conta de origem: toda busca de /insights ganha um filtro que tira essas campanhas;
//   - conta de destino: buscas de /insights por campanha, conjunto ou anúncio ganham também as linhas dessas campanhas,
//     buscadas na conta de origem. Buscas no nível da conta inteira (ex.: "a conta está entregando hoje?") não ganham,
//     porque falam da conta em si.
// Só mexe nos números. Orçamento diário, listas de campanhas/conjuntos, auditorias e pausar/ativar continuam na conta
// onde a campanha realmente roda.
// Pra parar de remanejar (ex.: a campanha foi pra conta certa), é só tirar a linha daqui.
export interface Remanejamento {
  campanhas: string[]; // ids das campanhas na conta de origem
  de: string; // conta onde a campanha roda (sem act_)
  para: string; // conta do cliente que recebe os números (sem act_)
  nota: string;
}

export const REMANEJAMENTOS: Remanejamento[] = [
  {
    campanhas: ["120250415293070355"],
    de: "1224903959460984", // IVS - IJUÍ - [CT ATUAL]
    para: "1367543188196229", // CRUZ ALTA NOVA
    nota: "OFERTA | ENGAJAMENTO | IVS CRUZ ALTA — roda em Ijuí, números vão pra Cruz Alta",
  },
];

const INSIGHTS_PATH = /^\/(?:act_)?(\d+)\/insights\/?$/;

function comFiltro(params: Record<string, string>, filtro: { field: string; operator: string; value: string[] }): Record<string, string> {
  let atual: unknown[] = [];
  try {
    const p = params.filtering ? JSON.parse(params.filtering) : [];
    if (Array.isArray(p)) atual = p;
  } catch {
    /* filtro inválido: substitui */
  }
  return { ...params, filtering: JSON.stringify([...atual, filtro]) };
}

export interface PlanoRemanejo {
  params: Record<string, string>; // params da busca original (com a exclusão, se for conta de origem)
  extras: Array<{ path: string; params: Record<string, string> }>; // buscas a somar (se for conta de destino)
}

// null = busca sem remanejamento (segue normal).
export function planoRemanejo(path: string, params: Record<string, string>): PlanoRemanejo | null {
  if (REMANEJAMENTOS.length === 0) return null;
  const m = INSIGHTS_PATH.exec(path);
  if (!m) return null;
  const conta = m[1];
  const saem = REMANEJAMENTOS.filter((r) => r.de === conta).flatMap((r) => r.campanhas);
  const nivel = params.level ?? "account";
  const entram = nivel === "account" ? [] : REMANEJAMENTOS.filter((r) => r.para === conta);
  if (saem.length === 0 && entram.length === 0) return null;
  const base = saem.length ? comFiltro(params, { field: "campaign.id", operator: "NOT_IN", value: saem }) : params;
  const porOrigem = new Map<string, string[]>();
  for (const r of entram) porOrigem.set(r.de, [...(porOrigem.get(r.de) ?? []), ...r.campanhas]);
  const extras = [...porOrigem].map(([de, ids]) => ({
    path: `/act_${de}/insights`,
    params: comFiltro(params, { field: "campaign.id", operator: "IN", value: ids }),
  }));
  return { params: base, extras };
}
