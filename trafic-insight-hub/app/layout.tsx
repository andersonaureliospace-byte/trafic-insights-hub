import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Dez/2026: Inter na interface e nos números, Manrope nos títulos (identidade Marinho Ártico).
// Dez/2026 (15/12): fontes guardadas no projeto (app/fonts) — o build da Vercel não depende mais de baixar do Google
// Fonts (quando o Google falhava, o build inteiro quebrava). Mesmas fontes, versão variável (todos os pesos num arquivo).
const inter = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", weight: "100 900", variable: "--font-inter", display: "swap" });
const manrope = localFont({ src: "./fonts/manrope-latin-wght-normal.woff2", weight: "200 800", variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  title: "Trafic Insight Hub",
  description: "Painel interno de acompanhamento de tráfego pago (Meta Ads).",
  // Etapa 221: app no iPhone ("Adicionar à Tela de Início").
  appleWebApp: { capable: true, title: "Traffic", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#070F1F",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${manrope.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
