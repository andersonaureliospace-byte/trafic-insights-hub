"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  EXAMES, NENHUMA, ORDEM_STATUS, aderiu, disseNao, exameDe, mesmoExame, obsDaEquipe, statusDe, statusLabel, temOutra,
  type ContaAdesao, type DadosAdesao, type Escolha, type Exame, type ExameId, type Promo, type StatusId,
} from "@/lib/estrategia/adesao";
import { CampoExame } from "./adesao-exame";
import { LinkExterno } from "./adesao-link";
import { LojasProprias } from "./adesao-lojas";
import { JanelaCampanha, postAdesao, type ModoEnvio } from "./adesao-campanha";
import { PageHeader, useEstr } from "./shell";
import { matchesResp } from "./use-carteira";
import { Btn, Pill } from "./ui";

// Dez/2026: Adesão das ofertas do mês. Quantas contas aderiram a cada promoção, quem não respondeu e a frase do cliente.
// A IA marca sozinha; aqui dá pra corrigir. É um quadro só: cada campanha nova zera tudo.

const SEM_RESP = "Sem responsável";
const TOM: Record<StatusId, "ok" | "warn" | "bad" | "info" | "off"> = {
  todas: "ok", todas_outras: "ok", algumas: "info", outras: "info", nao: "bad", conferir: "warn", sem_resposta: "warn", na_fila: "off", nao_enviado: "off",
};
const COR: Record<"ok" | "warn" | "bad" | "info" | "off", string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  info: "text-blue-600 dark:text-blue-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-red-600 dark:text-red-400",
  off: "text-zinc-500 dark:text-zinc-400",
};
const ESCOLHA: Record<Escolha, { label: string; cor: string }> = {
  sim: { label: "Sim", cor: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  adaptada: { label: "Parcial", cor: "bg-blue-500/12 text-blue-700 dark:text-blue-300" },
  nao: { label: "Não", cor: "bg-red-500/12 text-red-700 dark:text-red-300" },
};
const COR_EXAME: Record<ExameId, string> = { valor: COR.ok, falta: COR.warn, nao: COR.bad, vazio: COR.off };
const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const pct = (n: number, t: number) => (t ? `${Math.round((n / t) * 100)}%` : "0%");
const diaMes = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : "");
const diaHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

interface Item {
  c: ContaAdesao;
  st: StatusId;
}
interface Filtro {
  key: string;
  label: string;
  ok: (i: Item) => boolean;
}

