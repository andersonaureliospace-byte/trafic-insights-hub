// Etapa 257: Auditorias do Hub estratégico — parte sem servidor (usada pela tela e pelo hook). Aqui fica o que cada
// conferência faz, a agenda (horário de Brasília, em "batidas" de 15 min) e a configuração que a tela salva.
//
// Como cabe no limite da Meta com 50 contas: o n8n chama o hook estr-tick a cada 15 min e cada batida roda só um
// pedaço (lote) das contas. As conferências por conta (1+ pedido por conta) são divididas em lotes; as que dão pra
// fazer com 1 pedido pra todas as contas (saldo) ou só com o backup do banco (verba mensal) rodam inteiras.
// Pico estimado com 50 contas: ~104 pedidos/hora (12h, 14h–16h, 19h); 984 pedidos no dia.

export type CheckId =
  | "expansao"
  | "whatsapp"
  | "custo"
  | "cpa_dia"
  | "saldo"
  | "verba_mensal"
  | "verba_diaria"
  | "sem_entrega"
  | "erros"
  | "prioridade"
  | "plano"
  | "otimizacao"
  | "ofertas"
  | "limpeza"
  | "relatorio_semanal"
  | "demandas"
  | "boletim";

export interface CheckInfo {
  id: CheckId;
  name: string;
  what: string;
  when: string;
  calls: string; // pedidos à Meta por rodada
}

export const CHECKS: CheckInfo[] = [
  {
    id: "expansao",
    name: "Expansão de localização (conjuntos novos)",
    what: "Conjunto criado/alterado com a expansão de público ligada: desliga a caixa (o conjunto segue ativo). Brasil inteiro (falha de configuração): pausa o conjunto.",
    when: "06h, 08h30, 10h30, 13h, 15h e 20h — cada rodada olha o que mudou desde a anterior",
    calls: "1 por conta",
  },
  {
    id: "whatsapp",
    name: "WhatsApp dos conjuntos novos",
    what: "O número de WhatsApp do conjunto é diferente do WhatsApp da ficha do cliente. Só avisa. Campanhas de VAGA ficam de fora.",
    when: "Junto da expansão (mesmo pedido, sem custo extra)",
    calls: "0 (vem junto)",
  },
  {
    id: "custo",
    name: "Custo alto — pausa criativos (2 dias + hoje)",
    what:
      "Acima de 2x o CPA ideal: avisa (1x por dia). PAUSA só CRIATIVO ATIVO — conjunto NUNCA é pausado, só avisado. O criativo é pausado se estiver acima de 3x (ou gastou 3x sem conversa) nos 2 dias + hoje E também nos dias fechados (anteontem + ontem), e se já rodava desde anteontem — criativo novo só recebe aviso.",
    when: "07h, 12h e 19h",
    calls: "1 a 2 por conta",
  },
  {
    id: "cpa_dia",
    name: "CPA alto no dia",
    what: "CPA de hoje mais de R$ 5 acima do ideal (meio-dia e tarde). Gastou ideal + R$ 5 sem conversa também entra.",
    when: "11h30 e 15h30",
    calls: "1 por conta",
  },
  {
    id: "saldo",
    name: "Saldo e pagamento",
    what: "Contas Pix/Híbrida com saldo abaixo do limite e contas com erro de pagamento. URGENTE: de hora em hora (07h15–21h15) avisa na hora, sem esperar o resumo (1x por dia por conta).",
    when: "04h30 (vai no resumo das 08h) e 15h45 (vai no das 17h)",
    calls: "1–2 pra todas",
  },
  {
    id: "verba_mensal",
    name: "Investimento mensal (ritmo)",
    what: "Do dia 01 até ontem: quanto devia ter gastado (meta do mês ÷ dias do mês × dias que passaram) contra o que gastou. Diferença de R$ 10 ou mais, pra baixo ou pra cima, avisa.",
    when: "04h (com o backup da madrugada) — vai no resumo da manhã",
    calls: "0 (só o backup)",
  },
  {
    id: "verba_diaria",
    name: "Investimento diário baixo",
    what: "Orçamento diário ligado abaixo de 90% do Ritmo.",
    when: "Seg a qui · 16h–16h30 (sexta a domingo não roda)",
    calls: "2 por conta",
  },
  {
    id: "sem_entrega",
    name: "Conta sem entrega",
    what: "Conta sem nenhum anúncio ativo, ou com anúncio ativo e sem gasto hoje.",
    when: "09h30 e 14h",
    calls: "2 por conta",
  },
  {
    id: "erros",
    name: "Erros de veiculação",
    what: "Anúncio reprovado, com problema ou pendência de cobrança (cada erro 1x por dia).",
    when: "12h e 19h (junto do custo alto)",
    calls: "1 por conta",
  },
  {
    id: "prioridade",
    name: "Prioridade no Asana",
    what: "Reclassifica a prioridade de cada cliente pelo CPA dos últimos 3 dias (sem hoje), reordena o quadro e atualiza o campo Prioridade no Asana. No resumo vão só as que mudaram e o que não achou no Asana.",
    when: "Segunda e quinta, 04h15 (depois do backup da madrugada)",
    calls: "0 (só o backup)",
  },
  {
    id: "plano",
    name: "Plano de ação da manhã",
    what: "\"Suas contas para olhar\": CPA alto de ontem (mostra o valor e a meta) e investimento abaixo da meta (R$ 100 ou mais de diferença até ontem), no WhatsApp pessoal do gestor. Sem número cadastrado, vai para o grupo desta linha. (Investimento acima da meta saiu em dez/2026.)",
    when: "08h (com o retrato das ofertas das 05h20, o backup da madrugada e as pausas das 07h)",
    calls: "0 (só o que já está guardado)",
  },
  {
    id: "otimizacao",
    name: "Prazo de otimização",
    what: "Conta que não teve nenhuma otimização do gestor hoje até o prazo (orçamento, liga/desliga, criativo, público, lance — o que as automações do Hub fizeram não conta). Vai pro grupo escolhido aqui (ou o padrão), separado por gestor.",
    when: "Seg a sex · Inauguração e sensíveis 09h · Críticas 10h · Altas 12h · Médias 15h · Baixas 16h",
    calls: "1 por conta da faixa",
  },
];

