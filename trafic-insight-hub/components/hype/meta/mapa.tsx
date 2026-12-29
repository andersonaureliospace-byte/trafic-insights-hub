"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Circle, Map as Mapa, Marker } from "leaflet";
import { Btn } from "@/components/estrategia/ui";
import { campo, Erro } from "@/components/hype/meta/base";

// Escolher o ponto no mapa: busca o endereço ou clica; o círculo mostra o raio de verdade. Mapa do OpenStreetMap (sem chave).
export interface Ponto {
  lat: number;
  lng: number;
  raio: number;
}
const CENTRO = { lat: -7.1928, lng: -48.2044 }; // Araguaína

export function MapaPonto({ valor, onMudar }: { valor: Ponto | null; onMudar: (p: Ponto | null) => void }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<Mapa | null>(null);
  const pecas = useRef<{ marca: Marker; circulo: Circle } | null>(null);
  const atual = useRef({ valor, onMudar });
  const [pronto, setPronto] = useState(false);
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<Array<{ display_name: string; lat: string; lon: string }> | null>(null);
  const [erro, setErro] = useState("");
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    atual.current = { valor, onMudar };
  });

  useEffect(() => {
    let vivo = true;
    void import("leaflet").then((L) => {
      if (!vivo || !div.current) return;
      const v = atual.current.valor;
      const m = L.map(div.current).setView(v ?? CENTRO, v ? 13 : 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      m.on("click", (e) => atual.current.onMudar({ lat: e.latlng.lat, lng: e.latlng.lng, raio: atual.current.valor?.raio ?? 3 }));
      mapa.current = m;
      setPronto(true);
    });
    return () => {
      vivo = false;
      mapa.current?.remove();
      mapa.current = null;
      pecas.current = null;
    };
  }, []);

  useEffect(() => {
    let vivo = true;
    void import("leaflet").then((L) => {
      const m = mapa.current;
      if (!vivo || !m) return;
      if (!valor) {
        pecas.current?.marca.remove();
        pecas.current?.circulo.remove();
        pecas.current = null;
        return;
      }
      if (!pecas.current) {
        const icon = L.divIcon({ className: "", html: '<div style="width:18px;height:18px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 1px 5px #0008"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
        const marca = L.marker(valor, { draggable: true, icon, title: "Arraste pra ajustar" }).addTo(m);
        marca.on("dragend", () => {
          const p = marca.getLatLng();
          atual.current.onMudar({ lat: p.lat, lng: p.lng, raio: atual.current.valor?.raio ?? 3 });
        });
        pecas.current = { marca, circulo: L.circle(valor, { radius: valor.raio * 1000, color: "#2563eb", weight: 2, fillOpacity: 0.15, interactive: false }).addTo(m) };
      }
      pecas.current.marca.setLatLng(valor);
      pecas.current.circulo.setLatLng(valor).setRadius(valor.raio * 1000);
      m.fitBounds(pecas.current.circulo.getBounds(), { padding: [20, 20] });
    });
    return () => {
      vivo = false;
    };
  }, [valor, pronto]);

  async function buscar() {
    if (q.trim().length < 3) return;
    setBuscando(true);
    setErro("");
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=br&accept-language=pt-BR&q=${encodeURIComponent(q)}`);
      if (!r.ok) throw new Error();
      setAchados((await r.json()) as Array<{ display_name: string; lat: string; lon: string }>);
    } catch {
      setErro("A busca de endereço não respondeu. Tente de novo ou clique direto no mapa.");
    }
    setBuscando(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void buscar(); } }} placeholder="Rua, bairro ou lugar, e a cidade" aria-label="Buscar endereço" className={`${campo} min-w-0 flex-1`} />
        <Btn onClick={() => void buscar()} disabled={buscando || q.trim().length < 3}>{buscando ? "Buscando…" : "Buscar"}</Btn>
      </div>
      <Erro>{erro}</Erro>
      {achados ? (
        <div className="rounded-lg border border-zinc-200 dark:border-white/10">
          {achados.map((a) => (
            <button key={`${a.lat}${a.lon}`} type="button" onClick={() => { onMudar({ lat: Number(a.lat), lng: Number(a.lon), raio: valor?.raio ?? 3 }); setAchados(null); }} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5">{a.display_name}</button>
          ))}
          {!achados.length ? <p className="p-2.5 text-sm text-zinc-500">Endereço não encontrado. Tente só a rua e a cidade, ou clique no mapa.</p> : null}
        </div>
      ) : null}
      <div ref={div} className="relative isolate z-0 h-80 w-full overflow-hidden rounded-lg border border-zinc-300 dark:border-white/10" />
      {valor ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex min-w-60 flex-1 items-center gap-2">Raio <input type="range" min={1} max={80} value={valor.raio} onChange={(e) => onMudar({ ...valor, raio: Number(e.target.value) })} className="flex-1" /> <b className="w-14 tabular-nums">{valor.raio} km</b></label>
          <Btn small onClick={() => onMudar(null)}>Tirar ponto</Btn>
        </div>
      ) : <p className="text-xs text-zinc-500">Clique no mapa pra marcar o ponto. Depois dá pra arrastar e mudar o raio.</p>}
    </div>
  );
}
