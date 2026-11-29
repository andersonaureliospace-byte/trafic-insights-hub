"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card } from "@/components/estrategia/ui";
import { montarMensagem } from "@/lib/hype/mensagem";
import { waDigits } from "@/lib/hype/slug";

// Etapa 370: Prospecção da HYPE — busca no Google Maps (nicho + cidade) e funil em colunas.
// Abordar = abre o WhatsApp (o segundo número, no celular/computador) com a mensagem pronta e marca "Abordado".

interface Empresa {
  id: string;
  nicho: string;
  cidade: string;
  nome: string;
  endereco: string | null;
  telefone: string | null;
  telefone_intl: string | null;
  nota: number | null;
  total_avaliacoes: number;
  site: string | null;
  maps_url: string | null;
  qualificada: boolean;
  status: Status;
  slug: string;
  visualizacoes: number;
  ultima_visualizacao: string | null;
  abordado_em: string | null;
  notas: string;
  created_at: string;
  tem_html_proprio: boolean;
}
type Status = "encontrado" | "abordado" | "respondeu" | "negociando" | "fechado" | "perdido";

const COLUNAS: Array<{ k: Status; titulo: string; cor: string }> = [
  { k: "encontrado", titulo: "Encontrado", cor: "text-zinc-600 dark:text-zinc-300" },
  { k: "abordado", titulo: "Abordado", cor: "text-blue-600 dark:text-blue-400" },
  { k: "respondeu", titulo: "Respondeu", cor: "text-violet-600 dark:text-violet-400" },
  { k: "negociando", titulo: "Negociando", cor: "text-amber-600 dark:text-amber-400" },
  { k: "fechado", titulo: "Fechado", cor: "text-emerald-600 dark:text-emerald-400" },
  { k: "perdido", titulo: "Perdido", cor: "text-red-600 dark:text-red-400" },
];

const NICHOS_SUGERIDOS = ["Limpa-fossa e desentupidora", "Marmoraria", "Limpeza de estofados", "Martelinho de ouro", "Conserto de máquina de lavar", "Lavagem de caixa d'água"];
const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const input = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#141924]";

