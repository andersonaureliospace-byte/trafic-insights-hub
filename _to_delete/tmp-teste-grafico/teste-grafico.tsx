import { graficoSemanaPng } from "../lib/estrategia/relatorio-semanal/grafico";
import { writeFileSync } from "node:fs";
const dias = [["2026-12-07",8,80],["2026-12-08",11,140],["2026-12-09",17,180],["2026-12-10",10,112],["2026-12-11",16,128],["2026-12-12",20,140],["2026-12-13",13,247]].map(([date,conv,spend])=>({date:String(date),conv:Number(conv),spend:Number(spend)}));
graficoSemanaPng({ cliente: "IVS AMPARO", dias, ideal: 10.5 }).then((b) => { writeFileSync("tmp/teste-grafico.png", b); console.log("ok", b.length); }).catch((e) => { console.error("ERRO", e); process.exit(1); });
