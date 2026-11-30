import type { NextConfig } from "next";

// Update 2026-11-30: force a fresh Vercel build for the manager performance summary.
// na Vercel, sem reaproveitar cache antigo — algumas rotas novas (Etapa 53/55)
// não tinham entrado no build anterior por causa do cache reaproveitado.
const nextConfig: NextConfig = {
  // Etapa 221: service worker do app no celular — nunca em cache (assim cada deploy já vale no iPhone).
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