export function AdesaoPage() {
  const { ui, role } = useEstr();
  const [dados, setDados] = useState<DadosAdesao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const [janela, setJanela] = useState<ModoEnvio | null>(null);
  const [lendo, setLendo] = useState(false);
  const [lojas, setLojas] = useState(false);
  const [perguntar, setPerguntar] = useState<string | null>(null); // conta que acabou de virar "Não": foca o campo da promoção
  const [link, setLink] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const d = (await fetch("/api/estrategia/adesao", { cache: "no-store" }).then((r) => r.json())) as DadosAdesao & { error?: string };
      if (d.error) throw new Error(d.error);
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga ao abrir
    void carregar();
  }, [carregar]);

  const promos = useMemo(() => dados?.campanha?.promos ?? [], [dados]);
  const itens = useMemo<Item[]>(
    () => (dados?.contas ?? []).filter((c) => role === "gestor" || matchesResp(ui.resp, c.responsavel)).map((c) => ({ c, st: statusDe(c.adesao, promos) })),
    [dados, promos, ui.resp, role],
  );
  const naFila = itens.some((i) => i.st === "na_fila");
  const esperando = naFila || itens.some((i) => i.st === "sem_resposta" || i.st === "conferir");
  // 30/12/2026: com a tela aberta, lê os grupos a cada 1 minuto (o cliente responde e aparece aqui sem esperar a batida de
  // 15 min). A IA só é chamada quando tem mensagem nova. O gestor não lê: só recarrega.
  const mesAberto = dados?.mes;
  const leSozinha = !!dados?.podeEnviar && !!mesAberto && itens.some((i) => i.st === "sem_resposta" || (i.st === "conferir" && !!i.c.adesao?.enviado_em));
  const lendoRef = useRef(false);
  useEffect(() => {
    if (!esperando) return;
    const recarregar = setInterval(() => document.visibilityState === "visible" && void carregar(), naFila ? 20_000 : 60_000);
    return () => clearInterval(recarregar);
  }, [esperando, naFila, carregar]);
  useEffect(() => {
    if (!leSozinha) return;
    const ler = async () => {
      if (lendoRef.current || document.visibilityState !== "visible") return;
      lendoRef.current = true;
      try {
        const x = await postAdesao<{ marcados: number }>({ acao: "conferir", mes: mesAberto });
        if (x.marcados) await carregar();
      } catch {} // silencioso: a batida de 15 min continua lendo, e o botão "Ler respostas agora" mostra o erro
      lendoRef.current = false;
    };
    const primeira = setTimeout(() => void ler(), 2_000);
    const t = setInterval(() => void ler(), 60_000);
    return () => {
      clearTimeout(primeira);
      clearInterval(t);
    };
  }, [leSozinha, mesAberto, carregar]);

  const q = flat(busca).split(/\s+/).filter(Boolean);
  const vis = itens
    .filter((i) => (!filtro || filtro.ok(i)) && q.every((t) => flat(`${i.c.nome} ${i.c.responsavel ?? ""}`).includes(t)))
    .sort((a, b) => peso(a.st) - peso(b.st) || a.c.nome.localeCompare(b.c.nome, "pt-BR"));
  const alternar = (f: Filtro) => setFiltro((a) => (a?.key === f.key ? null : f));

  async function salvar(conta: ContaAdesao, edicao: Record<string, unknown>) {
    if (!dados) return;
    try {
      await postAdesao({ acao: "salvar", mes: dados.mes, conta: conta.id, edicao });
      setErro(null);
    } catch (e) {
      setErro(`${conta.nome}: ${(e as Error).message}`);
      throw e;
    } finally {
      await carregar();
    }
  }

  function marcar(c: ContaAdesao, p: Promo, v: Escolha) {
    const nao = disseNao({ ...Object.fromEntries(promos.map((x) => [x.id, c.adesao?.escolhas[x.id] ?? "sim"])), [p.id]: v } as Record<string, Escolha>);
    setPerguntar(nao ? c.id : v === "adaptada" ? `obs:${c.id}` : null);
    // Voltou atrás no "Não": a promoção informada no lugar deixa de valer.
    void salvar(c, { escolhas: { [p.id]: v }, ...(!nao && naoAderiu(c) && c.adesao?.outras ? { outras: "" } : {}) }).catch(() => {});
  }

  async function lerAgora() {
    if (!dados) return;
    setLendo(true);
    setAviso(null);
    lendoRef.current = true;
    try {
      const r = await postAdesao<{ marcados: number; pendentes: number; erros: string[] }>({ acao: "conferir", mes: dados.mes });
      setAviso(`${r.marcados ? `${r.marcados} ${r.marcados === 1 ? "conta marcada" : "contas marcadas"}.` : "Nenhuma resposta nova."}${r.pendentes ? ` ${r.pendentes} grupos ficaram pra próxima leitura.` : ""}${r.erros.length ? ` Não deu pra ler: ${r.erros[0]}` : ""}`);
    } catch (e) {
      setErro((e as Error).message);
    }
    lendoRef.current = false;
    setLendo(false);
    await carregar();
  }

  const camp = dados?.campanha ?? null;
  const envia = !!dados?.podeEnviar;
  const faltam = itens.filter((i) => i.st === "nao_enviado" && i.c.adesao?.situacao !== "respondeu");
  const mudos = itens.filter((i) => i.st === "sem_resposta" || (i.st === "conferir" && i.c.adesao?.enviado_em));
  const contaAberta = itens.find((i) => i.c.id === aberta) ?? null;
  const receberam = itens.filter((i) => i.st !== "nao_enviado" && i.st !== "na_fila").length;
  const responderam = itens.filter((i) => i.c.adesao?.situacao === "respondeu" && !i.c.adesao.automatica).length;
  const autos = itens.filter((i) => i.c.adesao?.automatica).length;

  return (
    <div className="flex flex-col">
      <PageHeader title="Adesão das ofertas" sub={camp ? [camp.created_at ? `Campanha de ${diaMes(camp.created_at)}` : "", receberam - autos ? `${responderam} de ${receberam - autos} contas responderam` : "", autos ? `${autos} ${autos === 1 ? "loja própria aderida" : "lojas próprias aderidas"} no automático` : ""].filter(Boolean).join(", ") || undefined : undefined}>
        {envia ? <Btn onClick={() => setLink(true)}>Link externo</Btn> : null}
        {envia ? <Btn onClick={() => setLojas(true)}>Lojas próprias</Btn> : null}
        {envia ? <Btn primary onClick={() => setJanela("nova")}>Nova campanha</Btn> : null}
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        {erro ? <div role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
        {aviso ? <div role="status" className="rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-800 dark:text-blue-300">{aviso}</div> : null}

        {!dados ? (
          erro ? null : <Vazio>Carregando…</Vazio>
        ) : !camp ? (
          <Vazio>
            <p>Ainda não tem campanha.</p>
            {envia ? <div className="mt-3"><Btn primary onClick={() => setJanela("nova")}>Criar campanha e enviar</Btn></div> : null}
          </Vazio>
        ) : (
          <>
            <div className={`grid gap-4 ${role === "gestor" ? "md:grid-cols-2" : "md:grid-cols-2 xl:grid-cols-3"}`}>
              <Bloco titulo="Respostas">
                {ORDEM_STATUS.map((s) => ({ s, n: itens.filter((i) => i.st === s).length })).filter((x) => x.n > 0).map(({ s, n }) => (
                  <Linha key={s} label={statusLabel(s, promos.length)} n={n} total={itens.length} cor={COR[TOM[s]]} on={filtro?.key === `s:${s}`}
                    onClick={() => alternar({ key: `s:${s}`, label: statusLabel(s, promos.length), ok: (i) => i.st === s })} />
                ))}
              </Bloco>
              <Bloco titulo="Contas em cada promoção">
                {promos.map((p) => (
                  <Linha key={p.id} label={p.nome} n={itens.filter((i) => tem(i, p)).length} total={itens.length} cor={COR.ok} on={filtro?.key === `p:${p.id}`}
                    onClick={() => alternar({ key: `p:${p.id}`, label: p.nome, ok: (i) => tem(i, p) })} />
                ))}
                <h3 className="mt-3 mb-1 border-t border-zinc-200 pt-3 text-sm font-semibold dark:border-white/10">Exame de vista</h3>
                {EXAMES.map((x) => (
                  <Linha key={x.id} label={x.label} n={itens.filter((i) => exameDe(i.c.adesao?.exame) === x.id).length} total={itens.length} cor={COR_EXAME[x.id]} on={filtro?.key === `e:${x.id}`}
                    onClick={() => alternar({ key: `e:${x.id}`, label: `Exame: ${x.label.toLowerCase()}`, ok: (i) => exameDe(i.c.adesao?.exame) === x.id })} />
                ))}
              </Bloco>
              {role === "gestor" ? null : <Gestores itens={itens} filtro={filtro} onPick={alternar} />}
            </div>

            <section className="rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#0D1830]">
              <div className="flex flex-wrap items-center gap-2 px-5 py-4">
                <h2 className="mr-2 font-display text-lg font-bold">{filtro ? filtro.label : "Contas"} <span className="font-sans text-sm font-normal text-zinc-500 tabular-nums">{vis.length}</span></h2>
                {filtro ? <Btn small onClick={() => setFiltro(null)}>Ver todas</Btn> : null}
                <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar conta" aria-label="Pesquisar conta" className="h-9 w-44 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]" />
                {envia ? (
                  <div className="flex flex-wrap gap-2 md:ml-auto">
                    {mudos.length ? <Btn onClick={() => void lerAgora()} disabled={lendo}>{lendo ? "Lendo os grupos…" : "Ler respostas agora"}</Btn> : null}
                    {mudos.length ? <Btn onClick={() => setJanela("lembrete")}>Cobrar resposta ({mudos.length})</Btn> : null}
                    {faltam.length ? <Btn onClick={() => setJanela("falta")}>Enviar pra quem falta ({faltam.length})</Btn> : null}
                  </div>
                ) : null}
              </div>
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[1300px] text-left text-sm">
                  <thead className="border-y border-zinc-200 text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                    <tr>
                      <th className="px-5 py-2 font-medium">Conta</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      {promos.map((p) => <th key={p.id} className="max-w-36 px-3 py-2 font-medium">{p.nome}</th>)}
                      <th className="px-3 py-2 font-medium">Exame</th>
                      <th className="px-3 py-2 font-medium">Outras campanhas</th>
                      <th className="px-3 py-2 font-medium">Prazos</th>
                      <th className="px-3 py-2 font-medium">Observação</th>
                      <th className="px-5 py-2 font-medium">Respondeu em</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vis.map(({ c, st }) => (
                      <tr key={c.id} className="border-b border-zinc-100 align-top last:border-0 hover:bg-zinc-50 dark:border-white/5 dark:hover:bg-white/[0.03]">
                        <td className="px-5 py-3">
                          <button onClick={() => setAberta(c.id)} className="text-left font-medium hover:text-blue-700 hover:underline dark:hover:text-blue-300">{c.nome}</button>
                          <div className="text-xs text-zinc-500">{[role === "gestor" ? "" : (c.responsavel ?? SEM_RESP), c.propria ? "loja própria" : ""].filter(Boolean).join(", ")}</div>
                        </td>
                        <td className="px-3 py-3">
                          <Pill tone={TOM[st]}>{statusLabel(st, promos.length)}</Pill>
                          {c.adesao?.envio_erro ? <div className="mt-1 max-w-44 text-xs text-red-600 dark:text-red-400">O envio falhou</div> : null}
                          {!c.grupo ? <div className="mt-1 text-xs text-zinc-500">sem grupo ligado</div> : null}
                        </td>
                        {promos.map((p) => (
                          <td key={p.id} className="px-3 py-2.5">
                            <CelulaPromo valor={c.adesao?.escolhas[p.id]} rotulo={`${p.nome}, ${c.nome}`} onChange={(v) => marcar(c, p, v)} />
                          </td>
                        ))}
                        <td className="px-3 py-2.5"><CampoExame exame={c.adesao?.exame ?? null} rotulo={c.nome} onChange={(exame) => void salvar(c, { exame }).catch(() => {})} /></td>
                        <td className="min-w-56 max-w-72 px-3 py-2.5 text-zinc-700 dark:text-zinc-300">
                          {naoAderiu(c) ? (
                            <QualPromocao key={c.adesao?.outras ?? ""} valor={c.adesao?.outras ?? ""} conta={c.nome} foco={perguntar === c.id} onSalvar={(outras) => { setPerguntar(null); void salvar(c, { outras }).catch(() => {}); }} />
                          ) : <span className="block pt-0.5">{c.adesao?.outras}</span>}
                        </td>
                        <td className="max-w-44 px-3 py-3 text-zinc-700 dark:text-zinc-300">{c.adesao?.prazos}</td>
                        <td className="min-w-52 max-w-72 px-3 py-2.5 text-zinc-700 dark:text-zinc-300">
                          <Observacao key={`${c.adesao?.observacao ?? ""}|${perguntar === `obs:${c.id}`}`} valor={c.adesao?.observacao ?? ""} conta={c.nome} aberta={perguntar === `obs:${c.id}`}
                            onSalvar={(observacao) => { setPerguntar(null); if (observacao !== undefined) void salvar(c, { observacao }).catch(() => {}); }} />
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap tabular-nums">{diaMes(c.adesao?.respondeu_em ?? null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {vis.length === 0 ? <p className="p-8 text-center text-sm text-zinc-500">Nenhuma conta aqui.</p> : null}
              </div>
            </section>
          </>
        )}
      </div>

      {contaAberta && camp ? (
        <Painel key={contaAberta.c.id} item={contaAberta} promos={promos} onClose={() => setAberta(null)} onSalvar={(e) => salvar(contaAberta.c, e)} />
      ) : null}
      {link ? <LinkExterno onClose={() => { setLink(false); void carregar(); }} /> : null}
      {lojas && dados ? (
        <LojasProprias
          contas={dados.contas}
          onClose={() => setLojas(false)}
          onSalvar={async (mudancas) => {
            await postAdesao({ acao: "lojas", mes: dados.mes, mudancas });
            await carregar();
          }}
        />
      ) : null}
      {janela && dados ? (
        <JanelaCampanha
          modo={janela}
          campanha={camp}
          contas={janela === "nova" ? dados.contas /* todas, mesmo com o filtro de responsável ligado */ : (janela === "falta" ? faltam : mudos).map((i) => i.c)}
          onClose={() => setJanela(null)}
          onEnviado={(txt) => {
            setJanela(null);
            setAviso(txt);
            setFiltro(null);
            setAberta(null);
            void carregar();
          }}
        />
      ) : null}
    </div>
  );
}

// Quem precisa de ação primeiro.
const PESO: StatusId[] = ["conferir", "sem_resposta", "nao", "algumas", "outras", "todas_outras", "todas", "na_fila", "nao_enviado"];
const peso = (s: StatusId) => PESO.indexOf(s);
const tem = (i: Item, p: Promo) => i.c.adesao?.situacao === "respondeu" && aderiu(i.c.adesao.escolhas[p.id]);

const naoAderiu = (c: ContaAdesao) => c.adesao?.situacao === "respondeu" && disseNao(c.adesao.escolhas);

// Loja que disse "Não": qual promoção vai fazer no lugar, ou nenhuma. Salva ao sair do campo ou no Enter.
function QualPromocao({ valor, conta, foco, onSalvar }: { valor: string; conta: string; foco: boolean; onSalvar: (t: string) => void }) {
  const nenhuma = !!valor && !temOutra(valor);
  return (
    <div className="flex gap-1.5">
      <input
        autoFocus={foco}
        defaultValue={nenhuma ? "" : valor}
        placeholder={nenhuma ? "Nenhuma promoção" : "Qual promoção vai fazer?"}
        aria-label={`Qual promoção vai fazer, ${conta}`}
        maxLength={1000}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const t = e.currentTarget.value.trim();
          if (t !== (nenhuma ? "" : valor)) onSalvar(t);
        }}
        className={`h-8 w-48 min-w-0 rounded-lg border bg-white px-2 text-sm dark:bg-[#14223F] ${valor ? "border-zinc-300 dark:border-white/15" : "border-amber-500"}`}
      />
      {valor ? null : <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onSalvar(NENHUMA)} className="h-8 shrink-0 rounded-lg px-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5">Nenhuma</button>}
    </div>
  );
}

