"use client";

import { useEffect, useMemo, useState } from "react";
import { calendarSP } from "@/lib/estrategia/calc";
import type { NovaDemanda, OfertaKind } from "@/lib/estrategia/demandas-gestor";
import { Btn } from "./ui";
import type { Linha } from "./use-carteira";

// Etapa 272: Tráfego → Acompanhamento → "Avisar gestores". Você marca as contas, escolhe as métricas e o Hub monta o
// relatório — cada métrica numa parte separada, com a conta e o responsável. Investimento é sempre do mês; CPA segue o
// período escolhido no quadro. Cada gestor recebe a SUA mensagem (só as contas dele); no grupo vai uma mensagem só,
// separada por gestor.

export interface LinhaAviso {
  l: Linha;
  cpa: number | null; // CPA no período do quadro (Infinity = gastou sem resultado)
  spend: number | null; // gasto no período do quadro
  leads?: number | null; // Etapa 292: leads no período do quadro
  quando?: string; // Dez/2026 (Início): o CPA desta conta é de outro período (ex.: "no mês")
}

// Etapa 308: só avisa investimento atrasado a partir de R$ 100 abaixo do ideal até ontem.
const AVISO_INVEST_MIN = 100;
// Dez/2026: orçamento de hoje abaixo de 90% do ritmo médio entra no aviso (mesmo corte da Auditoria, lib/alerts/low-budget.ts)
const LOW_BUDGET_RATIO = 0.9;

export type Metrica = "invest" | "diario" | "acima" | "cpa" | "oferta" | "zero";
const OFERTA_NOME: Record<OfertaKind, string> = { geral: "GERAL", promo: "PROMO", exame: "EXAME", inauguracao: "INAUGURAÇÃO" };
// Dez/2026: cada linha do aviso também vira uma demanda (Relacionamento → Demandas), conferida pela API da Meta
type Item = { l: Linha; linha: string; demanda: NovaDemanda };
const base = (l: Linha) => ({ ad_account_id: l.id, client_name: l.name, responsavel: l.responsible ?? null });
interface Group {
  id: string;
  name: string;
}

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
// Dez/2026 (15/12): plano pra recuperar o investimento atrasado — cada dia investe o ritmo médio (verba ÷ dias do mês)
// em dobro até cobrir o atraso; o último dia leva o ritmo + o que sobrou. Ex.: ritmo R$ 98, atraso R$ 228 →
// hoje R$ 196 · amanhã R$ 196 · depois de amanhã R$ 130. Se não couber nos dias que restam, divide o atraso por eles.
function planoRecuperar(ritmo: number, atraso: number, restam: number): number[] {
  if (ritmo <= 0 || atraso <= 0 || restam <= 0) return [];
  const dias = Math.ceil(atraso / ritmo);
  if (dias > restam) return Array.from({ length: restam }, () => ritmo + atraso / restam);
  const out: number[] = [];
  let falta = atraso;
  for (let i = 0; i < dias; i++) {
    const extra = Math.min(ritmo, falta);
    out.push(ritmo + extra);
    falta -= extra;
  }
  return out;
}
const NOMES_DIA = ["hoje", "amanhã", "depois de amanhã"];
const ROTULO_FIM = "Quando ajustar isso na conta, me dá o OK pra eu conferir.";

const brl0 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Math.round(v));
const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const SEM = "Sem responsável";

