// Dez/2026: Relatório semanal — o TEXTO que vai pro grupo do cliente, escrito pela IA (lib/ai/llm.ts) a partir dos
// números da semana (dados.ts), do que o gestor fez e dos tópicos de contexto que o estrategista escreve no domingo.
// Regras combinadas com o Anderson (13/12/2026) — mexer aqui muda o tom de todos os relatórios.

import type { ConversaCliente } from "./conversa";
import { llmJson } from "@/lib/ai/llm";
import { KINDS, type Bloco, type Kind, type SemanaDados } from "./dados";

export const NOME_OFERTA: Record<Kind, string> = {
  geral: "os vídeos da armação R$ 49,99",
  promo: "a promoção ativa",
  exame: "os vídeos de exame",
  inauguracao: "a campanha de inauguração",
};

export type Situacao = "melhora" | "estavel" | "piora";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const cpa = (b: Bloco) => (b.conv > 0 ? b.spend / b.conv : null);

export function situacaoDa(d: SemanaDados): Situacao {
  const a = d.semanaAtual;
  const p = d.semanaAnterior;
  if (p.conv <= 0) return a.conv > 0 ? "estavel" : "piora";
  const ca = cpa(a);
  const cp = cpa(p);
  const convVar = a.conv / p.conv - 1;
  const custoVar = ca != null && cp != null ? ca / cp - 1 : 0;
  if (convVar <= -0.1 || custoVar >= 0.1) return convVar >= 0.1 && custoVar < 0.2 ? "estavel" : "piora";
  if (convVar >= 0.05 || custoVar <= -0.05) return "melhora";
  return "estavel";
}

// A oferta que mais trouxe contatos e a mais fraca (só entre as que rodaram).
export function destaques(d: SemanaDados): { melhor: Kind | null; pior: Kind | null } {
  const rodaram = KINDS.filter((k) => d.semanaAtual.porOferta[k].spend > 0);
  if (!rodaram.length) return { melhor: null, pior: null };
  const melhor = [...rodaram].sort((x, y) => d.semanaAtual.porOferta[y].conv - d.semanaAtual.porOferta[x].conv)[0];
  // pior = maior custo por contato (sem contato com gasto = pior de todas), entre as outras
  const outras = rodaram.filter((k) => k !== melhor);
  const custo = (k: Kind) => { const b = d.semanaAtual.porOferta[k]; return b.conv > 0 ? b.spend / b.conv : Number.POSITIVE_INFINITY; };
  const pior = outras.length ? [...outras].sort((x, y) => custo(y) - custo(x))[0] : null;
  return { melhor, pior };
}

