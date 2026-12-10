// Sugestão de feedback sob demanda. Junta o que o Hub sabe da conta — volume do período
// × o período anterior, hoje até agora, se já foi otimizada hoje, temperatura do cliente, conta sensível, prioridade (e
// se ela subiu ou desceu), últimos feedbacks, plano de ação, dia da semana / feriado — e a IA escreve DUAS coisas:
//   1. o feedback pro cliente: nada técnico, foco em volume (custo só como retorno nas contas boas), ~60 s;
//   2. o plano de ação objetivo ("fazer isso, isso e isso") pra anotar e, se precisar, mandar pro cliente.
import type { SupabaseClient } from "@supabase/supabase-js";
import { llmJson } from "@/lib/ai/llm";
import { calendarSP } from "@/lib/estrategia/calc";
import { proximoFeriado, feriadoEm } from "@/lib/estrategia/feriados";
import { direcao, PRIORIDADE_HIST_KEY, type HistPrioridade } from "@/lib/estrategia/prioridade-hist";
import { readStoredDaysMany } from "@/lib/meta/daily-store";
import { activitiesForAccounts } from "@/lib/estrategia/activities";

export type Temperatura = "tranquilo" | "atento" | "reclamando";
export interface ContextoCliente {
  temperatura?: Temperatura;
  retorno?: string; // ROAS / vendas que o cliente informou (texto livre)
  obs?: string;
  at?: string;
}
export const FEEDBACK_CONTEXTO_KEY = "feedback_contexto";

export interface GerarInput {
  adAccountId: string;
  dias: 2 | 3 | 7;
  pontos?: string;
  personalizacao?: string; // Etapa 334: instrução livre só desta vez (ex.: "última semana do mês")
  prints?: string[]; // Etapa 334: prints do resultado (data/public URLs) — a IA lê os números deles
  hoje?: { spend: number; results: number } | null; // vem do Acompanhamento (última atualização)
  token?: string | null; // Meta, pra ver se já otimizou hoje
}
export interface GerarResult {
  feedback: string;
  plano: string;
  resumoDados: string; // o que foi passado pra IA (aparece pequeno na tela, pra conferir)
}

const norm = (id: string) => String(id).replace(/^act_/, "");
const addDias = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const DIA_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const brl = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;
const ddmm = (ymd: string) => ymd.slice(8, 10) + "/" + ymd.slice(5, 7);
const PRIO_LABEL: Record<string, string> = { inauguracao: "Inauguração", critica: "Crítica", alta: "Alta", media: "Média", baixa: "Baixa" };

function momento(hoje: string, daysInMonth: number): string {
  const dow = new Date(`${hoje}T12:00:00Z`).getUTCDay();
  const dia = Number(hoje.slice(8, 10));
  const linhas: string[] = [`Hoje é ${DIA_SEMANA[dow]}, ${ddmm(hoje)}.`];
  const fer = feriadoEm(hoje);
  const prox = proximoFeriado(hoje, 2);
  if (fer) linhas.push(`Hoje é feriado (${fer}).`);
  if (prox) linhas.push(`Véspera de feriado (${prox.nome}, ${prox.emDias === 1 ? "amanhã" : "depois de amanhã"}).`);
  if (dia <= 5) linhas.push("Começo de mês: mês novo, verba renovada e espaço pra testar as promoções do mês.");
  else if (dia >= daysInMonth - 4) linhas.push("Reta final do mês: aproveitar bem os últimos dias.");
  return linhas.join("\n");
}

