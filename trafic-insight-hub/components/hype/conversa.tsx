"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Btn } from "@/components/estrategia/ui";

// Etapa 371: conversa com uma empresa prospectada (mensagens do Hub, da IA, suas e da empresa).
// Responder por aqui manda pelo WhatsApp da prospecção e tira a IA da conversa (você assumiu).

interface Msg {
  id: string;
  autor: "lead" | "ia" | "eu" | "sistema";
  tipo: string;
  texto: string;
  created_at: string;
}
interface Emp {
  id: string;
  nome: string;
  telefone: string | null;
  ia_ativa: boolean;
  precisa_humano: boolean;
  motivo_humano: string | null;
}

const ROTULO: Record<string, string> = { abordagem: "abordagem", followup1: "follow-up 1", followup2: "follow-up 2", ia: "IA", manual: "você" };

export function Conversa({ empresa, onClose }: { empresa: Emp; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ia, setIa] = useState(empresa.ia_ativa);
  const [humano, setHumano] = useState(empresa.precisa_humano);
  const fim = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    const d = await fetch(`/api/hype/conversa?empresa_id=${encodeURIComponent(empresa.id)}`, { cache: "no-store" }).then((r) => r.json());
    if (d.error) setErro(d.error);
    else setMsgs(d.mensagens as Msg[]);
  }, [empresa.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga da conversa
    void carregar();
    const t = setInterval(() => void carregar(), 15_000);
    return () => clearInterval(t);
  }, [carregar]);
  useEffect(() => fim.current?.scrollIntoView({ block: "end" }), [msgs]);

  async function patch(body: Record<string, unknown>) {
    await fetch("/api/hype/conversa", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresa_id: empresa.id, ...body }) });
  }

  async function enviar() {
    setEnviando(true);
    setErro(null);
    try {
      const d = await fetch("/api/hype/conversa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresa_id: empresa.id, texto }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setTexto("");
      setIa(false);
      setHumano(false);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white dark:border-white/10 dark:bg-[#0D1830]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`Conversa com ${empresa.nome}`}
      >
        <header className="flex items-start gap-2 border-b border-zinc-200 p-3 dark:border-white/10">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{empresa.nome}</div>
            <div className="text-xs text-zinc-500">{empresa.telefone ?? "sem telefone"}</div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="h-8 w-8 rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">✕</button>
        </header>

        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-3 py-2 text-xs dark:border-white/10">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ia}
              onChange={(e) => {
                setIa(e.target.checked);
                void patch({ ia_ativa: e.target.checked });
              }}
            />
            IA responde dúvidas nesta conversa
          </label>
          {humano ? (
            <button
              onClick={() => {
                setHumano(false);
                void patch({ precisa_humano: false });
              }}
              className="ml-auto rounded-md bg-fuchsia-600 px-2 py-1 font-semibold text-white hover:bg-fuchsia-700"
              title={empresa.motivo_humano ?? ""}
            >
              🙋 Marcar como resolvido
            </button>
          ) : null}
        </div>
        {humano && empresa.motivo_humano ? <p className="bg-fuchsia-500/10 px-3 py-2 text-xs text-fuchsia-800 dark:text-fuchsia-200">Motivo: {empresa.motivo_humano}</p> : null}

        <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-3">
          {msgs == null ? <p className="text-sm text-zinc-500">Carregando…</p> : null}
          {msgs?.length === 0 ? <p className="text-sm text-zinc-500">Nenhuma mensagem ainda.</p> : null}
          {msgs?.map((m) => {
            const minha = m.autor !== "lead";
            return (
              <div key={m.id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${minha ? "self-end bg-emerald-600/15" : "self-start bg-zinc-100 dark:bg-white/10"}`}>
                {m.texto}
                <div className="mt-1 text-[10px] text-zinc-500">
                  {minha ? `${ROTULO[m.tipo] ?? m.autor} · ` : ""}
                  {new Date(m.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </div>
              </div>
            );
          })}
          <div ref={fim} />
        </div>

        <form
          className="flex gap-2 border-t border-zinc-200 p-3 dark:border-white/10"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
        >
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={2}
            placeholder="Responder pelo WhatsApp da prospecção…"
            aria-label="Mensagem"
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white p-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
          />
          <Btn type="submit" primary disabled={enviando || !texto.trim()}>
            {enviando ? "…" : "Enviar"}
          </Btn>
        </form>
        {erro ? <p className="px-3 pb-3 text-xs text-red-600 dark:text-red-400">{erro}</p> : null}
      </aside>
    </div>
  );
}
