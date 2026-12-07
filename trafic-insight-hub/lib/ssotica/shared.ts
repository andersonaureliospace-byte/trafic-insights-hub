// Aba Conversão: regras puras (sem banco e sem rede), usadas na tela e no servidor.
import { addDaysYmd } from "@/lib/meta/daily-range";

export interface OrigemSoma {
  o: string[]; // origens marcadas na venda (vazio = vendedor não informou)
  n: number; // vendas
  v: number; // R$
}

export interface MesLoja {
  conta: string;
  mes: string;
  ate: string;
  vendas: number;
  faturamento: number;
  origens: OrigemSoma[];
  leads: number | null;
  investimento: number | null;
}

export interface LojaConectada {
  conta: string;
  loja: string;
  fim: string;
  syncAt: string | null;
  erro: string | null;
}

export const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const normOrigem = (s: string) => semAcento(s).trim().replace(/\s+/g, " ").toUpperCase();

// Padrão do que conta como rede social. O estrategista pode trocar clicando na origem (marcadas = escolhas dele).
const SOCIAL = /INSTA|FACEBOOK|\bFACE\b|REDES? SOCIA|TIK ?TOK|META ADS|ANUNCIO|PATROCINAD|TRAFEGO PAGO/;
export function ehSocial(origem: string, marcadas: Record<string, boolean>): boolean {
  return marcadas[origem] ?? SOCIAL.test(origem);
}

// Último dia é sempre ontem: vendas e conversas ficam no mesmo período.
export function intervaloDoMes(mes: string, hoje: string): { since: string; until: string } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return null;
  const since = `${mes}-01`;
  const ultimo = addDaysYmd(`${addDaysYmd(since, 32).slice(0, 7)}-01`, -1);
  const ontem = addDaysYmd(hoje, -1);
  const until = ultimo < ontem ? ultimo : ontem;
  return since <= until ? { since, until } : null;
}

// Mês atual + os 3 fechados, do mais novo pro mais antigo. No dia 1 o mês atual ainda não tem dia fechado.
export function mesesDaTela(hoje: string): { atual: string | null; fechados: string[] } {
  const atual = hoje.slice(0, 7);
  const fechados: string[] = [];
  let m = atual;
  for (let i = 0; i < 3; i++) {
    m = addDaysYmd(`${m}-01`, -1).slice(0, 7);
    fechados.push(m);
  }
  return { atual: hoje.endsWith("-01") ? null : atual, fechados };
}

export interface Resumo {
  meses: number;
  vendas: number;
  faturamento: number;
  vendasSocial: number;
  fatSocial: number;
  comOrigem: number; // vendas com origem preenchida
  leads: number | null;
  investimento: number | null;
  conversao: number | null; // vendas de rede social ÷ conversas
  retorno: number | null; // faturamento de rede social ÷ investimento
}

export function resumir(linhas: MesLoja[], marcadas: Record<string, boolean>): Resumo {
  const r: Resumo = { meses: linhas.length, vendas: 0, faturamento: 0, vendasSocial: 0, fatSocial: 0, comOrigem: 0, leads: null, investimento: null, conversao: null, retorno: null };
  // Conversão e retorno só comparam meses em que os dois lados existem.
  let vendasPar = 0;
  let fatPar = 0;
  for (const l of linhas) {
    let n = 0;
    let v = 0;
    for (const o of l.origens) {
      if (o.o.length) r.comOrigem += o.n;
      if (o.o.some((x) => ehSocial(x, marcadas))) {
        n += o.n;
        v += o.v;
      }
    }
    r.vendas += l.vendas;
    r.faturamento += l.faturamento;
    r.vendasSocial += n;
    r.fatSocial += v;
    if (l.leads != null && l.investimento != null) {
      r.leads = (r.leads ?? 0) + l.leads;
      r.investimento = (r.investimento ?? 0) + l.investimento;
      vendasPar += n;
      fatPar += v;
    }
  }
  // Sem nenhuma origem preenchida não dá pra dizer que a conversão foi zero.
  if (r.comOrigem > 0) {
    if (r.leads) r.conversao = vendasPar / r.leads;
    if (r.investimento) r.retorno = fatPar / r.investimento;
  }
  return r;
}

// ---------------------------------------------------------------- colar vários tokens de uma vez

export interface ItemColado {
  nome: string;
  loja: string;
  token: string;
}

