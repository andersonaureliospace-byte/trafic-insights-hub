"use client";

import { lerValor, valorTexto, type Exame } from "@/lib/estrategia/adesao";

// Exame de vista da loja: tem (com o valor) ou não tem. `grande` = botões pra dedo (link externo e painel da conta).
// O valor salva ao sair do campo ou no Enter; texto que não é número volta pro que estava.
export function CampoExame({ exame, rotulo, onChange, disabled, grande }: { exame: Exame | null; rotulo: string; onChange: (e: Exame | null) => void; disabled?: boolean; grande?: boolean }) {
  const campo = exame?.tem ? (
    <label className={`flex items-center gap-1.5 ${grande ? "mt-2 text-sm" : "mt-1 text-xs"}`}>
      R$
      <input
        key={`${exame.valor}`}
        defaultValue={valorTexto(exame.valor)}
        disabled={disabled}
        inputMode="decimal"
        placeholder={grande ? "valor do exame (0 = grátis)" : "valor"}
        aria-label={`Valor do exame, ${rotulo}`}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const txt = e.currentTarget.value.trim();
          const v = lerValor(txt);
          if (txt && v == null) e.currentTarget.value = valorTexto(exame.valor);
          else if (v !== exame.valor) onChange({ tem: true, valor: v });
        }}
        className={`rounded-lg border bg-white px-2 tabular-nums dark:bg-[#14223F] ${exame.valor == null ? "border-amber-500" : "border-zinc-300 dark:border-white/15"} ${grande ? "h-11 min-w-0 flex-1 text-base" : "h-7 w-20"}`}
      />
      {exame.valor === 0 ? "grátis" : null}
    </label>
  ) : null;

  if (!grande) {
    return (
      <div>
        <select
          value={!exame ? "" : exame.tem ? "sim" : "nao"}
          disabled={disabled}
          aria-label={`Exame, ${rotulo}`}
          onChange={(e) => onChange(e.target.value === "" ? null : { tem: e.target.value === "sim", valor: null })}
          className={`h-7 cursor-pointer rounded-md border-0 px-1.5 text-xs font-semibold [&>option]:bg-white [&>option]:text-zinc-900 dark:[&>option]:bg-[#14223F] dark:[&>option]:text-zinc-100 ${!exame ? "bg-transparent text-zinc-500" : exame.tem ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" : "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300"}`}
        >
          <option value="">—</option>
          <option value="sim">Tem</option>
          <option value="nao">Não tem</option>
        </select>
        {campo}
      </div>
    );
  }
  return (
    <div>
      <div role="group" aria-label={`Exame, ${rotulo}`} className="grid grid-cols-2 gap-2">
        {([[true, "Tem exame"], [false, "Não tem"]] as const).map(([tem, label]) => {
          const on = exame?.tem === tem;
          return (
            <button key={label} type="button" aria-pressed={on} disabled={disabled} onClick={() => !on && onChange({ tem, valor: null })}
              className={`min-h-11 rounded-lg border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-400 ${on ? (tem ? "border-emerald-500 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200" : "border-zinc-400 bg-zinc-500/25") : "border-zinc-300 hover:bg-zinc-100 dark:border-white/15 dark:hover:bg-white/5"}`}>
              {label}
            </button>
          );
        })}
      </div>
      {campo}
    </div>
  );
}
