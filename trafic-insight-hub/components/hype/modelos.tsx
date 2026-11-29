"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card } from "@/components/estrategia/ui";
import { EXEMPLO, FOTOS_EXEMPLO, MARCADORES, MODELO_PADRAO, marcadoresFaltando, renderPagina } from "@/lib/hype/render";
import { promptChatGPT } from "@/lib/hype/prompt";
import { MENSAGEM_PADRAO } from "@/lib/hype/mensagem";

// Etapa 370: Modelos da HYPE — um HTML por nicho (feito no ChatGPT com o prompt pronto), pré-visualizado na hora
// com uma empresa de exemplo. Embaixo: link da página de oferta e mensagem de abordagem.

interface Modelo {
  id: string;
  nicho: string;
  html: string;
  updated_at: string;
}

const NICHOS_INICIAIS = ["Limpa-fossa e desentupidora", "Marmoraria", "Limpeza de estofados"];
const input = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#141924]";

export function Modelos() {
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [nichosEmpresas, setNichosEmpresas] = useState<string[]>([]);
  const [nicho, setNicho] = useState(NICHOS_INICIAIS[0]);
  const [html, setHtml] = useState("");
  const [novoNicho, setNovoNicho] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [oferta, setOferta] = useState("");
  const [mensagem, setMensagem] = useState(MENSAGEM_PADRAO);

  const carregar = useCallback(async () => {
    try {
      const [m, c, e] = await Promise.all([
        fetch("/api/hype/modelos", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/hype/config", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/hype/empresas", { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (m.error) throw new Error(m.error);
      setModelos(m.modelos as Modelo[]);
      if (!c.error) {
        setOferta(c.oferta_url ?? "");
        setMensagem(c.mensagem_abordagem || MENSAGEM_PADRAO);
      }
      if (!e.error) setNichosEmpresas([...new Set((e.empresas as Array<{ nicho: string }>).map((x) => x.nicho))]);
      return m.modelos as Modelo[];
    } catch (err) {
      setMsg({ ok: false, t: (err as Error).message });
      return [];
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const lista = await carregar();
      const atual = lista.find((x) => x.nicho === NICHOS_INICIAIS[0]);
      setHtml(atual?.html ?? "");
    })();
  }, [carregar]);

  const nichos = useMemo(
    () => [...new Set([...NICHOS_INICIAIS, ...nichosEmpresas, ...modelos.map((m) => m.nicho)])].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [nichosEmpresas, modelos],
  );

  function escolher(n: string) {
    setNicho(n);
    setHtml(modelos.find((m) => m.nicho === n)?.html ?? "");
    setMsg(null);
  }

  const faltando = html.trim() ? marcadoresFaltando(html) : [];
  const preview = useMemo(
    () =>
      renderPagina(html.trim() || MODELO_PADRAO, EXEMPLO, {
        modo: "previa",
        ofertaUrl: oferta || "#",
        fotoUrls: FOTOS_EXEMPLO,
        formAction: "#",
      }),
    [html, oferta],
  );

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      const d = await fetch("/api/hype/modelos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nicho, html }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setMsg({ ok: true, t: `Modelo de "${nicho}" salvo. As prévias desse nicho já usam ele.` });
      await carregar();
    } catch (e) {
      setMsg({ ok: false, t: (e as Error).message });
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!modelos.some((m) => m.nicho === nicho)) return;
    const d = await fetch(`/api/hype/modelos?nicho=${encodeURIComponent(nicho)}`, { method: "DELETE" }).then((r) => r.json());
    if (d.error) setMsg({ ok: false, t: d.error });
    else {
      setHtml("");
      setMsg({ ok: true, t: `Modelo de "${nicho}" removido. As prévias voltam pro modelo padrão.` });
      await carregar();
    }
  }

  async function salvarConfig() {
    const d = await fetch("/api/hype/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oferta_url: oferta, mensagem_abordagem: mensagem }),
    }).then((r) => r.json());
    setMsg(d.error ? { ok: false, t: d.error } : { ok: true, t: "Configurações salvas." });
  }

  async function copiar(t: string, ok: string) {
    try {
      await navigator.clipboard.writeText(t);
      setMsg({ ok: true, t: ok });
    } catch {
      setMsg({ ok: false, t: "Não consegui copiar." });
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="Modelos" sub="Um HTML por nicho, feito no ChatGPT · o Hub preenche com os dados de cada empresa" />

      <div className="grid gap-4 p-4 lg:grid-cols-[16rem_1fr] lg:p-6">
        <Card className="flex flex-col gap-1 p-3">
          <div className="mb-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Nichos</div>
          {nichos.map((n) => {
            const tem = modelos.some((m) => m.nicho === n);
            return (
              <button
                key={n}
                onClick={() => escolher(n)}
                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                  n === nicho ? "bg-blue-600/10 font-semibold text-blue-700 dark:text-blue-300" : "hover:bg-zinc-100 dark:hover:bg-white/5"
                }`}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${tem ? "bg-emerald-500" : "bg-zinc-400"}`} title={tem ? "Tem modelo" : "Usa o modelo padrão"} />
                <span className="truncate">{n}</span>
              </button>
            );
          })}
          <form
            className="mt-2 flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (novoNicho.trim()) {
                escolher(novoNicho.trim());
                setNichosEmpresas((cur) => [...cur, novoNicho.trim()]);
                setNovoNicho("");
              }
            }}
          >
            <input value={novoNicho} onChange={(e) => setNovoNicho(e.target.value)} placeholder="Novo nicho" aria-label="Novo nicho" className={`${input} h-8 min-w-0 flex-1`} />
            <Btn small type="submit">+</Btn>
          </form>
          <p className="mt-2 text-[11px] text-zinc-500">● verde = tem modelo · ● cinza = usa o modelo padrão do Hub. Use o mesmo nome do nicho da busca.</p>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{nicho}</h2>
              <span className="text-xs text-zinc-500">{modelos.some((m) => m.nicho === nicho) ? "modelo próprio" : "sem modelo (prévias usam o padrão)"}</span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Btn small onClick={() => void copiar(promptChatGPT(nicho), "Prompt copiado. Cole no ChatGPT e traga o HTML pra cá.")}>📋 Copiar prompt do ChatGPT</Btn>
                <Btn small onClick={() => setHtml(MODELO_PADRAO)}>Usar o padrão como base</Btn>
              </div>
            </div>
            <textarea
              value={html}
              onChange={(e) => setHtml(e.target.value)}
              rows={12}
              spellCheck={false}
              placeholder="Cole aqui o HTML que o ChatGPT gerou…"
              aria-label="HTML do modelo"
              className="mt-3 w-full rounded-lg border border-zinc-300 bg-white p-3 font-mono text-[12px] dark:border-white/10 dark:bg-[#0f131c]"
            />
            {faltando.length ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">Faltam marcadores obrigatórios: {faltando.map((k) => `{{${k}}}`).join(", ")}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Btn primary onClick={() => void salvar()} disabled={salvando || !html.trim() || faltando.length > 0}>
                {salvando ? "Salvando…" : "Salvar modelo"}
              </Btn>
              {modelos.some((m) => m.nicho === nicho) ? <Btn onClick={() => void excluir()}>Remover modelo</Btn> : null}
              {msg ? <span className={`text-xs ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.t}</span> : null}
            </div>
            <details className="mt-3 text-xs text-zinc-500">
              <summary className="cursor-pointer">Marcadores disponíveis</summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {MARCADORES.map((m) => (
                  <li key={m.k}>
                    <code className="rounded bg-zinc-100 px-1 dark:bg-white/10">{`{{${m.k}}}`}</code> {m.desc}
                    {m.obrigatorio ? <b className="ml-1 text-red-600 dark:text-red-400">obrigatório</b> : null}
                  </li>
                ))}
              </ul>
            </details>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-white/10">Pré-visualização com uma empresa de exemplo</div>
            <iframe title="Pré-visualização do modelo" srcDoc={preview} sandbox="" className="h-[70vh] w-full bg-white" />
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold">Configurações da prospecção</h2>
            <label className="mt-3 flex flex-col gap-1 text-xs text-zinc-500">
              Link da página de oferta (botão &quot;Quero esse site no ar&quot; das prévias)
              <input value={oferta} onChange={(e) => setOferta(e.target.value)} placeholder="https://…" className={input} />
            </label>
            <label className="mt-3 flex flex-col gap-1 text-xs text-zinc-500">
              Mensagem de abordagem — use {"{nome}"}, {"{nota}"}, {"{avaliacoes}"}, {"{cidade}"} e {"{link}"}
              <textarea
                value={mensagem}
                onChange={(e) => setMensagem(e.target.value)}
                rows={5}
                className="rounded-lg border border-zinc-300 bg-white p-2.5 text-sm dark:border-white/10 dark:bg-[#141924]"
              />
            </label>
            <div className="mt-2">
              <Btn primary onClick={() => void salvarConfig()}>Salvar configurações</Btn>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
