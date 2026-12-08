"use client";

import { useEffect, useRef, useState } from "react";
import { Btn } from "@/components/estrategia/ui";

const inputCls = "w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";

interface FeedbackTemplate {
  id: string;
  nome: string;
  texto: string;
}

interface DiaAtalho {
  date: string;
  spend: number;
  results: number;
  cpa: number | null;
}

const ATALHO_RE = /\b(?:LEAD7D_COMP|CPA7D_COMP|LEAD3D_COMP|CPA3D_COMP|LEAD7D|CPA7D|LEAD3D|CPA3D)\b/i;
const ATALHO_GLOBAL_RE = /\b(?:LEAD7D_COMP|CPA7D_COMP|LEAD3D_COMP|CPA3D_COMP|LEAD7D|CPA7D|LEAD3D|CPA3D)\b/gi;
const GRUPOS_ATALHOS = [
  {
    titulo: "Últimos 7 dias fechados",
    itens: [
      ["LEAD7D", "Quantidade de leads"],
      ["CPA7D", "Custo por lead"],
      ["LEAD7D_COMP", "Leads vs. período anterior"],
      ["CPA7D_COMP", "Custo vs. período anterior"],
    ],
  },
  {
    titulo: "Últimos 3 dias fechados",
    itens: [
      ["LEAD3D", "Quantidade de leads"],
      ["CPA3D", "Custo por lead"],
      ["LEAD3D_COMP", "Leads vs. período anterior"],
      ["CPA3D_COMP", "Custo vs. período anterior"],
    ],
  },
] as const;

function inteiro(value: number) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(Math.round(value));
}