const SYSTEM = `Você é o estrategista de tráfego pago de uma agência e escreve para o grupo de WhatsApp do cliente (dono de loja).
Responda SOMENTE em JSON: {"feedback": "...", "plano": "..."}.

FEEDBACK — o texto que vai pro grupo do cliente
Objetivo: explicar com clareza o que os dados mostram, com cuidado e proximidade. Tem que soar humano, como um parceiro conversando,
nunca como relatório. Quando a conta está mal: empatia e clareza sobre o próximo passo. Quando está bem: confiança baseada em algo concreto.

Como escrever (siga à risca):
- Seja específico, sincero e focado no impacto. Use somente fatos presentes nos dados, nos prints ou nos pontos informados. Evite elogios genéricos como "excelente semana" se os dados não sustentarem isso.
- PADRÃO OBRIGATÓRIO: escreva em exatamente quatro blocos, com uma linha em branco entre eles (use "\\n\\n" no JSON), nesta ordem:
  1) SAUDAÇÃO: cumprimento próximo e natural, de acordo com o horário; pode perguntar se está tudo bem.
  2) RESULTADO: situe o período e informe a quantidade atual de conversas. Quando os dados estiverem disponíveis, inclua o custo atual por conversa e somente o percentual de variação em relação ao período anterior. Não repita o valor absoluto do custo anterior. Use os números exatamente como recebidos, sem inventar ou recalcular.
  3) DESTAQUE: cite um ponto concreto que se destacou nos resultados, anúncios ou produtos, somente se estiver confirmado nos dados, prints ou pontos do estrategista. Se não houver item específico nem tendência clara, diga que não houve um destaque isolado. Não invente para preencher o bloco.
  4) PRÓXIMO PASSO: diga uma ação confirmada ou uma proposta simples, sem afirmar que já foi combinada quando não foi. Não acrescente um bloco de encerramento separado.
- O bloco de resultado pode ter mais de um número quando isso ajudar: volume atual, custo atual por conversa e percentual de variação. Se a variação recebida for apenas um percentual (por exemplo, -7,2%), cite somente esse percentual; nunca deduza ou inclua o valor anterior.
- Só diga o que já fizemos se estiver confirmado nos dados, prints ou pontos informados. Não invente ações nem prometa resultado.
- Português do Brasil, frases curtas e naturais. No máximo 110 palavras. Cada bloco deve ter uma ou duas frases; não envie tudo num parágrafo só.
- NADA técnico nem de marketing: proibido CPL, CPA, CPM, CTR, ROAS, "lead", "criativo", "conjunto", "campanha", "público",
  "segmentação", "algoritmo", "métricas", "otimização de lance". Use "pessoas chamando no WhatsApp", "conversas", "mensagens",
  "anúncios", "vídeos", "região", "investimento".
- Fale de custo apenas como "custo por conversa", em linguagem simples, sem usar siglas ou termos técnicos. Não fale de retorno financeiro da loja, a menos que o cliente tenha informado esse dado.
- Siga o MOMENTO (dia da semana, feriado, mês), o TOM e, acima de tudo, a PERSONALIZAÇÃO e os PONTOS DE ATENÇÃO do estrategista.
- Não repita frases dos últimos feedbacks. Não invente fatos: só o que está nos dados, nos prints ou no que o estrategista disse.
- Sem títulos, sem listas, sem negrito; no máximo 1 emoji (ou nenhum).

Exemplo de estrutura (use os números disponíveis, sem copiar os fatos deste exemplo):
"""
Boa tarde, turma. Tudo bem com vocês?

Nos últimos sete dias, tivemos 115 conversas, com custo médio de R$ 4,97 por conversa. A variação do custo por conversa foi de -7,2% em relação ao período anterior.

O destaque foi o maior volume de conversas sobre exames.

Como próximo passo, podemos subir novos vídeos e acompanhar o resultado.
"""

PLANO — plano de ação objetivo (pra anotar e, se precisar, mandar pro cliente)
- Primeira linha exatamente: "*Plano de ação* 📋"
- Depois 3 a 5 itens numerados ("1. ", "2. "…), um por linha, começando com verbo no infinitivo, curtos e concretos
  ("Pausar os anúncios que estão trazendo poucas conversas", "Subir 2 vídeos novos da promoção até terça").
- Pode indicar quem faz ("Cliente: enviar fotos novas da loja"). Linguagem simples, sem jargão. Nunca prometa resultado nem número.
- Priorize os pontos de atenção do estrategista e o plano já anotado; complete com ações que fazem sentido pros números.`;

