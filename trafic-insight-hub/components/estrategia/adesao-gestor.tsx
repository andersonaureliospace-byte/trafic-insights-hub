"use client";

import { useCallback, useEffect, useState } from "react";
import { NENHUMA, disseNao, exameDe, exameEscrito, lerExameEscrito, mensagemResumo, mesmoExame, nomeCurto, obsDaEquipe, temOutra, valorTexto, type Escolha, type Exame, type Promo } from "@/lib/estrategia/adesao";
import type { ContaLink, DadosLink } from "@/lib/estrategia/adesao-link";

// Dez/2026: página do link externo da Adesão. Uma linha por loja: nome, Sim/Não/Parcial, exame e observação. Salva a cada toque.
// O raro (outras campanhas, prazos) fica escondido no toque do nome.
const GUARDA = "adesao_quem";
const SEM = "Sem responsável";
const dono = (c: ContaLink) => c.responsavel || SEM;
// O que falta na loja: a resposta (com qual, se foi "Não"; com o que muda, se foi "Parcial") e o exame (com valor, ou "não tem").
const FALTA = {
  resposta: (c: ContaLink) => c.situacao !== "respondeu" || (disseNao(c.escolhas) && !c.outras.trim()) || (Object.values(c.escolhas).includes("adaptada") && !c.observacao.trim()),
  exame: (c: ContaLink) => !["valor", "nao"].includes(exameDe(c.exame)),
};
const pronta = (c: ContaLink) => !FALTA.resposta(c) && !FALTA.exame(c);
const botao = "h-10 rounded-lg text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-400";
const apagado = "bg-white/[0.06] text-zinc-300 hover:bg-white/10";
const campo = "h-10 w-full min-w-0 rounded-lg bg-white/[0.06] px-3 text-base text-zinc-100 placeholder:text-zinc-400 focus:outline-2 focus:outline-blue-400";

