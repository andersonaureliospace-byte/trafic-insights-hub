// Dez/2026: Adesão das ofertas do mês — tipos e regras usados na tela e no servidor (sem banco aqui).

export interface Promo {
  id: string;
  nome: string;
  detalhe: string;
}
export type Escolha = "sim" | "adaptada" | "nao";
export type Situacao = "aguardando" | "conferir" | "respondeu";

export interface Adesao {
  enviado_em: string | null;
  envio_erro: string | null;
  na_fila: boolean;
  situacao: Situacao;
  escolhas: Record<string, Escolha>;
  outras: string | null;
  prazos: string | null;
  observacao: string | null;
  respondeu_em: string | null;
  respondeu_por: string | null;
  manual: boolean;
  marcado_por: string | null;
  lembrete_em: string | null;
  automatica?: boolean; // loja própria: aderida sem perguntar (não está gravado no banco, sai da marcação de loja própria)
}
export interface ContaAdesao {
  id: string;
  nome: string;
  responsavel: string | null;
  grupo: string | null; // id do grupo de WhatsApp
  adesao: Adesao | null;
  propria: boolean; // loja própria (nome terminado em "- P" ou marcada em "Lojas próprias")
}
export interface Anexo {
  url: string;
  mime: string;
  fileName: string;
  bytes: number;
}
export interface Campanha {
  mes: string; // AAAA-MM-01
  promos: Promo[];
  mensagem: string;
  anexos: Anexo[];
  avisar_horas: number;
}
export interface DadosAdesao {
  mes: string;
  mesAtual: string;
  meses: string[]; // meses com campanha
  campanha: Campanha | null;
  contas: ContaAdesao[];
  podeEnviar: boolean;
}

// Dez/2026: LOJA PRÓPRIA entra como aderida a todas as promoções, sem perguntar. É reconhecida pelo "- P" no fim do nome
// ("IVS PEDRA 90 - P"; "LAPA - PR" não é) e dá pra corrigir na mão: a preferência "lojas_proprias" guarda só as exceções.
export const LOJAS_PROPRIAS_KEY = "lojas_proprias";
export const nomeDePropria = (nome: string) => /\s[-–—]\s*P\.?\s*$/i.test(nome);
export const lojaPropria = (nome: string, id: string, marcadas: Record<string, boolean>) => marcadas[id] ?? nomeDePropria(nome);

// Vale enquanto ninguém respondeu nem marcou outra coisa nessa conta.
export function adesaoAutomatica(a: Adesao | null, promos: Promo[]): Adesao | null {
  if (!promos.length || a?.situacao === "respondeu") return a;
  const base: Adesao = a ?? {
    enviado_em: null, envio_erro: null, na_fila: false, situacao: "aguardando", escolhas: {}, outras: null, prazos: null, observacao: null,
    respondeu_em: null, respondeu_por: null, manual: false, marcado_por: null, lembrete_em: null,
  };
  return { ...base, situacao: "respondeu", escolhas: Object.fromEntries(promos.map((p) => [p.id, "sim" as const])), automatica: true };
}

export type StatusId = "todas" | "todas_outras" | "algumas" | "outras" | "nao" | "conferir" | "sem_resposta" | "na_fila" | "nao_enviado";

export const ORDEM_STATUS: StatusId[] = ["todas", "todas_outras", "algumas", "outras", "nao", "conferir", "sem_resposta", "na_fila", "nao_enviado"];

export function statusLabel(s: StatusId, nPromos: number): string {
  const todas = nPromos > 1 ? `${nPromos} promoções` : "Aderiu";
  return {
    todas,
    todas_outras: nPromos > 1 ? `${nPromos} + outras` : "Aderiu + outras",
    algumas: "Algumas",
    outras: "Só campanha própria",
    nao: "Não aderiu",
    conferir: "Conferir resposta",
    sem_resposta: "Sem resposta",
    na_fila: "Na fila de envio",
    nao_enviado: "Não enviado",
  }[s];
}

export const aderiu = (e: Escolha | undefined) => e === "sim" || e === "adaptada";

export function statusDe(a: Adesao | null, promos: Promo[]): StatusId {
  if (!a) return "nao_enviado";
  if (a.situacao === "conferir") return "conferir";
  if (a.situacao === "respondeu") {
    const n = promos.filter((p) => aderiu(a.escolhas[p.id])).length;
    const outras = !!a.outras?.trim();
    if (n === 0) return outras ? "outras" : "nao";
    if (n === promos.length) return outras ? "todas_outras" : "todas";
    return "algumas";
  }
  if (a.enviado_em) return "sem_resposta";
  return a.na_fila ? "na_fila" : "nao_enviado";
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
export const mesLongo = (mes: string) => `${nomeMes(mes).replace(/^./, (c) => c.toUpperCase())} de ${mes.slice(0, 4)}`;
export const mesValido = (m: unknown): m is string => typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])-01$/.test(m);
export function somaMes(mes: string, n: number): string {
  const [y, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}
export function mesAtualSP(now = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return `${p.slice(0, 7)}-01`;
}

export function mensagemPadrao(mes: string, promos: Promo[]): string {
  const lista = promos.filter((p) => p.nome.trim());
  const linhas = lista.map((p, i) => `*${i + 1}.* ${p.nome.trim()}${p.detalhe.trim() ? `: ${p.detalhe.trim()}` : ""}`);
  const pergunta =
    lista.length > 1
      ? `Quais delas a loja vai aderir? É só responder aqui com o número das opções, ou "todas".`
      : "A loja vai aderir? É só responder aqui.";
  return [
    "Oi, pessoal. Tudo bem?",
    "",
    `Estamos organizando as campanhas de *${nomeMes(mes)}* e já queremos deixar tudo pronto pra vocês.`,
    "",
    ...linhas,
    "",
    pergunta,
    "Se quiserem manter alguma campanha própria da loja, é só falar também.",
  ].join("\n");
}

export const LEMBRETE_PADRAO = (mes: string) =>
  `Oi, pessoal. Passando pra confirmar as campanhas de *${nomeMes(mes)}*: a loja vai aderir?\n\nCom a resposta de vocês a gente já deixa tudo programado pra começar no prazo.`;
