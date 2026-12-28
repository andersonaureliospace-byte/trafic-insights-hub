"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card } from "@/components/estrategia/ui";
import { NovoFeedbackPrint, subir } from "@/components/estrategia/novo-feedback-print";
import { matchesResp, readCache } from "@/components/estrategia/use-carteira";
import { Otimizacao } from "@/components/estrategia/acompanhamento";
import type { AlertasServer } from "@/components/estrategia/alertas";
import { contextoVencido } from "@/lib/estrategia/relatorio-semanal/contexto";
import { partesDaMensagem } from "@/lib/feedbacks/partes";
import { usePriorityOptions } from "@/lib/priority-context";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Etapa 340: aba Feedback (antes "Demandas", que era um calendário). Três colunas:
//   Pendentes   → clientes que precisam de feedback agora
//   Enviados    → já receberam o feedback desta vez
//   Programados → têm um feedback com envio agendado
// Dez/2026: agora é 1 feedback por cliente na semana (o Relatório semanal de segunda). Texto antigo abaixo, pra histórico:
// Regra da semana (segunda 00h a domingo 23h59, Brasília) = a mesma agenda da Rotina da manhã: cliente normal = 1 feedback
// (segunda); sensível = 5 (segunda a sexta — depois de enviar, volta pra Pendentes no dia seguinte). A meta da semana
// muda sozinha conforme a marcação de sensível de agora.

interface Cli {
  id: string;
  name: string;
  responsible: string | null;
  priority: string | null;
  sensivel: boolean;
}
interface Board {
  hoje: string;
  segunda: string;
  clientes: Cli[];
  enviados: Array<{ id: string; ad_account_id: string; sent_at: string; manual?: boolean }>;
  programados: Array<{ id: string; ad_account_id: string; quando: string; resumo?: string; titulo?: string; grupo?: string; rotina?: boolean; verificado?: boolean; prints?: Array<{ path: string; url: string }>; dados?: DadosRelatorio }>;
}
type Prog = Board["programados"][number];
// Dez/2026: sinal de "parar" do Refazer pendentes (o laço lê a cada relatório; a tela só tem um quadro de Feedback)
const PARAR_REFAZER = { v: false };
// Dez/2026: números e ações que o Hub usou no Relatório semanal (só pra conferência no card — não vai pro cliente)
interface DadosRelatorio {
  encontrado?: string;
  contexto?: string | null;
  conversa?: { resumo: string | null; comoChamar: string | null; nota: string | null; pessoas: string[] } | null; // dez/2026
  fatos?: {
    periodo?: string;
    situacao?: string;
    conversas?: number;
    custo_medio?: string;
    conversas_periodo_anterior?: number;
    custo_medio_periodo_anterior?: string;
    oferta_que_mais_puxou?: { nome: string; conversas?: number; contatos?: number } | null; // contatos = relatórios antigos
    oferta_mais_fraca?: { nome: string } | null;
    gestor?: string;
  };
}