CHECKS.push({
  id: "ofertas",
  name: "Oferta faltando",
  what:
    "Conta sem criativo ativo de uma oferta que deveria ter (GERAL e PROMO sempre; EXAME salvo as contas marcadas como \"não cobrar\"; conta em Inauguração cobra só a INAUGURACAO). Vai só pro SEU WhatsApp (o número desta tela); pro gestor é o botão \"avisar gestor\" da aba Ofertas.",
  when: "13h (com o retrato das ofertas das 12h) — o das 08h saiu em dez/2026",
  calls: "0 (só o retrato guardado)",
});

CHECKS.push({
  id: "demandas",
  name: "Demandas dos gestores",
  what:
    "Confere pela API da Meta as demandas abertas (Relacionamento → Demandas): orçamento diário no valor pedido, oferta com criativo ativo e, no CPA alto, se o gestor mexeu na conta depois do aviso. O que bateu vira Concluída. O resumo vai só pro SEU WhatsApp.",
  when: "Todo dia às 16h (e 16h15 pro que não coube)",
  calls: "1 a 3 por conta com demanda aberta",
});

CHECKS.push({
  id: "boletim",
  name: "Boletim diário (grupo do cliente)",
  what:
    "Conversas iniciadas e custo por conversa do dia anterior, no grupo do cliente. Só clientes com a chave \"Boletim diário\" ligada na ficha. Na segunda soma sábado e domingo. Cliente com WhatsApp 2 sai separado (campanha com EXAME/EXAMES/CLINICA = Clínica) e com o total. VAGA fica de fora.",
  when: "Segunda a sábado, 08h (e 08h15 pro que não coube)",
  calls: "1 por cliente ligado",
});

