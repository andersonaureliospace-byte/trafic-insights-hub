"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
// Etapa 256: o botão "Gravar" fica só em Clientes → Feedbacks; o gravador continua aqui na casca pra a gravação
// seguir (e a barrinha flutuante aparecer) mesmo navegando entre as telas do Hub.
import { GravadorProvider } from "@/components/estrategia/gravador";
import { DisparoMonitor } from "@/components/estrategia/disparo-monitor";
import { RecarregarApp } from "@/components/estrategia/recarregar-app";
import { NamingPopup } from "@/components/estrategia/naming-popup";
import { AgencySwitch } from "@/components/hype/agency-switch";
import { SinoAvisos, SolicitacoesProvider } from "@/components/estrategia/solicitacoes";

// Etapa 238: casca do Hub estratégico — menu de cima (Acompanhamento, Demandas, Disparos e Configurações), botão de Modo escuro/claro e o filtro de Responsável compartilhado entre as telas.
// Filtro e lista de responsáveis ficam no Supabase (valem em qualquer navegador); o tema fica no navegador.

export interface EstrUi {
  resp: string; // "" = todos
  period: string;
  sort: string;
}

// Etapa 239: gestor = nome + WhatsApp. A lista antiga (só nomes) é lida e convertida sozinha.
export interface Gestor {
  name: string;
  whatsapp: string;
  tag: string; // Etapa 241: identificação do responsável na nomenclatura (ex.: AND)
}

interface Ctx {
  role: "master" | "estrategista" | "gestor"; // Etapa 352
  ui: EstrUi;
  setUi: (patch: Partial<EstrUi>) => void;
  gestores: string[]; // só os nomes (filtro e ficha do cliente)
  gestoresFull: Gestor[];
  saveGestores: (list: Gestor[]) => Promise<void>;
}

export function parseGestores(v: unknown): Gestor[] {
  if (!Array.isArray(v)) return [];
  const out: Gestor[] = [];
  for (const x of v) {
    if (typeof x === "string" && x.trim()) out.push({ name: x.trim(), whatsapp: "", tag: "" });
    else if (x && typeof x === "object" && typeof (x as Gestor).name === "string" && (x as Gestor).name.trim()) {
      out.push({
        name: (x as Gestor).name.trim(),
        whatsapp: String((x as Gestor).whatsapp ?? "").trim(),
        tag: String((x as Gestor).tag ?? "").trim().toUpperCase(),
      });
    }
  }
  return out;
}

const DEFAULT_UI: EstrUi = { resp: "", period: "u3", sort: "cpa" };
const EstrCtx = createContext<Ctx>({ role: "estrategista", ui: DEFAULT_UI, setUi: () => {}, gestores: [], gestoresFull: [], saveGestores: async () => {} });
export const useEstr = () => useContext(EstrCtx);

const THEME_KEY = "estrategia_theme";

async function putPref(key: string, value: unknown) {
  await fetch("/api/estrategia/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) });
}

function Item({ href, children, small }: { href: string; children: ReactNode; small?: boolean }) {
  const pathname = usePathname();
  const on = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      className={`rounded-md whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${
        small ? "px-2 py-1 text-xs" : "px-2.5 py-1.5 text-sm font-medium"
      } ${
        on
          ? "bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
      }`}
    >
      {children}
    </Link>
  );
}

