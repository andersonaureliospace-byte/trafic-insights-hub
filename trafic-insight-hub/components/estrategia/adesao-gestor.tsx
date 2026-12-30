"use client";

import { useCallback, useEffect, useState } from "react";
import { exameDe, mensagemResumo, type Escolha, type Promo } from "@/lib/estrategia/adesao";
import { CampoExame } from "./adesao-exame";
import type { ContaLink, DadosLink } from "@/lib/estrategia/adesao-link";

// Dez/2026: página do link externo da Adesão. A pessoa escolhe o nome dela e marca as contas; salva a cada toque.
const OPCOES: Array<{ id: Escolha; label: string; on: string }> = [
  { id: "sim", label: "Aderiu", on: "border-emerald-500 bg-emerald-500/20 text-emerald-200" },
  { id: "adaptada", label: "Adaptada", on: "border-blue-400 bg-blue-500/20 text-blue-200" },
  { id: "nao", label: "Não", on: "border-red-400 bg-red-500/20 text-red-200" },
];
const GUARDA = "adesao_quem";
const SEM = "Sem responsável";
// Loja pronta = promoção respondida e exame informado (com valor, ou "não tem").
const pronta = (c: ContaLink) => c.situacao === "respondeu" && ["valor", "nao"].includes(exameDe(c.exame));
const flat = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const campo = "mt-1 w-full rounded-lg border border-white/15 bg-[#14223F] px-3 py-2 text-base text-zinc-100";

