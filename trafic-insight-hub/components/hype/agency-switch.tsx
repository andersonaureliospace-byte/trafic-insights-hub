"use client";

import Link from "next/link";

// Etapa 370: troca entre as duas agências — SPEED (Hub de tráfego) e HYPE (prospecção de sites). Só o master vê.
export function AgencySwitch({ active }: { active: "speed" | "hype" }) {
  const base = "px-2.5 py-1 text-xs font-bold tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-blue-500";
  const on = "bg-blue-600 text-white";
  const off = "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/5 dark:hover:text-zinc-100";
  return (
    <div className="mr-2 inline-flex shrink-0 overflow-hidden rounded-md border border-zinc-300 dark:border-white/15" role="group" aria-label="Agência">
      <Link href="/estrategia/trafego" className={`${base} ${active === "speed" ? on : off}`} aria-current={active === "speed" ? "page" : undefined}>
        SPEED
      </Link>
      <Link href="/hype/prospeccao" className={`${base} border-l border-zinc-300 dark:border-white/15 ${active === "hype" ? on : off}`} aria-current={active === "hype" ? "page" : undefined}>
        HYPE
      </Link>
    </div>
  );
}
