"use client";

import { useState } from "react";
import { Btn } from "@/components/estrategia/ui";

const inputCls = "w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";

export function FeedbackAutomatico({
  onUsar,
  ocupado,
}: {
  onUsar: (texto: string) => void;
  ocupado: boolean;
}) {
  const [texto, setTexto] = useState("");
  const [original, setOriginal] = useState<string | null>(null);
  const [melhorando, setMelhorando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function ajustarTexto() {
    const escrito = texto.trim();
    if (!escrito) return;
    setMelhorando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch("/api/feedbacks/melhorar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: escrito }),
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

  const palavras = texto.trim() ? texto.trim().split(/\s+/).length : 0;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-500/20 dark:bg-blue-500/5">
      <div>
        <h3 className="text-sm font-semibold text-blue-800 dark:text-blue-200">3. Escreva sua mensagem</h3>
        <p className="mt-1 text-xs text-zinc-500">
          A IA só revisa o que você escrever: corrige o português, melhora a fluidez e deixa o tom profissional. Ela mantém suas ideias e não acrescenta fatos, elogios ou promessas.
        </p>
      </div>
      <label htmlFor="fa-feedback" className="sr-only">Mensagem para o cliente</label>
      <textarea
        id="fa-feedback"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={6}
        placeholder="Escreva aqui o que você quer dizer ao cliente. A IA não cria a mensagem por conta própria."
        className={`${inputCls} py-2 leading-relaxed`}
      />
      {palavras ? <span className="text-right text-xs text-zinc-500">{palavras} palavras</span> : null}
      {erro ? <div role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
      {aviso ? <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{aviso}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Btn small primary onClick={() => onUsar(texto.trim())} disabled={ocupado || !texto.trim()}>
          Salvar para revisar e enviar
        </Btn>
        <Btn small onClick={() => void ajustarTexto()} disabled={ocupado || melhorando || !texto.trim()}>
          {melhorando ? "Revisando…" : "✨ Ajustar meu texto"}
        </Btn>
        {original != null && original !== texto.trim() ? (
          <Btn small onClick={() => { setTexto(original); setOriginal(null); setAviso(null); }}>
            ↩ Voltar ao original
          </Btn>
        ) : null}
        {texto ? <Btn small onClick={() => { setTexto(""); setOriginal(null); setAviso(null); }}>Limpar</Btn> : null}
      </div>
    </div>
  );
}
