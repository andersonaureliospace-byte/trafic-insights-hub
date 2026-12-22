import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Etapa 250: o app instalado (celular ou computador) abre em "/", e aqui decide a tela: no celular, as telas rápidas
// (/m); no computador, o Hub estratégico. Antes o atalho abria sempre /m, e o app instalado no PC caía na versão de celular.

export default async function RootPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Dez/2026: o celular também abre o Hub (agora ele se ajusta à tela). A versão simplificada antiga continua em /m.
  redirect("/estrategia/inicio"); // Dez/2026: abre no Início (o gestor é levado pro Acompanhamento pelo proxy)
}