export function EstrategiaShell({
  email,
  role = "estrategista",
  children,
}: {
  email: string | null;
  role?: Ctx["role"];
  children: ReactNode;
}) {
  const isGestor = role === "gestor";
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [ui, setUiState] = useState<EstrUi>(DEFAULT_UI);
  const [gestoresFull, setGestores] = useState<Gestor[]>([]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- tema guardado neste navegador
      if (localStorage.getItem(THEME_KEY) === "light") setTheme("light");
    } catch {
      /* sem armazenamento: fica no escuro */
    }
    void (async () => {
      try {
        const [u, g] = await Promise.all([
          fetch("/api/estrategia/prefs?key=estrategia_ui", { cache: "no-store" }).then((r) => r.json()),
          fetch("/api/estrategia/prefs?key=gestores", { cache: "no-store" }).then((r) => r.json()),
        ]);
        if (u.value && typeof u.value === "object") setUiState((cur) => ({ ...cur, ...(u.value as Partial<EstrUi>) }));
        setGestores(parseGestores(g.value));
      } catch {
        /* segue com o padrão */
      }
    })();
  }, []);

  const setUi = useCallback((patch: Partial<EstrUi>) => {
    setUiState((cur) => {
      const next = { ...cur, ...patch };
      void putPref("estrategia_ui", next).catch(() => {});
      return next;
    });
  }, []);

  const saveGestores = useCallback(async (list: Gestor[]) => {
    const seen = new Set<string>();
    const clean = list
      .map((g) => ({ name: g.name.trim(), whatsapp: g.whatsapp.trim(), tag: (g.tag ?? "").trim().toUpperCase() }))
      .filter((g) => g.name && !seen.has(g.name.toLowerCase()) && seen.add(g.name.toLowerCase()));
    setGestores(clean);
    const res = await fetch("/api/estrategia/prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "gestores", value: clean }),
    }).then((r) => r.json());
    if (res.error) throw new Error(res.error);
  }, []);

  const gestores = useMemo(() => gestoresFull.map((g) => g.name), [gestoresFull]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* só nesta sessão */
    }
  }

  const value = useMemo(() => ({ role, ui, setUi, gestores, gestoresFull, saveGestores }), [role, ui, setUi, gestores, gestoresFull, saveGestores]);

  return (
    <EstrCtx.Provider value={value}>
      <GravadorProvider>
      {/* Etapa 377: solicitações dos clientes + lembretes (sino de avisos) — só estrategista/master */}
      <SolicitacoesProvider enabled={!isGestor}>
      {isGestor ? null : <DisparoMonitor />}
      <div className={`${theme} flex min-h-screen flex-1 flex-col bg-zinc-50 text-zinc-900 dark:bg-[#0b0e14] dark:text-zinc-100`}>
        {/* Etapa 353: auditoria de nomenclatura dos novos — só o gestor recebe o popup (dentro do tema, pra seguir o modo escuro) */}
        {isGestor ? <NamingPopup /> : null}
        {/* Etapa 243: um menu só, fino, no topo (o menu antigo do hub operacional e a barra lateral saíram). */}
        <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0e14]/85">
          <div className="flex h-12 items-center gap-2 overflow-x-auto px-3 lg:px-6">
            {/* Etapa 370: só o master troca entre SPEED (este Hub) e HYPE (prospecção de sites) */}
            {role === "master" ? (
              <AgencySwitch active="speed" />
            ) : (
              <span className="mr-2 text-sm font-bold tracking-tight whitespace-nowrap text-blue-700 dark:text-blue-400">Trafic Insight Hub</span>
            )}
            <nav className="flex items-center gap-0.5">
              <Item href="/estrategia/trafego">Acompanhamento</Item>
              {isGestor ? (
                <Item href="/estrategia/configuracoes/cobrancas">Cobranças</Item>
              ) : (
                <>
                  {role === "master" ? <Item href="/estrategia/performance">Análise de performance</Item> : null}
                  <Item href="/estrategia/solicitacoes">Solicitações</Item>
                  <Item href="/estrategia/lembretes">Lembretes</Item>
                  <Item href="/estrategia/feedback">Feedback</Item>
                  <Item href="/estrategia/disparos">Disparos</Item>
                  <Item href="/estrategia/configuracoes">Configurações</Item>
                </>
              )}
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <SinoAvisos />
              <RecarregarApp />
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
        {/* Etapa 340: o WhatsApp lateral saiu (não era usado). */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      </SolicitacoesProvider>
      </GravadorProvider>
    </EstrCtx.Provider>
  );
}

// Cabeçalho das telas: título, subtítulo e, à direita, o filtro de Responsável + ações da tela.
export function PageHeader({ title, sub, children, noFilter }: { title: string; sub?: string; children?: ReactNode; noFilter?: boolean }) {
  const { ui, setUi, gestores, role } = useEstr();
  const semFiltro = noFilter || role === "gestor"; // Etapa 352: gestor só vê as contas dele — sem filtro de Responsável
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-4 lg:px-6 dark:border-white/10">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="text-xs text-zinc-500">{sub}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {semFiltro ? null : (
          <>
        <label htmlFor="estr-resp" className="text-xs text-zinc-500">Responsável</label>
        <select
          id="estr-resp"
          value={ui.resp}
          onChange={(e) => setUi({ resp: e.target.value })}
          className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#141924]"
        >
          <option value="">Todos</option>
          {gestores.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
          <option value="__none">Sem responsável</option>
        </select>
          </>
        )}
        {children}
      </div>
    </div>
  );
}
