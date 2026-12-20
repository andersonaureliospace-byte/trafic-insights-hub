"use client";

import { useEffect, useState } from "react";

// Dez/2026: revisão dos Relatórios semanais no celular (/m/relatorios). Simples: lê o texto, corrige se quiser,
// confere o gráfico e marca "Revisado". O envio continua no computador (Feedback → "Enviar todos os aprovados").

type Item = { id: string; cliente: string; titulo: string | null; texto: string; revisado: boolean; imagem: string | null; conversa?: string | null };
type Filtro = "pendentes" | "revisados" | "todos";

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/estrategia/relatorio-semanal/revisar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({ error: "O servidor demorou demais. Tente de novo." }))) as { error?: string; imagem?: string; texto?: string };
  if (!r.ok || j.error) throw new Error(j.error ?? "Não deu certo.");
  return j;
}

function Cartao({ item, onMuda }: { item: Item; onMuda: (i: Item) => void }) {
  const [texto, setTexto] = useState(item.texto);
  const [ocupado, setOcupado] = useState<null | "salvar" | "revisado" | "grafico" | "refazer">(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const mudou = texto.trim() !== item.texto.trim();

  async function rodar(qual: "salvar" | "revisado" | "grafico" | "refazer", fn: () => Promise<void>) {
    setOcupado(qual);
    setErro(null);
    setOk(null);
    try {
      await fn();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  const salvar = () =>
    rodar("salvar", async () => {
      await api({ id: item.id, acao: "texto", resumo: texto });
      onMuda({ ...item, texto });
      setOk("Texto salvo");
    });

  const alternarRevisado = () =>
    rodar("revisado", async () => {
      if (!item.revisado && mudou) await api({ id: item.id, acao: "texto", resumo: texto }); // salva antes de marcar
      await api({ id: item.id, acao: "revisado", on: !item.revisado });
      onMuda({ ...item, texto, revisado: !item.revisado });
    });

  const grafico = () =>
    rodar("grafico", async () => {
      const j = await api({ id: item.id, acao: "grafico" });
      onMuda({ ...item, texto, imagem: j.imagem ? `${j.imagem}?v=${Date.now()}` : item.imagem });
    });

  const refazer = () =>
    rodar("refazer", async () => {
      const j = await api({ id: item.id, acao: "refazer" });
      const novo = j.texto ?? texto;
      setTexto(novo);
      onMuda({ ...item, texto: novo, revisado: false, imagem: j.imagem ? `${j.imagem}?v=${Date.now()}` : item.imagem });
      setOk("Texto e gráfico refeitos");
    });

  return (
    <div className={`rounded-2xl border bg-white p-4 shadow-sm ${item.revisado ? "border-emerald-300" : "border-slate-200"}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-base font-semibold text-slate-900">{item.cliente}</div>
        {item.revisado ? <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">✓ Revisado</span> : <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-700">Pendente</span>}
      </div>

      {item.imagem ? (
        <a href={item.imagem} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.imagem} alt={`Gráfico ${item.cliente}`} className="w-full rounded-xl border border-slate-100" />
        </a>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">Sem gráfico anexado</div>
      )}
      <div className="mt-1 flex gap-4">
        <button type="button" onClick={grafico} disabled={!!ocupado} className="text-xs font-medium text-indigo-600 disabled:opacity-50">
          {ocupado === "grafico" ? "Gerando gráfico..." : item.imagem ? "↻ Refazer gráfico" : "📊 Gerar gráfico"}
        </button>
        <button type="button" onClick={refazer} disabled={!!ocupado} className="text-xs font-medium text-indigo-600 disabled:opacity-50">
          {ocupado === "refazer" ? "A IA está reescrevendo..." : "✨ Refazer texto e gráfico"}
        </button>
      </div>

      {item.conversa ? (
        <div className="mt-3 rounded-xl bg-indigo-50 p-3 text-xs leading-relaxed text-indigo-900">
          <b>💬 Conversa da semana</b> (não vai pro cliente): {item.conversa}
        </div>
      ) : null}

      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={Math.min(22, Math.max(8, texto.split("\n").length + Math.ceil(texto.length / 45)))}
        className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-[15px] leading-relaxed text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none"
      />

      {erro ? <div className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{erro}</div> : null}
      {ok ? <div className="mt-2 text-sm text-emerald-700">{ok}</div> : null}

      <div className="mt-3 flex gap-2">
        {mudou ? (
          <button type="button" onClick={salvar} disabled={!!ocupado} className="flex-1 rounded-xl border border-indigo-300 bg-white py-3 text-sm font-semibold text-indigo-700 disabled:opacity-50">
            {ocupado === "salvar" ? "Salvando..." : "Salvar texto"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={alternarRevisado}
          disabled={!!ocupado}
          className={`flex-1 rounded-xl py-3 text-sm font-semibold disabled:opacity-50 ${item.revisado ? "border border-slate-300 bg-white text-slate-600" : "bg-emerald-600 text-white"}`}
        >
          {ocupado === "revisado" ? "..." : item.revisado ? "Desfazer revisado" : mudou ? "Salvar e marcar revisado" : "✓ Marcar como revisado"}
        </button>
      </div>
    </div>
  );
}

export function MobileRelatorios() {
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("pendentes");

  useEffect(() => {
    let vivo = true;
    fetch("/api/estrategia/relatorio-semanal/revisar")
      .then((r) => r.json())
      .then((j: { itens?: Item[]; error?: string }) => {
        if (!vivo) return;
        if (j.error) setErro(j.error);
        else setItens(j.itens ?? []);
      })
      .catch(() => vivo && setErro("Não consegui carregar. Puxe a tela pra atualizar."));
    return () => {
      vivo = false;
    };
  }, []);

  const lista = (itens ?? []).filter((i) => (filtro === "todos" ? true : filtro === "revisados" ? i.revisado : !i.revisado));
  const feitos = (itens ?? []).filter((i) => i.revisado).length;
  const total = itens?.length ?? 0;

  return (
    <div className="min-h-screen bg-slate-100 pb-10">
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 pb-3 pt-4 backdrop-blur">
        <div className="text-lg font-bold text-slate-900">Relatórios da semana</div>
        <div className="mt-0.5 text-sm text-slate-500">{itens ? `${feitos} de ${total} revisados` : "Carregando..."}</div>
        {total > 0 ? (
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((feitos / total) * 100)}%` }} />
          </div>
        ) : null}
        <div className="mt-3 flex gap-2">
          {(["pendentes", "revisados", "todos"] as Filtro[]).map((f) => (
            <button key={f} type="button" onClick={() => setFiltro(f)} className={`rounded-full px-3 py-1.5 text-sm font-medium ${filtro === f ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`}>
              {f === "pendentes" ? `Pendentes (${total - feitos})` : f === "revisados" ? `Revisados (${feitos})` : "Todos"}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto flex max-w-xl flex-col gap-4 px-3 pt-4">
        {erro ? <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{erro}</div> : null}
        {itens && lista.length === 0 ? (
          <div className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">
            {total === 0 ? "Nenhum relatório esperando revisão." : filtro === "pendentes" ? "Tudo revisado 🎉 Agora é só enviar pelo computador." : "Nada por aqui."}
          </div>
        ) : null}
        {lista.map((i) => (
          <Cartao key={i.id} item={i} onMuda={(n) => setItens((v) => (v ?? []).map((x) => (x.id === n.id ? n : x)))} />
        ))}
      </div>
    </div>
  );
}
