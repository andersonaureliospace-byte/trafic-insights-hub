import { diaMes, errosPorExtenso, mesPorExtenso, pctResultado, type ContaResultado, type ResultadoGestor } from "@/lib/estrategia/resultado-gestor";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const FORA = "text-red-400";
const NA = "text-emerald-400";

// Uma conta: no celular os números ficam embaixo do nome; no computador, em colunas.
function Conta({ c }: { c: ContaResultado }) {
  const dif = c.gasto - c.verba;
  const motivos = [!c.okCpa ? (c.cpa == null ? "sem conversas no mês" : "CPA acima do limite") : "", !c.okInvest ? `investiu ${brl(Math.abs(dif))} ${dif > 0 ? "a mais" : "a menos"}` : ""].filter(Boolean);
  return (
    <li className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-white/10 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_13rem]">
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <div className="font-semibold break-words">{c.nome}</div>
        {c.manual ? <div className="text-sm text-zinc-400">Resultado ajustado pelo estrategista</div> : !c.bateu ? <div className="text-sm text-zinc-300 first-letter:uppercase">{motivos.join(" e ")}</div> : null}
      </div>
      <div className="text-sm">
        <div className="text-zinc-400">CPA</div>
        <div className="tabular-nums"><b className={c.okCpa ? NA : FORA}>{c.cpa == null ? "sem CPA" : brl(c.cpa)}</b> <span className="text-zinc-400">ideal {brl(c.cpaIdeal)}</span></div>
      </div>
      <div className="text-sm">
        <div className="text-zinc-400">Investimento</div>
        <div className="tabular-nums"><b className={c.okInvest ? NA : FORA}>{brl(c.gasto)}</b> <span className="text-zinc-400">de {brl(c.verba)}</span></div>
      </div>
    </li>
  );
}

export function ResultadoGestorView({ r }: { r: ResultadoGestor }) {
  const fora = r.contas.filter((c) => !c.bateu);
  const na = r.contas.filter((c) => c.bateu);
  const erros = errosPorExtenso(r.erros);
  const lista = (titulo: string, cor: string, contas: ContaResultado[]) =>
    contas.length ? (
      <section className="mt-8">
        <h2 className="mb-2 font-display text-lg font-bold">{titulo} <span className={cor}>{contas.length}</span></h2>
        <ul>{contas.map((c, i) => <Conta key={`${c.nome}${i}`} c={c} />)}</ul>
      </section>
    ) : null;
  return (
    <main className="dark min-h-screen bg-[#070F20] text-zinc-100 [color-scheme:dark]">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
        <h1 className="font-display text-2xl font-extrabold">{r.gestor}</h1>
        <p className="mt-1 text-zinc-300">Resultado de {mesPorExtenso(r.mes)}{r.parcialAte ? `, parcial até ${diaMes(r.parcialAte)}` : ""}</p>

        <div className="mt-6 flex flex-wrap gap-x-12 gap-y-4">
          <div><div className="text-sm text-zinc-400">Contas na meta</div><div className="font-display text-3xl font-extrabold tabular-nums">{r.bateram} de {r.total} <span className="text-lg font-bold text-zinc-300">{pctResultado(r.percentual)}</span></div></div>
          <div><div className="text-sm text-zinc-400">Pontuação</div><div className="font-display text-3xl font-extrabold tabular-nums">{r.pontos} <span className="text-lg font-bold text-zinc-300">de 100</span></div></div>
        </div>
        {r.desclassificado ? <p className="mt-4 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">Desclassificado do ranking deste mês por erro gravíssimo.</p> : null}

        <section className="mt-8">
          <h2 className="mb-2 font-display text-lg font-bold">Pontos por critério</h2>
          <ul>
            {r.criterios.map((c) => (
              <li key={c.titulo} className="flex items-baseline justify-between gap-4 border-t border-white/10 py-2.5">
                <span>{c.titulo}{c.nivel ? <span className="block text-sm text-zinc-400">{c.nivel}</span> : null}</span>
                <span className="shrink-0 tabular-nums">{c.pontos == null ? <span className="text-zinc-400">sem nota ainda</span> : <><b>{c.pontos}</b> <span className="text-zinc-400">de {c.max}</span></>}</span>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-4 border-t border-white/10 py-2.5"><span>Descontos por erro</span><span className={erros ? FORA : "text-zinc-400"}>{erros || "nenhum"}</span></li>
          </ul>
        </section>

        {lista("Fora da meta", FORA, fora)}
        {lista("Na meta", NA, na)}
        <p className="mt-8 text-sm text-zinc-400">A conta bate a meta com CPA menos de R$ 1,50 acima do ideal e investimento a menos de R$ 100 da verba do mês.</p>
      </div>
    </main>
  );
}