export async function gerarFeedbackIA(db: SupabaseClient, userId: string, input: GerarInput): Promise<GerarResult> {
  const acc = norm(input.adAccountId);
  const cal = calendarSP();
  const hoje = cal.today;
  const ontem = addDias(hoje, -1);
  const n = input.dias;
  const iniAtual = addDias(hoje, -n);
  const iniAnt = addDias(hoje, -2 * n);
  const fimAnt = addDias(hoje, -n - 1);

  const [{ data: bind }, { data: prefRows }, { data: fbs }, stored] = await Promise.all([
    db.from("account_bindings").select("client_name, cpa_target, monthly_investment, priority").eq("user_id", userId).in("ad_account_id", [acc, `act_${acc}`]).limit(1).maybeSingle(),
    db
      .from("user_ui_prefs")
      .select("pref_key, pref_value")
      .eq("user_id", userId)
      .in("pref_key", ["contas_sensiveis", FEEDBACK_CONTEXTO_KEY, "notas_clientes", PRIORIDADE_HIST_KEY, "feedback_modelos"]),
    db
      .from("client_feedbacks")
      .select("resumo, sent_at, created_at, status")
      .eq("user_id", userId)
      .in("ad_account_id", [acc, `act_${acc}`])
      .not("resumo", "is", null)
      .order("created_at", { ascending: false })
      .limit(3),
    readStoredDaysMany([acc], iniAnt, ontem),
  ]);
  const pref = (k: string) => prefRows?.find((r) => r.pref_key === k)?.pref_value as unknown;
  const sensivel = !!((pref("contas_sensiveis") ?? {}) as Record<string, boolean>)[acc];
  const ctx = (((pref(FEEDBACK_CONTEXTO_KEY) ?? {}) as Record<string, ContextoCliente>)[acc] ?? {}) as ContextoCliente;
  const notas = ((((pref("notas_clientes") ?? {}) as Record<string, Array<{ texto: string; at: string }>>)[acc]) ?? []).slice(0, 2);
  const hist = (((pref(PRIORIDADE_HIST_KEY) ?? {}) as HistPrioridade)[acc] ?? []).filter((m) => Date.now() - Date.parse(m.em) < 10 * 86400_000);
  const modelos = typeof pref("feedback_modelos") === "string" ? (pref("feedback_modelos") as string) : "";

  const cliente = ((bind?.client_name as string | undefined) ?? "").trim() || acc;
  const ideal = bind?.cpa_target != null ? Number(bind.cpa_target) : null;
  const prio = (bind?.priority as string | null) ?? null;

  // números: dias fechados do backup
  const dias = stored.get(acc) ?? new Map();
  const soma = (de: string, ate: string) => {
    let spend = 0;
    let results = 0;
    let got = 0;
    for (let d = de; d <= ate; d = addDias(d, 1)) {
      const r = dias.get(d);
      if (r) {
        spend += r.spend;
        results += r.results;
        got++;
      }
    }
    return { spend, results, got };
  };
  const atual = soma(iniAtual, ontem);
  const ant = soma(iniAnt, fimAnt);
  const porDia: string[] = [];
  for (let d = iniAtual; d <= ontem; d = addDias(d, 1)) {
    const r = dias.get(d);
    const dow = DIA_SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()];
    porDia.push(`${dow} ${ddmm(d)}: ${r ? `${Math.round(r.results)} contatos` : "sem dado"}`);
  }
  const varVol = ant.results > 0 ? ((atual.results - ant.results) / ant.results) * 100 : null;
  const cpaAtual = atual.results > 0 ? atual.spend / atual.results : null;
  const cpaAnterior = ant.results > 0 ? ant.spend / ant.results : null;
  const varCpa = cpaAtual != null && cpaAnterior != null && cpaAnterior > 0
    ? ((cpaAtual - cpaAnterior) / cpaAnterior) * 100
    : null;
  const percentual = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")}%`;
  let situacao = "sem meta de custo cadastrada (avalie só pelo volume)";
  let boa = false;
  if (ideal != null && cpaAtual != null) {
    if (cpaAtual <= ideal) {
      situacao = "BOA (dentro da meta)";
      boa = true;
    } else if (cpaAtual <= ideal + 4) situacao = "ATENÇÃO (um pouco acima da meta)";
    else situacao = "RUIM (bem acima da meta)";
  } else if (ideal != null && atual.spend > 0 && atual.results === 0) situacao = "RUIM (investiu e ninguém chamou)";

  // já otimizou hoje? (alterações feitas por pessoas hoje, fora o Hub e a própria Meta)
  let otimHoje = "não deu pra verificar";
  if (input.token) {
    try {
      const { byAccount } = await activitiesForAccounts(input.token, [acc]);
      const hojeAt = (byAccount[acc] ?? []).filter((a) => a.relevant && calendarSP(new Date(a.time)).today === hoje);
      otimHoje = hojeAt.length
        ? `SIM, o gestor de conta já mexeu na conta hoje (não diga quantos ajustes): ${[...new Set(hojeAt.map((a) => a.what))].slice(0, 4).join("; ")}`
        : "ainda não teve ajuste hoje";
    } catch {
      /* segue sem */
    }
  }

  // tom
  const tom: string[] = [];
  if (sensivel) tom.push("Conta SENSÍVEL: aumente o tom de preocupação e urgência, mostre que é prioridade nossa.");
  if (ctx.temperatura === "reclamando") tom.push("Cliente RECLAMANDO: mais empatia (reconheça a frustração), mais concreto no que estamos fazendo e no próximo passo.");
  else if (ctx.temperatura === "atento") tom.push("Cliente ATENTO/cobrando: mostre acompanhamento próximo e ações claras.");
  else if (ctx.temperatura === "tranquilo") tom.push("Cliente tranquilo: tom leve, próximo e confiante.");
  if (prio === "critica") tom.push("Prioridade CRÍTICA: urgência alta.");
  else if (prio === "alta") tom.push("Prioridade ALTA: urgência moderada.");
  else if (prio === "inauguracao") tom.push("Loja em INAUGURAÇÃO: entusiasmo e cuidado redobrado.");
  const mud = hist[0];
  if (mud) {
    const dir = direcao(mud);
    const quando = ddmm(calendarSP(new Date(mud.em)).today);
    if (dir === "subiu") tom.push(`A prioridade SUBIU em ${quando} (${PRIO_LABEL[mud.de ?? ""] ?? "—"} → ${PRIO_LABEL[mud.para ?? ""] ?? "—"}): a conta piorou — mais urgência e ação.`);
    else if (dir === "desceu") tom.push(`A prioridade DESCEU em ${quando} (${PRIO_LABEL[mud.de ?? ""] ?? "—"} → ${PRIO_LABEL[mud.para ?? ""] ?? "—"}): a conta melhorou — tom mais calmo e animador, celebrando a melhora sem baixar a guarda.`);
  }
  if (!tom.length) tom.push("Tom padrão: próximo, atento e confiante.");

  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(new Date()));
  const dados = [
    `Cliente: ${cliente}`,
    `Período analisado: últimos ${n} dias fechados (${ddmm(iniAtual)} a ${ddmm(ontem)})${atual.got < n ? ` — só ${atual.got} dia(s) com dado` : ""}.`,
    `NÚMEROS PARA O RESULTADO: ${Math.round(atual.results)} conversas nos últimos ${n} dias${varVol != null ? ` (${percentual(varVol)} em relação ao período anterior)` : ""}.`,
    cpaAtual != null ? `CUSTO POR CONVERSA: ${brl(cpaAtual)}${varCpa != null ? ` (${percentual(varCpa)} em relação ao período anterior; cite apenas esse percentual, não o valor anterior)` : ""}.` : "",
    `Dia a dia: ${porDia.join(" · ")}.`,
    input.hoje ? `(USO INTERNO; não cite este número no feedback) Hoje até agora: ${Math.round(input.hoje.results)} contatos.` : "",
    `Situação da conta (USO INTERNO; não cite a meta nem esta classificação): ${situacao}.`,
    `Prioridade atual: ${prio ? (PRIO_LABEL[prio] ?? prio) : "sem prioridade"}${sensivel ? " · conta sensível" : ""}.`,
    `Já otimizamos hoje? ${otimHoje}.`,
    boa && ctx.retorno ? `Retorno informado pelo cliente: ${ctx.retorno}` : "",
    ctx.obs ? `Observações sobre o cliente: ${ctx.obs}` : "",
  ].filter(Boolean);

  const userMsg = [
    `Agora são ${hora}h.`,
    "",
    "MOMENTO:",
    momento(hoje, cal.daysInMonth),
    "",
    "TOM:",
    tom.join("\n"),
    "",
    "DADOS:",
    dados.join("\n"),
    "",
    input.personalizacao?.trim() ? `PERSONALIZAÇÃO DESTE FEEDBACK (siga com prioridade máxima):\n"""${input.personalizacao.trim().slice(0, 800)}"""\n` : "",
    input.pontos?.trim() ? `PONTOS DE ATENÇÃO DO ESTRATEGISTA (prioridade máxima):\n"""${input.pontos.trim().slice(0, 1500)}"""\n` : "",
    input.prints?.length
      ? "PRINTS ANEXOS: são do Gerenciador de Anúncios. Use-os para entender o movimento e encontrar um destaque concreto. Se houver diferença, os prints valem mais que os DADOS acima. Não cite termos técnicos nem invente números.\n"
      : "",
    notas.length ? `PLANO DE AÇÃO JÁ ANOTADO (mais recente primeiro):\n${notas.map((x) => `- ${ddmm(calendarSP(new Date(x.at)).today)}: ${x.texto.slice(0, 500)}`).join("\n")}\n` : "",
    (fbs ?? []).length
      ? `ÚLTIMOS FEEDBACKS JÁ MANDADOS (não repita):\n${(fbs ?? []).map((f) => `- ${ddmm(String(f.sent_at ?? f.created_at).slice(0, 10))}: ${String(f.resumo).slice(0, 400)}`).join("\n")}\n`
      : "",
    modelos.trim() ? `JEITO DE ESCREVER DO ESTRATEGISTA (copie só o estilo; ignore qualquer menção a custo por lead):\n"""${modelos.trim().slice(0, 1500)}"""` : "",
  ]
    .filter((x) => x !== "")
    .join("\n");

  const r = await llmJson<{ feedback?: string; plano?: string }>(SYSTEM, userMsg, { temperature: 0.8, images: input.prints });
  const feedback = espacar(String(r.feedback ?? ""));
  if (!feedback) throw new Error("A IA não escreveu o feedback. Tente de novo.");
  return { feedback, plano: String(r.plano ?? "").trim(), resumoDados: [...dados, ...tom, input.personalizacao?.trim() ? `Personalização: ${input.personalizacao.trim()}` : "", input.prints?.length ? `${input.prints.length} print(s) lido(s) pela IA` : ""].filter(Boolean).join("\n") };
}

// Etapa 349: garante o texto organizado em blocos com uma linha em branco entre eles (mesmo se a IA mandar tudo junto).
export function espacar(texto: string): string {
  const t = texto.replace(/\r/g, "").trim();
  if (!t) return "";
  let blocos = t
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (blocos.length === 1) {
    // veio num parágrafo só: a saudação sozinha e o resto de 2 em 2 frases
    const frases = blocos[0].match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [blocos[0]];
    if (frases.length > 2) {
      blocos = [frases[0]];
      for (let i = 1; i < frases.length; i += 2) blocos.push(frases.slice(i, i + 2).join(" "));
    }
  }
  return blocos.join("\n\n");
}