const CNPJ_MASCARA = /\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/i;
const ehCnpj = (p: string) => /^[0-9A-Z]{12}\d{2}$/i.test(p) && p.replace(/\D/g, "").length >= 8;
const ehLicenca = (p: string) => /^[0-9A-Z]{3,6}(-[0-9A-Z]{3,6}){1,4}$/i.test(p) && /\d/.test(p);
const ehToken = (p: string) => p.length >= 20 && /^[\w.~+/=|-]+$/.test(p) && /\d/.test(p) && /[a-z]/i.test(p);

export function normLoja(v: string): string {
  const t = v.trim().toUpperCase();
  const limpo = t.replace(/[.\/\s-]/g, "");
  return ehCnpj(limpo) ? limpo : t.replace(/\s/g, "");
}
export const lojaValida = (v: string) => ehCnpj(normLoja(v)) || ehLicenca(normLoja(v));

function lerLinha(linha: string): ItemColado {
  let resto = linha.replace(/["'“”]/g, " ");
  const out: ItemColado = { nome: "", loja: "", token: "" };
  const masc = resto.match(CNPJ_MASCARA);
  if (masc) {
    out.loja = normLoja(masc[0]);
    resto = resto.replace(masc[0], " ");
  }
  // Token do tipo "12|abc…" tem barra no meio: sai antes de separar as colunas por "|".
  const comBarra = resto.match(/(?:^|[\s;,:|])(\d{1,9}\|[A-Za-z0-9]{30,})(?=$|[\s;,|])/);
  if (comBarra) {
    out.token = comBarra[1];
    resto = resto.replace(comBarra[1], " ");
  }
  const nome: string[] = [];
  for (const p of resto.split(/[\s;,|]+/).filter(Boolean)) {
    const q = p.replace(/^(token|chave|cnpj|licen[cç]a|bearer|loja|cliente|nome)[:=]/i, "");
    if (!out.token && ehToken(q)) out.token = q;
    else if (!out.loja && (ehCnpj(q) || ehLicenca(q))) out.loja = normLoja(q);
    else if (q) nome.push(q);
  }
  out.nome = nome
    .join(" ")
    .replace(/(^|\s)(token|chave|cnpj|c[oó]digo da licen[cç]a|licen[cç]a|bearer|cliente|loja|nome|ou)(?=[\s:=]|$)\s*[:=]?/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:–-]+|[\s:–-]+$/g, "")
    .trim();
  return out;
}

// Aceita planilha (uma loja por linha, colunas em qualquer ordem) ou blocos de mensagem (nome, CNPJ e token em linhas separadas).
export function lerColado(texto: string): ItemColado[] {
  const out: ItemColado[] = [];
  let cur: ItemColado = { nome: "", loja: "", token: "" };
  const fechar = () => {
    if (cur.token || cur.loja) out.push(cur);
    cur = { nome: "", loja: "", token: "" };
  };
  for (const linha of texto.split(/\r?\n/)) {
    if (!linha.trim()) {
      if (cur.token) fechar();
      continue;
    }
    const l = lerLinha(linha);
    if ((l.nome && cur.nome) || (l.loja && cur.loja) || (l.token && cur.token)) fechar();
    cur = { nome: cur.nome || l.nome, loja: cur.loja || l.loja, token: cur.token || l.token };
  }
  fechar();
  return out;
}

const palavras = (s: string) =>
  semAcento(s)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .split(" ")
    .filter((p) => p && p !== "IVS")
    .map((p) => p.replace(/^0+(?=\d)/, ""));

// Acha o cliente pelo nome. Na dúvida (ex.: "Rondonópolis" com duas lojas) devolve null e a pessoa escolhe.
export function acharCliente<T extends { name: string }>(nome: string, clientes: T[]): T | null {
  const a = palavras(nome);
  if (!a.length) return null;
  const iguais = clientes.filter((c) => palavras(c.name).join(" ") === a.join(" "));
  if (iguais.length) return iguais.length === 1 ? iguais[0] : null;
  const nums = (l: string[]) => l.filter((p) => /^\d+$/.test(p)).join(",");
  const perto = clientes.filter((c) => {
    const b = palavras(c.name);
    if (!b.length || nums(a) !== nums(b)) return false;
    return a.every((p) => b.includes(p)) || b.every((p) => a.includes(p));
  });
  return perto.length === 1 ? perto[0] : null;
}
