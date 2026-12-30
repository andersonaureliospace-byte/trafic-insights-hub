import type { Metadata } from "next";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";
import { ResultadoGestorView } from "@/components/estrategia/resultado-gestor-view";
import { RESULTADO_DIAS, RESULTADO_PREFIX, TOKEN_RE, mesPorExtenso, type ResultadoSalvo } from "@/lib/estrategia/resultado-gestor";

export const dynamic = "force-dynamic";

// Link que o gestor recebe no WhatsApp: abre sem login e mostra só as contas dele, com os números do momento do envio.
const carregar = cache(async (token: string): Promise<ResultadoSalvo | null> => {
  if (!TOKEN_RE.test(token)) return null;
  const { data } = await createServiceClient().from("user_ui_prefs").select("pref_value").eq("pref_key", `${RESULTADO_PREFIX}${token}`).limit(1).maybeSingle();
  const r = data?.pref_value as ResultadoSalvo | undefined;
  if (!r) return null;
  const desde = Date.parse(r.enviadoEm ?? r.criadoEm);
  return Date.now() - desde > RESULTADO_DIAS * 86_400_000 ? null : r;
});

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await carregar((await params).token);
  const title = r ? `Resultado de ${r.gestor}, ${mesPorExtenso(r.mes)}` : "Resultado do mês";
  const description = r ? `${r.bateram} de ${r.total} contas na meta, ${r.pontos} pontos.` : "Link inválido ou vencido.";
  return { title, description, openGraph: { title, description }, robots: { index: false, follow: false } };
}

export default async function ResultadoPage({ params }: Props) {
  const r = await carregar((await params).token);
  if (r) return <ResultadoGestorView r={r} />;
  return (
    <main className="dark flex min-h-screen items-center justify-center bg-[#070F20] px-4 text-zinc-100">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-xl font-bold">Link inválido ou vencido</h1>
        <p className="mt-2 text-sm text-zinc-300">Peça um link novo pro seu estrategista.</p>
      </div>
    </main>
  );
}
