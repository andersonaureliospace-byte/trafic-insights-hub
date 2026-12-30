import type { Metadata } from "next";
import { AdesaoGestor } from "@/components/estrategia/adesao-gestor";

// Link externo pros gestores preencherem a adesão (sem login).
export const metadata: Metadata = {
  title: "Adesão das ofertas",
  description: "Marque quais contas vão aderir à promoção do mês.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <AdesaoGestor token={(await params).token} />;
}
