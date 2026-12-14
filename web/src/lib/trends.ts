import type { MetricRow } from "@/api/types";
import { METRIC } from "@/api/metrics";
import type { TodayFlow } from "@/engine/contract";
import { isWithdrawnIn, withdrawnOfFlow } from "@/lib/today";

/**
 * Datos de Tendencias (VS-FRONT-4, tramo 5). E y N salen de `metric_daily`
 * (`/v1/metrics/daily.json`, métrica `funnel.alerted` por nivel); O, del documento del día. Un día
 * sin fila NO es un día con cero alertas: es un día sin dato, y se pinta distinto.
 */

type Lv = "A" | "B" | "C";
export interface DayAlerts {
  day: string;
  A: number;
  B: number;
  C: number;
}

/** Evaluaciones con alerta por día y nivel; solo los días con alguna fila de `funnel.alerted`. */
export function dailyAlerts(rows: MetricRow[]): DayAlerts[] {
  const m = new Map<string, DayAlerts>();
  for (const r of rows) {
    if (r.metric !== METRIC.alerted) continue;
    const d = m.get(r.day) ?? { day: r.day, A: 0, B: 0, C: 0 };
    if (r.dimension === "A" || r.dimension === "B" || r.dimension === "C") d[r.dimension as Lv] += r.value;
    m.set(r.day, d);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  return iso(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS);
}

/** Serie continua de `n` días que acaba en `to`; los días sin fila llevan `null`. */
export function series(days: DayAlerts[], to: string, n: number): { day: string; v: DayAlerts | null }[] {
  const by = new Map(days.map((d) => [d.day, d]));
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(to, i - n + 1);
    return { day, v: by.get(day) ?? null };
  });
}

export interface TrendSummary {
  to: string;
  /** Primer día con dato de toda la serie; `null` si no hay ninguno. */
  start: string | null;
  last: { A: number; B: number; C: number; total: number; days: number };
  prev: { total: number; days: number };
}

/**
 * Frase de resumen de Tendencias (VS-FRONT-IA-2, punto 11): los últimos 30 días que acaban en `to`
 * frente a los 30 anteriores, solo con días que tienen dato (un día sin fila no es un cero).
 */
export function trendSummary(rows: MetricRow[], to: string): TrendSummary {
  const days = dailyAlerts(rows);
  const from = addDays(to, -29);
  const prevFrom = addDays(to, -59);
  const last = { A: 0, B: 0, C: 0, total: 0, days: 0 };
  const prev = { total: 0, days: 0 };
  for (const d of days) {
    if (d.day > to) continue;
    if (d.day >= from) {
      last.A += d.A;
      last.B += d.B;
      last.C += d.C;
      last.total += d.A + d.B + d.C;
      last.days++;
    } else if (d.day >= prevFrom) {
      prev.total += d.A + d.B + d.C;
      prev.days++;
    }
  }
  return { to, start: days.find((d) => d.day <= to)?.day ?? null, last, prev };
}

/** Rejilla de un año: columnas = semanas (lunes arriba), filas = día de la semana. */
export function yearGrid(days: DayAlerts[], to: string): { day: string; total: number | null; col: number; row: number }[] {
  const s = series(days, to, 364);
  const first = Date.parse(`${s[0].day}T00:00:00Z`);
  const offset = (new Date(first).getUTCDay() + 6) % 7; // lunes = 0
  return s.map(({ day, v }, i) => ({
    day,
    total: v ? v.A + v.B + v.C : null,
    col: Math.floor((i + offset) / 7),
    row: (i + offset) % 7,
  }));
}

// -- O · Sankey: fuente → limpieza → nivel -----------------------------------------------------------------

export interface SankeyLink {
  from: string;
  to: string;
  value: number;
}

export interface SankeyData {
  day: string;
  sources: { name: string; value: number }[];
  /** Columna central: elegibles y descartadas en la limpieza. */
  middle: { key: "eligible" | "discarded"; value: number }[];
  levels: { key: Lv | "none"; value: number }[];
  links: SankeyLink[];
  total: number;
}

/** Del documento del día, CVE a CVE (las que trae el documento, no los recuentos de cabecera). */
export function sankeyFromFlow(doc: TodayFlow): SankeyData {
  const links = new Map<string, number>();
  const add = (from: string, to: string) => links.set(`${from}→${to}`, (links.get(`${from}→${to}`) ?? 0) + 1);
  const src = new Map<string, number>();
  const mid = { eligible: 0, discarded: 0 };
  const lv = { A: 0, B: 0, C: 0, none: 0 };
  const w = withdrawnOfFlow(doc);
  for (const c of doc.cves) {
    const m = c.rules.eligible ? "eligible" : "discarded";
    src.set(c.source, (src.get(c.source) ?? 0) + 1);
    mid[m] += 1;
    add(`s:${c.source}`, `m:${m}`);
    if (m === "eligible") {
      // Una retirada (1.2.0) conserva su nivel, pero no es alerta: «sin nivel», con la misma puerta
      // que `flowLevels` (`withdrawnOfFlow`).
      const level = isWithdrawnIn(w, c.id) ? "none" : c.level_final;
      lv[level] += 1;
      add(`m:${m}`, `l:${level}`);
    }
  }
  return {
    day: doc.day,
    sources: [...src.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
    middle: [
      { key: "eligible", value: mid.eligible },
      { key: "discarded", value: mid.discarded },
    ],
    levels: (["A", "B", "C", "none"] as const).map((key) => ({ key, value: lv[key] })),
    links: [...links.entries()].map(([k, value]) => {
      const [from, to] = k.split("→");
      return { from, to, value };
    }),
    total: doc.cves.length,
  };
}
