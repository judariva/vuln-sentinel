/**
 * Métricas de EJEMPLO para Tendencias (`/tendencias?ejemplo`): un año de `funnel.alerted` por nivel,
 * determinista, con unos días sin dato para que se vea la diferencia entre «cero» y «sin dato».
 * Siempre rotulado «ejemplo».
 *
 * C-1 (VS-FRONT-5b): días con alguna A en torno al 10 % (la demo: 39 de 365), y las métricas de
 * VS-API-2 (`alerts.by_vendor`, `alerts.by_device_type`) coherentes con `funnel.alerted`: cada alerta
 * del día se reparte a un fabricante y a un tipo de equipo, así que por nivel suman lo mismo. Los
 * fabricantes son ficticios y van normalizados como los da la API (minúsculas).
 */
import type { MetricRow } from "@/api/types";
import { EXAMPLE_DAY } from "@/fixtures/todayFlow";
import { addDays } from "@/lib/trends";

export const EXAMPLE_TREND_TO = addDays(EXAMPLE_DAY, -1);

/** Fabricantes ficticios, con su peso en el reparto. */
const VENDORS: [string, number][] = [
  ["halcyon", 5],
  ["meridian", 4],
  ["corvid", 3],
  ["tessera", 3],
  ["quillon", 2],
  ["basalt", 2],
  ["unknown", 1],
];
const DEVICES: [string, number][] = [
  ["server", 6],
  ["firewall_vpn", 5],
  ["router", 3],
  ["cloud", 2],
  ["endpoint", 2],
  ["database", 2],
  ["mobile", 1],
  ["unknown", 2],
];

export function exampleTrendRows(): MetricRow[] {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Otro generador para el reparto: no cambia la serie de alertas.
  let seed2 = 23;
  const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
  const pick = (xs: [string, number][]) => {
    let r = rnd2() * xs.reduce((n, [, w]) => n + w, 0);
    for (const [k, w] of xs) if ((r -= w) < 0) return k;
    return xs[0][0];
  };
  const rows: MetricRow[] = [];
  for (let i = 0; i < 364; i++) {
    const day = addDays(EXAMPLE_TREND_TO, -i);
    if (i % 53 === 17 || i % 97 === 40) continue; // sin dato (la fuente o el job no corrieron)
    const wave = 1 + Math.sin(i / 9) * 0.6;
    const a = rnd() < 0.1 ? 1 + (rnd() < 0.2 ? 1 : 0) : 0;
    const b = Math.floor(rnd() * 3 * wave);
    const c = Math.floor(rnd() * 4 * wave);
    const n = { A: a, B: b, C: c };
    rows.push(
      { day, metric: "funnel.alerted", dimension: "A", value: a },
      { day, metric: "funnel.alerted", dimension: "B", value: b },
      { day, metric: "funnel.alerted", dimension: "C", value: c },
    );
    for (const lv of ["A", "B", "C"] as const) {
      const byV = new Map<string, number>();
      const byD = new Map<string, number>();
      for (let k = 0; k < n[lv]; k++) {
        const v = `${lv}:${pick(VENDORS)}`;
        const d = `${lv}:${pick(DEVICES)}`;
        byV.set(v, (byV.get(v) ?? 0) + 1);
        byD.set(d, (byD.get(d) ?? 0) + 1);
      }
      for (const [dimension, value] of byV) rows.push({ day, metric: "alerts.by_vendor", dimension, value });
      for (const [dimension, value] of byD) rows.push({ day, metric: "alerts.by_device_type", dimension, value });
    }
  }
  return rows;
}