export function AdesaoGestor({ token }: { token: string }) {
  const [dados, setDados] = useState<DadosLink | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [soFaltam, setSoFaltam] = useState(false);
  const [quem, setQuem] = useState<string | null>(null); // null = ainda não escolheu; "" = todas as contas
  const api = `/api/public/adesao/${encodeURIComponent(token)}`;

  const carregar = useCallback(async () => {
    try {
      const d = (await fetch(api, { cache: "no-store" }).then((r) => r.json())) as DadosLink & { error?: string };
      if (d.error) throw new Error(d.error);
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga ao abrir
    void carregar();
    try {
      setQuem(localStorage.getItem(GUARDA));
    } catch {} // navegador sem armazenamento: só pergunta de novo
  }, [carregar]);
  function escolher(nome: string | null) {
    setQuem(nome);
    setBusca("");
    setSoFaltam(false);
    try {
      if (nome === null) localStorage.removeItem(GUARDA);
      else localStorage.setItem(GUARDA, nome);
    } catch {}
    window.scrollTo(0, 0);
  }

  async function salvar(conta: string, patch: Partial<ContaLink>) {
    if (!dados) return;
    const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mes: dados.mes, conta, quem, ...patch }) });
    const d = (await r.json().catch(() => ({ error: "Não salvou. Tente de novo." }))) as { error?: string };
    if (d.error) throw new Error(d.error);
    setDados((x) => x && { ...x, contas: x.contas.map((c) => (c.id === conta ? { ...c, ...patch, ...(patch.escolhas ? { situacao: "respondeu" as const, automatica: false } : {}) } : c)) });
  }

  const todas = dados?.contas ?? [];
  const nomes = [...new Set(todas.map((c) => c.responsavel || SEM))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const atual = quem === null || quem === "" || nomes.includes(quem) ? quem : null; // nome guardado que não existe mais
  const contas = atual ? todas.filter((c) => (c.responsavel || SEM) === atual) : todas;
  const feitas = contas.filter(pronta).length;
  const vis = contas.filter((c) => (!soFaltam || !pronta(c)) && flat(c.nome).includes(flat(busca.trim())));

  return (
    <main className="dark min-h-screen bg-[#070F20] text-zinc-100 [color-scheme:dark]">
      <div className="mx-auto max-w-2xl px-4 py-8">
        {!dados ? (
          erro ? (
            <div className="pt-16 text-center"><h1 className="font-display text-xl font-bold">Não deu pra abrir</h1><p className="mt-2 text-zinc-300">{erro}</p></div>
          ) : <p className="pt-16 text-center text-zinc-300">Carregando…</p>
        ) : !dados.promos.length ? (
          <div className="pt-16 text-center"><h1 className="font-display text-xl font-bold">Ainda não tem campanha aberta</h1><p className="mt-2 text-zinc-300"> Este mesmo link vai funcionar quando abrir.</p></div>
        ) : (
          <>
            <h1 className="font-display text-2xl font-extrabold">Adesão das ofertas</h1>
            <ul className="mt-4 space-y-1">
              {dados.promos.map((p) => <li key={p.id}><b>{p.nome}</b>{p.detalhe ? <span className="text-zinc-300">: {p.detalhe}</span> : null}</li>)}
            </ul>
            {atual === null ? (
              <section className="mt-8">
                <h2 className="font-display text-lg font-bold">Quem é você?</h2>
                <div className="mt-3 grid gap-2">
                  {[...nomes, ""].map((n) => {
                    const dele = n ? todas.filter((c) => (c.responsavel || SEM) === n) : todas;
                    return (
                      <button key={n} type="button" onClick={() => escolher(n)} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-white/15 px-4 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-blue-400">
                        <span className="font-semibold">{n || "Ver todas as contas"}</span>
                        <span className="text-sm text-zinc-300 tabular-nums">{dele.filter(pronta).length} de {dele.length} prontas</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : (
              <>
            <div className="mt-5 flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold">{atual || "Todas as contas"}</h2>
              <button type="button" onClick={() => escolher(null)} className="min-h-9 text-sm font-medium text-blue-300 hover:underline">Trocar nome</button>
            </div>
            <p className="mt-1 text-sm text-zinc-300">Marque a resposta e o exame de cada loja. Salva sozinho.</p>
            <Mensagens grupos={(atual ? [atual] : nomes).map((n) => ({ nome: n, contas: todas.filter((c) => (c.responsavel || SEM) === n) }))} promos={dados.promos} />

            <div className="sticky top-0 z-10 -mx-4 mt-4 border-b border-white/10 bg-[#070F20] px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span role="status" className="font-semibold tabular-nums">{feitas} de {contas.length} {feitas === contas.length ? "prontas, tudo certo" : "prontas"}</span>
                <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={soFaltam} onChange={(e) => setSoFaltam(e.target.checked)} className="h-4 w-4" />Só as que faltam</label>
              </div>
              {contas.length > 8 ? <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar loja" aria-label="Pesquisar loja" className={campo} /> : null}
            </div>

            <ul>{vis.map((c) => <Conta key={c.id} c={c} dono={atual === "" ? c.responsavel || SEM : null} promos={dados.promos} onSalvar={(p) => salvar(c.id, p)} />)}</ul>
            {!vis.length ? <p className="py-10 text-center text-zinc-300">{soFaltam && !busca ? "Nenhuma faltando." : "Nenhuma loja aqui."}</p> : null}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

// Mensagem pronta (aderiram, aguardando, não vão aderir) pra colar no WhatsApp. Em "todas as contas", uma por gestor.
function Mensagens({ grupos, promos }: { grupos: Array<{ nome: string; contas: ContaLink[] }>; promos: Promo[] }) {
  const [aberto, setAberto] = useState(false);
  const [comExame, setComExame] = useState(false);
  const [copiada, setCopiada] = useState<string | null>(null);
  if (!aberto) return <button type="button" onClick={() => setAberto(true)} className="mt-3 min-h-11 w-full rounded-lg border border-white/15 text-sm font-semibold hover:bg-white/5">Gerar mensagem {grupos.length > 1 ? "de cada gestor" : "das minhas lojas"}</button>;
  return (
    <section className="mt-3 rounded-xl border border-white/15 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={comExame} onChange={(e) => { setComExame(e.target.checked); setCopiada(null); }} className="h-4 w-4" />Incluir o exame</label>
        <button type="button" onClick={() => setAberto(false)} className="min-h-9 text-sm font-medium text-blue-300 hover:underline">Fechar</button>
      </div>
      {grupos.map((g) => {
        const texto = mensagemResumo(g.contas, promos, comExame);
        return (
          <div key={g.nome} className="mt-3">
            {grupos.length > 1 ? <h3 className="mb-1 font-semibold">{g.nome}</h3> : null}
            <pre className="max-h-80 overflow-y-auto rounded-lg bg-[#14223F] p-3 font-sans text-sm whitespace-pre-wrap select-all">{texto}</pre>
            <button type="button" onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiada(`${g.nome}|${texto}`), () => setCopiada("erro"))} className="mt-2 min-h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white">
              {copiada === `${g.nome}|${texto}` ? "Copiada ✓" : "Copiar mensagem"}
            </button>
          </div>
        );
      })}
      {copiada === "erro" ? <p role="alert" className="mt-2 text-sm text-red-300">Não deu pra copiar. Toque no texto e copie na mão.</p> : null}
    </section>
  );
}

function Conta({ c, dono, promos, onSalvar }: { c: ContaLink; dono: string | null; promos: Promo[]; onSalvar: (p: Partial<ContaLink>) => Promise<void> }) {
  const [esc, setEsc] = useState<Record<string, Escolha>>(c.escolhas);
  const [texto, setTexto] = useState({ outras: c.outras, prazos: c.prazos, observacao: c.observacao });
  const [estado, setEstado] = useState<"" | "salvando" | "salvo">("");
  const [erro, setErro] = useState<string | null>(null);
  const faltam = promos.filter((p) => !esc[p.id]).length;
  const mudouTexto = texto.outras !== c.outras || texto.prazos !== c.prazos || texto.observacao !== c.observacao;

  async function mandar(p: Partial<ContaLink>) {
    setEstado("salvando");
    setErro(null);
    try {
      await onSalvar(p);
      setEstado("salvo");
    } catch (e) {
      setEstado("");
      setErro((e as Error).message);
      if (p.escolhas) setEsc(c.escolhas); // volta pro que está gravado
    }
  }
  function marcar(novo: Record<string, Escolha>) {
    setEsc(novo);
    setEstado("");
    if (promos.every((p) => novo[p.id])) void mandar({ escolhas: novo });
  }

  const aviso = erro ? null
    : estado === "salvando" ? "Salvando…"
    : estado === "salvo" ? "Salvo ✓"
    : c.automatica ? "Loja própria, já aderida"
    : Object.keys(esc).length && faltam ? `Falta marcar ${faltam === 1 ? "1 promoção" : `${faltam} promoções`}`
    : c.situacao === "conferir" ? "O cliente respondeu, mas não ficou claro" : null;
  return (
    <li className="border-b border-white/10 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">{c.nome}{dono ? <span className="ml-2 text-sm font-normal text-zinc-400">{dono}</span> : null}</h3>
        {aviso ? <span role="status" className={`text-sm ${estado === "salvo" ? "text-emerald-300" : "text-zinc-300"}`}>{aviso}</span> : null}
      </div>
      {erro ? <p role="alert" className="mt-1 text-sm text-red-300">{erro}</p> : null}
      {promos.map((p) => (
        <div key={p.id} className="mt-2">
          <div className="mb-1 text-sm text-zinc-300">{p.nome}</div>
          <div role="group" aria-label={`${p.nome}, ${c.nome}`} className="grid grid-cols-3 gap-2">
            {OPCOES.map((o) => (
              <button key={o.id} type="button" aria-pressed={esc[p.id] === o.id} disabled={estado === "salvando"} onClick={() => marcar({ ...esc, [p.id]: o.id })}
                className={`min-h-11 rounded-lg border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-400 ${esc[p.id] === o.id ? o.on : "border-white/15 text-zinc-200 hover:bg-white/5"}`}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="mt-3">
        <div className="mb-1 text-sm text-zinc-300">Exame de vista</div>
        <CampoExame grande exame={c.exame} rotulo={c.nome} disabled={estado === "salvando"} onChange={(exame) => void mandar({ exame })} />
      </div>
      <details className="mt-2" open={c.situacao === "conferir" || undefined}>
        <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm text-blue-300">{c.outras || c.prazos || c.observacao ? "Ver detalhes" : "Adicionar detalhe"}</summary>
        <div className="space-y-3 pt-1 pb-2">
          <label className="block text-sm">Outras campanhas da loja<input value={texto.outras} maxLength={1000} onChange={(e) => setTexto({ ...texto, outras: e.target.value })} className={campo} /></label>
          <label className="block text-sm">Prazos e datas<input value={texto.prazos} maxLength={1000} onChange={(e) => setTexto({ ...texto, prazos: e.target.value })} className={campo} /></label>
          <label className="block text-sm">O que o cliente respondeu<textarea rows={3} value={texto.observacao} maxLength={1000} onChange={(e) => setTexto({ ...texto, observacao: e.target.value })} className={campo} /></label>
          <button type="button" disabled={!mudouTexto || estado === "salvando"} onClick={() => void mandar(texto)} className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-40">Salvar detalhe</button>
        </div>
      </details>
    </li>
  );
}
