// Dez/2026: imagem (PNG) do gráfico do Relatório semanal — os 7 dias da semana fechada (sem hoje), no mesmo visual
// do gráfico do Hub (Feedback por print): Conversas no período, Custo por resultado no período, Resultado por dia
// (área) e Custo por resultado por dia (barras + linha do CPA ideal). Gerada no servidor (next/og) e anexada ao
// feedback como print — vai no WhatsApp junto com a mensagem.

import { ImageResponse } from "next/og";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FEEDBACK_BUCKET } from "@/lib/feedbacks/core";
import type { Dia } from "./dados";

const W = 1080;
const H = 1270;
const NAVY = "#1c3458";
const ROXO = "#7c78f0";
const ROXO_CLARO = "#b9b6fa";
const CINZA = "#64748b";

const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const brl = (v: number, casas = 2) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;

function curva(pts: Array<{ x: number; y: number }>): string {
  if (pts.length < 2) return pts.length ? `M${pts[0].x} ${pts[0].y}` : "";
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x} ${p2.y}`;
  }
  return d;
}

function Cartao({ titulo, children, altura, extra }: { titulo: string; children: React.ReactNode; altura: number; extra?: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", background: "#ffffff", borderRadius: 24, padding: "26px 32px", height: altura, boxShadow: "0 4px 10px rgba(15,23,42,0.10)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: NAVY }}>{titulo}</div>
        {extra ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 22, color: "#dc2626" }}>
            <div style={{ display: "flex", width: 30, height: 3, background: "#f87171" }} />
            {extra}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export async function graficoSemanaPng(o: { cliente: string; dias: Dia[]; ideal: number | null }): Promise<Buffer> {
  const dias = o.dias;
  const conv = dias.reduce((s, d) => s + d.conv, 0);
  const gasto = dias.reduce((s, d) => s + d.spend, 0);
  const custo = conv > 0 ? gasto / conv : null;

  // --- área: resultado por dia
  const PW = 940; // largura útil do desenho
  const PH = 260;
  const maxConv = Math.max(1, ...dias.map((d) => d.conv));
  const MARGEM = 34; // os pontos das pontas não encostam na borda
  const passo = dias.length > 1 ? (PW - 2 * MARGEM) / (dias.length - 1) : 0;
  const pts = dias.map((d, i) => ({ x: Math.round(MARGEM + i * passo), y: Math.round(PH - (d.conv / maxConv) * (PH - 40)) }));
  const linha = curva(pts);
  const area = pts.length ? `${linha} L${pts[pts.length - 1].x} ${PH} L${pts[0].x} ${PH} Z` : "";

  // --- barras: custo por resultado por dia
  const cpas = dias.map((d) => (d.conv > 0 ? d.spend / d.conv : null));
  const maxCpa = Math.max(1, ...cpas.map((c) => c ?? 0), o.ideal ?? 0) * 1.15;
  const BH = 250;
  const yIdeal = o.ideal != null ? Math.round(BH - (o.ideal / maxCpa) * BH) : null;

  const el = (
    <div style={{ display: "flex", flexDirection: "column", width: W, height: H, background: "#eef2f7", padding: 40, gap: 26, fontFamily: "Geist" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 40, fontWeight: 800, color: NAVY }}>{o.cliente}</div>
        <div style={{ display: "flex", fontSize: 26, color: CINZA, marginTop: 6 }}>
          {dias.length ? `Resultados de ${ddmm(dias[0].date)} a ${ddmm(dias[dias.length - 1].date)}` : "Sem dados no período"}
        </div>
      </div>

      <div style={{ display: "flex", gap: 26 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, background: "#ffffff", borderRadius: 24, padding: "24px 30px", boxShadow: "0 4px 10px rgba(15,23,42,0.10)" }}>
          <div style={{ display: "flex", fontSize: 26, color: NAVY }}>Conversas no período</div>
          <div style={{ display: "flex", fontSize: 60, fontWeight: 800, color: NAVY, marginTop: 6 }}>{conv.toLocaleString("pt-BR")}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, background: "#ffffff", borderRadius: 24, padding: "24px 30px", boxShadow: "0 4px 10px rgba(15,23,42,0.10)" }}>
          <div style={{ display: "flex", fontSize: 26, color: NAVY }}>Custo por resultado no período</div>
          <div style={{ display: "flex", fontSize: 60, fontWeight: 800, color: NAVY, marginTop: 6 }}>{custo == null ? "—" : brl(custo)}</div>
        </div>
      </div>

      <Cartao titulo="Resultado por dia" altura={430}>
        <div style={{ display: "flex", position: "relative", width: PW, height: PH, marginTop: 50, marginLeft: 10 }}>
          <svg width={PW} height={PH} viewBox={`0 0 ${PW} ${PH}`}>
            <path d={area} fill={ROXO_CLARO} fillOpacity={0.55} />
            <path d={linha} fill="none" stroke={ROXO} strokeWidth={5} />
            {pts.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={7} fill="#ffffff" stroke={ROXO} strokeWidth={4} />
            ))}
          </svg>
          {pts.map((p, i) => (
            <div key={`v${i}`} style={{ display: "flex", position: "absolute", left: p.x - 40, top: p.y - 44, width: 80, justifyContent: "center", fontSize: 26, fontWeight: 700, color: NAVY }}>
              {String(dias[i].conv)}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", position: "relative", width: PW, height: 34, marginTop: 14, marginLeft: 10 }}>
          {pts.map((p, i) => (
            <div key={`d${i}`} style={{ display: "flex", position: "absolute", left: p.x - 40, width: 80, justifyContent: "center", fontSize: 22, color: CINZA }}>
              {ddmm(dias[i].date)}
            </div>
          ))}
        </div>
      </Cartao>

      <Cartao titulo="Custo por resultado por dia" altura={430} extra={o.ideal != null ? `CPA ideal ${brl(o.ideal)}` : null}>
        <div style={{ display: "flex", position: "relative", width: PW + 20, height: BH, marginTop: 60 }}>
          <div style={{ display: "flex", width: PW + 20, height: BH, alignItems: "flex-end", justifyContent: "space-around" }}>
            {cpas.map((c, i) => {
              const h = c == null ? 0 : Math.max(6, Math.round((c / maxCpa) * BH));
              return (
                <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 90 }}>
                  <div style={{ display: "flex", fontSize: 22, fontWeight: 700, color: c == null ? CINZA : NAVY, marginBottom: 6 }}>{c == null ? "—" : brl(c, 0)}</div>
                  <div style={{ display: "flex", width: 80, height: h, background: ROXO, borderRadius: 8 }} />
                </div>
              );
            })}
          </div>
          {yIdeal != null ? (
            <div style={{ display: "flex", position: "absolute", left: 0, top: yIdeal, width: PW + 20, height: 3, background: "#f87171" }} />
          ) : null}
        </div>
        <div style={{ display: "flex", width: PW + 20, justifyContent: "space-around", marginTop: 14 }}>
          {dias.map((d, i) => (
            <div key={i} style={{ display: "flex", width: 90, justifyContent: "center", fontSize: 22, color: CINZA }}>{ddmm(d.date)}</div>
          ))}
        </div>
      </Cartao>
    </div>
  );

  const res = new ImageResponse(el, { width: W, height: H });
  return Buffer.from(await res.arrayBuffer());
}

// Gera a imagem e guarda no Storage (bucket dos feedbacks), no mesmo lugar dos prints manuais.
export async function salvarGraficoSemana(
  db: SupabaseClient,
  ownerId: string,
  o: { cliente: string; dias: Dia[]; ideal: number | null },
): Promise<{ path: string; mime: string }> {
  const png = await graficoSemanaPng(o);
  const path = `${ownerId}/prints/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-relatorio.png`;
  const { error } = await db.storage.from(FEEDBACK_BUCKET).upload(path, png, { contentType: "image/png", upsert: true });
  if (error) throw new Error(`Storage: ${error.message}`);
  return { path, mime: "image/png" };
}