CHECKS.push({
  id: "limpeza",
  name: "Limpeza da madrugada",
  what:
    "Busca só o que está ativo. Pausa o CONJUNTO ligado sem nenhum criativo ativo (todos pausados ou com erro; em análise conta como ativo) ou cuja campanha está pausada, e a CAMPANHA ligada sem nenhum conjunto ativo. Se fosse desligar a conta inteira, não mexe. Não manda aviso.",
  when: "01h às 03h30 (6 lotes, de 30 em 30 min)",
  calls: "3 por conta + 1 por pausa",
});

CHECKS.push({
  id: "relatorio_semanal",
  name: "Relatório semanal (feedback de segunda)",
  what:
    "Gera o feedback da semana fechada de cada cliente (conversas, custo por conversa × período anterior, oferta que mais puxou, o que o gestor fez, contexto da semana) e deixa em Feedback → Programados pra revisão. Nada sai sozinho: o envio é manual.",
  when: "Segunda, de 01h às 06h45 (cada batida de 15 min gera o que couber; a IA grátis tem limite por minuto)",
  calls: "2 a 4 por conta + 1 texto da IA por conta",
});

export const CHECK_BY_ID: Record<CheckId, CheckInfo> = Object.fromEntries(CHECKS.map((c) => [c.id, c])) as Record<CheckId, CheckInfo>;

// ---------- Agenda (minutos desde 00h00 de Brasília, sempre múltiplo de 15) ----------

export type OtimFaixa = "sensivel" | "critica" | "alta" | "media" | "baixa" | "mediabaixa"; // mediabaixa: antigo, não agenda mais
export const OTIM_PRAZO: Record<OtimFaixa, { label: string; hora: string }> = {
  sensivel: { label: "Inauguração e sensíveis", hora: "09h" },
  critica: { label: "Críticas", hora: "10h" },
  alta: { label: "Altas", hora: "12h" },
  media: { label: "Médias", hora: "15h" }, // Etapa 328
  baixa: { label: "Baixas", hora: "16h" },
  mediabaixa: { label: "Médias e baixas", hora: "17h" },
};

export interface Job {
  check: CheckId;
  lot: number; // 0-based
  lots: number; // em quantos lotes as contas daquela rodada foram divididas (1 = todas de uma vez)
  variant?: "midday" | "evening" | "urgente" | OtimFaixa; // CPA do dia / faixa do prazo de otimização / saldo urgente
  days?: number[]; // dias da semana (0 = domingo); sem = todo dia
}

const hm = (h: number, m = 0) => h * 60 + m;

// Uma rodada = N batidas seguidas de 15 min, cada uma com um lote.
function round(check: CheckId, startH: number, startM: number, lots: number, variant?: Job["variant"]): Array<[number, Job]> {
  return Array.from({ length: lots }, (_, i) => [hm(startH, startM) + i * 15, { check, lot: i, lots, variant }] as [number, Job]);
}