const SISTEMA = `Você escreve o relatório semanal que uma agência de tráfego pago manda no grupo de WhatsApp de cada cliente (lojas de ótica). O relatório é enviado na segunda de manhã e resume a semana anterior.

TOM E FORMA
- Português do Brasil, formal, cordial e objetivo. Quase sem emoji (no máximo um, e só se fizer sentido).
- Texto em BLOCOS: cada item da ESTRUTURA abaixo é um parágrafo curto (1 a 3 frases), e entre um parágrafo e outro vai UMA LINHA EM BRANCO (\n\n). A saudação e a frase do resumo ficam juntas no primeiro bloco. Sem títulos, sem listas e sem marcadores.
- NUNCA use travessão nem hífen no meio das frases (nada de "—", "–" ou " - "). Use só vírgula e ponto.
- Negrito no padrão do WhatsApp, com UM asterisco de cada lado (*assim*), só nos números da semana atual e no nome das ofertas citadas.
- Tamanho: de 700 a 1200 caracteres. Frases completas, mas sem enrolar.
- Não use termos técnicos: nada de CPA, CTR, CPM, ROAS, lead, conjunto, criativo, campanha de tráfego, algoritmo, público semelhante, segmentação, lance ou lances. Para falar de quem vê os anúncios, use sempre "público" (nunca "segmentação").
- NUNCA mencione lance ou lances (nem "ajustando lances"). No lugar, diga que estamos "ajustando o que foi necessário", ou fale dos vídeos que estão sendo trocados, ou da oferta mais fraca que está recebendo ajustes.
- Para falar do resultado, use sempre "conversas" (nunca "contatos"). Pode usar "resultado" para não repetir demais. A palavra "semana" deve aparecer no máximo uma vez; use as datas e "período anterior".
- Não fale de investimento, verba total, saldo, pagamento, nem de ofertas novas. Não peça nada ao cliente.
- Use SOMENTE os números e fatos fornecidos. Nunca invente número, nome, oferta ou ação.

ESTRUTURA (nessa ordem, um bloco por item, com linha em branco entre os blocos)
1. Saudação: "Bom dia, pessoal. Tudo bem?". Se houver "como_chamar", use ele no lugar de "pessoal" (ex.: "Bom dia, Pedro. Tudo bem?"). Se não houver, pode usar o primeiro nome de quem mais conversa segundo "conversa_da_semana" (no máximo dois nomes); na dúvida, "pessoal".
2. Uma frase dizendo que segue o resumo das campanhas entre as datas do período.
3. Os números numa frase só: conversas e custo médio por conversa do período, comparados com o período anterior. Ex.: "Foram *182 conversas*, com custo médio de *R$ 9,40* cada, contra 151 a R$ 11,20 no período anterior." Em seguida, uma frase interpretando (melhora, estabilidade ou queda) em linguagem simples.
4. A oferta que mais puxou o resultado (com o número de conversas dela) e, se houver, a oferta mais fraca do período, dizendo que está recebendo ajustes. Use EXATAMENTE os nomes de oferta fornecidos.
5. O que foi feito: um RESUMO curto, no máximo DUAS frases, citando o nome do gestor responsável e só as principais mudanças da lista de ações fornecida (ex.: "Ao longo do período, o Luan subiu novos vídeos de exame e pausou os anúncios que estavam com custo acima do esperado."). Não detalhe, não liste tudo, sem nomes de anúncios, públicos ou números de ações.
   - Situação "piora": UMA frase só, focada no que já está sendo corrigido (não enalteça o trabalho quando o resultado foi ruim).
   - Se não houver ações, diga apenas que o gestor acompanhou as campanhas de perto ao longo dos dias.
6. Próximos passos, coerentes com a situação e com o CONTEXTO DO PERÍODO, quando houver (incorpore os tópicos com suas palavras, sem copiar literalmente):
   - Situação "piora": tom de URGÊNCIA e ação em andamento, no presente. Comece com "Já estamos intensificando as otimizações" e diga o que já está sendo feito para reverter. NUNCA use futuro como "nos próximos dias vamos".
   - Situação "melhora" ou "estavel": o foco dos próximos dias para manter ou melhorar o resultado.
7. Fechamento curto e acolhedor, em uma ou duas frases: se "melhora" ou "estavel", mostre satisfação com o resultado e que seguimos acompanhando de perto; se "piora", acolha a preocupação e reforce a atenção total à conta. Termine dizendo que qualquer novidade será trazida aqui no grupo. NÃO agradeça a parceria nem use frases de agradecimento genéricas.

PERSONALIZAÇÃO (só quando vier "conversa_da_semana", "como_chamar" ou "nota_interna")
- "conversa_da_semana" é um resumo do que o cliente falou no grupo durante a semana. Use NO MÁXIMO UM ou DOIS detalhes reais dele, encaixados com naturalidade no bloco 3 (interpretação dos números) ou no bloco 6 (próximos passos). Ex.: "Como o Pedro comentou, o feirão fez diferença, e isso aparece nos números."
- Nunca invente nada além do resumo. Nunca cite reclamação, cobrança, atraso, problema ou assunto delicado: isso se trata na conversa, não no relatório. Se o resumo não tiver nada positivo ou útil, ignore-o.
- Só use nomes de pessoas que estejam em "como_chamar", "pessoas_do_grupo" ou "conversa_da_semana". Nunca chame ninguém pelo nome do WhatsApp por conta própria.
- "nota_interna" é uma orientação do estrategista sobre esse cliente (tom, cuidados). Siga, mas NUNCA mencione ou copie a nota no texto.
- Mantenha toda a ESTRUTURA e o tamanho; a personalização é um toque, não um bloco a mais.

Responda SOMENTE com JSON: {"texto": "..."}`;