export function AdesaoGestor({ token }: { token: string }) {
  const [dados, setDados] = useState<DadosLink | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [quem, setQuem] = useState(""); // "" = todas
  const [falta, setFalta] = useState<keyof typeof FALTA | null>(null); // mostra só as lojas sem resposta ou sem exame
  const [msg, setMsg] = useState(false);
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
    void carregar();
    try {
      setQuem(localStorage.getItem(GUARDA) ?? "");
    } catch {} // navegador sem armazenamento: abre em "Todas"
  }, [carregar]);
  function escolher(nome: string) {
    setQuem(nome);
    try {
      localStorage.setItem(GUARDA, nome);
    } catch {}
  }

  // Pinta na hora e salva por trás; se falhar, a linha volta e mostra o erro.
  async function salvar(c: ContaLink, patch: Partial<ContaLink>) {
    if (!dados) return;
    const aplicar = (p: Partial<ContaLink>) => setDados((x) => x && { ...x, contas: x.contas.map((k) => (k.id === c.id ? { ...k, ...p } : k)) });
    aplicar({ ...patch, ...(patch.escolhas ? { situacao: "respondeu", automatica: false } : {}) });
    setErros((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== c.id)));
    try {
      const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mes: dados.mes, conta: c.id, quem, ...patch }) });
      const d = (await r.json()) as { error?: string };
      if (d.error) throw new Error(d.error);
    } catch (e) {
      const volta: Partial<ContaLink> = Object.fromEntries(Object.keys(patch).map((k) => [k, c[k as keyof ContaLink]]));
      aplicar({ ...volta, ...(patch.escolhas ? { situacao: c.situacao, automatica: c.automatica } : {}) });
      setErros((x) => ({ ...x, [c.id]: e instanceof SyntaxError || e instanceof TypeError ? "Não salvou. Tente de novo." : (e as Error).message }));
    }
  }

  const todas = dados?.contas ?? [];
  const nomes = [...new Set(todas.map(dono))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const atual = nomes.includes(quem) ? quem : "";
  const contas = atual ? todas.filter((c) => dono(c) === atual) : todas;
  const grupos = (atual ? [atual] : nomes).map((nome) => ({ nome, contas: todas.filter((c) => dono(c) === nome) }));
  const feitas = contas.filter(pronta).length;

  if (!dados || !dados.promos.length) {
    return (
      <main className="dark flex min-h-screen items-center justify-center bg-[#070F20] px-6 text-center text-zinc-100">
        <p>{erro ?? (dados ? "Ainda não tem campanha aberta. Este mesmo link vai funcionar quando abrir." : "Carregando…")}</p>
      </main>
    );
  }
  return (
    <main className="dark min-h-screen bg-[#070F20] text-zinc-100 [color-scheme:dark]">
      <div className="mx-auto max-w-2xl px-4 pt-6 pb-16">
        <h1 className="font-display text-xl font-extrabold">{dados.promos.map((p) => p.nome).join(" + ")}</h1>

        <div className="sticky top-0 z-10 -mx-4 bg-[#070F20] px-4 pt-3 pb-2">
          <div role="group" aria-label="Gestor" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-2">
            {["", ...nomes].map((n) => (
              <button key={n} type="button" aria-pressed={atual === n} onClick={() => escolher(n)} className={`${botao} shrink-0 px-3.5 ${atual === n ? "bg-blue-600 text-white" : apagado}`}>{n || "Todas"}</button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 text-sm whitespace-nowrap">
            <span role="status" className="tabular-nums">{feitas} de {contas.length} prontas</span>
            <button type="button" aria-expanded={msg} onClick={() => setMsg(!msg)} className="min-h-9 font-medium text-blue-300">{msg ? "Fechar" : "Mensagem pronta"}</button>
          </div>
          <div role="group" aria-label="Mostrar só" className="flex gap-1.5">
            {([["resposta", "Falta resposta"], ["exame", "Falta exame"]] as const).map(([k, t]) => (
              <button key={k} type="button" aria-pressed={falta === k} onClick={() => setFalta(falta === k ? null : k)} className={`${botao} px-3 whitespace-nowrap tabular-nums ${falta === k ? "bg-blue-600 text-white" : apagado}`}>{t} ({contas.filter(FALTA[k]).length})</button>
            ))}
          </div>
        </div>

        {msg ? <Mensagens grupos={grupos} promos={dados.promos} /> : null}

        {grupos.map((g) => {
          const vis = g.contas.filter((c) => !falta || FALTA[falta](c));
          if (!vis.length) return null;
          return (
            <section key={g.nome}>
              {atual ? null : <h2 className="pt-5 pb-1 text-sm font-semibold text-zinc-400">{g.nome}</h2>}
              <ul className="divide-y divide-white/[0.07]">
                {vis.map((c) => <Loja key={c.id} c={c} promos={dados.promos} erro={erros[c.id]} onSalvar={(p) => void salvar(c, p)} />)}
              </ul>
            </section>
          );
        })}
        {falta && !contas.some(FALTA[falta]) ? <p className="py-10 text-center">{falta === "resposta" ? "Todas responderam." : "Todas com exame informado."}</p> : null}
      </div>
    </main>
  );
}

function SimNao({ valor, rotulo, onChange }: { valor: Escolha | undefined; rotulo: string; onChange: (v: Escolha) => void }) {
  return (
    <span role="group" aria-label={rotulo} className="flex shrink-0 gap-1">
      <button type="button" aria-pressed={valor === "sim"} onClick={() => valor !== "sim" && onChange("sim")} className={`${botao} w-12 ${valor === "sim" ? "bg-emerald-600 text-white" : apagado}`}>Sim</button>
      <button type="button" aria-pressed={valor === "nao"} onClick={() => onChange("nao")} className={`${botao} w-12 ${valor === "nao" ? "bg-red-600 text-white" : apagado}`}>Não</button>
      <button type="button" aria-pressed={valor === "adaptada"} onClick={() => onChange("adaptada")} className={`${botao} w-[4.25rem] ${valor === "adaptada" ? "bg-amber-600 text-white" : apagado}`}>Parcial</button>
    </span>
  );
}

function Loja({ c, promos, erro, onSalvar }: { c: ContaLink; promos: Promo[]; erro?: string; onSalvar: (p: Partial<ContaLink>) => void }) {
  const [parcial, setParcial] = useState<Record<string, Escolha> | null>(null); // mais de uma promoção: só salva com todas marcadas
  const [abre, setAbre] = useState<"exame" | "mais" | "qual" | "obs" | null>(null);
  const esc = parcial ?? c.escolhas;
  const nome = nomeCurto(c.nome);
  const uma = promos.length === 1;
  const nao = c.situacao === "respondeu" && !parcial && disseNao(esc);
  function marcar(id: string, v: Escolha) {
    const novo = { ...esc, [id]: v };
    if (!promos.every((p) => novo[p.id])) return setParcial(novo);
    setParcial(null);
    if (disseNao(novo)) setAbre("qual"); // tocar no "Não" de novo reabre a pergunta
    else if (v === "adaptada") setAbre("obs"); // o que muda
    else if (abre === "qual") setAbre(null);
    if (esc[id] === v && c.situacao === "respondeu") return;
    // Voltou atrás no "Não": a promoção informada no lugar deixa de valer.
    onSalvar({ escolhas: novo, ...(nao && !disseNao(novo) && c.outras ? { outras: "" } : {}) });
  }
  const ex = exameDe(c.exame);
  const obs = obsDaEquipe(c.observacao);
  const parcialSemObs = !c.observacao && Object.values(c.escolhas).includes("adaptada");
  return (
    <li className="py-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
        <button type="button" aria-expanded={abre === "mais"} onClick={() => setAbre(abre === "mais" ? null : "mais")} className="min-w-0 basis-full pt-1 text-left leading-tight font-medium sm:min-h-10 sm:flex-1 sm:basis-0 sm:pt-0">{nome}</button>
        {uma ? <SimNao valor={esc[promos[0].id]} rotulo={`${promos[0].nome}, ${nome}`} onChange={(v) => marcar(promos[0].id, v)} /> : null}
        <button
          type="button"
          aria-expanded={abre === "exame"}
          aria-label={`Exame, ${nome}`}
          onClick={() => setAbre(abre === "exame" ? null : "exame")}
          className={`${botao} w-[5.75rem] shrink-0 tabular-nums ${ex === "falta" ? "bg-amber-500/20 text-amber-200" : ex === "vazio" ? apagado : "bg-blue-500/20 text-blue-100"}`}
        >
          {ex === "vazio" ? "Exame" : ex === "nao" ? "Sem exame" : ex === "falta" ? "Valor?" : c.exame?.texto ? "Tem ✓" : c.exame?.valor === 0 ? "Grátis" : `R$ ${valorTexto(c.exame?.valor)}`}
        </button>
        <button type="button" aria-expanded={abre === "obs"} aria-label={`Observação, ${nome}`} onClick={() => setAbre(abre === "obs" ? null : "obs")} className={`${botao} w-12 shrink-0 ${obs ? "bg-blue-500/20 text-blue-100" : apagado}`}>Obs</button>
      </div>
      {uma ? null : promos.map((p) => (
        <div key={p.id} className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-sm text-zinc-300">{p.nome}</span>
          <SimNao valor={esc[p.id]} rotulo={`${p.nome}, ${nome}`} onChange={(v) => marcar(p.id, v)} />
        </div>
      ))}
      {c.exame?.texto && abre !== "exame" ? (
        <button type="button" onClick={() => setAbre("exame")} className="min-h-8 w-full text-left text-sm break-words text-zinc-300">Exame: {c.exame.texto}</button>
      ) : null}
      {nao && abre !== "qual" ? (
        <button type="button" onClick={() => setAbre("qual")} className={`min-h-8 text-left text-sm ${c.outras ? "text-zinc-300" : "text-amber-200"}`}>
          {!c.outras ? "Falta dizer qual promoção" : temOutra(c.outras) ? `Vai fazer: ${c.outras}` : "Não vai fazer promoção"}
        </button>
      ) : null}
      {abre === "qual" ? <EditarQual outras={c.outras} nome={nome} onPronto={(t) => { setAbre(null); if (t !== undefined && t !== c.outras) onSalvar({ outras: t }); }} /> : null}
      {abre !== "obs" && (obs || parcialSemObs) ? (
        <button type="button" onClick={() => setAbre("obs")} className={`min-h-8 w-full text-left text-sm break-words ${obs ? "text-zinc-300" : "text-amber-200"}`}>{obs ? `Obs: ${obs}` : "Falta dizer o que é parcial"}</button>
      ) : null}
      {abre === "obs" ? <EditarObs obs={obs} parcial={Object.values(esc).includes("adaptada")} nome={nome} onPronto={(t) => { setAbre(null); if (t !== obs) onSalvar({ observacao: t }); }} /> : null}
      {c.situacao === "conferir" && !obs && !parcial && c.observacao ? <p className="text-sm text-amber-200">Cliente disse: {c.observacao}</p> : null}
      {erro ? <p role="alert" className="text-sm text-red-300">{erro}</p> : null}
      {abre === "exame" ? <EditarExame exame={c.exame} nome={nome} onPronto={(e) => { setAbre(null); if (e !== undefined) onSalvar({ exame: e }); }} /> : null}
      {abre === "mais" ? (
        <div className="space-y-2 pt-1 pb-3">
          {([...(nao ? [] : [["outras", "Outra campanha da loja"] as const]), ["prazos", "Prazo ou data"]] as Array<readonly ["outras" | "prazos", string]>).map(([k, t]) => (
            <input key={k} defaultValue={c[k]} placeholder={t} aria-label={`${t}, ${nome}`} maxLength={1000} className={campo} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={(e) => e.currentTarget.value.trim() !== c[k] && onSalvar({ [k]: e.currentTarget.value.trim() })} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

// Qual promoção a loja vai fazer no lugar da campanha, ou "Nenhuma". Sair do campo já salva.
function EditarQual({ outras, nome, onPronto }: { outras: string; nome: string; onPronto: (t?: string) => void }) {
  return (
    <div className="flex gap-2 pt-1 pb-2">
      <input
        autoFocus
        defaultValue={temOutra(outras) ? outras : ""}
        placeholder="Qual promoção vai fazer?"
        aria-label={`Qual promoção vai fazer, ${nome}`}
        maxLength={1000}
        className={campo}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") onPronto();
        }}
        onBlur={(e) => onPronto(e.currentTarget.value.trim() || undefined)}
      />
      <button type="button" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => onPronto(NENHUMA)} className={`${botao} shrink-0 px-4 ${outras && !temOutra(outras) ? "bg-blue-500/20 text-blue-100" : apagado}`}>Nenhuma</button>
    </div>
  );
}

// Observação da loja (ou o que muda, se for parcial). Sair do campo já salva; apagar tudo limpa.
function EditarObs({ obs, parcial, nome, onPronto }: { obs: string; parcial: boolean; nome: string; onPronto: (t: string) => void }) {
  return (
    <textarea
      autoFocus
      rows={2}
      defaultValue={obs}
      maxLength={1000}
      placeholder={parcial ? "O que é parcial?" : "Observação"}
      aria-label={`Observação, ${nome}`}
      className={`${campo} mt-1 mb-2 h-auto py-2`}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => onPronto(e.currentTarget.value.trim())}
    />
  );
}

// Valor ou um texto ("grátis na compra dos óculos"), ou "Não tem". Sair do campo já salva.
function EditarExame({ exame, nome, onPronto }: { exame: Exame | null; nome: string; onPronto: (e?: Exame) => void }) {
  return (
    <div className="flex gap-2 pt-1 pb-2">
      <input
        autoFocus
        defaultValue={exameEscrito(exame)}
        maxLength={300}
        placeholder="Valor ou texto"
        aria-label={`Exame, valor ou texto, ${nome}`}
        className={campo}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") onPronto();
        }}
        onBlur={(e) => {
          const novo = lerExameEscrito(e.currentTarget.value);
          onPronto(!novo || mesmoExame(novo, exame) ? undefined : novo);
        }}
      />
      <button type="button" onPointerDown={(e) => e.preventDefault() /* não tira o foco do campo antes do toque valer */} onMouseDown={(e) => e.preventDefault()} onClick={() => onPronto({ tem: false, valor: null })} className={`${botao} shrink-0 px-4 ${exame && !exame.tem ? "bg-blue-500/20 text-blue-100" : apagado}`}>Não tem</button>
    </div>
  );
}

// Mensagem pronta (aderiram, aguardando, não vão aderir) pra colar no WhatsApp. Em "Todas", uma por gestor.
function Mensagens({ grupos, promos }: { grupos: Array<{ nome: string; contas: ContaLink[] }>; promos: Promo[] }) {
  const [comExame, setComExame] = useState(false);
  const [copiada, setCopiada] = useState<string | null>(null);
  return (
    <section className="space-y-4 rounded-xl bg-white/[0.04] p-4">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={comExame} onChange={(e) => setComExame(e.target.checked)} className="h-4 w-4" />Incluir o exame</label>
      {grupos.map((g) => {
        const texto = mensagemResumo(g.contas, promos, comExame);
        const ok = copiada === g.nome + texto;
        return (
          <div key={g.nome}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{g.nome}</h2>
              <button type="button" onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiada(g.nome + texto), () => setCopiada("erro"))} className={`${botao} px-4 ${ok ? "bg-emerald-600" : "bg-blue-600"} text-white`}>{ok ? "Copiada ✓" : "Copiar"}</button>
            </div>
            <pre className={`mt-2 overflow-y-auto font-sans text-sm whitespace-pre-wrap text-zinc-300 select-all ${grupos.length > 1 ? "max-h-40" : "max-h-80"}`}>{texto}</pre>
          </div>
        );
      })}
      {copiada === "erro" ? <p role="alert" className="text-sm text-red-300">Não deu pra copiar. Toque no texto e copie na mão.</p> : null}
    </section>
  );
}