// Etapa 258: agenda montada pelo usuário no Planejador de Auditorias (05/11/2026). Resumos às 08h, 13h e 17h.
const AGENDA: Array<[number, Job]> = [
  [hm(4), { check: "verba_mensal", lot: 0, lots: 1 }],
  // Dez/2026: limpeza da madrugada (campanha/conjunto sem nada ligado). 18/12: 6 lotes (~7 contas cada), 30 min entre
  // eles, de 01h a 03h30 — antes eram 3 lotes de 15 em 15 min: o lote seguinte batia no limite de requisições da Meta e o
  // último estourava o tempo da Vercel (504). Termina antes das 04h (verba mensal, prioridade e saldo).
  ...[0, 1, 2, 3, 4, 5].map((i) => [hm(1) + i * 30, { check: "limpeza", lot: i, lots: 6 }] as [number, Job]),
  [hm(4, 30), { check: "saldo", lot: 0, lots: 1 }],
  ...round("expansao", 6, 0, 4),
  ...round("custo", 7, 0, 4),
  ...round("expansao", 8, 30, 4),
  ...round("sem_entrega", 9, 30, 4),
  ...round("expansao", 10, 30, 4),
  ...round("cpa_dia", 11, 30, 1, "midday"), // Etapa 329: todas as contas de uma vez (1 pedido por conta)
  ...round("custo", 12, 0, 4),
  ...round("erros", 12, 0, 4),
  ...round("expansao", 13, 0, 4),
  ...round("sem_entrega", 14, 0, 4),
  ...round("expansao", 15, 0, 4),
  ...round("cpa_dia", 15, 30, 1, "evening"),
  [hm(15, 45), { check: "saldo", lot: 0, lots: 1 }],
  // Dez/2026 (19/12): de sexta a domingo não roda (pedido do Anderson) — só de segunda a quinta.
  ...round("verba_diaria", 16, 0, 2).map(([t, j]) => [t, { ...j, days: [1, 2, 3, 4] }] as [number, Job]),
  ...round("custo", 19, 0, 4),
  ...round("erros", 19, 0, 4),
  ...round("expansao", 20, 0, 4),
  [hm(4, 15), { check: "prioridade", lot: 0, lots: 1, days: [1, 4] }], // segunda e quinta
  [hm(8), { check: "plano", lot: 0, lots: 1 }],
  [hm(13), { check: "ofertas", lot: 0, lots: 1 }], // e de novo com o retrato das 12h (só avisa o que for novo no dia) // Etapa 263 (nov/2026: 07h45 → 08h, aviso só em horário comercial)
  // Etapa 261: prazo de otimização (seg a sex), conferido na hora do prazo.
  [hm(9), { check: "otimizacao", lot: 0, lots: 1, variant: "sensivel", days: [1, 2, 3, 4, 5] }],
  [hm(10), { check: "otimizacao", lot: 0, lots: 1, variant: "critica", days: [1, 2, 3, 4, 5] }],
  [hm(12), { check: "otimizacao", lot: 0, lots: 1, variant: "alta", days: [1, 2, 3, 4, 5] }],
  // Etapa 328: médias até 15h e baixas até 16h (antes as duas juntas às 17h)
  [hm(15), { check: "otimizacao", lot: 0, lots: 1, variant: "media", days: [1, 2, 3, 4, 5] }],
  [hm(16), { check: "otimizacao", lot: 0, lots: 1, variant: "baixa", days: [1, 2, 3, 4, 5] }],
  // Etapa 284: erro de pagamento / falta de saldo é URGENTE — confere de hora em hora (07h15 às 21h15) e avisa NA HORA
  // (não espera o resumo), 1x por dia por conta. São só 2 pedidos pra carteira toda.
  ...Array.from({ length: 15 }, (_, i) => [hm(7 + i, 15), { check: "saldo", lot: 0, lots: 1, variant: "urgente" }] as [number, Job]),
  // Dez/2026: relatório semanal — segunda, batidas de 15 min de 01h a 06h45; cada uma gera o que der (sem duplicar).
  // Fica POR ÚLTIMO na agenda: em cada batida roda depois das outras conferências e só usa o tempo que sobrar.
  ...Array.from({ length: 24 }, (_, i) => [hm(1) + i * 15, { check: "relatorio_semanal", lot: 0, lots: 1, days: [1] }] as [number, Job]),
  // Dez/2026: demandas dos gestores — confere às 16h; às 16h15 só o que sobrou (lot 1)
  [hm(16), { check: "demandas", lot: 0, lots: 1 }],
  [hm(16, 15), { check: "demandas", lot: 1, lots: 2 }],
  // 18/12/2026: Boletim diário no grupo do cliente — 08h de segunda a sábado; 08h15 manda o que não coube.
  [hm(8), { check: "boletim", lot: 0, lots: 2, days: [1, 2, 3, 4, 5, 6] }],
  [hm(8, 15), { check: "boletim", lot: 1, lots: 2, days: [1, 2, 3, 4, 5, 6] }],
];

export function jobsAt(minuteOfDay: number, weekday?: number): Job[] {
  return AGENDA.filter(([t, j]) => t === minuteOfDay && (weekday == null || !j.days || j.days.includes(weekday))).map(([, j]) => j);
}

// Rodada manual de UMA conferência fora do horário (ex.: refazer a prioridade depois de um backup incompleto):
// todos os lotes dela, sem olhar hora nem dia da semana.
export function jobsOfCheck(check: string): Job[] {
  return AGENDA.filter(([, j]) => j.check === check).map(([, j]) => j);
}

