// Dez/2026: Adesão das ofertas do mês — tipos e regras usados na tela e no servidor (sem banco aqui).

export interface Promo {
  id: string;
  nome: string;
  detalhe: string;
}
export type Escolha = "sim" | "adaptada" | "nao"; // "adaptada" aparece na tela como "Parcial"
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
  exame: Exame | null;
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
  mes: string; // código da campanha
  created_at?: string;
  promos: Promo[];
  mensagem: string;
  anexos: Anexo[];
  avisar_horas: number;
}
export interface DadosAdesao {
  mes: string;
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
    respondeu_em: null, respondeu_por: null, manual: false, marcado_por: null, lembrete_em: null, exame: null,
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

// "Outras" com a palavra "Nenhuma" = perguntaram e a loja não vai fazer promoção nenhuma.
export const NENHUMA = "Nenhuma";
// A frase do cliente que a IA guarda vem entre aspas; o resto é observação escrita por alguém da equipe.
export const obsDaEquipe = (t: string | null | undefined) => (t?.trim() && !t.trim().startsWith('"') ? t.trim() : "");
export const temOutra = (t: string | null | undefined) => !!t?.trim() && !/^nenhuma\.?$/i.test(t.trim());

// Marcou "Não" em tudo: precisa dizer qual promoção a loja vai fazer (ou "Nenhuma").
export const disseNao = (esc: Record<string, Escolha>) => Object.keys(esc).length > 0 && Object.values(esc).every((v) => v === "nao");

export function statusDe(a: Adesao | null, promos: Promo[]): StatusId {
  if (!a) return "nao_enviado";
  if (a.situacao === "conferir") return "conferir";
  if (a.situacao === "respondeu") {
    const n = promos.filter((p) => aderiu(a.escolhas[p.id])).length;
    const outras = temOutra(a.outras);
    if (n === 0) return outras ? "outras" : "nao";
    if (n === promos.length) return outras ? "todas_outras" : "todas";
    return "algumas";
  }
  if (a.enviado_em) return "sem_resposta";
  return a.na_fila ? "na_fila" : "nao_enviado";
}

// 30/12/2026: a Adesão é UM quadro só. Cada campanha nova zera o quadro (não tem mais seletor de mês). As anteriores ficam
// guardadas no banco, sem aparecer. A coluna `mes` virou só o código da campanha: uma data, sempre maior que a anterior.
export const codigoValido = (m: unknown): m is string => typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(m);
export function proximoCodigo(ultimo: string | null, now = new Date()): string {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (!ultimo || hoje > ultimo) return hoje;
  return new Date(Date.parse(`${ultimo}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

// Exame de vista da loja. valor null = tem, mas falta dizer quanto; 0 = grátis.
export interface Exame {
  tem: boolean;
  valor: number | null;
  texto?: string | null; // o que foi escrito, quando não é só um valor ("grátis na compra dos óculos")
}
export type ExameId = "valor" | "falta" | "nao" | "vazio";
export const EXAMES: Array<{ id: ExameId; label: string }> = [
  { id: "valor", label: "Tem, informado" },
  { id: "falta", label: "Tem, falta o valor" },
  { id: "nao", label: "Não tem" },
  { id: "vazio", label: "Não informado" },
];
export const exameDe = (e: Exame | null | undefined): ExameId => (!e ? "vazio" : !e.tem ? "nao" : e.valor == null && !e.texto ? "falta" : "valor");
export const mesmoExame = (a: Exame | null | undefined, b: Exame | null | undefined) => a?.tem === b?.tem && (a?.valor ?? null) === (b?.valor ?? null) && (a?.texto ?? null) === (b?.texto ?? null);
// "R$ 1.049,90", "49,9", "49.90" e "50" viram número. Fora de 0 a 9999 ou ilegível = null.
export function lerValor(t: string): number | null {
  let x = t.replace(/[^\d.,]/g, "");
  if (!/\d/.test(x)) return null;
  x = x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x.replace(/\.(?=\d{3}(\D|$))/g, "");
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 && n < 10_000 ? Math.round(n * 100) / 100 : null;
}
// O que a pessoa escreveu no campo do exame: só um valor vira número; o resto fica como texto. Vazio = null.
export function lerExameEscrito(t: string): Exame | null {
  const x = t.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!x) return null;
  if (/^(r\$)?\s*\d[\d.,]*(\s*reais)?$/i.test(x)) {
    const v = lerValor(x);
    if (v != null) return { tem: true, valor: v, texto: null };
  }
  const f = x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^(gratis|gratuito|gratuita)$/.test(f)) return { tem: true, valor: 0, texto: null };
  if (/^(nao|nao tem|sem|sem exame|nao tem exame)$/.test(f)) return { tem: false, valor: null, texto: null };
  return { tem: !/^(nao (tem|vai|temos|fazemos|faz|tera)|sem exame)\b/.test(f), valor: null, texto: x };
}
export const exameEscrito = (e: Exame | null | undefined) => e?.texto ?? (e?.tem ? valorTexto(e.valor) : "");
export const valorTexto = (v: number | null | undefined) => (v == null ? "" : v.toFixed(2).replace(".", ","));

export function mensagemPadrao(promos: Promo[]): string {
  const lista = promos.filter((p) => p.nome.trim());
  const linhas = lista.map((p, i) => `*${i + 1}.* ${p.nome.trim()}${p.detalhe.trim() ? `: ${p.detalhe.trim()}` : ""}`);
  const pergunta =
    lista.length > 1
      ? `Quais delas a loja vai aderir? É só responder aqui com o número das opções, ou "todas".`
      : "A loja vai aderir? É só responder aqui.";
  return [
    "Oi, pessoal. Tudo bem?",
    "",
    "Estamos organizando as próximas campanhas e já queremos deixar tudo pronto pra vocês.",
    "",
    ...linhas,
    "",
    pergunta,
    "E o exame de vista: a loja vai ter? Se sim, qual o valor?",
    "Se quiserem manter alguma campanha própria da loja, é só falar também.",
  ].join("\n");
}

export const LEMBRETE_PADRAO =
  "Oi, pessoal. Passando pra confirmar as próximas campanhas: a loja vai aderir? E o exame de vista, vai ter? Qual o valor?\n\nCom a resposta de vocês a gente já deixa tudo programado pra começar no prazo.";

// "IVS CAMPO GRANDE 03 - P" → "Campo Grande 03"; "IVS  LAPA - PR" → "Lapa PR"; "CA 02 - INSTITUTO VISÃO SOLIDÁRIA - ARAUCÁRIA" → "Araucária".
export function nomeCurto(nome: string): string {
  const base = nome
    .replace(/^\s*CA\s*\d+\s*[-–—]\s*/i, "")
    .replace(/^\s*(IVS|INSTITUTO VIS[ÃA]O SOLID[ÁA]RIA)\b\s*[-–—]?\s*/i, "")
    .replace(/\s[-–—]\s*P\.?\s*$/i, "");
  return base
    .split(/\s+[-–—]\s+|\s+/)
    .filter(Boolean)
    .map((p, i, l) => {
      if (/^(CPA|II|III|IV)$/i.test(p) || (i === l.length - 1 && i > 0 && /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/i.test(p))) return p.toUpperCase();
      const m = p.toLocaleLowerCase("pt-BR");
      return i > 0 && /^(de|do|da|dos|das|e)$/.test(m) ? m : m.replace(/^\P{L}*\p{L}/u, (c) => c.toLocaleUpperCase("pt-BR"));
    })
    .join(" ") || nome;
}

export interface ContaResumo {
  nome: string;
  situacao: Situacao;
  escolhas: Record<string, Escolha>;
  exame: Exame | null;
  outras?: string | null;
  observacao?: string | null;
}
// Mensagem pronta com a situação das lojas de um gestor (aderiram, aguardando, não vão aderir).
export function mensagemResumo(contas: ContaResumo[], promos: Promo[], comExame: boolean): string {
  const exame = (c: ContaResumo) => {
    const e = exameDe(c.exame);
    if (!comExame || e === "vazio") return "";
    if (c.exame?.texto) return `, exame: ${c.exame.texto}`;
    return e === "nao" ? ", sem exame" : e === "falta" ? ", exame sem valor informado" : c.exame?.valor === 0 ? ", exame grátis" : `, exame R$ ${valorTexto(c.exame?.valor)}`;
  };
  const quais = (c: ContaResumo) => {
    const dela = promos.filter((p) => aderiu(c.escolhas[p.id]));
    const parcial = dela.some((p) => c.escolhas[p.id] === "adaptada");
    const partes = [dela.length < promos.length ? dela.map((p) => p.nome).join(", ") : "", parcial ? ["parcial", obsDaEquipe(c.observacao)].filter(Boolean).join(": ") : ""].filter(Boolean);
    return partes.length ? ` (${partes.join("; ")})` : "";
  };
  const respondeu = contas.filter((c) => c.situacao === "respondeu");
  const sim = respondeu.filter((c) => promos.some((p) => aderiu(c.escolhas[p.id])));
  const lista = (l: ContaResumo[], f: (c: ContaResumo) => string) =>
    l.length ? l.map((c) => `• ${nomeCurto(c.nome)}${f(c)}${exame(c)}`).sort((a, b) => a.localeCompare(b, "pt-BR")) : ["(nenhuma)"];
  return [
    `*PROMO ${promos.map((p) => p.nome.toUpperCase()).join(" / ")}*`,
    "",
    "✅ *Lojas que aderiram:*",
    "",
    ...lista(sim, quais),
    "",
    "⏳ *Aguardando retorno:*",
    "",
    ...lista(contas.filter((c) => c.situacao !== "respondeu"), () => ""),
    "",
    "❌ *Não irão aderir:*",
    "",
    ...lista(respondeu.filter((c) => !sim.includes(c)), (c) => (temOutra(c.outras) ? `: vai fazer ${c.outras?.trim()}` : "")),
  ].join("\n");
}