export function Prospeccao() {
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [cfg, setCfg] = useState<{ oferta_url: string; mensagem_abordagem: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // busca
  const [nicho, setNicho] = useState(NICHOS_SUGERIDOS[0]);
  const [cidade, setCidade] = useState("");
  const [minNota, setMinNota] = useState(4.5);
  const [minAval, setMinAval] = useState(30);
  const [paginas, setPaginas] = useState(1);
  const [buscando, setBuscando] = useState(false);

  // filtros
  const [fNicho, setFNicho] = useState("");
  const [fCidade, setFCidade] = useState("");
  const [soQualificadas, setSoQualificadas] = useState(true);
  const [q, setQ] = useState("");

  const carregar = useCallback(async () => {
    try {
      const [d, c] = await Promise.all([
        fetch("/api/hype/empresas", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/hype/config", { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (d.error) throw new Error(d.error);
      setEmpresas(d.empresas as Empresa[]);
      if (!c.error) setCfg(c);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    void carregar();
  }, [carregar]);

  async function buscar() {
    setBuscando(true);
    setAviso(null);
    setErro(null);
    try {
      const d = await fetch("/api/hype/buscar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nicho, cidade, minNota, minAval, paginas }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setAviso(`${d.encontradas} empresas encontradas · ${d.novas} novas · ${d.qualificadas} sem site e bem avaliadas`);
      setFNicho(nicho);
      setFCidade(cidade);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBuscando(false);
    }
  }

  async function mudarStatus(id: string, status: Status) {
    setEmpresas((cur) => cur?.map((x) => (x.id === id ? { ...x, status } : x)) ?? cur);
    const d = await fetch("/api/hype/empresas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).then((r) => r.json());
    if (d.error) {
      setErro(d.error);
      void carregar();
    }
  }

  const linkPrevia = (e: Empresa) => `${typeof window === "undefined" ? "" : window.location.origin}/p/${e.slug}`;
  const mensagem = (e: Empresa) => montarMensagem(cfg?.mensagem_abordagem ?? "", e, linkPrevia(e));

  async function copiar(texto: string, ok: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(ok);
    } catch {
      setErro("Não consegui copiar. Selecione e copie na mão.");
    }
  }

  function abordar(e: Empresa) {
    const wa = waDigits(e.telefone_intl, e.telefone);
    if (!wa) {
      setErro(`${e.nome} está sem telefone.`);
      return;
    }
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(mensagem(e))}`, "_blank", "noopener");
    if (e.status === "encontrado") void mudarStatus(e.id, "abordado");
  }

  const nichos = useMemo(() => [...new Set((empresas ?? []).map((e) => e.nicho))].sort(), [empresas]);
  const cidades = useMemo(() => [...new Set((empresas ?? []).filter((e) => !fNicho || e.nicho === fNicho).map((e) => e.cidade))].sort(), [empresas, fNicho]);

  const visiveis = useMemo(() => {
    const t = flat(q).split(/\s+/).filter(Boolean);
    return (empresas ?? []).filter(
      (e) =>
        (!fNicho || e.nicho === fNicho) &&
        (!fCidade || e.cidade === fCidade) &&
        (!soQualificadas || e.qualificada || e.status !== "encontrado") &&
        t.every((w) => flat(`${e.nome} ${e.telefone ?? ""} ${e.endereco ?? ""}`).includes(w)),
    );
  }, [empresas, fNicho, fCidade, soQualificadas, q]);

  const porColuna = (k: Status) =>
    visiveis
      .filter((e) => e.status === k)
      .sort((a, b) => (k === "abordado" ? b.visualizacoes - a.visualizacoes : (b.nota ?? 0) - (a.nota ?? 0) || b.total_avaliacoes - a.total_avaliacoes));

  const total = visiveis.length;
  const abordadas = visiveis.filter((e) => e.status !== "encontrado").length;
  const responderam = visiveis.filter((e) => ["respondeu", "negociando", "fechado"].includes(e.status)).length;
  const fechadas = visiveis.filter((e) => e.status === "fechado").length;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="Prospecção" sub="Empresas bem avaliadas e sem site no Google Maps · prévia pronta pra cada uma">
        <Btn onClick={() => void carregar()}>↻ Atualizar</Btn>
      </HypeHeader>

      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <Card className="p-4">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              void buscar();
            }}
          >
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Nicho
              <input list="hype-nichos" value={nicho} onChange={(e) => setNicho(e.target.value)} className={`${input} w-60`} required />
              <datalist id="hype-nichos">
                {NICHOS_SUGERIDOS.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Cidade
              <input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Imperatriz - MA" className={`${input} w-52`} required />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Nota mínima
              <input type="number" step="0.1" min="0" max="5" value={minNota} onChange={(e) => setMinNota(Number(e.target.value))} className={`${input} w-24`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Avaliações mín.
              <input type="number" min="0" value={minAval} onChange={(e) => setMinAval(Number(e.target.value))} className={`${input} w-24`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Quantidade
              <select value={paginas} onChange={(e) => setPaginas(Number(e.target.value))} className={input}>
                <option value={1}>até 20 empresas</option>
                <option value={2}>até 40 empresas</option>
                <option value={3}>até 60 empresas</option>
              </select>
            </label>
            <Btn type="submit" primary disabled={buscando}>
              {buscando ? "Buscando…" : "🔎 Buscar no Google"}
            </Btn>
          </form>
          <p className="mt-2 text-[11px] text-zinc-500">
            Qualificada = sem site, com telefone e acima da nota e das avaliações mínimas. Buscar de novo a mesma cidade só atualiza os dados (o status fica).
          </p>
          {aviso ? <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{aviso}</p> : null}
          {erro ? <p className="mt-2 text-sm text-red-600 dark:text-red-400">{erro}</p> : null}
        </Card>

        <div className="flex flex-wrap items-center gap-2">
          <select value={fNicho} onChange={(e) => { setFNicho(e.target.value); setFCidade(""); }} aria-label="Filtrar nicho" className={input}>
            <option value="">Todos os nichos</option>
            {nichos.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <select value={fCidade} onChange={(e) => setFCidade(e.target.value)} aria-label="Filtrar cidade" className={input}>
            <option value="">Todas as cidades</option>
            {cidades.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={soQualificadas} onChange={(e) => setSoQualificadas(e.target.checked)} />
            Só qualificadas
          </label>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar empresa…" aria-label="Pesquisar empresa" className={`${input} w-56`} />
          <span className="ml-auto text-xs text-zinc-500">
            {total} empresas · abordadas {abordadas} · resposta {pct(responderam, abordadas)} · fechamento {pct(fechadas, abordadas)}
          </span>
        </div>

        {empresas == null && !erro ? <p className="text-sm text-zinc-500">Carregando…</p> : null}

        <div className="flex gap-3 overflow-x-auto pb-2">
          {COLUNAS.map((col) => {
            const list = porColuna(col.k);
            return (
              <section key={col.k} className="flex w-72 shrink-0 flex-col rounded-xl border border-zinc-200 bg-white/60 dark:border-white/10 dark:bg-white/[0.02]">
                <header className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-white/10">
                  <span className={`text-sm font-semibold ${col.cor}`}>{col.titulo}</span>
                  <span className="ml-auto rounded-md bg-zinc-100 px-1.5 text-xs font-semibold tabular-nums dark:bg-white/10">{list.length}</span>
                </header>
                <div className="flex flex-col gap-2 overflow-y-auto p-2 lg:max-h-[calc(100vh-22rem)]">
                  {list.length === 0 ? <p className="py-6 text-center text-xs text-zinc-400">Nenhuma empresa</p> : null}
                  {list.map((e) => (
                    <article key={e.id} className="rounded-lg border border-zinc-200 bg-white p-2.5 text-sm shadow-sm dark:border-white/10 dark:bg-[#141924]">
                      <div className="flex items-start gap-2">
                        <a href={e.maps_url ?? "#"} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate font-semibold hover:underline" title={e.nome}>
                          {e.nome}
                        </a>
                        {e.visualizacoes > 0 ? (
                          <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300" title="Vezes que a prévia foi aberta">
                            👁 {e.visualizacoes}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-zinc-500">
                        <span className="font-semibold text-amber-600 dark:text-amber-400">★ {e.nota?.toFixed(1).replace(".", ",") ?? "—"}</span>
                        <span>({e.total_avaliacoes})</span>
                        <span>· {e.cidade}</span>
                        {e.site ? (
                          <a href={e.site} target="_blank" rel="noopener" className="rounded bg-zinc-500/15 px-1 hover:underline">tem site</a>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-1 text-emerald-700 dark:text-emerald-300">sem site</span>
                        )}
                        {e.tem_html_proprio ? <span className="rounded bg-violet-500/15 px-1 text-violet-700 dark:text-violet-300">HTML próprio</span> : null}
                      </div>
                      {e.telefone ? <div className="mt-1 text-[11px] text-zinc-500">📞 {e.telefone}</div> : null}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <a href={`/p/${e.slug}?painel=1`} target="_blank" rel="noopener" className="rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
                          Ver prévia
                        </a>
                        <button onClick={() => void copiar(mensagem(e), "Mensagem copiada.")} className="rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
                          Copiar msg
                        </button>
                        {e.status === "encontrado" || e.status === "abordado" ? (
                          <button onClick={() => abordar(e)} className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700">
                            {e.status === "encontrado" ? "Abordar" : "Abrir conversa"}
                          </button>
                        ) : null}
                        <select
                          value={e.status}
                          onChange={(ev) => void mudarStatus(e.id, ev.target.value as Status)}
                          aria-label={`Status de ${e.nome}`}
                          className="ml-auto h-7 rounded-md border border-zinc-300 bg-white px-1 text-[11px] dark:border-white/10 dark:bg-[#141924]"
                        >
                          {COLUNAS.map((c) => (
                            <option key={c.k} value={c.k}>{c.titulo}</option>
                          ))}
                        </select>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
