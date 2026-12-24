"use client";

import { PausaAvisosBotao } from "@/components/estrategia/pausa-avisos";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
// Etapa 256: o botão "Gravar" fica só em Clientes → Feedbacks; o gravador continua aqui na casca pra a gravação
// seguir (e a barrinha flutuante aparecer) mesmo navegando entre as telas do Hub.
import { GravadorProvider } from "@/components/estrategia/gravador";
import { DisparoMonitor } from "@/components/estrategia/disparo-monitor";
import { RecarregarApp } from "@/components/estrategia/recarregar-app";
import { NamingPopup } from "@/components/estrategia/naming-popup";
import { AgencySwitch } from "@/components/hype/agency-switch";
import { SinoAvisos, SolicitacoesProvider } from "@/components/estrategia/solicitacoes";
import { IconChevron, IconGear, IconLogo, IconMoon, IconSun } from "@/components/estrategia/icons";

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

function useAtivo(href: string) {
  const pathname = usePathname();
  return pathname === href || pathname.startsWith(`${href}/`);
}

const NAV_ON = "bg-blue-600/10 text-blue-700 dark:bg-white/10 dark:text-white";
const NAV_OFF = "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white";

function Item({ href, children }: { href: string; children: ReactNode }) {
  const on = useAtivo(href);
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${on ? NAV_ON : NAV_OFF}`}
    >
      {children}
    </Link>
  );
}

// Dez/2026: "Relacionamento" agrupa Solicitações, Lembretes, Feedback e Disparos num menu só (menos itens soltos no topo).
function Grupo({ label, itens }: { label: string; itens: Array<{ href: string; label: string; desc: string }> }) {
  const pathname = usePathname();
  const on = itens.some((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  function abrir() {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: r.left });
    setOpen((v) => !v);
  }
  useEffect(() => {
    if (!open) return;
    const fora = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const fechar = () => setOpen(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", fechar);
    window.addEventListener("scroll", fechar, true);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", fechar);
      window.removeEventListener("scroll", fechar, true);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        ref={btnRef}
        onClick={abrir}
        aria-expanded={open}
        className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${on ? NAV_ON : NAV_OFF}`}
      >
        {label} <IconChevron />
      </button>
      {open && pos ? (
        <div style={{ top: pos.top, left: pos.left }} className="fixed z-50 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#0D1830]">
          {itens.map((i) => {
            const ativo = pathname === i.href || pathname.startsWith(`${i.href}/`);
            return (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => setOpen(false)}
                className={`block rounded-lg px-3 py-2 ${ativo ? "bg-blue-600/10" : "hover:bg-zinc-100 dark:hover:bg-white/5"}`}
              >
                <div className={`text-sm font-medium ${ativo ? "text-blue-700 dark:text-blue-300" : ""}`}>{i.label}</div>
                <div className="text-xs text-zinc-500">{i.desc}</div>
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function IconLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  const on = useAtivo(href);
  return (
    <Link
      href={href}
      title={label}
      aria-label={label}
      aria-current={on ? "page" : undefined}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${on ? NAV_ON : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-white"}`}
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
  // Dez/2026: as telas só aparecem depois de ler o filtro salvo (antes abriam com "Todos" e trocavam sozinhas pro
  // responsável salvo um instante depois). Se a leitura demorar mais de 2,5 s, abre assim mesmo.
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- tema guardado neste navegador
      if (localStorage.getItem(THEME_KEY) === "light") setTheme("light");
    } catch {
      /* sem armazenamento: fica no escuro */
    }
    const t = setTimeout(() => setPronto(true), 2500);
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
      } finally {
        clearTimeout(t);
        setPronto(true);
      }
    })();
    return () => clearTimeout(t);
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
      <div className={`${theme} flex min-h-screen flex-1 flex-col bg-zinc-50 text-zinc-900 dark:bg-[#070F1F] dark:text-zinc-100 font-sans`}>
        {/* Etapa 353: auditoria de nomenclatura dos novos — só o gestor recebe o popup (dentro do tema, pra seguir o modo escuro) */}
        {isGestor ? <NamingPopup /> : null}
        {/* Dez/2026: menu do topo enxuto — marca, 4 destinos e, à direita, ícones (avisos, recarregar, tema, configurações). */}
        <header
          className="sticky top-0 z-30 border-b border-zinc-200 bg-white/90 backdrop-blur-xl dark:border-white/10 dark:bg-[#0B1730]/90"
          style={{ paddingTop: "env(safe-area-inset-top)" }} // Dez/2026: no app do iPhone o relógio/bateria não cobre o menu
        >
          {/* Dez/2026: no celular o menu desce pra uma segunda linha que rola pro lado */}
          <div className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 px-3 md:h-14 md:flex-nowrap lg:px-6">
            <Link href={isGestor ? "/estrategia/trafego" : "/estrategia/inicio"} className="flex shrink-0 items-center gap-2 pr-1" aria-label="Trafic Insight Hub — início">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white dark:bg-blue-400 dark:text-[#071225]">
                <IconLogo size={16} />
              </span>
              <span className="hidden font-display text-[15px] font-extrabold tracking-tight whitespace-nowrap sm:inline">Trafic Insight Hub</span>
            </Link>
            {/* Etapa 370: só o master troca entre SPEED (este Hub) e HYPE (prospecção de sites) */}
            {role === "master" ? <AgencySwitch active="speed" /> : null}
            <nav aria-label="Principal" className="order-last -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-0.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none] md:order-none md:mx-0 md:w-auto md:overflow-visible md:px-0 md:pb-0">
              {isGestor ? null : <Item href="/estrategia/inicio">Início</Item>}
              <Item href="/estrategia/trafego">Acompanhamento</Item>
              {isGestor ? (
                <>
                  <Item href="/estrategia/adesao">Adesão</Item>
                  <Item href="/estrategia/configuracoes/cobrancas">Cobranças</Item>
                </>
              ) : (
                <>
                  <Item href="/estrategia/conversao">Conversão</Item>
                  <Item href="/estrategia/ofertas">Ofertas</Item>
                  <Item href="/estrategia/adesao">Adesão</Item>
                  <Grupo
                    label="Relacionamento"
                    itens={[
                      { href: "/estrategia/demandas-gestores", label: "Demandas", desc: "O que foi pedido aos gestores, conferido pela API" },
                      { href: "/estrategia/solicitacoes", label: "Solicitações", desc: "Artes, vídeos e copys pedidos" },
                      { href: "/estrategia/lembretes", label: "Lembretes", desc: "O que combinar e cobrar" },
                      { href: "/estrategia/feedback", label: "Feedback", desc: "Mensagens da semana pros clientes" },
                      { href: "/estrategia/disparos", label: "Disparos", desc: "Texto, imagem e áudio pros grupos" },
                    ]}
                  />
                </>
              )}
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {isGestor ? null : <PausaAvisosBotao />}
              <SinoAvisos />
              <RecarregarApp />
              <button
                onClick={toggleTheme}
                title={theme === "dark" ? "Modo claro" : "Modo escuro"}
                aria-label={theme === "dark" ? "Mudar pro modo claro" : "Mudar pro modo escuro"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-white"
              >
                {theme === "dark" ? <IconSun /> : <IconMoon />}
              </button>
              {isGestor ? null : (
                <IconLink href="/estrategia/configuracoes" label="Configurações">
                  <IconGear />
                </IconLink>
              )}
              <span className="mx-1 hidden h-6 w-px bg-zinc-200 xl:block dark:bg-white/10" />
              <span className="hidden max-w-[12rem] truncate text-xs text-zinc-500 xl:inline" title={email ?? ""}>
                {email}
              </span>
              <SignOutButton />
            </div>
          </div>
        </header>
        {/* Etapa 340: o WhatsApp lateral saiu (não era usado). */}
        <main className="min-w-0 flex-1">
          {pronto ? (
            children
          ) : (
            <div className="p-10 text-center text-sm text-zinc-500">Carregando…</div>
          )}
        </main>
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
    <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-6 pb-4 lg:px-6">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">{title}</h1>
        {sub ? <p className="mt-1 text-sm text-zinc-500">{sub}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {semFiltro ? null : (
          <>
        <label htmlFor="estr-resp" className="text-sm text-zinc-500">Responsável</label>
        <select
          id="estr-resp"
          value={ui.resp}
          onChange={(e) => setUi({ resp: e.target.value })}
          className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]"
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