export function AvisarGestores({
  linhas,
  periodLabel,
  dataAt = null,
  metricasIniciais,
  ofertasFaltando,
  semGasto,
  onClose,
}: {
  linhas: LinhaAviso[];
  periodLabel: string;
  dataAt?: number | null;
  metricasIniciais?: Metrica[]; // Dez/2026 (Início): abre só com o assunto clicado
  ofertasFaltando?: Record<string, OfertaKind[]>; // Dez/2026 (Início): conta → ofertas sem conjunto ativo
  semGasto?: { ids: string[]; quando: string }; // Dez/2026 (Início): contas sem gasto no período. Só avisa, não vira demanda
  onClose: () => void;
}) {
  // Mesmo dia em que os números foram buscados (ver Acompanhamento) — o "até ontem" tem que bater com a meta do período.
  const cal = useMemo(() => calendarSP(dataAt ? new Date(dataAt) : undefined), [dataAt]);
  const mes = useMemo(() => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(new Date()), []);
  const [metricas, setMetricas] = useState<Set<Metrica>>(() => new Set(metricasIniciais ?? ["invest", "diario", "acima", "cpa"]));
  const gestoresDasContas = useMemo(
    () => [...new Set(linhas.map((x) => x.l.responsible).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [linhas],
  );
  const [paraGestores, setParaGestores] = useState<Set<string>>(() => new Set(gestoresDasContas));
  const [usarGrupo, setUsarGrupo] = useState(false);
  const [grupo, setGrupo] = useState<Group | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [gq, setGq] = useState("");
  const [comNumero, setComNumero] = useState<Set<string> | null>(null);
  const [textos, setTextos] = useState<Record<string, string>>({}); // editados à mão (por gestor / grupo)
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Array<{ para: string; ok: boolean; erro?: string }> | null>(null);
  const [demandasMsg, setDemandasMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // quem tem WhatsApp cadastrado em Gestores
  useEffect(() => {
    fetch("/api/estrategia/prefs?key=gestores", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const list = (Array.isArray(d.value) ? d.value : []) as Array<{ name?: string; whatsapp?: string }>;
        setComNumero(new Set(list.filter((g) => g?.name && String(g.whatsapp ?? "").replace(/\D/g, "").length >= 10).map((g) => flat(String(g.name).trim()))));
      })
      .catch(() => setComNumero(new Set()));
  }, []);

  // ---- cada métrica: quem entra e quem fica de fora (em dia) ----
  const invest = useMemo(() => {
    const passed = cal.day - 1;
    const restam = cal.daysInMonth - cal.day + 1;
    const itens: Item[] = [];
    const fora: string[] = [];
    for (const { l } of linhas) {
      if (!l.monthly || l.monthly <= 0 || !l.nums) {
        fora.push(`${l.name} (sem meta)`);
        continue;
      }
      const ideal = (l.monthly / cal.daysInMonth) * passed;
      const gasto = l.nums.untilYesterday;
      const atraso = ideal - gasto;
      // Etapa 308: diferença de até R$ 100 é pouca — não avisa (ex.: R$ 1.176 de R$ 1.200). Acima da meta também não.
      if (passed <= 0 || atraso < AVISO_INVEST_MIN) {
        fora.push(`${l.name} (em dia)`);
        continue;
      }
      const ritmo = l.monthly / cal.daysInMonth;
      const plano = planoRecuperar(ritmo, atraso, restam);
      const dias = plano.map((v, i) => `${NOMES_DIA[i] ?? `dia ${i + 1}`} ${brl0(v)}`).join(" · ");
      itens.push({
        l,
        linha: `• ${l.name} — ${brl0(atraso)} abaixo · Invista: ${dias}`,
        demanda: { ...base(l), tipo: "invest_baixo", titulo: `Orçamento diário de pelo menos ${brl0(plano[0] ?? ritmo)} (${brl0(atraso)} abaixo da meta do mês)`, alvo: { orcamento_min: Math.round(plano[0] ?? ritmo) } },
      });
    }
    return { itens, fora };
  }, [linhas, cal]);

  // Etapa 332: investimento ACIMA da meta do mês até ontem (mesma folga de R$ 100) — pra segurar o ritmo
  // Dez/2026: orçamento de hoje abaixo de 90% do ritmo médio (verba ÷ dias do mês) — conta que não entrou no "abaixo da meta"
  const diario = useMemo(() => {
    const itens: Item[] = [];
    const fora: string[] = [];
    const jaNoMensal = new Set(metricas.has("invest") ? invest.itens.map((x) => x.l.id) : []); // só não repete se o mensal estiver na mensagem
    for (const { l } of linhas) {
      if (!l.monthly || l.monthly <= 0) {
        fora.push(`${l.name} (sem meta)`);
        continue;
      }
      if (typeof l.dailyBudget !== "number") {
        fora.push(`${l.name} (orçamento de hoje não carregou)`);
        continue;
      }
      const ritmo = l.monthly / cal.daysInMonth;
      if (l.dailyBudget >= ritmo * LOW_BUDGET_RATIO || jaNoMensal.has(l.id)) { // mesma regra da Auditoria: abaixo de 90%
        fora.push(`${l.name} (${jaNoMensal.has(l.id) ? "já no abaixo da meta" : "ok"})`);
        continue;
      }
      itens.push({
        l,
        linha: `• ${l.name} — orçamento de hoje ${brl0(l.dailyBudget)} · ajuste pra ${brl0(ritmo)}/dia`,
        demanda: { ...base(l), tipo: "invest_diario", titulo: `Orçamento diário de pelo menos ${brl0(ritmo)} (ritmo médio)`, alvo: { orcamento_min: Math.round(ritmo) } },
      });
    }
    return { itens, fora };
  }, [linhas, cal, invest, metricas]);

  const acima = useMemo(() => {
    const passed = cal.day - 1;
    const restam = cal.daysInMonth - cal.day + 1;
    const itens: Item[] = [];
    const fora: string[] = [];
    for (const { l } of linhas) {
      if (!l.monthly || l.monthly <= 0 || !l.nums) {
        fora.push(`${l.name} (sem meta)`);
        continue;
      }
      const ideal = (l.monthly / cal.daysInMonth) * passed;
      const gasto = l.nums.untilYesterday;
      const excesso = gasto - ideal;
      if (passed <= 0 || excesso < AVISO_INVEST_MIN) {
        fora.push(`${l.name} (não está acima)`);
        continue;
      }
      const porDia = Math.max(0, l.monthly - gasto) / restam;
      itens.push({
        l,
        linha: `• ${l.name} — ${brl0(excesso)} acima · reduza pra ${brl0(porDia)}/dia`,
        demanda: { ...base(l), tipo: "invest_acima", titulo: `Orçamento diário de no máximo ${brl0(porDia)} (${brl0(excesso)} acima da meta do mês)`, alvo: { orcamento_max: Math.round(porDia) } },
      });
    }
    return { itens, fora };
  }, [linhas, cal]);

  const cpa = useMemo(() => {
    const itens: Item[] = [];
    const fora: string[] = [];
    const cpaDem = (l: Linha, titulo: string): NovaDemanda => ({ ...base(l), tipo: "cpa", titulo, alvo: {} }); // "desde" = hora em que a demanda é criada
    for (const { l, cpa: c, spend, leads, quando } of linhas) {
      const q = quando ? ` ${quando}` : "";
      const nLeads = leads != null ? ` · ${Math.round(leads)} lead${Math.round(leads) === 1 ? "" : "s"}` : "";
      if (c === Infinity) {
        itens.push({ l, linha: `• ${l.name} — ${brl(spend ?? 0)} gastos sem lead${q}`, demanda: cpaDem(l, `Otimizar: ${brl(spend ?? 0)} gastos sem conversa (${quando ?? periodLabel})`) });
        continue;
      }
      if (c == null || l.cpaTarget == null || c <= l.cpaTarget) {
        fora.push(`${l.name} (${c == null ? "sem gasto" : l.cpaTarget == null ? "sem CPA ideal" : "CPA ok"})`);
        continue;
      }
      itens.push({ l, linha: `• ${l.name} — CPA ${brl(c)} (ideal ${brl(l.cpaTarget)})${q}${nLeads}`, demanda: cpaDem(l, `Otimizar: CPA ${brl(c)} (ideal ${brl(l.cpaTarget)}, ${quando ?? periodLabel})`) });
    }
    return { itens, fora };
  }, [linhas, periodLabel]);

  // Dez/2026 (Início): oferta sem conjunto ativo na última leitura
  const oferta = useMemo(() => {
    const itens: Item[] = [];
    for (const { l } of linhas) {
      const faltam = ofertasFaltando?.[l.id] ?? [];
      if (!faltam.length) continue;
      const nomes = faltam.map((k) => OFERTA_NOME[k]);
      const falta = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}` : nomes[0];
      itens.push({ l, linha: `• ${l.name} — sem criativos de ${falta} no momento`, demanda: { ...base(l), tipo: "oferta", titulo: `Ativar criativos de ${falta}`, alvo: { ofertas: faltam } } });
    }
    return { itens };
  }, [linhas, ofertasFaltando]);

  const zero = useMemo(() => linhas.filter(({ l }) => semGasto?.ids.includes(l.id)).map(({ l }) => ({ l, linha: `• ${l.name}` })), [linhas, semGasto]);

  // ---- monta as mensagens: uma por gestor (só as contas dele) e, se ligado, uma pro grupo separada por gestor ----
  const GRUPO = "__grupo__";
  const secoes = useMemo(
    () => (g: string, titulo: (t: string) => string) => {
      const out: string[] = [];
      const de = (x: { l: Linha }) => (x.l.responsible ?? SEM) === g;
      const inv = metricas.has("invest") ? invest.itens.filter(de) : [];
      const di = metricas.has("diario") ? diario.itens.filter(de) : [];
      const ac = metricas.has("acima") ? acima.itens.filter(de) : [];
      const cp = metricas.has("cpa") ? cpa.itens.filter(de) : [];
      const of = metricas.has("oferta") ? oferta.itens.filter(de) : [];
      const ze = metricas.has("zero") ? zero.filter(de) : [];
      if (ze.length) out.push(`${titulo(`Sem gasto ${semGasto?.quando ?? "hoje"}`)}\n${ze.map((x) => x.linha).join("\n")}`);
      if (inv.length) out.push(`${titulo(`Investimento abaixo da meta (${mes})`)}\n${inv.map((x) => x.linha).join("\n")}`);
      if (di.length) out.push(`${titulo("Orçamento de hoje abaixo do ritmo")}\n${di.map((x) => x.linha).join("\n")}`);
      if (ac.length) out.push(`${titulo(`Investimento acima da meta (${mes})`)}\n${ac.map((x) => x.linha).join("\n")}`);
      if (cp.length) out.push(`${titulo(`CPA alto (${periodLabel})`)}\n${cp.map((x) => x.linha).join("\n")}`);
      if (of.length) out.push(`${titulo("Ofertas sem criativo ativo")}\n${of.map((x) => x.linha).join("\n")}`);
      return out;
    },
    [metricas, invest, diario, acima, cpa, oferta, zero, semGasto, mes, periodLabel],
  );
  const msgs = useMemo(() => {
    const list: Array<{ key: string; para: string; text: string }> = [];
    for (const g of [...paraGestores].sort((a, b) => a.localeCompare(b, "pt-BR"))) {
      const s = secoes(g, (t) => `*${t}*`);
      if (!s.length) continue;
      const nome = g.split(" ")[0];
      // só investimento abaixo: a mensagem direta que o Anderson usa; com outras métricas, o formato com títulos
      const soInvest = metricas.has("invest") && s.length === 1 && s[0].startsWith(`*Investimento abaixo`);
      const text = soInvest
        ? `Oi, ${nome}! Essas contas estão com o investimento abaixo da meta:\n\n${s[0].split("\n").slice(1).join("\n")}\n\n${ROTULO_FIM}`
        : `Oi, ${nome}! 📊 Suas contas pra olhar:\n\n${s.join("\n\n")}\n\n${ROTULO_FIM}`;
      list.push({ key: g, para: `👤 ${g}`, text });
    }
    if (usarGrupo) {
      const gs = [...new Set(linhas.map((x) => x.l.responsible ?? SEM))].sort((a, b) => (a === SEM ? 1 : b === SEM ? -1 : a.localeCompare(b, "pt-BR")));
      const blocos = gs.map((g) => ({ g, s: secoes(g, (t) => `_${t}_`) })).filter((b) => b.s.length);
      if (blocos.length)
        list.push({
          key: GRUPO,
          para: `👥 ${grupo?.name ?? "grupo (escolha abaixo)"}`,
          text: `📊 *Contas pra olhar*\n\n${blocos.map((b) => `👤 *${b.g}*\n${b.s.join("\n")}`).join("\n\n")}`,
        });
    }
    return list.map((m) => ({ ...m, text: textos[m.key] ?? m.text, editado: m.key in textos }));
  }, [paraGestores, usarGrupo, grupo, linhas, secoes, textos, metricas]);

  async function carregarGrupos() {
    if (groups) return;
    try {
      const d = await fetch("/api/whatsapp/groups", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setGroups((d.groups ?? []) as Group[]);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function enviar() {
    setEnviando(true);
    setErro(null);
    try {
      const mensagens = msgs
        .filter((m) => m.key !== GRUPO || grupo)
        .map((m) => (m.key === GRUPO ? { groupId: grupo!.id, text: m.text } : { gestor: m.key, text: m.text }));
      const r = await fetch("/api/estrategia/avisar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensagens }),
      }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      const res = (r.resultados ?? []) as Array<{ para: string; ok: boolean; erro?: string }>;
      setResultado(res);
      // Dez/2026: o que foi pedido vira demanda (só das mensagens que saíram)
      const okGestor = new Set(res.filter((x) => x.ok && x.para !== "grupo").map((x) => x.para));
      const okGrupo = res.some((x) => x.ok && x.para === "grupo");
      const todas = [
        ...(metricas.has("invest") ? invest.itens : []),
        ...(metricas.has("diario") ? diario.itens : []),
        ...(metricas.has("acima") ? acima.itens : []),
        ...(metricas.has("cpa") ? cpa.itens : []),
        ...(metricas.has("oferta") ? oferta.itens : []),
      ].filter((x) => okGrupo || okGestor.has(x.l.responsible ?? SEM));
      if (todas.length) {
        const agora = new Date().toISOString();
        const itens = todas.map((x) => (x.demanda.tipo === "cpa" ? { ...x.demanda, alvo: { desde: agora } } : x.demanda));
        const d = await fetch("/api/estrategia/demandas-gestores", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "criar", itens }) })
          .then((x) => x.json())
          .catch(() => ({ error: "não deu pra salvar" }));
        setDemandasMsg(d.error ? `As demandas não foram salvas: ${d.error}` : `📋 ${d.criadas ?? itens.length} demanda(s) em Relacionamento → Demandas`);
      }
    } catch (e) {
      setErro((e as Error).message);
    }
    setEnviando(false);
  }

  const toggleM = (m: Metrica) =>
    setMetricas((s) => {
      const n = new Set(s);
      if (n.has(m)) n.delete(m);
      else n.add(m);
      return n;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !enviando && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enviando, onClose]);

  const todosGestores = useMemo(() => {
    const s = new Set(gestoresDasContas);
    return [...s];
  }, [gestoresDasContas]);
  const semNumero = comNumero ? [...paraGestores].filter((g) => !comNumero.has(flat(g))) : [];
  const destinos = msgs.filter((m) => m.key !== GRUPO || grupo).length;
  const pode = destinos > 0 && !enviando && !resultado;
  const toggleG = (g: string) =>
    setParaGestores((s) => {
      const n = new Set(s);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });
  const foraTodos = [...(metricas.has("invest") ? invest.fora.map((f) => `Investimento: ${f}`) : []), ...(metricas.has("diario") ? diario.fora.filter((f) => !/\(ok\)|já no abaixo/.test(f)).map((f) => `Orçamento de hoje: ${f}`) : []), ...(metricas.has("acima") ? acima.fora.map((f) => `Acima da meta: ${f}`) : []), ...(metricas.has("cpa") ? cpa.fora.map((f) => `CPA: ${f}`) : [])];
  const shownGroups = (groups ?? []).filter((g) => flat(g.name).includes(flat(gq))).slice(0, 60);
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Avisar gestores">
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#0D1830]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3 dark:border-white/10">
          <h2 className="text-base font-semibold">📣 Avisar gestores · {linhas.length} conta{linhas.length === 1 ? "" : "s"}</h2>
          <button onClick={onClose} disabled={enviando} aria-label="Fechar" className="rounded px-2 text-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-5">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Métricas</span>
            <div className="flex flex-wrap gap-2">
              <button className={chip(metricas.has("invest"))} aria-pressed={metricas.has("invest")} onClick={() => toggleM("invest")}>
                Investimento abaixo da meta · {invest.itens.length}
              </button>
              <button className={chip(metricas.has("diario"))} aria-pressed={metricas.has("diario")} onClick={() => toggleM("diario")}>
                Orçamento de hoje abaixo do ritmo · {diario.itens.length}
              </button>
              <button className={chip(metricas.has("acima"))} aria-pressed={metricas.has("acima")} onClick={() => toggleM("acima")}>
                Investimento acima da meta · {acima.itens.length}
              </button>
              <button className={chip(metricas.has("cpa"))} aria-pressed={metricas.has("cpa")} onClick={() => toggleM("cpa")}>
                CPA alto ({periodLabel}) · {cpa.itens.length}
              </button>
              {semGasto?.ids.length ? (
                <button className={chip(metricas.has("zero"))} aria-pressed={metricas.has("zero")} onClick={() => toggleM("zero")}>
                  Sem gasto {semGasto.quando} · {zero.length}
                </button>
              ) : null}
              {ofertasFaltando ? (
                <button className={chip(metricas.has("oferta"))} aria-pressed={metricas.has("oferta")} onClick={() => toggleM("oferta")}>
                  Oferta faltando · {oferta.itens.length}
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Enviar para</span>
            <div className="flex flex-wrap gap-2">
              {todosGestores.map((g) => {
                const res = resultado?.find((r) => r.para === g);
                return (
                  <button key={g} className={chip(paraGestores.has(g))} aria-pressed={paraGestores.has(g)} onClick={() => toggleG(g)} disabled={!!resultado}>
                    👤 {g}
                    {semNumero.includes(g) ? " · sem WhatsApp" : ""}
                    {res ? (res.ok ? " ✓" : " ✗") : ""}
                  </button>
                );
              })}
              <button
                className={chip(usarGrupo)}
                aria-pressed={usarGrupo}
                disabled={!!resultado}
                onClick={() => {
                  setUsarGrupo((v) => !v);
                  void carregarGrupos();
                }}
              >
                👥 Um grupo{resultado?.find((r) => r.para === "grupo") ? (resultado.find((r) => r.para === "grupo")?.ok ? " ✓" : " ✗") : ""}
              </button>
            </div>
            {semNumero.length > 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">Sem WhatsApp cadastrado em Gestores: {semNumero.join(", ")} — não vai pra eles.</p>
            ) : null}
            {usarGrupo ? (
              grupo ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="flex-1 truncate">👥 {grupo.name}</span>
                  {!resultado ? <Btn small onClick={() => setGrupo(null)}>Trocar</Btn> : null}
                </div>
              ) : (
                <div className="rounded-lg border border-zinc-200 p-2 dark:border-white/10">
                  <input
                    autoFocus
                    value={gq}
                    onChange={(e) => setGq(e.target.value)}
                    placeholder="Pesquisar grupo…"
                    aria-label="Pesquisar grupo"
                    className="mb-2 h-8 w-full rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
                  />
                  <div className="max-h-40 overflow-y-auto">
                    {groups == null ? <p className="px-1 py-2 text-xs text-zinc-500">Carregando grupos…</p> : null}
                    {shownGroups.map((g) => (
                      <button key={g.id} onClick={() => setGrupo(g)} className="block w-full truncate rounded px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
                        {g.name}
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              {msgs.length === 1 ? "Mensagem" : `${msgs.length} mensagens`} (dá pra editar)
            </span>
            {msgs.length === 0 ? (
              <p className="rounded-lg bg-zinc-100 px-3 py-3 text-sm text-zinc-600 dark:bg-white/5 dark:text-zinc-400">
                {metricas.size === 0
                  ? "Escolha uma métrica."
                  : paraGestores.size === 0 && !usarGrupo
                    ? "Escolha pra quem enviar."
                    : "Nenhuma das contas escolhidas está fora nas métricas marcadas (pros destinos escolhidos)."}
              </p>
            ) : null}
            {msgs.map((m) => (
              <div key={m.key} className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-xs">
                  <b>Para: {m.para}</b>
                  {m.editado && !resultado ? (
                    <button
                      onClick={() =>
                        setTextos((t) => {
                          const n = { ...t };
                          delete n[m.key];
                          return n;
                        })
                      }
                      className="text-blue-600 hover:underline dark:text-blue-400"
                    >
                      voltar ao texto automático
                    </button>
                  ) : null}
                </div>
                <textarea
                  value={m.text}
                  onChange={(e) => setTextos((t) => ({ ...t, [m.key]: e.target.value }))}
                  rows={Math.min(14, m.text.split("\n").length + 1)}
                  disabled={!!resultado}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-sm leading-relaxed dark:border-white/10 dark:bg-[#14223F]"
                />
              </div>
            ))}
            {resultado ? (
              <ul className="text-xs">
                {resultado.map((r, i) => (
                  <li key={i} className={r.ok ? "text-emerald-600" : "text-red-600"}>
                    {r.ok ? "✓" : "✗"} {r.para === "grupo" ? `👥 ${grupo?.name ?? "grupo"}` : `👤 ${r.para}`}
                    {r.erro ? ` — ${r.erro}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            {demandasMsg ? <div className="text-xs font-medium text-blue-700 dark:text-blue-300">{demandasMsg}</div> : null}
          </div>

          {foraTodos.length > 0 ? (
            <details className="text-xs text-zinc-500">
              <summary className="cursor-pointer">Fora do relatório ({foraTodos.length})</summary>
              <ul className="mt-1 list-inside list-disc">
                {foraTodos.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {erro ? <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
          <Btn onClick={onClose} disabled={enviando}>{resultado ? "Fechar" : "Cancelar"}</Btn>
          {!resultado ? (
            <Btn primary onClick={() => void enviar()} disabled={!pode}>
              {enviando ? "Enviando…" : `📤 Enviar${destinos > 1 ? ` pra ${destinos}` : ""}`}
            </Btn>
          ) : null}
        </div>
      </div>
    </div>
  );
}
