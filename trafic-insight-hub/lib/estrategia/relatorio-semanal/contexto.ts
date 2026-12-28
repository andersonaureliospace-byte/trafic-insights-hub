// Contexto da semana (tópicos do estrategista pro Relatório semanal). A tela e o gerador usam a MESMA validade.
// 28/12/2026: era 7 dias na tela e 8 no gerador; o contexto do domingo anterior (Natal) entrou nos relatórios da segunda
// seguinte. Com 6 dias, o que foi escrito de domingo a segunda vale só pro relatório daquela semana.
export const CONTEXTO_SEMANA_KEY = "feedback_contexto_semana"; // { texto, em }
const VALIDADE_MS = 6 * 86_400_000;

export const contextoVencido = (em: string | null | undefined, now = Date.now()): boolean => !em || !(now - Date.parse(em) < VALIDADE_MS);

export function contextoValido(v: unknown, now = Date.now()): string | null {
  const c = v as { texto?: string; em?: string } | null;
  return c?.texto?.trim() && !contextoVencido(c.em, now) ? c.texto : null;
}
