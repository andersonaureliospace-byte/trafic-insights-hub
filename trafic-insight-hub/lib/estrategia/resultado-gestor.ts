// Dez/2026: resultado do mês que vai pro WhatsApp de cada gestor, com um link pra ver as contas dele.
// Cada link é um retrato do que foi enviado (não muda se a apuração for refeita depois). Fica em user_ui_prefs, uma linha
// por link (chave "resultado_gestor:<token>"), e só mostra as contas daquele gestor. Vale 90 dias depois do envio.
export const RESULTADO_PREFIX = "resultado_gestor:";
export const RESULTADO_DIAS = 90;
export const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

export interface ContaResultado {
  nome: string;
  cpa: number | null; // null = gastou e não teve conversa
  cpaIdeal: number;
  gasto: number;
  verba: number;
  okCpa: boolean;
  okInvest: boolean;
  bateu: boolean;
  manual: boolean; // o estrategista corrigiu o resultado na mão
}
export interface ResultadoGestor {
  gestor: string;
  mes: string; // AAAA-MM
  parcialAte: string | null; // AAAA-MM-DD quando o mês ainda não fechou
  bateram: number;
  total: number;
  percentual: number;
  criterios: Array<{ titulo: string; pontos: number | null; max: number; nivel: string | null }>;
  erros: { leve: number; medio: number; grave: number };
  desclassificado: boolean;
  pontos: number;
  contas: ContaResultado[];
}
export interface ResultadoSalvo extends ResultadoGestor {
  criadoEm: string;
  enviadoEm: string | null;
  texto?: string;
}

const s = (v: unknown, n: number) => String(v ?? "").slice(0, n);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function limparResultado(x: unknown): ResultadoGestor {
  const r = (x ?? {}) as Partial<ResultadoGestor>;
  const gestor = s(r.gestor, 80).trim();
  if (!gestor || !/^\d{4}-\d{2}$/.test(String(r.mes))) throw new Error("Resultado incompleto.");
  return {
    gestor,
    mes: String(r.mes),
    parcialAte: /^\d{4}-\d{2}-\d{2}$/.test(String(r.parcialAte)) ? String(r.parcialAte) : null,
    bateram: num(r.bateram),
    total: num(r.total),
    percentual: num(r.percentual),
    criterios: (Array.isArray(r.criterios) ? r.criterios : []).slice(0, 10).map((c) => ({ titulo: s(c.titulo, 60), pontos: c.pontos == null ? null : num(c.pontos), max: num(c.max), nivel: c.nivel ? s(c.nivel, 40) : null })),
    erros: { leve: num(r.erros?.leve), medio: num(r.erros?.medio), grave: num(r.erros?.grave) },
    desclassificado: r.desclassificado === true,
    pontos: num(r.pontos),
    contas: (Array.isArray(r.contas) ? r.contas : []).slice(0, 100).map((c) => ({ nome: s(c.nome, 80), cpa: c.cpa == null ? null : num(c.cpa), cpaIdeal: num(c.cpaIdeal), gasto: num(c.gasto), verba: num(c.verba), okCpa: c.okCpa === true, okInvest: c.okInvest === true, bateu: c.bateu === true, manual: c.manual === true })),
  };
}

export const mesPorExtenso = (m: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T12:00:00Z`));
export const pctResultado = (n: number) => `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n)}%`;
export const diaMes = (d: string) => d.split("-").slice(1).reverse().join("/");
const pts = (n: number) => `${n} ${Math.abs(n) === 1 ? "ponto" : "pontos"}`;

export function errosPorExtenso(e: ResultadoGestor["erros"]): string {
  const p = (n: number, um: string, mais: string, peso: number) => (n ? `${n} ${n === 1 ? um : mais} (−${n * peso})` : "");
  return [p(e.leve, "erro leve", "erros leves", 1), p(e.medio, "erro médio", "erros médios", 3), p(e.grave, "erro grave", "erros graves", 8)].filter(Boolean).join(", ");
}

export function mensagemResultado(r: ResultadoGestor, url: string): string {
  const [carteira, ...outros] = r.criterios;
  const erros = errosPorExtenso(r.erros);
  return [
    `Oi, ${r.gestor}! Aqui está o seu resultado de *${mesPorExtenso(r.mes)}*${r.parcialAte ? ` (parcial, até ${diaMes(r.parcialAte)})` : ""}.`,
    "",
    `*Contas na meta:* ${r.bateram} de ${r.total} (${pctResultado(r.percentual)}) = ${pts(carteira?.pontos ?? 0)}`,
    ...outros.map((c) => `*${c.titulo}:* ${c.pontos == null ? "sem nota ainda" : pts(c.pontos)}`),
    ...(erros ? [`*Descontos:* ${erros}`] : []),
    "",
    `*Total: ${pts(r.pontos)}*${r.desclassificado ? ", desclassificado do ranking do mês" : erros ? "" : ", sem erros"}`,
    "",
    "Veja conta por conta aqui:",
    url,
  ].join("\n");
}
