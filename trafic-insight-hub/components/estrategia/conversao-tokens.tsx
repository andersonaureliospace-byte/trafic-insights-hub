"use client";

import { useMemo, useRef, useState } from "react";
import { Btn, Pill } from "@/components/estrategia/ui";
import type { Cliente } from "@/components/estrategia/use-carteira";
import { acharCliente, lerColado, lojaValida, type ItemColado, type LojaConectada } from "@/lib/ssotica/shared";

// Painel de tokens do ssOtica: cola tudo de uma vez (planilha, CSV ou mensagem), o Hub distribui nas lojas, testa e guarda
// criptografado. Depois de salvo, o token não volta pra tela (só os 4 últimos caracteres).

function sem<T>(o: Record<string, T>, id: string): Record<string, T> {
  const c = { ...o };
  delete c[id];
  return c;
}

type Campo = { loja?: string; token?: string };
type Status = { tipo: "testando" | "ok" | "erro"; texto?: string };

const inputCls =
  "h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm outline-none focus:border-blue-500 dark:border-white/10 dark:bg-[#14223F]";
// Bolinhas sem usar campo de senha (o navegador não oferece pra salvar o token).
const escondido = { WebkitTextSecurity: "disc" } as React.CSSProperties;

export function PainelTokens({
  clientes,
  lojas,
  onClose,
  onSaved,
}: {
  clientes: Cliente[];
  lojas: LojaConectada[];
  onClose: () => void;
  onSaved: (contas: string[]) => void; // fecha e busca os meses das lojas novas
}) {
  const [campos, setCampos] = useState<Record<string, Campo>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [sobras, setSobras] = useState<ItemColado[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [salvas, setSalvas] = useState<Record<string, LojaConectada>>(() => Object.fromEntries(lojas.map((l) => [l.conta, l])));
  const novas = useRef<string[]>([]);
  const arquivo = useRef<HTMLInputElement>(null);

  const mudou = (id: string) => {
    const c = campos[id];
    return !!c && (!!c.token?.trim() || (c.loja != null && c.loja.trim() !== (salvas[id]?.loja ?? "")));
  };
  const pendentes = clientes.filter((c) => mudou(c.id));
  const ordenados = useMemo(() => [...clientes].sort((a, b) => Number(!!salvas[a.id]) - Number(!!salvas[b.id])), [clientes, salvas]);

  const editar = (id: string, p: Campo) => {
    setCampos((s) => ({ ...s, [id]: { ...s[id], ...p } }));
    setStatus((s) => sem(s, id));
  };

  function receber(texto: string) {
    const itens = lerColado(texto);
    if (!itens.length) {
      setMsg("Não achei nenhum token ou CNPJ nesse texto.");
      return;
    }
    const prox = { ...campos };
    const usados = new Set<string>();
    const resto: ItemColado[] = [];
    for (const it of itens) {
      const c = acharCliente(it.nome, clientes);
      if (!c || usados.has(c.id)) {
        resto.push(it);
        continue;
      }
      usados.add(c.id);
      prox[c.id] = { ...prox[c.id], ...(it.loja ? { loja: it.loja } : {}), ...(it.token ? { token: it.token } : {}) };
    }
    setCampos(prox);
    setStatus({});
    setSobras((s) => [...s, ...resto]);
    setMsg(`${usados.size} ${usados.size === 1 ? "loja preenchida" : "lojas preenchidas"}${resto.length ? ` e ${resto.length} pra você indicar o cliente` : ""}. Confira e clique em Salvar e testar.`);
  }

  async function salvar() {
    setBusy(true);
    setMsg(null);
    let erros = 0;
    for (const c of pendentes) {
      const campo = campos[c.id];
      const loja = (campo.loja ?? salvas[c.id]?.loja ?? "").trim();
      const token = campo.token?.trim() ?? "";
      if (!lojaValida(loja) || (!token && !salvas[c.id])) {
        erros++;
        setStatus((s) => ({ ...s, [c.id]: { tipo: "erro", texto: !lojaValida(loja) ? "Falta o CNPJ ou a licença" : "Falta o token" } }));
        continue;
      }
      setStatus((s) => ({ ...s, [c.id]: { tipo: "testando" } }));
      try {
        const r = await fetch("/api/estrategia/conversao", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conta: c.id, loja, token }),
        }).then((x) => x.json());
        if (r.error) throw new Error(r.error);
        novas.current.push(c.id);
        setSalvas((s) => ({ ...s, [c.id]: { conta: c.id, loja: r.loja, fim: r.fim, syncAt: null, erro: null } }));
        setCampos((s) => sem(s, c.id));
        setStatus((s) => ({ ...s, [c.id]: { tipo: "ok" } }));
      } catch (e) {
        erros++;
        setStatus((s) => ({ ...s, [c.id]: { tipo: "erro", texto: (e as Error).message } }));
      }
    }
    setBusy(false);
    if (!erros && !sobras.length && novas.current.length) onSaved(novas.current);
    else if (erros) setMsg(`${erros} ${erros === 1 ? "loja precisa" : "lojas precisam"} de ajuste. As outras já estão salvas.`);
  }

  async function remover(c: Cliente) {
    setBusy(true);
    try {
      const r = await fetch("/api/estrategia/conversao", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conta: c.id }),
      }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      novas.current = novas.current.filter((x) => x !== c.id);
      setSalvas((s) => sem(s, c.id));
      setStatus((s) => sem(s, c.id));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const fechar = () => (novas.current.length ? onSaved(novas.current) : onClose());

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-label="Tokens do ssOtica">
      <div className="flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl dark:bg-[#0D1830]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold">Tokens do ssOtica</h2>
            <p className="text-sm text-zinc-500">{Object.keys(salvas).length} de {clientes.length} clientes conectados</p>
          </div>
          <button onClick={fechar} disabled={busy} aria-label="Fechar" className="rounded-lg px-2.5 py-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/10">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-dashed border-zinc-300 p-4 dark:border-white/15">
            <label htmlFor="colar-tokens" className="text-sm font-semibold">Cole tudo de uma vez</label>
            <p className="mt-0.5 text-sm text-zinc-500">Nome da loja, CNPJ e token, em qualquer ordem. Pode vir de planilha ou de mensagem do WhatsApp.</p>
            <textarea
              id="colar-tokens"
              value=""
              onChange={() => {}}
              onPaste={(e) => {
                e.preventDefault();
                receber(e.clipboardData.getData("text"));
              }}
              disabled={busy}
              rows={2}
              placeholder="Clique aqui e aperte Ctrl + V"
              className={`${inputCls} mt-3 h-16 resize-none py-2`}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn
                small
                onClick={() =>
                  void navigator.clipboard
                    .writeText(["Cliente\tCNPJ\tToken", ...clientes.filter((c) => !salvas[c.id]).map((c) => `${c.name}\t\t`)].join("\n"))
                    .then(() => setMsg("Modelo copiado. Cole numa planilha, preencha e cole de volta aqui."))
                    .catch(() => setMsg("O navegador não deixou copiar."))
                }
              >
                Copiar modelo pra planilha
              </Btn>
              <Btn small disabled={busy} onClick={() => arquivo.current?.click()}>Escolher arquivo CSV</Btn>
              <input
                ref={arquivo}
                type="file"
                accept=".csv,.txt,.tsv"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void f.arrayBuffer().then((b) => {
                    const utf = new TextDecoder().decode(b);
                    receber(utf.includes("�") ? new TextDecoder("windows-1252").decode(b) : utf); // CSV do Excel
                  });
                }}
              />
            </div>
          </div>

          {msg ? <p role="status" className="mt-3 rounded-lg bg-blue-600/10 px-3 py-2 text-sm text-blue-800 dark:text-blue-200">{msg}</p> : null}

          {sobras.length ? (
            <div className="mt-4 rounded-xl border border-amber-500/40 p-4">
              <div className="text-sm font-semibold">De qual cliente é?</div>
              {sobras.map((s, i) => (
                <div key={i} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {s.nome || "Sem nome"} <span className="text-zinc-500">{s.loja || "sem CNPJ"} · {s.token ? `token …${s.token.slice(-4)}` : "sem token"}</span>
                  </span>
                  <select
                    aria-label={`Cliente de ${s.nome || "item sem nome"}`}
                    value=""
                    onChange={(e) => {
                      editar(e.target.value, { ...(s.loja ? { loja: s.loja } : {}), ...(s.token ? { token: s.token } : {}) });
                      setSobras((l) => l.filter((_, j) => j !== i));
                    }}
                    className={`${inputCls} !w-52`}
                  >
                    <option value="" disabled>Escolher cliente</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <Btn small onClick={() => setSobras((l) => l.filter((_, j) => j !== i))}>Descartar</Btn>
                </div>
              ))}
            </div>
          ) : null}

          <div className="mt-5 hidden grid-cols-[1.2fr_1fr_1.1fr_6.5rem] gap-3 px-1 text-xs font-medium text-zinc-500 sm:grid">
            <span>Cliente</span><span>CNPJ ou licença</span><span>Token</span><span />
          </div>
          {ordenados.map((c) => {
            const s = salvas[c.id];
            const st = status[c.id];
            return (
              <div key={c.id} className="border-b border-zinc-100 px-1 py-2 dark:border-white/5">
                <div className="grid items-center gap-x-3 gap-y-1.5 sm:grid-cols-[1.2fr_1fr_1.1fr_6.5rem]">
                  <span className="truncate text-sm font-medium" title={c.name}>{c.name}</span>
                  <input aria-label={`CNPJ ou licença de ${c.name}`} value={campos[c.id]?.loja ?? s?.loja ?? ""} onChange={(e) => editar(c.id, { loja: e.target.value })} disabled={busy} placeholder="CNPJ" autoComplete="off" className={inputCls} />
                  <input aria-label={`Token de ${c.name}`} value={campos[c.id]?.token ?? ""} onChange={(e) => editar(c.id, { token: e.target.value })} disabled={busy} placeholder={s ? `Salvo …${s.fim}` : "Token"} autoComplete="off" spellCheck={false} style={campos[c.id]?.token ? escondido : undefined} className={inputCls} />
                  <span className="flex items-center justify-end gap-1.5">
                    {st?.tipo === "testando" ? <Pill tone="info">Testando</Pill> : st?.tipo === "erro" ? <Pill tone="bad">Ajustar</Pill> : mudou(c.id) ? <Pill tone="warn">A salvar</Pill> : s ? (
                      <>
                        {s.erro ? <Pill tone="bad" title={s.erro}>Com erro</Pill> : <Pill tone="ok">Conectada</Pill>}
                        <Remover nome={c.name} disabled={busy} onClick={() => void remover(c)} />
                      </>
                    ) : null}
                  </span>
                </div>
                {st?.tipo === "erro" || (s?.erro && !st) ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{st?.texto ?? s?.erro}</p> : null}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-zinc-200 px-5 py-3 dark:border-white/10">
          <p className="text-xs text-zinc-500">Os tokens ficam criptografados e não aparecem mais depois de salvos.</p>
          <Btn primary disabled={busy || !pendentes.length} onClick={() => void salvar()}>
            {busy ? "Testando…" : pendentes.length ? `Salvar e testar (${pendentes.length})` : "Salvar e testar"}
          </Btn>
        </div>
      </div>
    </div>
  );
}

// Dois cliques pra remover (o token não tem como ser recuperado depois).
function Remover({ nome, disabled, onClick }: { nome: string; disabled: boolean; onClick: () => void }) {
  const [certeza, setCerteza] = useState(false);
  return (
    <button
      disabled={disabled}
      onClick={() => (certeza ? onClick() : setCerteza(true))}
      onBlur={() => setCerteza(false)}
      title="Remove o token e os números dessa loja"
      aria-label={certeza ? `Confirmar remoção de ${nome}` : `Remover ${nome}`}
      className={`rounded px-1 text-xs ${certeza ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-400 hover:text-red-600"}`}
    >
      {certeza ? "Remover?" : "✕"}
    </button>
  );
}