// O que a conferência de WhatsApp precisa é a mesma busca da expansão.
export function minuteToHHMM(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function hhmmToMinute(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 1440 && v % 15 === 0 ? v : null;
}

// Pedidos à Meta estimados por hora com N contas (pra mostrar na tela).
const CALLS_PER_ACCOUNT: Record<CheckId, number> = {
  expansao: 1,
  whatsapp: 0,
  custo: 1,
  cpa_dia: 1,
  saldo: 0,
  verba_mensal: 0,
  verba_diaria: 2,
  sem_entrega: 2,
  erros: 1,
  prioridade: 0,
  plano: 0,
  otimizacao: 1,
  ofertas: 0,
  limpeza: 3,
  relatorio_semanal: 0, // conta à parte (2 a 4 por conta, só na segunda de madrugada)
  demandas: 0, // conta à parte (só contas com demanda aberta)
  boletim: 0, // conta à parte (só clientes com o boletim ligado)
};
export function estimatedCallsByHour(accounts: number, enabled: (c: CheckId) => boolean): number[] {
  const out = Array.from({ length: 24 }, () => 0);
  for (const [t, j] of AGENDA) {
    if (!enabled(j.check)) continue;
    const h = Math.floor(t / 60);
    const share = j.check === "otimizacao" ? 0.25 : 1;
    out[h] += j.check === "saldo" ? 2 : Math.ceil((accounts * share) / j.lots) * CALLS_PER_ACCOUNT[j.check];
  }
  return out;
}

// ---------- Configuração (user_ui_prefs, chave "estr_auditorias") ----------

export const AUDIT_PREF_KEY = "estr_auditorias";

export interface GroupRef {
  id: string;
  name: string;
}

export interface AuditConfig {
  // Etapa 301: direto = manda no WhatsApp pessoal do gestor da conta (Gestores); gestor sem número cai no grupo.
  checks: Partial<Record<CheckId, { on?: boolean; group?: GroupRef | null; direto?: boolean }>>;
  defaultGroup: GroupRef | null; // grupo padrão de quem não tem grupo próprio
  digestTimes: string[]; // "HH:MM" (múltiplos de 15 min)
  myWhatsapp?: string | null; // Etapa 261: seu WhatsApp (só números com DDD) — o Prazo de otimização vai direto pra cá
}

export const DEFAULT_DIGEST_TIMES = ["08:00", "13:00", "17:00"];

export function normalizeConfig(raw: unknown): AuditConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<AuditConfig>;
  const times = Array.isArray(r.digestTimes) ? r.digestTimes.filter((t) => typeof t === "string" && hhmmToMinute(t) != null) : DEFAULT_DIGEST_TIMES;
  return {
    checks: r.checks && typeof r.checks === "object" ? r.checks : {},
    defaultGroup: r.defaultGroup && typeof r.defaultGroup === "object" && r.defaultGroup.id ? r.defaultGroup : null,
    digestTimes: [...new Set(times)].sort(),
    myWhatsapp: typeof r.myWhatsapp === "string" ? r.myWhatsapp.replace(/\D/g, "") || null : null,
  };
}

export const isCheckOn = (cfg: AuditConfig, id: CheckId) => cfg.checks[id]?.on !== false; // ligada por padrão
export const groupFor = (cfg: AuditConfig, id: CheckId): GroupRef | null => cfg.checks[id]?.group ?? cfg.defaultGroup;
// O plano de ação já nasceu indo pro privado; as demais vão pro grupo até você trocar.
// Etapa 355: o CPA do dia também nasce indo pro privado do gestor (não pro grupo interno).
export const isDireto = (cfg: AuditConfig, id: CheckId): boolean => cfg.checks[id]?.direto ?? (id === "plano" || id === "cpa_dia");

// Hub operacional em standby (Etapa 257): telas antigas redirecionam pro estratégico e as automações antigas ficam
// pausadas (menos as que alimentam o Hub). Pra reativar, troque pra false.
export const OPERATIONAL_STANDBY = true;