// Observação da conta, editável na própria linha. Marcar "Parcial" já abre o campo.
function Observacao({ valor, conta, aberta, onSalvar }: { valor: string; conta: string; aberta: boolean; onSalvar: (t?: string) => void }) {
  const [editando, setEditando] = useState(aberta);
  if (!editando) {
    return (
      <button type="button" onClick={() => setEditando(true)} title={valor || undefined} aria-label={`Observação, ${conta}`} className={`block w-full rounded text-left hover:underline ${valor ? "" : "text-xs text-zinc-500"}`}>
        <span className="line-clamp-2">{valor || "Adicionar"}</span>
      </button>
    );
  }
  return (
    <textarea
      autoFocus
      rows={2}
      defaultValue={aberta ? obsDaEquipe(valor) : valor}
      maxLength={1000}
      placeholder={aberta ? "O que é parcial?" : "Observação"}
      aria-label={`Observação, ${conta}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const t = e.currentTarget.value.trim();
        setEditando(false);
        // vazio no campo que abriu sozinho não apaga a frase do cliente
        onSalvar(t === valor.trim() || (aberta && !t) ? undefined : t);
      }}
      className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-[#14223F]"
    />
  );
}

const Vazio = ({ children }: { children: ReactNode }) => (
  <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">{children}</div>
);

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-zinc-200 bg-white px-5 pt-4 pb-3 dark:border-white/10 dark:bg-[#0D1830]">
      <h2 className="mb-2 font-display text-lg font-bold">{titulo}</h2>
      {children}
    </section>
  );
}

function Linha({ label, n, total, cor, on, onClick }: { label: string; n: number; total: number; cor: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={on} disabled={!n} className={`-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-3 rounded-lg px-2 py-2 text-left text-sm ${on ? "bg-blue-600/10" : "hover:bg-zinc-100 disabled:hover:bg-transparent dark:hover:bg-white/5"}`}>
      <span className="min-w-0 flex-1">{label}</span>
      <span className={`font-semibold tabular-nums ${n ? cor : COR.off}`}>{n}</span>
      <span className="w-10 text-right text-zinc-500 tabular-nums">{pct(n, total)}</span>
    </button>
  );
}

function Gestores({ itens, filtro, onPick }: { itens: Item[]; filtro: Filtro | null; onPick: (f: Filtro) => void }) {
  const nomes = [...new Set(itens.map((i) => i.c.responsavel ?? SEM_RESP))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const cols: Array<{ id: string; label: string; cor: string; ok: (i: Item) => boolean }> = [
    { id: "ad", label: "Aderiram", cor: COR.ok, ok: (i) => ["todas", "todas_outras", "algumas"].includes(i.st) },
    { id: "co", label: "Conferir", cor: COR.warn, ok: (i) => i.st === "conferir" },
    { id: "se", label: "Sem resposta", cor: COR.warn, ok: (i) => i.st === "sem_resposta" },
  ];
  return (
    <Bloco titulo="Gestores">
      <table className="w-full text-sm">
        <thead className="text-xs text-zinc-500 dark:text-zinc-400">
          <tr>
            <th className="py-1 text-left font-medium">Gestor</th>
            <th className="px-1 py-1 text-right font-medium">Contas</th>
            {cols.map((c) => <th key={c.id} className="px-1 py-1 text-right font-medium">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {nomes.map((g) => {
            const dele = itens.filter((i) => (i.c.responsavel ?? SEM_RESP) === g);
            return (
              <tr key={g} className="border-t border-zinc-100 dark:border-white/5">
                <td className="py-2">{g}</td>
                <td className="px-1 py-2 text-right text-zinc-500 tabular-nums">{dele.length}</td>
                {cols.map((c) => {
                  const n = dele.filter(c.ok).length;
                  const key = `g:${g}:${c.id}`;
                  return (
                    <td key={c.id} className="px-1 py-1 text-right">
                      <button disabled={!n} aria-pressed={filtro?.key === key} onClick={() => onPick({ key, label: `${g}: ${c.label.toLowerCase()}`, ok: (i) => (i.c.responsavel ?? SEM_RESP) === g && c.ok(i) })}
                        className={`min-w-8 rounded px-1.5 py-1 font-semibold tabular-nums ${n ? `${c.cor} hover:bg-zinc-100 dark:hover:bg-white/5` : COR.off} ${filtro?.key === key ? "bg-blue-600/10" : ""}`}>
                        {n}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Bloco>
  );
}

function CelulaPromo({ valor, rotulo, onChange }: { valor: Escolha | undefined; rotulo: string; onChange: (v: Escolha) => void }) {
  return (
    <select value={valor ?? ""} aria-label={rotulo} onChange={(e) => e.target.value && onChange(e.target.value as Escolha)}
      className={`h-7 cursor-pointer rounded-md border-0 px-1.5 text-xs font-semibold ${valor ? ESCOLHA[valor].cor : "bg-transparent text-zinc-500"} [&>option]:bg-white [&>option]:text-zinc-900 dark:[&>option]:bg-[#14223F] dark:[&>option]:text-zinc-100`}>
      {valor ? null : <option value="">—</option>}
      {(Object.keys(ESCOLHA) as Escolha[]).map((k) => <option key={k} value={k}>{ESCOLHA[k].label}</option>)}
    </select>
  );
}

function Painel({ item, promos, onClose, onSalvar }: { item: Item; promos: Promo[]; onClose: () => void; onSalvar: (e: Record<string, unknown>) => Promise<void> }) {
  const { c, st } = item;
  const a = c.adesao;
  const [esc, setEsc] = useState<Record<string, Escolha>>(a?.escolhas ?? {});
  const [mexeu, setMexeu] = useState(false);
  const [outras, setOutras] = useState(a?.outras ?? "");
  const [prazos, setPrazos] = useState(a?.prazos ?? "");
  const [obs, setObs] = useState(a?.observacao ?? "");
  const [exame, setExame] = useState<Exame | null>(a?.exame ?? null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  async function mandar(e: Record<string, unknown>) {
    setOcupado(true);
    try {
      await onSalvar(e);
      onClose();
    } catch {
      setOcupado(false); // o erro aparece no topo da tela
    }
  }
  const marcar = (v: Record<string, Escolha>) => { setEsc(v); setMexeu(true); };
  const completo = promos.every((p) => esc[p.id]);
  const confirmar = mexeu || st === "conferir"; // automática sem mexer nas promoções continua automática
  const campo = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-[#14223F]";
  const fatos = [
    a?.automatica ? "Loja própria: aderida no automático" : null,
    a?.enviado_em ? `Mensagem enviada em ${diaHora(a.enviado_em)}` : a?.na_fila ? "Na fila de envio" : "Mensagem não enviada pelo Hub",
    a?.lembrete_em ? `Cobrada em ${diaHora(a.lembrete_em)}` : null,
    a?.respondeu_em ? `Respondeu em ${diaHora(a.respondeu_em)}${a.respondeu_por ? `, ${a.respondeu_por}` : ""}` : null,
    a?.manual ? `Marcada à mão${a.marcado_por ? ` por ${a.marcado_por}` : ""}` : a?.situacao !== "aguardando" && a && !a.automatica ? "Marcada pela IA" : null,
    a?.envio_erro ? `Erro no envio: ${a.envio_erro}` : null,
  ].filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-label={c.nome} onMouseDown={onClose}>
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#0D1830]" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold">{c.nome}</h2>
            <div className="mt-1 flex items-center gap-2 text-sm text-zinc-500">{c.responsavel ?? SEM_RESP} <Pill tone={TOM[st]}>{statusLabel(st, promos.length)}</Pill></div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="rounded px-2 text-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
          <ul className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">{fatos.map((f) => <li key={f}>{f}</li>)}</ul>
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Promoções</span>
              <span className="flex gap-1.5">
                <Btn small onClick={() => marcar(Object.fromEntries(promos.map((p) => [p.id, "sim" as const])))}>Aderiu a todas</Btn>
                <Btn small onClick={() => marcar(Object.fromEntries(promos.map((p) => [p.id, "nao" as const])))}>Nenhuma</Btn>
              </span>
            </div>
            {promos.map((p) => (
              <div key={p.id} className="flex items-center gap-3 border-t border-zinc-100 py-2 dark:border-white/5">
                <span className="min-w-0 flex-1 text-sm">{p.nome}</span>
                <span className="flex gap-1" role="group" aria-label={p.nome}>
                  {(Object.keys(ESCOLHA) as Escolha[]).map((k) => (
                    <button key={k} aria-pressed={esc[p.id] === k} onClick={() => marcar({ ...esc, [p.id]: k })} className={`h-8 rounded-md px-2.5 text-xs font-semibold ${esc[p.id] === k ? ESCOLHA[k].cor : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"}`}>{ESCOLHA[k].label}</button>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <div>
            <div className="mb-2 text-sm font-medium">Exame de vista</div>
            <CampoExame grande exame={exame} rotulo={c.nome} onChange={setExame} disabled={ocupado} />
          </div>
          <label className="block text-sm font-medium">Outras campanhas<textarea rows={2} value={outras} onChange={(e) => setOutras(e.target.value)} className={`${campo} mt-1.5 font-normal`} /></label>
          <label className="block text-sm font-medium">Prazos e datas<input value={prazos} onChange={(e) => setPrazos(e.target.value)} className={`${campo} mt-1.5 font-normal`} /></label>
          <label className="block text-sm font-medium">O que o cliente respondeu<textarea rows={4} value={obs} onChange={(e) => setObs(e.target.value)} className={`${campo} mt-1.5 font-normal`} /></label>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-white/10">
          {a?.manual && a.enviado_em ? <span className="mr-auto"><Btn onClick={() => void mandar({ soltar: true })} disabled={ocupado} title="Apaga a marcação e a IA volta a ler a resposta desse grupo">Devolver pra IA</Btn></span> : null}
          {confirmar && !completo ? <span className="text-xs text-zinc-500">Marque todas as promoções</span> : null}
          <Btn primary disabled={ocupado || (confirmar && !completo)} onClick={() => void mandar({ outras, prazos, observacao: obs, ...(mesmoExame(exame, a?.exame) ? {} : { exame }), ...(confirmar ? { escolhas: esc, situacao: "respondeu" } : {}) })}>
            {ocupado ? "Salvando…" : "Salvar"}
          </Btn>
        </div>
      </div>
    </div>
  );
}