function ConferenciaRelatorio({ d }: { d: DadosRelatorio }) {
  const f = d.fatos;
  if (!f) return null;
  const sit = f.situacao === "melhora" ? "📈 melhora" : f.situacao === "piora" ? "📉 piora" : "➖ estável";
  return (
    <div className="mt-2 rounded-md border border-dashed border-zinc-300 bg-white/60 p-2 text-[11px] text-zinc-600 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300">
      <div className="mb-0.5 font-semibold tracking-wide text-zinc-500 uppercase">Conferência · não vai pro cliente</div>
      <div><b>{f.periodo}</b> · {sit} · {f.conversas} conversas a {f.custo_medio} (antes: {f.conversas_periodo_anterior} a {f.custo_medio_periodo_anterior})</div>
      {f.oferta_que_mais_puxou ? <div>Mais puxou: {f.oferta_que_mais_puxou.nome} ({f.oferta_que_mais_puxou.conversas ?? f.oferta_que_mais_puxou.contatos}){f.oferta_mais_fraca ? ` · mais fraca: ${f.oferta_mais_fraca.nome}` : ""}</div> : null}
      <div>O Hub encontrou ({f.gestor}): {d.encontrado ?? "—"}</div>
      {d.conversa ? (
        <div className="mt-1 border-t border-dashed border-zinc-300 pt-1 dark:border-white/15">
          <div>💬 Conversa da semana: {d.conversa.resumo ?? "sem resumo"}</div>
          {d.conversa.comoChamar || d.conversa.pessoas?.length ? <div>Nomes: {[d.conversa.comoChamar, ...(d.conversa.pessoas ?? [])].filter(Boolean).join(", ")}</div> : null}
          {d.conversa.nota ? <div>Nota da ficha: {d.conversa.nota}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
interface GeracaoLote {
  processados: number;
  total: number;
  atual: string | null;
  erros: string[];
  concluido: boolean;
  interrompido: boolean;
}

// Etapa 361: mensagem programada — ler, editar e salvar no próprio card (a Rotina da manhã cai aqui pré-aprovada).
function MensagemProgramada({ p, onSaved }: { p: Prog; onSaved: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(p.resumo ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Etapa 359: prints anexados (vão no WhatsApp, com a mensagem de legenda no último)
  const [prints, setPrints] = useState(p.prints ?? []);
  const [subindo, setSubindo] = useState<number | null>(null);
  async function anexar(files: File[]) {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length === 0) return;
    setErro(null);
    try {
      for (const f of imgs) {
        setSubindo(0);
        const path = await subir(f, "print", f.name || "print.png", f.type || "image/png", (pc) => setSubindo(pc));
        const d = await fetch("/api/feedbacks/print", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "anexar", id: p.id, path, mime: f.type || "image/png" }),
        }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
        setPrints((cur) => [...cur, { path, url: URL.createObjectURL(f) }]);
      }
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSubindo(null);
    }
  }
  async function removerPrint(path: string) {
    setErro(null);
    try {
      const d = await fetch("/api/feedbacks/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remover", id: p.id, path }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setPrints((cur) => cur.filter((x) => x.path !== path));
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  async function salvar(aprovar = false) {
    setSalvando(true);
    setErro(null);
    try {
      const d = await fetch("/api/feedbacks/agendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, quando: p.quando, resumo: texto }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      if (aprovar) {
        // dez/2026: "Salvar e aprovar" — grava o texto e já marca como Aprovado (o mesmo da caixinha Aprovar)
        const v = await fetch("/api/feedbacks/verificar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: p.id, verificado: true }),
        }).then((r) => r.json());
        if (v.error) throw new Error(v.error);
      }
      setEditando(false);
      onSaved();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  if (!p.resumo && !editando) return null;
  return (
    <div className="mt-2 rounded-md bg-blue-500/5 p-2 text-[12px]" onClick={(e) => e.stopPropagation()}>
      {p.rotina ? (
        <div className="mb-1 text-[11px] font-semibold tracking-wide text-blue-700 uppercase dark:text-blue-300">
          {p.titulo?.includes("Relatório semanal") ? `📊 ${p.titulo.split("·").slice(1).join("·").trim()}` : `☀️ Rotina da manhã${p.titulo?.includes("·") ? ` · ${p.titulo.split("·").slice(1).join("·").trim()}` : ""}`}
        </div>
      ) : null}
      {editando ? (
        <>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onPaste={(e) => {
              const files = [...(e.clipboardData?.files ?? [])];
              if (files.some((f) => f.type.startsWith("image/"))) {
                e.preventDefault();
                void anexar(files);
              }
            }}
            rows={6}
            aria-label="Texto da mensagem"
            className="w-full rounded-md border border-zinc-300 bg-white p-2 text-[12px] dark:border-white/10 dark:bg-[#14223F]"
          />
          <div className="mt-1 flex gap-2">
            <button onClick={() => void salvar()} disabled={salvando || !texto.trim()} className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50">
              {salvando ? "Salvando…" : "Salvar"}
            </button>
            {p.verificado ? null : (
              <button onClick={() => void salvar(true)} disabled={salvando || !texto.trim()} className="rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
                {salvando ? "Salvando…" : "✓ Salvar e aprovar"}
              </button>
            )}
            <button onClick={() => { setEditando(false); setTexto(p.resumo ?? ""); }} className="text-xs text-zinc-500 hover:underline">
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <>
          {aberto && partesDaMensagem(p.resumo).length > 1 ? (
            <div className="flex flex-col gap-2">
              {partesDaMensagem(p.resumo).map((t, i, l) => (
                <div key={i} className="rounded-md border border-zinc-200 px-2 py-1.5 dark:border-white/10">
                  <div className="mb-0.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Mensagem {i + 1} de {l.length}{i === 0 && p.prints?.length ? ", com a imagem" : ""}</div>
                  <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">{t}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className={`whitespace-pre-wrap text-zinc-700 dark:text-zinc-300 ${aberto ? "" : "line-clamp-3"}`}>{p.resumo}</p>
          )}
          {aberto && p.dados ? <ConferenciaRelatorio d={p.dados} /> : null}
          <div className="mt-1 flex gap-3">
            <button onClick={() => setAberto((v) => !v)} className="text-xs text-blue-700 hover:underline dark:text-blue-300">
              {aberto ? "ver menos" : "ver tudo"}
            </button>
            <button onClick={() => setEditando(true)} className="text-xs text-blue-700 hover:underline dark:text-blue-300">
              editar
            </button>
          </div>
        </>
      )}
      {/* Etapa 359: prints — escolher arquivo ou colar (Ctrl+V) no texto quando estiver editando */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {prints.map((x) => (
          <div key={x.path} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={x.url} alt="Print anexado" className="h-14 w-14 rounded border border-zinc-300 object-cover dark:border-white/10" />
            <button
              onClick={() => void removerPrint(x.path)}
              aria-label="Tirar print"
              className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[11px] text-white"
            >
              ×
            </button>
          </div>
        ))}
        {/* Etapa 359: clique na área e cole o print (Ctrl+V). "escolher arquivo" fica de reserva. */}
        <div
          tabIndex={0}
          role="button"
          aria-label="Colar print (Ctrl+V)"
          onPaste={(e) => {
            const files = [...(e.clipboardData?.files ?? [])];
            if (files.some((f) => f.type.startsWith("image/"))) {
              e.preventDefault();
              void anexar(files);
            } else setErro("Não achei imagem pra colar — copie o print (Win+Shift+S) e cole de novo.");
          }}
          className="flex h-14 min-w-[11rem] flex-1 cursor-text flex-col items-center justify-center rounded border border-dashed border-zinc-400 px-2 text-center text-xs text-zinc-500 outline-none hover:bg-zinc-100 focus:border-blue-500 focus:bg-blue-500/10 focus:text-blue-700 dark:border-white/20 dark:hover:bg-white/5 dark:focus:text-blue-300"
        >
          {subindo != null ? (
            <span className="font-semibold">Subindo… {subindo}%</span>
          ) : (
            <>
              <span className="font-semibold">📋 Clique aqui e cole o print (Ctrl+V)</span>
              <label className="mt-0.5 cursor-pointer text-[11px] text-zinc-400 underline hover:text-blue-600" onClick={(e) => e.stopPropagation()}>
                ou escolher arquivo
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void anexar([...(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </label>
            </>
          )}
        </div>
      </div>
      {p.grupo ? <div className="mt-1 text-[11px] text-zinc-500">vai pro grupo: {p.grupo}</div> : null}
      {erro ? <div className="mt-1 text-xs text-red-600 dark:text-red-400">{erro}</div> : null}
    </div>
  );
}
type Coluna = "pendente" | "enviado" | "programado";

const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const diasDesde = (a: string, b: string) => {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
};
const fmtQuando = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return `${dia} às ${hora}`;
};

// quantos feedbacks o cliente precisa na semana
// Dez/2026: um feedback só por semana pra TODOS (o Relatório semanal de segunda) — a regra de 5 das sensíveis saiu.
export const metaSemana = (c: Pick<Cli, "priority" | "sensivel">) => (c.sensivel ? 1 : 1); // mantém a assinatura (outras telas chamam com o cliente)
// quantos já deviam ter saído até hoje (sensível: seg = 1, ter = 2 … sex = 5)
function liberados(meta: number, diaDaSemana: number) {
  if (meta < 5) return meta;
  return Math.min(5, diaDaSemana + 1);
}
const cat = (c: Cli) => {
  if (c.priority === "inauguracao") return 0;
  if (c.sensivel) return 1;
  return ({ critica: 2, alta: 3, media: 4, baixa: 5 } as Record<string, number>)[c.priority ?? ""] ?? 6;
};
const voltaEm = (feitos: number) => (feitos >= 1 && feitos < 5 ? "volta amanhã" : "");

// Etapa 359: marcador de "parar" do Enviar todos (lido dentro do laço de envio; fora do React de propósito)
const LOTE = { parar: false };
const loteParar = (v: boolean) => {
  LOTE.parar = v;
};
const loteParado = () => LOTE.parar;
const FB_PRIO_KEY = "fb_prio_filtro";
const FB_SENS_KEY = "fb_sens_filtro";

export default function FeedbackPage() {
  const { ui } = useEstr();
  const { options } = usePriorityOptions();
  const [board, setBoard] = useState<Board | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [limpandoRotina, setLimpandoRotina] = useState(false);
  const [geradas, setGeradas] = useState<Record<string, string>>({});
  const [geracaoLote, setGeracaoLote] = useState<GeracaoLote | null>(null);
  const pararGeracaoLote = useRef(false);
  const geracaoRodando = !!geracaoLote && !geracaoLote.concluido;
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null); // Etapa 347: quando o quadro foi atualizado
  // Etapa 348: há quanto tempo foi a última otimização de cada conta — a mesma do Acompanhamento (guardada neste
  // navegador pelo Atualizar do Acompanhamento; nenhuma busca nova na Meta)
  const [otim, setOtim] = useState<{ acts: AlertasServer["activities"]; failed: string[] } | null>(null);
  const [agora, setAgora] = useState(0);
  const [q, setQ] = useState("");
  // Etapa 357: filtros por prioridade e por sensível (guardados neste navegador). Só mexem nas colunas, não no contador.
  const [prioF, setPrioF] = useState("");
  const [soSens, setSoSens] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lê a escolha guardada ao abrir
      setPrioF(localStorage.getItem(FB_PRIO_KEY) ?? "");
      setSoSens(localStorage.getItem(FB_SENS_KEY) === "1");
    } catch {
      /* sem armazenamento */
    }
  }, []);
  function escolherPrio(v: string) {
    setPrioF(v);
    try {
      localStorage.setItem(FB_PRIO_KEY, v);
    } catch {
      /* só nesta sessão */
    }
  }
  function alternarSens() {
    const v = !soSens;
    setSoSens(v);
    try {
      localStorage.setItem(FB_SENS_KEY, v ? "1" : "");
    } catch {
      /* só nesta sessão */
    }
  }
  // Etapa 358: programados — tique de verificado (aprovado) e filtro Pré-aprovado / Aprovado
  const [progF, setProgF] = useState<"" | "pre" | "aprovado">("");
  const [ticando, setTicando] = useState<string | null>(null);
  const [abrir, setAbrir] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);

  // Dez/2026: Relatório semanal — contexto da semana (tópicos, vale pra todas as contas) e geração pelo botão
  const [contexto, setContexto] = useState("");
  const [contextoEm, setContextoEm] = useState<string | null>(null);
  const [salvandoCtx, setSalvandoCtx] = useState(false);
  const [relat, setRelat] = useState<{ rodando: boolean; criados: number; pulados: string[]; erros: string[]; msg: string } | null>(null);
  useEffect(() => {
    fetch("/api/estrategia/prefs?key=feedback_contexto_semana", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const v = d?.value as { texto?: string; em?: string } | null;
        if (v?.texto) {
          setContexto(v.texto);
          setContextoEm(v.em ?? null);
        }
      })
      .catch(() => undefined);
  }, []);
  const carregar = useCallback(async () => {
    try {
      const d = await fetch("/api/estrategia/feedback-board", { cache: "no-store" }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setBoard(d as Board);
      setAtualizadoEm(new Date());
      setAgora(Date.now());
      const c = readCache<AlertasServer>("estr_alertas_v1");
      setOtim(c?.data?.activities ? { acts: c.data.activities, failed: c.data.activitiesFailed ?? [] } : null);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);

  const ctxVelho = !!contextoEm && agora > 0 && contextoVencido(contextoEm, agora);
  async function salvarContexto() {
    setSalvandoCtx(true);
    setErro(null);
    try {
      const em = new Date().toISOString();
      const d = await fetch("/api/estrategia/prefs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "feedback_contexto_semana", value: { texto: contexto.trim(), em } }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setContextoEm(em);
      setAviso("Contexto da semana salvo. Entra nos relatórios gerados a partir de agora.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvandoCtx(false);
    }
  }
  async function gerarRelatoriosSemana() {
    const pular: string[] = [];
    let criados = 0;
    const pulados: string[] = [];
    const erros: string[] = [];
    setRelat({ rodando: true, criados: 0, pulados: [], erros: [], msg: "Gerando os relatórios…" });
    try {
      let estouros = 0;
      for (let volta = 0; volta < 250; volta++) {
        // dez/2026 (14/12): uma conta por chamada; se o servidor estourar o tempo (resposta que não é JSON), tenta de novo
        const txt = await fetch("/api/estrategia/relatorio-semanal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pular }),
        }).then((x) => x.text());
        let r: Record<string, unknown> & { error?: string; tentadas?: string[]; criados?: string[]; faltam?: number; parouNaIA?: boolean; parouNaMeta?: boolean };
        try {
          r = JSON.parse(txt);
        } catch {
          if (++estouros >= 5) throw new Error("o servidor demorou demais 5 vezes seguidas. Tente de novo em alguns minutos.");
          setRelat({ rodando: true, criados, pulados, erros, msg: `${criados} gerado(s). Uma conta demorou demais — tentando de novo…` });
          await new Promise((ok) => setTimeout(ok, 5_000));
          continue;
        }
        estouros = 0;
        if (r.error) throw new Error(r.error);
        pular.push(...((r.tentadas ?? []) as string[]));
        criados += (r.criados ?? []).length;
        pulados.push(...((r.pulados ?? []) as Array<{ cliente: string; motivo: string }>).map((x) => `${x.cliente} (${x.motivo})`));
        erros.push(...((r.erros ?? []) as Array<{ cliente: string; erro: string }>).map((x) => `${x.cliente}: ${x.erro}`));
        if (r.parouNaIA) {
          setRelat({ rodando: true, criados, pulados, erros, msg: `${criados} gerado(s). A IA grátis pediu uma pausa (limite por minuto) — continuando em 1 minuto…` });
          await new Promise((ok) => setTimeout(ok, 60_000));
          continue;
        }
        if (r.parouNaMeta) {
          setRelat({ rodando: true, criados, pulados, erros, msg: `${criados} gerado(s). A Meta pediu uma pausa (limite de chamadas) — continuando em 3 minutos…` });
          await new Promise((ok) => setTimeout(ok, 180_000));
          continue;
        }
        setRelat({ rodando: true, criados, pulados, erros, msg: `${criados} gerado(s)… faltam ${r.faltam ?? 0}` });
        if (!r.faltam) break;
      }
      setRelat({ rodando: false, criados, pulados, erros, msg: criados ? `${criados} relatório(s) prontos em Programados pra revisar.` : "Nenhum relatório novo (as contas já tinham o desta semana ou foram puladas)." });
      void carregar();
    } catch (e) {
      setRelat({ rodando: false, criados, pulados, erros, msg: `Parou: ${(e as Error).message}` });
    }
  }


  async function limparMensagensAutomaticas() {
    setLimpandoRotina(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch("/api/feedbacks/limpar-rotina", { method: "POST" });
      const d = (await r.json()) as { error?: string; removidas?: number };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível limpar as mensagens automáticas.");
      await carregar();
      setAviso(`${d.removidas ?? 0} mensagens automáticas removidas. Os clientes voltaram para Pendentes.`);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setLimpandoRotina(false);
    }
  }

  async function gerarTodasPendentes(lista: Array<{ c: Cli }>) {
    if (lista.length === 0 || geracaoRodando) return;
    const alvos = lista.map((x) => x.c);
    pararGeracaoLote.current = false;
    setGeradas((anteriores) => {
      const atualizadas = { ...anteriores };
      for (const cliente of alvos) delete atualizadas[cliente.id];
      return atualizadas;
    });
    const erros: string[] = [];
    let processados = 0;
    let interrompido = false;
    setGeracaoLote({ processados, total: alvos.length, atual: alvos[0].name, erros: [], concluido: false, interrompido: false });

    for (let i = 0; i < alvos.length; i++) {
      if (pararGeracaoLote.current) {
        interrompido = true;
        break;
      }
      const cliente = alvos[i];
      setGeracaoLote({ processados, total: alvos.length, atual: cliente.name, erros: [...erros], concluido: false, interrompido: false });
      try {
        const r = await fetch("/api/feedbacks/gerar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ad_account_id: cliente.id }),
        });
        const d = (await r.json().catch(() => ({}))) as { error?: string; feedback?: string };
        const texto = String(d.feedback ?? "").trim();
        if (!r.ok || d.error || !texto) throw new Error(d.error ?? "A IA não devolveu a mensagem.");
        setGeradas((anteriores) => ({ ...anteriores, [cliente.id]: texto }));
      } catch (e) {
        erros.push(`${cliente.name}: ${(e as Error).message}`);
      }
      processados++;
    }

    interrompido ||= pararGeracaoLote.current && processados < alvos.length;
    setGeracaoLote({ processados, total: alvos.length, atual: null, erros, concluido: true, interrompido });
  }

  function cancelarGeracaoLote() {
    pararGeracaoLote.current = true;
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga do quadro ao abrir
    void carregar();
    const h = () => void carregar();
    window.addEventListener("feedbacks:changed", h);
    return () => window.removeEventListener("feedbacks:changed", h);
  }, [carregar]);

  const diaDaSemana = board ? diasDesde(board.segunda, board.hoje) : 0; // 0 = segunda … 6 = domingo

  const itens = (() => {
    if (!board) return [];
    const enviadosPor = new Map<string, string[]>();
    const manualEm = new Set<string>(); // sent_at dos enviados na mão (botão "Enviei manualmente")
    for (const e of board.enviados) {
      enviadosPor.set(e.ad_account_id, [...(enviadosPor.get(e.ad_account_id) ?? []), e.sent_at]);
      if (e.manual) manualEm.add(`${e.ad_account_id}|${e.sent_at}`);
    }
    const progPor = new Map<string, Prog>();
    for (const p of board.programados) {
      const cur = progPor.get(p.ad_account_id);
      if (!cur || p.quando < cur.quando) progPor.set(p.ad_account_id, p);
    }
    return board.clientes
      .filter((c) => matchesResp(ui.resp, c.responsible))
      .map((c) => {
        const meta = metaSemana(c);
        const envios = (enviadosPor.get(c.id) ?? []).sort();
        const feitos = Math.min(envios.length, meta);
        const prog = progPor.get(c.id) ?? null;
        const coluna: Coluna = prog ? "programado" : envios.length < liberados(meta, diaDaSemana) ? "pendente" : "enviado";
        const ultimo = envios[envios.length - 1] ?? null;
        return { c, meta, feitos, ultimo, ultimoManual: !!ultimo && manualEm.has(`${c.id}|${ultimo}`), prog, coluna };
      });
  })();

  // contador da semana (sempre com todos os clientes do responsável escolhido, sem a pesquisa)
  const total = itens.reduce((n, x) => n + x.meta, 0);
  const feitos = itens.reduce((n, x) => n + x.feitos, 0);
  const pct = total ? Math.round((feitos / total) * 100) : 0;
  const listaPendentes = itens.filter((x) => x.coluna === "pendente");
  const pendentesHoje = listaPendentes.length;

  const colunas = (() => {
    const t = flat(q).split(/\s+/).filter(Boolean);
    const vis = itens.filter(
      (x) =>
        t.every((w) => flat(`${x.c.name} ${x.c.responsible ?? ""}`).includes(w)) &&
        (!prioF || (prioF === "sem" ? !x.c.priority : x.c.priority === prioF)) &&
        (!soSens || x.c.sensivel),
    );
    const of = (k: Coluna) => vis.filter((x) => x.coluna === k);
    return {
      pendente: of("pendente").sort((a, b) => cat(a.c) - cat(b.c) || a.c.name.localeCompare(b.c.name, "pt-BR")),
      enviado: of("enviado").sort((a, b) => (b.ultimo ?? "").localeCompare(a.ultimo ?? "")),
      programado: of("programado")
        .filter((x) => !progF || (progF === "aprovado" ? !!x.prog?.verificado : !x.prog?.verificado))
        .sort((a, b) => (a.prog?.quando ?? "").localeCompare(b.prog?.quando ?? "")),
      // Etapa 359: programados com os filtros da tela, mas sem o Pré-aprovado/Aprovado (contadores e "Enviar")
      progBase: of("programado").sort((a, b) => (a.prog?.quando ?? "").localeCompare(b.prog?.quando ?? "")),
    };
  })();

  async function verificar(id: string, verificado: boolean) {
    setTicando(id);
    // muda na hora na tela; se o servidor recusar, volta
    setBoard((b) => (b ? { ...b, programados: b.programados.map((p) => (p.id === id ? { ...p, verificado } : p)) } : b));
    try {
      const d = await fetch("/api/feedbacks/verificar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, verificado }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
    } catch (e) {
      setBoard((b) => (b ? { ...b, programados: b.programados.map((p) => (p.id === id ? { ...p, verificado: !verificado } : p)) } : b));
      setErro((e as Error).message);
    }
    setTicando(null);
  }

  // Etapa 359: a Rotina da manhã só sai no clique
  const [enviando, setEnviando] = useState<string | null>(null);

  // Dez/2026: "Refazer pendentes" — a IA reescreve o texto dos Relatórios semanais ainda não aprovados, um por vez
  // (a imagem fica como está). Pausa sozinha quando a IA grátis pede (limite por minuto).
  const [refazendo, setRefazendo] = useState<{ feitos: number; total: number; atual: string; erros: string[]; fim?: boolean } | null>(null);
  function pararRefazerAgora() {
    PARAR_REFAZER.v = true;
  }
  async function refazerPendentes(itens: Array<{ id: string; nome: string }>) {
    if (!itens.length) return;
    if (!window.confirm(`A IA vai reescrever o texto de ${itens.length} relatório(s) pendente(s). O texto atual (e o que você editou neles) será substituído. Continuar?`)) return;
    PARAR_REFAZER.v = false;
    const erros: string[] = [];
    for (let i = 0; i < itens.length; i++) {
      if (PARAR_REFAZER.v) break;
      const it = itens[i];
      setRefazendo({ feitos: i, total: itens.length, atual: it.nome, erros: [...erros] });
      let ok = false;
      for (let tentativa = 1; tentativa <= 4 && !ok && !PARAR_REFAZER.v; tentativa++) {
        const txt = await fetch("/api/estrategia/relatorio-semanal/revisar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: it.id, acao: "refazer", soTexto: true }),
        }).then((r) => r.text()).catch(() => "");
        let d: { error?: string } | null = null;
        try { d = JSON.parse(txt); } catch { d = null; }
        if (d && !d.error) { ok = true; break; }
        const msg = d?.error ?? "o servidor demorou demais";
        if (tentativa < 4 && /limite|429|demorou/i.test(msg)) {
          setRefazendo({ feitos: i, total: itens.length, atual: `${it.nome} (a IA pediu uma pausa, continuando em 1 minuto…)`, erros: [...erros] });
          await new Promise((r) => setTimeout(r, 60_000));
          continue;
        }
        erros.push(`${it.nome}: ${msg}`);
        break;
      }
    }
    setRefazendo((r) => ({ feitos: r?.total ?? itens.length, total: r?.total ?? itens.length, atual: "", erros, fim: true }));
    void carregar();
  }
  async function enviarAgora(id: string, nome: string) {
    if (!window.confirm(`Enviar agora a mensagem pro grupo de ${nome}?`)) return;
    setEnviando(id);
    try {
      const d = await fetch("/api/feedbacks/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      await carregar();
    } catch (e) {
      setErro(`${nome}: ${(e as Error).message}`);
    }
    setEnviando(null);
  }

  // Etapa 359: "Enviar todos" — manda, um por vez e com alguns segundos entre um grupo e outro, as mensagens da Rotina
  // que estão na coluna Programados (respeita os filtros da tela). A aba precisa ficar aberta até terminar.
  const [lote, setLote] = useState<{ feitos: number; total: number; erros: string[] } | null>(null);
  function pararEnvio() {
    loteParar(true);
  }
  async function enviarTodos(lista: Array<{ id: string; nome: string }>) {
    if (lista.length === 0) return;
    if (!window.confirm(`Enviar agora ${lista.length} mensage${lista.length === 1 ? "m" : "ns"} da Rotina, uma por vez?\nDeixe esta aba aberta até terminar.`)) return;
    loteParar(false);
    const erros: string[] = [];
    setLote({ feitos: 0, total: lista.length, erros });
    for (let i = 0; i < lista.length; i++) {
      if (loteParado()) break;
      const item = lista[i];
      try {
        const d = await fetch("/api/feedbacks/enviar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id }),
        }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
      } catch (e) {
        erros.push(`${item.nome}: ${(e as Error).message}`);
      }
      setLote({ feitos: i + 1, total: lista.length, erros: [...erros] });
      if (i < lista.length - 1 && !loteParado()) await new Promise((r) => setTimeout(r, 4000 + Math.floor(Math.random() * 3000)));
    }
    await carregar();
    setLote((l) => (l ? { ...l, total: l.feitos } : l));
    if (erros.length) setErro(`Não foram: ${erros.join(" · ")}`);
    setTimeout(() => setLote(null), 6000);
  }

  // Dez/2026: "Enviei manualmente" — o feedback saiu por fora do Hub; só registra como enviado (não manda nada).
  const [marcando, setMarcando] = useState<string | null>(null);
  async function enviadoManual(c: Cli, progId?: string) {
    setMarcando(c.id);
    try {
      const d = await fetch("/api/feedbacks/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(progId ? { id: progId } : { ad_account_id: c.id, client_name: c.name }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      await carregar();
    } catch (e) {
      setErro(`${c.name}: ${(e as Error).message}`);
    }
    setMarcando(null);
  }

  async function cancelar(id: string) {
    setCancelando(id);
    try {
      await fetch(`/api/feedbacks/agendar?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
    setCancelando(null);
  }

  const COLS: Array<{ k: Coluna; titulo: string; vazio: string; cor: string }> = [
    { k: "pendente", titulo: "Pendentes", vazio: "Nenhum feedback pendente 🎉", cor: "text-amber-600 dark:text-amber-400" },
    { k: "enviado", titulo: "Enviados", vazio: "Nenhum feedback enviado ainda nesta semana", cor: "text-emerald-600 dark:text-emerald-400" },
    { k: "programado", titulo: "Programados", vazio: "Nenhum envio programado", cor: "text-blue-600 dark:text-blue-400" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Feedback"
        sub={`Feedbacks dos clientes nesta semana${
          board ? ` (${board.segunda.slice(8, 10)}/${board.segunda.slice(5, 7)} a ${(() => {
            const [y, m, d] = board.segunda.split("-").map(Number);
            const dom = new Date(Date.UTC(y, m - 1, d + 6));
            return `${String(dom.getUTCDate()).padStart(2, "0")}/${String(dom.getUTCMonth() + 1).padStart(2, "0")}`;
          })()})` : ""
        } · ${atualizadoEm ? `atualizado às ${atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "carregando…"} · clique no cliente para escrever e enviar`}
      >
        <Btn
          primary
          onClick={() => void gerarTodasPendentes(listaPendentes)}
          disabled={!board || pendentesHoje === 0 || geracaoRodando}
          title="Prepara uma sugestão para cada pendente do responsável selecionado. Os textos ficam nos cartões para revisão e nada é enviado."
        >
          {geracaoLote && !geracaoLote.concluido ? `Gerando ${Math.min(geracaoLote.processados + 1, geracaoLote.total)}/${geracaoLote.total}…` : `✨ Gerar pendentes (${pendentesHoje})`}
        </Btn>
        <Btn
          primary
          onClick={() => void gerarRelatoriosSemana()}
          disabled={!!relat?.rodando}
          title="Gera o relatório da semana fechada de cada cliente (o mesmo da madrugada de segunda). Fica em Programados pra revisar; nada é enviado. Quem já tem o desta semana é pulado."
        >
          {relat?.rodando ? "📊 Gerando…" : "📊 Gerar relatórios da semana"}
        </Btn>
        <Btn onClick={() => void limparMensagensAutomaticas()} disabled={limpandoRotina}>
          {limpandoRotina ? "Limpando…" : "Remover mensagens automáticas"}
        </Btn>
        <Btn onClick={() => void carregar()}>↻ Atualizar</Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 p-4 lg:p-6">
        {/* Dez/2026: contexto da semana pro Relatório semanal */}
        <Card className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Contexto da semana · relatório de segunda</div>
              <div className="mt-0.5 text-xs text-zinc-500">
                Escreva em tópicos, vale pra todas as contas. A IA encaixa no relatório gerado na madrugada de segunda.{" "}
                {contextoEm ? (
                  <span className={ctxVelho ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>
                    Salvo em {new Date(contextoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    {ctxVelho ? " · é de outra semana, não vai ser usado" : ""}
                  </span>
                ) : (
                  <span>Ainda não escrito.</span>
                )}
              </div>
            </div>
            <Btn small primary onClick={() => void salvarContexto()} disabled={salvandoCtx || !contexto.trim()}>{salvandoCtx ? "Salvando…" : "Salvar contexto"}</Btn>
          </div>
          <textarea
            value={contexto}
            onChange={(e) => setContexto(e.target.value)}
            rows={3}
            placeholder={"• Metade de dezembro, período forte de vendas\n• Vamos intensificar o investimento"}
            aria-label="Contexto da semana"
            className="mt-2 w-full rounded-lg border border-zinc-300 bg-white p-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
          />
          {relat ? (
            <div className={`mt-2 text-xs ${relat.rodando ? "text-blue-700 dark:text-blue-300" : "text-zinc-600 dark:text-zinc-300"}`} role="status">
              {relat.msg}
              {!relat.rodando && relat.pulados.length ? <div className="mt-1 text-zinc-500">Pulados: {relat.pulados.join(" · ")}</div> : null}
              {!relat.rodando && relat.erros.length ? <div className="mt-1 text-red-600 dark:text-red-400">Erros: {relat.erros.join(" · ")}</div> : null}
            </div>
          ) : null}
        </Card>

        {/* contador da semana */}
        <Card className="p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                Feedbacks da semana
                {atualizadoEm ? <span className="ml-2 font-normal normal-case">· atualizado às {atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span> : null}
              </div>
              <div className="mt-0.5 text-2xl font-bold tabular-nums">
                {pct}% <span className="text-sm font-medium text-zinc-500">· {feitos} de {total} feitos · faltam {Math.max(0, total - feitos)}</span>
              </div>
            </div>
            <div className="text-right text-xs text-zinc-500">
              <div>
                <b className="text-amber-600 dark:text-amber-400">{pendentesHoje}</b> pendente{pendentesHoje === 1 ? "" : "s"} agora
              </div>
              <div>1 feedback por cliente na semana (o relatório de segunda) · zera toda segunda à meia-noite</div>
            </div>
          </div>
          <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-emerald-500" : "bg-blue-600"}`} style={{ width: `${pct}%` }} />
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-2">
          {aviso ? <span role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{aviso}</span> : null}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Pesquisar cliente ou gestor…"
            aria-label="Pesquisar cliente ou gestor"
            className="h-8 w-64 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]"
          />
          <select
            value={prioF}
            onChange={(e) => escolherPrio(e.target.value)}
            aria-label="Filtrar por prioridade"
            className="h-8 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
          >
            <option value="">Todas as prioridades</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
            <option value="sem">Sem prioridade</option>
          </select>
          <button
            type="button"
            onClick={alternarSens}
            aria-pressed={soSens}
            title="Mostra só as contas marcadas como sensíveis na ficha do cliente"
            className={`h-8 rounded-lg border px-2.5 text-sm font-medium ${
              soSens
                ? "border-fuchsia-500 bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300"
                : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/5"
            }`}
          >
            ⚠ Só sensíveis
          </button>
          {prioF || soSens ? (
            <button
              type="button"
              onClick={() => {
                escolherPrio("");
                if (soSens) alternarSens();
              }}
              className="h-8 px-1 text-xs text-zinc-500 hover:underline"
            >
              limpar filtros
            </button>
          ) : null}
          {erro ? <span className="text-xs text-red-600">{erro}</span> : null}
        </div>

        {board == null && !erro ? <p className="text-sm text-zinc-500">Carregando…</p> : null}

        <div className="grid gap-3 md:grid-cols-3">
          {COLS.map((col) => {
            const list = colunas[col.k];
            return (
              <section key={col.k} className="flex min-h-40 flex-col rounded-xl border border-zinc-200 bg-white/60 dark:border-white/10 dark:bg-white/[0.02]">
                <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-white/10">
                  <span className={`text-sm font-semibold ${col.cor}`}>{col.titulo}</span>
                  {col.k === "programado" ? (
                    <div className="flex overflow-hidden rounded-md border border-zinc-300 text-xs dark:border-white/10" role="group" aria-label="Filtrar programados">
                      {(
                        [
                          ["", "Todos", colunas.progBase.length],
                          ["pre", "Pendentes", colunas.progBase.filter((x) => !x.prog?.verificado).length],
                          ["aprovado", "Aprovados", colunas.progBase.filter((x) => !!x.prog?.verificado).length],
                        ] as const
                      ).map(([k, label, n]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setProgF(k)}
                          aria-pressed={progF === k}
                          className={`px-2 py-0.5 font-medium ${progF === k ? "bg-blue-600 text-white" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"}`}
                        >
                          {label} <b className="tabular-nums">{n}</b>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {col.k === "programado"
                    ? (() => {
                        const rotinasDe = (arr: typeof list) => arr.filter((x) => x.prog?.rotina).map((x) => ({ id: x.prog!.id, nome: x.c.name }));
                        const todas = rotinasDe(colunas.progBase);
                        const aprovadas = rotinasDe(colunas.progBase.filter((x) => !!x.prog?.verificado));
                        if (lote)
                          return (
                            <span className="ml-auto flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              {lote.feitos < lote.total ? `Enviando ${lote.feitos + 1} de ${lote.total}…` : `✓ ${lote.feitos} enviada${lote.feitos === 1 ? "" : "s"}`}
                              {lote.feitos < lote.total ? (
                                <button onClick={pararEnvio} className="font-normal text-zinc-500 hover:text-red-600 hover:underline">
                                  parar
                                </button>
                              ) : null}
                            </span>
                          );
                        const pendRel = colunas.progBase
                          .filter((x) => x.prog && !x.prog.verificado && (x.prog.titulo ?? "").includes("Relatório semanal"))
                          .map((x) => ({ id: x.prog!.id, nome: x.c.name }));
                        if (refazendo && !refazendo.fim)
                          return (
                            <span className="ml-auto flex items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
                              Reescrevendo {refazendo.feitos + 1} de {refazendo.total}: {refazendo.atual}
                              <button onClick={pararRefazerAgora} className="font-normal text-zinc-500 hover:text-red-600 hover:underline">
                                parar
                              </button>
                            </span>
                          );
                        return todas.length > 0 ? (
                          <span className="ml-auto flex items-center gap-1.5">
                            {refazendo?.fim ? (
                              <span title={refazendo.erros.join("\n") || undefined} className={`text-xs font-medium ${refazendo.erros.length ? "text-amber-600 dark:text-amber-400" : "text-violet-700 dark:text-violet-300"}`}>
                                ✓ textos refeitos{refazendo.erros.length ? ` · ${refazendo.erros.length} com erro` : ""}
                              </span>
                            ) : null}
                            {pendRel.length ? (
                              <button
                                onClick={() => void refazerPendentes(pendRel)}
                                title="A IA reescreve o texto dos Relatórios semanais que ainda não foram aprovados (a imagem continua a mesma)"
                                className="rounded-md border border-violet-500 px-2 py-0.5 text-xs font-semibold text-violet-700 hover:bg-violet-500/10 dark:text-violet-300"
                              >
                                ✨ Refazer pendentes ({pendRel.length})
                              </button>
                            ) : null}
                            <button
                              onClick={() => void enviarTodos(aprovadas)}
                              disabled={aprovadas.length === 0}
                              title="Manda só as mensagens da Rotina marcadas como Aprovado (com os filtros da tela), uma por vez"
                              className="rounded-md border border-emerald-600 px-2 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-40 dark:text-emerald-300"
                            >
                              Enviar aprovados ({aprovadas.length})
                            </button>
                            <button
                              onClick={() => void enviarTodos(todas)}
                              title="Manda todas as mensagens da Rotina desta coluna — pré-aprovadas e aprovadas (com os filtros da tela), uma por vez"
                              className="rounded-md bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Enviar todos ({todas.length})
                            </button>
                          </span>
                        ) : null;
                      })()
                    : null}
                  <span className={`${col.k === "programado" ? "" : "ml-auto "}rounded-md bg-zinc-100 px-1.5 text-xs font-semibold tabular-nums dark:bg-white/10`}>{list.length}</span>
                </header>
                {col.k === "pendente" && geracaoLote ? (
                  <div className="border-b border-zinc-200 px-3 py-2 text-xs dark:border-white/10">
                    <p role="status" className="flex flex-wrap items-center gap-2 text-zinc-600 dark:text-zinc-300">
                      {geracaoLote.concluido ? (
                        <>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {geracaoLote.interrompido ? "Geração pausada" : "Geração concluída"}: {Math.max(0, geracaoLote.processados - geracaoLote.erros.length)} mensagens preparadas de {geracaoLote.total}.
                          </span>
                        </>
                      ) : (
                        <span>Gerando para {geracaoLote.atual}… nenhuma mensagem será enviada.</span>
                      )}
                      {!geracaoLote.concluido ? <button type="button" onClick={cancelarGeracaoLote} className="font-medium text-red-600 hover:underline dark:text-red-300">Parar após a atual</button> : null}
                    </p>
                    {geracaoLote.erros.length ? (
                      <details className="mt-1 text-amber-700 dark:text-amber-300">
                        <summary className="cursor-pointer font-medium">{geracaoLote.erros.length} conta(s) com erro</summary>
                        <ul className="mt-1 list-inside list-disc space-y-0.5">
                          {geracaoLote.erros.map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2 lg:max-h-[calc(100vh-20rem)]">
                  {list.length === 0 && board ? <p className="py-6 text-center text-xs text-zinc-400">{col.vazio}</p> : null}
                  {list.map((x) => {
                    const prio = x.c.priority ? options.find((o) => o.id === x.c.priority) : undefined;
                    const clicavel = col.k !== "programado" && !(col.k === "pendente" && geracaoRodando);
                    return (
                      <article
                        key={x.c.id}
                        onClick={clicavel ? () => setAbrir(x.c.id) : undefined}
                        className={`rounded-lg border p-2.5 shadow-sm transition-colors ${
                          clicavel ? "cursor-pointer hover:border-blue-400" : ""
                        } ${
                          col.k === "pendente"
                            ? "border-amber-500/40 bg-white dark:bg-[#14223F]"
                            : col.k === "enviado"
                              ? "border-zinc-200 bg-white opacity-80 dark:border-white/10 dark:bg-[#14223F]"
                              : "border-blue-500/40 bg-white dark:bg-[#14223F]"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {/* Etapa 359: o nome abre a conta no Gerenciador de Anúncios (não abre o card) */}
                          <a
                            href={adsManagerUrl(x.c.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title="Abrir no Gerenciador de Anúncios"
                            className="group flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                          >
                            <span className="truncate">{x.c.name}</span>
                            <span aria-hidden className="shrink-0 text-xs font-normal text-zinc-400 group-hover:text-blue-600 dark:group-hover:text-blue-400">↗</span>
                          </a>
                          {x.meta > 1 ? (
                            <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums dark:bg-white/10" title="Feedbacks feitos nesta semana">
                              {x.feitos}/{x.meta}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                          {prio ? (
                            <span className="rounded px-1.5 py-0.5 font-semibold" style={{ color: prio.color, backgroundColor: `${prio.color}22` }}>
                              ● {prio.label}
                            </span>
                          ) : null}
                          {x.c.sensivel ? (
                            <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 font-bold text-fuchsia-700 dark:text-fuchsia-300" title="Conta sensível (marcada na ficha do cliente)">
                              ⚠ Sensível
                            </span>
                          ) : null}
                          {x.c.responsible ? <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-medium dark:bg-white/10">👤 {x.c.responsible}</span> : null}
                          {otim ? (
                            <span className="ml-auto inline-flex items-center gap-1 text-zinc-500" title="Última otimização do gestor (a mesma do Acompanhamento)">
                              otimização
                              <Otimizacao acts={otim.acts[x.c.id] ?? (otim.failed.includes(x.c.id) ? undefined : [])} failed={otim.failed.includes(x.c.id)} now={agora} />
                            </span>
                          ) : null}
                        </div>
                        {col.k === "pendente" && geradas[x.c.id] ? (
                          <div className="mt-2 rounded-md border border-violet-500/25 bg-violet-500/5 px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                            <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">Sugestão da IA · pronta para revisar</p>
                            <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-xs text-zinc-600 dark:text-zinc-300">{geradas[x.c.id]}</p>
                            <button type="button" onClick={() => setAbrir(x.c.id)} disabled={geracaoRodando} className="mt-1 text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300">Abrir e editar</button>
                          </div>
                        ) : null}
                        {col.k === "pendente" ? (
                          <div className="mt-2 flex justify-end">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void enviadoManual(x.c);
                              }}
                              disabled={marcando === x.c.id || geracaoRodando}
                              title="Já mandei esse feedback por fora do Hub — só marcar como enviado (não manda nada pro cliente)"
                              className="rounded-md border border-emerald-600/60 px-2 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50 dark:text-emerald-300"
                            >
                              {marcando === x.c.id ? "Marcando…" : "✓ Enviei manualmente"}
                            </button>
                          </div>
                        ) : null}
                        {col.k === "enviado" && x.ultimo ? (
                          <div className="mt-1.5 text-xs text-zinc-500">
                            ✓ {x.ultimoManual ? "enviado manualmente" : "enviado"} {fmtQuando(x.ultimo)}
                            {x.feitos < x.meta ? <b className="ml-1 text-amber-600 dark:text-amber-400">· {voltaEm(x.feitos)}</b> : null}
                          </div>
                        ) : null}
                        {col.k === "programado" && x.prog ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                            {x.prog.rotina ? (
                              <span className="font-semibold text-blue-700 dark:text-blue-300" title="A Rotina da manhã não sai sozinha: só no botão Enviar">✋ aguardando envio</span>
                            ) : (
                              <span className="font-semibold text-blue-700 dark:text-blue-300">🕒 {fmtQuando(x.prog.quando)}</span>
                            )}
                            {/* Etapa 358: tique de verificado — sem tique = pré-aprovado */}
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                                x.prog.verificado ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              }`}
                              title={x.prog.verificado ? "Verificado — clique pra voltar a pré-aprovado" : "Marque depois de ler e conferir a mensagem"}
                            >
                              <input
                                type="checkbox"
                                checked={!!x.prog.verificado}
                                disabled={ticando === x.prog.id}
                                onChange={(e) => void verificar(x.prog!.id, e.target.checked)}
                                className="h-3.5 w-3.5 accent-emerald-600"
                              />
                              {x.prog.verificado ? "Aprovado" : "Aprovar"}
                            </label>
                            {x.prog.rotina ? (
                              <button
                                onClick={() => void enviarAgora(x.prog!.id, x.c.name)}
                                disabled={enviando === x.prog.id}
                                className="ml-auto rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {enviando === x.prog.id ? "Enviando…" : "Enviar"}
                              </button>
                            ) : null}
                            <button
                              onClick={() => void enviadoManual(x.c, x.prog!.id)}
                              disabled={marcando === x.c.id}
                              title="Já mandei essa mensagem por fora do Hub — tira da fila e marca como enviado (não manda nada pro cliente)"
                              className={`${x.prog.rotina ? "" : "ml-auto "}rounded border border-emerald-600/60 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50 dark:text-emerald-300`}
                            >
                              {marcando === x.c.id ? "Marcando…" : "Enviei manualmente"}
                            </button>
                            <button
                              onClick={() => void cancelar(x.prog!.id)}
                              disabled={cancelando === x.prog.id}
                              className={`text-zinc-500 hover:text-red-600 hover:underline disabled:opacity-50`}
                            >
                              {cancelando === x.prog.id ? "cancelando…" : "cancelar"}
                            </button>
                          </div>
                        ) : null}
                        {col.k === "programado" && x.prog ? <MensagemProgramada key={`${x.prog.id}${x.prog.resumo ?? ""}${(x.prog.prints ?? []).map((i) => i.path).join("|")}`} /* dez/2026: imagem nova (ex.: gráfico do relatório) aparece no Atualizar */ p={x.prog} onSaved={() => void carregar()} /> : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {abrir ? (
        <NovoFeedbackPrint
          key={abrir}
          clienteId={abrir}
          enviarAqui
          initialText={geradas[abrir]}
          onClose={() => {
            setAbrir(null);
            void carregar();
          }}
          onCreated={() => {
            setAbrir(null);
            void carregar();
          }}
        />
      ) : null}
    </div>
  );
}