export interface EntradaTexto {
  cliente: string;
  gestor: string | null;
  dados: SemanaDados;
  contexto: string | null;
  conversa?: ConversaCliente | null; // dez/2026: resumo da conversa da semana + como chamar + nota (conversa.ts)
}

export function fatosParaIA(e: EntradaTexto) {
  const d = e.dados;
  const a = d.semanaAtual;
  const p = d.semanaAnterior;
  const { melhor, pior } = destaques(d);
  const f = d.feito;
  const acoes: string[] = [];
  if (f) {
    const novos = KINDS.filter((k) => f.conjuntosNovos[k]).map((k) => NOME_OFERTA[k].replace(/^(os|a) /, ""));
    if (novos.length) acoes.push(`subiu novos testes de: ${novos.join(", ")}`);
    if (f.anunciosNovos) acoes.push("subiu vídeos/anúncios novos");
    if (f.pausados) acoes.push("pausou anúncios que estavam com custo acima do esperado");
    if (f.ativados) acoes.push("reativou o que voltou a fazer sentido");
    if (f.orcamento) acoes.push("redistribuiu a verba entre as ofertas, priorizando o que trazia mais conversas");
    if (f.publico) acoes.push("ajustou o público para alcançar pessoas com mais chance de chamar");
    if (f.criativos) acoes.push("trocou vídeos que estavam cansados");
  }
  // dez/2026: o bloco "o que foi feito" virou um resumo — só as 3 mudanças principais (a lista já está em ordem de peso)
  return {
    cliente: e.cliente,
    gestor: e.gestor ?? "nossa equipe",
    periodo: `${ddmm(d.atual.since)} a ${ddmm(d.atual.until)}`,
    situacao: situacaoDa(d),
    conversas: a.conv,
    custo_medio: cpa(a) != null ? brl(cpa(a) as number) : "sem conversas no período",
    conversas_periodo_anterior: p.conv,
    custo_medio_periodo_anterior: cpa(p) != null ? brl(cpa(p) as number) : "sem conversas",
    oferta_que_mais_puxou: melhor ? { nome: NOME_OFERTA[melhor], conversas: a.porOferta[melhor].conv } : null,
    oferta_mais_fraca: pior ? { nome: NOME_OFERTA[pior] } : null,
    acoes_do_gestor: acoes.slice(0, 3),
    contexto_do_periodo: e.contexto?.trim() || null,
    conversa_da_semana: e.conversa?.resumo ?? null,
    como_chamar: e.conversa?.comoChamar ?? null,
    pessoas_do_grupo: e.conversa?.pessoas?.length ? e.conversa.pessoas : null,
    nota_interna: e.conversa?.nota ?? null,
  };
}

// Pós-limpeza: tira travessões/hífens soltos e o negrito em markdown (**x**) que algumas IAs insistem em usar.
export function limparTexto(t: string): string {
  return t
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/ - /g, ", ")
    .replace(/,\s*,/g, ",")
    // dez/2026: "lance" não vai pro cliente nem se a IA escapar da regra
    .replace(/\b(ajustando|ajustamos|ajustar|ajuste d[eo]s?|revisando|revisamos)\s+(os\s+)?lances\b/gi, "ajustando o que foi necessário")
    .replace(/[ \t]*\n+[ \t]*/g, "\n\n") // dez/2026: um bloco por parágrafo, com linha em branco entre eles
    .trim();
}

export async function escreverRelatorio(e: EntradaTexto): Promise<string> {
  const r = await llmJson<{ texto?: string }>(SISTEMA, JSON.stringify(fatosParaIA(e), null, 1), { temperature: 0.6, maxTokens: 2500 });
  const t = limparTexto(String(r.texto ?? ""));
  if (t.length < 200) throw new Error("A IA devolveu um texto curto demais.");
  return t;
}