function reais(value: number | null) {
  return value == null
    ? "sem leads"
    : `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function textoLeads(value: number) {
  const total = inteiro(value);
  return `${total} ${Math.round(value) === 1 ? "lead" : "leads"}`;
}

function mapaAtalhos(dias: DiaAtalho[]) {
  const saida: Record<string, string> = {};
  for (const janela of [3, 7]) {
    const pontos = dias.slice(-janela * 2);
    if (pontos.length < janela * 2) continue;
    const anteriores = pontos.slice(0, janela);
    const atuais = pontos.slice(janela);
    const somar = (periodo: DiaAtalho[]) => {
      const leads = periodo.reduce((total, d) => total + d.results, 0);
      const gasto = periodo.reduce((total, d) => total + d.spend, 0);
      return { leads, cpa: leads > 0 ? gasto / leads : null };
    };
    const atual = somar(atuais);
    const anterior = somar(anteriores);
    const variacao = (valorAtual: number, valorAnterior: number) => {
      if (valorAnterior === 0) return "";
      const percentual = ((valorAtual - valorAnterior) / valorAnterior) * 100;
      if (!Number.isFinite(percentual)) return "";
      const sinal = percentual > 0 ? "+" : "";
      return ` (${sinal}${percentual.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)`;
    };

    saida[`LEAD${janela}D`] = inteiro(atual.leads);
    saida[`CPA${janela}D`] = reais(atual.cpa);
    saida[`LEAD${janela}D_COMP`] = `${textoLeads(atual.leads)}; período anterior: ${textoLeads(anterior.leads)}${variacao(atual.leads, anterior.leads)}.`;
    saida[`CPA${janela}D_COMP`] = `${reais(atual.cpa)} por lead; período anterior: ${reais(anterior.cpa)} por lead${atual.cpa != null && anterior.cpa != null ? variacao(atual.cpa, anterior.cpa) : ""}.`;
  }
  return saida;
}

function resolverAtalhos(texto: string, dias: DiaAtalho[] | null) {
  if (!dias) return texto;
  const valores = mapaAtalhos(dias);
  return texto.replace(ATALHO_GLOBAL_RE, (atalho) => valores[atalho.toUpperCase()] ?? atalho);
}

function parseTemplates(value: unknown): FeedbackTemplate[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is FeedbackTemplate => {
    if (!item || typeof item !== "object") return false;
    const x = item as Partial<FeedbackTemplate>;
    return typeof x.id === "string" && typeof x.nome === "string" && typeof x.texto === "string";
  });
}

export function FeedbackAutomatico({
  onUsar,
  ocupado,
  accountId,
  prints,
  initialText,
}: {
  onUsar: (texto: string) => void;
  ocupado: boolean;
  accountId: string;
  prints: Array<{ path: string; mime: string }>;
  initialText?: string;
}) {
  const [texto, setTexto] = useState(initialText ?? "");
  const [original, setOriginal] = useState<string | null>(null);
  const [melhorando, setMelhorando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modelos, setModelos] = useState<FeedbackTemplate[]>([]);
  const [modeloSelecionado, setModeloSelecionado] = useState("");
  const [carregandoModelos, setCarregandoModelos] = useState(true);
  const [nomeModelo, setNomeModelo] = useState("");
  const [nomeandoModelo, setNomeandoModelo] = useState(false);
  const [salvandoModelo, setSalvandoModelo] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [diasAtalho, setDiasAtalho] = useState<DiaAtalho[] | null>(null);
  const [carregandoAtalhos, setCarregandoAtalhos] = useState(true);
  const [erroAtalhos, setErroAtalhos] = useState<string | null>(null);
  const [tentativaAtalhos, setTentativaAtalhos] = useState(0);
  const campoMensagem = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      try {
        const r = await fetch("/api/estrategia/prefs?key=feedback_templates", { cache: "no-store" });
        const d = (await r.json()) as { error?: string; value?: unknown };
        if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível carregar os modelos salvos.");
        if (ativo) setModelos(parseTemplates(d.value));
      } catch (e) {
        if (ativo) setErro((e as Error).message);
      } finally {
        if (ativo) setCarregandoModelos(false);
      }
    })();
    return () => { ativo = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let ativo = true;
    void (async () => {
      try {
        const r = await fetch("/api/meta/daily-cpa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ accountIds: [accountId], days: 14, includeToday: false }),
        });
        const d = (await r.json()) as { error?: string; daily?: Record<string, DiaAtalho[]> };
        if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível carregar os dados dos atalhos.");
        const normalizarId = (id: string) => id.replace(/^act_/, "");
        const pontos = Object.entries(d.daily ?? {}).find(([id]) => normalizarId(id) === normalizarId(accountId))?.[1];
        if (!pontos || pontos.length < 14) throw new Error("Ainda não há dados suficientes para comparar os períodos.");
        if (ativo) setDiasAtalho(pontos.slice(-14));
      } catch (e) {
        if (ativo && !controller.signal.aborted) setErroAtalhos((e as Error).message);
      } finally {
        if (ativo && !controller.signal.aborted) setCarregandoAtalhos(false);
      }
    })();
    return () => { ativo = false; controller.abort(); };
  }, [accountId, tentativaAtalhos]);

  const temAtalhos = ATALHO_RE.test(texto);
  const textoComDados = resolverAtalhos(texto, diasAtalho);
  const aguardandoDadosDosAtalhos = temAtalhos && (carregandoAtalhos || !diasAtalho);

  function tentarNovamenteAtalhos() {
    setCarregandoAtalhos(true);
    setErroAtalhos(null);
    setDiasAtalho(null);
    setTentativaAtalhos((n) => n + 1);
  }

  function inserirAtalho(atalho: string) {
    const campo = campoMensagem.current;
    const inicio = campo?.selectionStart ?? texto.length;
    const fim = campo?.selectionEnd ?? texto.length;
    const antes = texto.slice(0, inicio);
    const depois = texto.slice(fim);
    const espacoAntes = antes && !/\s$/.test(antes) ? " " : "";
    const espacoDepois = depois && !/^\s/.test(depois) ? " " : "";
    const inserido = `${espacoAntes}${atalho}${espacoDepois}`;
    const novoTexto = `${antes}${inserido}${depois}`;
    const cursor = antes.length + inserido.length;
    setTexto(novoTexto);
    requestAnimationFrame(() => {
      campoMensagem.current?.focus();
      campoMensagem.current?.setSelectionRange(cursor, cursor);
    });
  }

  function aplicarModelo() {
    const modelo = modelos.find((m) => m.id === modeloSelecionado);
    if (!modelo) return;
    setTexto((atual) => atual.trim() ? `${atual.trimEnd()}\n\n${modelo.texto}` : modelo.texto);
    setOriginal(null);
    setAviso("Modelo adicionado ao texto. Revise e personalize para este cliente.");
  }

  async function salvarModelo() {
    const nome = nomeModelo.trim();
    const conteudo = texto.trim();
    if (!nome || !conteudo) return;
    setSalvandoModelo(true);
    setErro(null);
    try {
      const novo: FeedbackTemplate = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, nome, texto: conteudo };
      const atualizados = [...modelos, novo];
      const r = await fetch("/api/estrategia/prefs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "feedback_templates", value: atualizados }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível salvar o modelo.");
      setModelos(atualizados);
      setModeloSelecionado(novo.id);
      setNomeModelo("");
      setNomeandoModelo(false);
      setAviso("Modelo salvo para usar em outros feedbacks.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvandoModelo(false);
    }
  }

  async function ajustarTexto() {
    const escrito = texto.trim();
    const escritoComDados = resolverAtalhos(escrito, diasAtalho);
    if (!escrito) return;
    setMelhorando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch("/api/feedbacks/melhorar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: escritoComDados }),
      });
      const d = (await r.json()) as { error?: string; texto?: string };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não consegui ajustar o texto agora.");
      setOriginal(escrito);
      setTexto(d.texto ?? escrito);
      setAviso("Texto revisado. Confira antes de continuar.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setMelhorando(false);
    }
  }

  async function gerarMensagem() {
    setGerando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch("/api/feedbacks/gerar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ad_account_id: accountId, pontos: resolverAtalhos(texto.trim(), diasAtalho), prints }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; feedback?: string };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não consegui gerar a mensagem agora.");
      const gerada = String(d.feedback ?? "").trim();
      if (!gerada) throw new Error("A IA não devolveu uma mensagem. Tente novamente.");
      setOriginal(texto);
      setTexto(gerada);
      setAviso("Mensagem gerada. Revise e edite antes de salvar para envio.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando(false);
    }
  }

  const palavras = texto.trim() ? texto.trim().split(/\s+/).length : 0;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-500/20 dark:bg-blue-500/5">
      <div>
        <h3 className="text-sm font-semibold text-blue-800 dark:text-blue-200">4. Escreva sua mensagem</h3>
        <p className="mt-1 text-xs text-zinc-500">
          Escreva os pontos que quer destacar ou a própria mensagem. A IA pode gerar uma sugestão com os dados da conta e até 3 prints, mas só quando você clicar em Gerar mensagem. Revise antes de salvar.
        </p>
      </div>
      <details className="rounded-md border border-zinc-200 dark:border-white/10">
        <summary className="cursor-pointer select-none px-2.5 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
          📊 Ver atalhos de métricas
        </summary>
        <div className="border-t border-zinc-200 px-2.5 py-2 dark:border-white/10">
          <p className="mb-2 text-xs text-zinc-500">Clique em um atalho para inserir no cursor. Os comparativos mostram o período atual, o anterior equivalente e a variação. Usa dias fechados, sem hoje.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {GRUPOS_ATALHOS.map((grupo) => (
              <section key={grupo.titulo}>
                <h4 className="mb-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200">{grupo.titulo}</h4>
                <div className="grid gap-1">
                  {grupo.itens.map(([atalho, descricao]) => (
                    <button
                      key={atalho}
                      type="button"
                      onClick={() => inserirAtalho(atalho)}
                      className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-blue-50 dark:hover:bg-white/5"
                      title={`Inserir ${atalho} na mensagem`}
                    >
                      <code className="font-semibold text-blue-700 dark:text-blue-300">{atalho}</code>
                      <span className="text-zinc-500">{descricao}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </details>
      <div className="flex flex-col gap-2 rounded-md border border-zinc-200 p-2 dark:border-white/10">
        <label htmlFor="fa-modelo" className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Modelos salvos</label>
        <div className="flex flex-wrap gap-2">
          <select
            id="fa-modelo"
            value={modeloSelecionado}
            onChange={(e) => setModeloSelecionado(e.target.value)}
            disabled={carregandoModelos || modelos.length === 0 || gerando || melhorando}
            className="h-8 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 text-sm disabled:opacity-60 dark:border-white/10 dark:bg-[#14223F]"
          >
            <option value="">{carregandoModelos ? "Carregando modelos…" : modelos.length ? "Escolha um modelo" : "Nenhum modelo salvo"}</option>
            {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
          <Btn small onClick={aplicarModelo} disabled={!modeloSelecionado || ocupado || gerando || melhorando}>Adicionar ao texto</Btn>
        </div>
        <p className="text-xs text-zinc-500">O modelo entra no campo para você adaptar; nada é enviado automaticamente.</p>
        {modelos.length === 0 && !carregandoModelos ? <p className="text-xs text-zinc-500">Escreva um texto e salve como modelo para reutilizar depois.</p> : null}
      </div>
      <label htmlFor="fa-feedback" className="sr-only">Mensagem para o cliente</label>
      <textarea
        ref={campoMensagem}
        id="fa-feedback"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={6}
        disabled={gerando}
        placeholder="Escreva os pontos que quer destacar ou sua mensagem. Use Gerar mensagem para criar uma sugestão, ou Ajustar meu texto para revisar o que você escreveu."
        className={`${inputCls} py-2 leading-relaxed`}
      />
      {temAtalhos ? (
        <div className="rounded-md border border-zinc-200 bg-white/70 px-2.5 py-2 text-xs dark:border-white/10 dark:bg-[#14223F]/60">
          <p className="font-semibold text-zinc-700 dark:text-zinc-200">Prévia com os dados desta conta</p>
          {carregandoAtalhos ? <p className="mt-1 text-zinc-500">Buscando leads e custos…</p> : null}
          {erroAtalhos ? (
            <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">
              {erroAtalhos}{" "}
              <button type="button" onClick={tentarNovamenteAtalhos} className="font-semibold underline">Tentar novamente</button>
            </p>
          ) : null}
          {!carregandoAtalhos && !erroAtalhos ? <p className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-300">{textoComDados}</p> : null}
        </div>
      ) : null}
      {palavras ? <span className="text-right text-xs text-zinc-500">{palavras} palavras</span> : null}
      {erro ? <div role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
      {aviso ? <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{aviso}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Btn small primary onClick={() => onUsar(textoComDados.trim())} disabled={ocupado || gerando || melhorando || !texto.trim() || aguardandoDadosDosAtalhos}>
          Salvar para revisar e enviar
        </Btn>
        <Btn small onClick={() => void gerarMensagem()} disabled={ocupado || gerando || melhorando || aguardandoDadosDosAtalhos} title="Gera uma sugestão usando os dados da conta, suas observações e até 3 prints.">
          {gerando ? "Gerando mensagem…" : "✨ Gerar mensagem"}
        </Btn>
        <Btn small onClick={() => void ajustarTexto()} disabled={ocupado || melhorando || gerando || !texto.trim() || aguardandoDadosDosAtalhos}>
          {melhorando ? "Revisando…" : "✨ Ajustar meu texto"}
        </Btn>
        {original != null && original !== texto.trim() ? (
          <Btn small onClick={() => { setTexto(original); setOriginal(null); setAviso(null); }} disabled={gerando || melhorando}>
            ↩ Voltar ao original
          </Btn>
        ) : null}
        {texto ? <Btn small onClick={() => { setTexto(""); setOriginal(null); setAviso(null); }} disabled={gerando || melhorando}>Limpar</Btn> : null}
        {texto.trim() ? <Btn small onClick={() => setNomeandoModelo((v) => !v)} disabled={salvandoModelo || gerando}>Salvar como modelo</Btn> : null}
      </div>
      {nomeandoModelo ? (
        <div className="flex flex-wrap items-end gap-2 rounded-md border border-zinc-200 p-2 dark:border-white/10">
          <label className="min-w-48 flex-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
            Nome do modelo
            <input
              autoFocus
              value={nomeModelo}
              onChange={(e) => setNomeModelo(e.target.value)}
              maxLength={60}
              placeholder="Ex.: Atualização semanal"
              className={`${inputCls} mt-1 h-8`}
            />
          </label>
          <Btn small primary onClick={() => void salvarModelo()} disabled={salvandoModelo || !nomeModelo.trim() || !texto.trim()}>
            {salvandoModelo ? "Salvando…" : "Salvar modelo"}
          </Btn>
          <Btn small onClick={() => { setNomeandoModelo(false); setNomeModelo(""); }}>Cancelar</Btn>
        </div>
      ) : null}
    </div>
  );
}
