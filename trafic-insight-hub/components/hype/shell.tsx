"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { AgencySwitch } from "@/components/hype/agency-switch";

// Etapa 370: casca da HYPE — mesmo visual do Hub estratégico (menu fino no topo, modo claro/escuro).
const THEME_KEY = "estrategia_theme";

function Item({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const on = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      className={`rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${
        on
          ? "bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
      }`}
    >
      {children}
    </Link>
  );
}

export function HypeShell({ email, children }: { email: string | null; children: ReactNode }) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- tema guardado neste navegador
      if (localStorage.getItem(THEME_KEY) === "light") setTheme("light");
    } catch {
      /* fica no escuro */
    }
  }, []);
  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* só nesta sessão */
    }
  }
  return (
    <div className={`${theme} flex min-h-screen flex-1 flex-col bg-zinc-50 text-zinc-900 dark:bg-[#0b0e14] dark:text-zinc-100`}>
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0e14]/85">
        <div className="flex h-12 items-center gap-2 overflow-x-auto px-3 lg:px-6">
          <AgencySwitch active="hype" />
          <nav className="flex items-center gap-0.5">
            <Item href="/hype/prospeccao">Prospecção</Item>
            <Item href="/hype/trafego">Tráfego</Item>
            <Item href="/hype/clientes">Clientes</Item>
            <Item href="/hype/crm">CRM</Item>
            <Item href="/hype/financeiro">Financeiro</Item>
            <Item href="/hype/modelos">Modelos</Item>
            <Item href="/hype/configuracoes">Configurações</Item>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              onClick={toggleTheme}
              title={theme === "dark" ? "Modo claro" : "Modo escuro"}
              aria-label={theme === "dark" ? "Mudar pro modo claro" : "Mudar pro modo escuro"}
              className="h-8 w-8 rounded-md text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"
            >
              {theme === "dark" ? "☀" : "☾"}
            </button>
            <span className="hidden max-w-[12rem] truncate text-xs text-zinc-500 xl:inline" title={email ?? ""}>
              {email}
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}

export function HypeHeader({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-4 lg:px-6 dark:border-white/10">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="text-xs text-zinc-500">{sub}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
