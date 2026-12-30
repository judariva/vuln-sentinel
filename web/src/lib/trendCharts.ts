import type { MetricRow } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { seeded } from "@/charts/fx";
import { labels, t } from "@/i18n";
import "@/i18n/shared";
import { DEVICE_KIND_LABEL, LEVEL_CHART_TEXT } from "./day";
import { discardOf, type DeviceType } from "./flow11";
import { isWithdrawnIn, withdrawnOfFlow } from "./today";
import { addDays, dailyAlerts, series } from "./trends";

/**
 * Datos de los gráficos de Tendencias (VS-FRONT-5, tramo 5). Las series históricas salen de
 * `/v1/metrics/daily.json` (D-6: el embudo de métricas solo aquí); O, del documento del día.
 * Lo que la API aún no da sale con los datos de la demo aprobada y `simulated: true`.
 */

type Lv = "A" | "B" | "C";
export interface Day3 {
  A: number;
  B: number;
  C: number;
}

// -- E · ondas de 30 días ---------------------------------------------------------------------------

export interface Waves30 {
  /**
   * Días hasta `to`, desde el primero con dato de los últimos 30 (decisión 5 de VS-FRONT-IA-1: solo
   * días reales, sin relleno). `null` = día sin dato entre medias (no es cero). Vacío si no hay
   * ningún día con dato.
   */
  days: { day: string; v: Day3 | null }[];
  simulated: boolean;
}

/** Serie real de 30 días: empieza en el primer día con dato. Sin ningún día, vacía (nunca la demo). */
export function waves30(rows: MetricRow[], to: string): Waves30 {
  const s = series(dailyAlerts(rows), to, 30);
  const first = s.findIndex((p) => p.v);
  if (first < 0) return { days: [], simulated: false };
  return { days: s.slice(first).map((p) => ({ day: p.day, v: p.v ? { A: p.v.A, B: p.v.B, C: p.v.C } : null })), simulated: false };
}

/**
 * Modo ejemplo (`?ejemplo`): los 30 días enteros de las filas de ejemplo y, si no trajeran ninguno,
 * la serie de la demo (hoy, 2 · 2 · 2), rotulada.
 */
export function wavesExample(rows: MetricRow[], to: string): Waves30 {
  const s = series(dailyAlerts(rows), to, 30);
  if (s.some((p) => p.v)) return { days: s.map((p) => ({ day: p.day, v: p.v ? { A: p.v.A, B: p.v.B, C: p.v.C } : null })), simulated: false };
  const rnd = seeded(7);
  return {
    days: s.map((p, i) => ({
      day: p.day,
      v: i === 29 ? { A: 2, B: 2, C: 2 } : { A: rnd() < 0.35 ? 1 + (rnd() < 0.3 ? 1 : 0) : 0, B: Math.floor(rnd() * 4), C: 1 + Math.floor(rnd() * 5) },
    })),
    simulated: true,
  };
}

// -- N · un año ------------------------------------------------------------------------------------

export interface YearDay {
  day: string;
  /** Alertas del día; `null` = sin dato. */
  v: number | null;
  A: number;
}

/** Días con dato que hacen falta para dibujar el gráfico de un año (decisión de Juan, 17-12). */
export const YEAR_MIN_DAYS = 90;

/** Días con dato de un año (`v` distinto de `null`). */
export const daysWithData = (y: Year) => y.days.filter((d) => d.v !== null).length;

export interface Year {
  /** Desde el lunes de hace 52 semanas hasta `to`. */
  days: YearDay[];
  simulated: boolean;
}

/** Un año real: los días sin dato van como tales (`null`), también si no hay ninguno. Nunca la demo. */
export function yearOf(rows: MetricRow[], to: string): Year {
  const dow = (new Date(`${to}T00:00:00Z`).getUTCDay() + 6) % 7;
  const n = 7 * 52 + dow + 1;
  const s = series(dailyAlerts(rows), to, n);
  return { days: s.map((p) => ({ day: p.day, v: p.v ? p.v.A + p.v.B + p.v.C : null, A: p.v?.A ?? 0 })), simulated: false };
}

/** El año de la demo, solo para el modo ejemplo (`?ejemplo`) si las filas de ejemplo no traen ninguno. */
export function yearExample(rows: MetricRow[], to: string): Year {
  const real = yearOf(rows, to);
  if (real.days.some((d) => d.v !== null)) return real;
  const s = real.days;
  const rnd = seeded(13);
  const days = s.map((p): YearDay => {
    const wd = (new Date(`${p.day}T00:00:00Z`).getUTCDay() + 6) % 7;
    const v = Math.max(0, Math.round((wd < 5 ? 4 : 1.5) + (rnd() - 0.4) * 5));
    return { day: p.day, v, A: v > 3 && rnd() < 0.18 ? 1 + (rnd() < 0.2 ? 1 : 0) : 0 };
  });
  days[days.length - 1] = { ...days[days.length - 1], v: 6, A: 2 };
  return { days, simulated: true };
}

// -- Q · ranking de fabricantes ------------------------------------------------------------------------

export const BY_VENDOR = "alerts.by_vendor";
export const BY_DEVICE = "alerts.by_device_type";
const WEEKS = 8;

export interface Bump {
  vendors: string[];
  /** `rank[semana][fabricante]`: puesto (0 = el primero). */
  rank: number[][];
  /** Alertas por fabricante y semana. */
  score: number[][];
  /**
   * Alertas de las 8 semanas sin fabricante (`<nivel>:unknown`). No tienen puesto en el ranking, pero
   * se cuentan y la página lo dice: antes se descartaban en silencio (T6).
   */
  unattributed: number;
  /** Alertas de las 8 semanas con fabricante, de los que salen en el ranking (los 6 primeros). */
  shown: number;
  /** Alertas de las 8 semanas de fabricantes que no caben en el ranking (más allá de los 6 primeros). */
  hidden: number;
  /** `shown + hidden + unattributed`: todas las evaluaciones con alerta de `alerts.by_vendor` en las 8 semanas. */
  total: number;
  /** Solo si la API no publica ninguna fila `alerts.by_vendor`: la demo, rotulada. Nunca con la API sana. */
  simulated: boolean;
}

function levelSplit(dim: string): [Lv | null, string] {
  const i = dim.indexOf(":");
  const l = dim.slice(0, i);
  return [l === "A" || l === "B" || l === "C" ? l : null, dim.slice(i + 1)];
}

function ranks(score: number[][], vendors: string[]): number[][] {
  return Array.from({ length: WEEKS }, (_, wk) => {
    const order = vendors.map((_, i) => i).sort((a, b) => score[b][wk] - score[a][wk] || a - b);
    const r: number[] = [];
    order.forEach((vi, pos) => (r[vi] = pos));
    return r;
  });
}

/** Las 8 semanas que acaban en `to` (la última, «esta semana»), con los 6 fabricantes con más alertas. */
export function bumpOf(rows: MetricRow[], to: string): Bump {
  const start = addDays(to, -WEEKS * 7 + 1);
  const tot = new Map<string, number[]>();
  let unattributed = 0;
  let published = false;
  for (const r of rows) {
    if (r.metric !== BY_VENDOR || r.day < start || r.day > to) continue;
    const [lv, vendor] = levelSplit(r.dimension);
    if (!lv) continue;
    published = true;
    if (vendor === "unknown") {
      unattributed += r.value;
      continue;
    }
    const wk = Math.floor((Date.parse(`${r.day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / (7 * 86_400_000));
    const v = tot.get(vendor) ?? new Array(WEEKS).fill(0);
    v[wk] += r.value;
    tot.set(vendor, v);
  }
  // Con la API sana, el ranking es el que hay: un fabricante, ninguno (solo «unknown») o todos los
  // que quepan. Solo sin ninguna fila de la métrica se recurre a la demo rotulada (T6).
  if (published) {
    const sorted = [...tot.entries()].sort((a, b) => b[1].reduce((x, y) => x + y, 0) - a[1].reduce((x, y) => x + y, 0) || a[0].localeCompare(b[0]));
    const top = sorted.slice(0, 6);
    const sumOf = (e: [string, number[]][]) => e.reduce((n, [, w]) => n + w.reduce((x, y) => x + y, 0), 0);
    const shown = sumOf(top);
    const hidden = sumOf(sorted.slice(6));
    const vendors = top.map(([v]) => v);
    const score = top.map(([, w]) => w);
    return { vendors, score, rank: ranks(score, vendors), unattributed, shown, hidden, total: shown + hidden + unattributed, simulated: false };
  }
  // La demo: seis fabricantes que suben y bajan, con nombres ficticios propios (no los de la demo).
  const rnd = seeded(29);
  const vendors = ["halcyon", "meridian", "corvid", "tessera", "quillon", "basalt"];
  const score = vendors.map(() => {
    let v = 5 + rnd() * 5;
    return Array.from({ length: WEEKS }, () => (v = Math.max(0, v + (rnd() - 0.5) * 6)));
  });
  return { vendors, score, rank: ranks(score, vendors), unattributed: 0, shown: 0, hidden: 0, total: 0, simulated: true };
}

// -- P · radar por tipo de equipo -----------------------------------------------------------------------

/**
 * Ejes del radar; el rótulo, en el idioma activo al leerlo. `unknown` («Sin clasificar») es un eje
 * más: el contrato pide contarlo, no ocultarlo, y sin él la suma por tipo no da el total (T6).
 */
export const RADAR_AXES: { type: DeviceType; label: string }[] = (
  ["server", "cloud", "endpoint", "firewall_vpn", "router", "database", "mobile", "web_app", "library", "iot_ot", "os", "unknown"] as const
).map((type) => ({
  type,
  get label() {
    return DEVICE_KIND_LABEL[type];
  },
}));

export interface Radar {
  /**
   * Avisos revisados por tipo, últimos 30 días (0–1, sobre el tipo con más). Salen de
   * `ingested.by_device_type` (VS-API-3) si la API los trae; si no, los de la demo, «simulados» (T5).
   */
  reviewed: number[];
  /** Avisos revisados por tipo sin normalizar, para la tabla; `null` si van simulados. */
  reviewedCounts: number[] | null;
  simulatedReviewed: boolean;
  /** Alertas por tipo, últimos 30 días y los 30 anteriores (0–1, sobre el máximo de los dos). */
  last30: number[];
  prev30: number[];
  /** Recuentos sin normalizar, para la tabla. */
  counts: { last30: number[]; prev30: number[] } | null;
  simulatedAlerts: boolean;
}

export const INGESTED_BY_DEVICE = "ingested.by_device_type";

const DEMO_REV = [0.95, 0.62, 0.52, 0.38, 0.31, 0.2, 0.14, 0.85, 0.7, 0.25, 0.45, 0.3];
const DEMO_AL30 = [0.7, 0.35, 0.5, 0.95, 0.6, 0.45, 0.1, 0.55, 0.3, 0.2, 0.35, 0.15];
const DEMO_PREV = [0.55, 0.4, 0.35, 0.6, 0.7, 0.3, 0.2, 0.45, 0.35, 0.15, 0.4, 0.1];

export function radarOf(rows: MetricRow[], to: string): Radar {
  const from30 = addDays(to, -29);
  const from60 = addDays(to, -59);
  const axis = (type: string) => RADAR_AXES.findIndex((x) => x.type === type);
  const a = new Array(RADAR_AXES.length).fill(0);
  const p = new Array(RADAR_AXES.length).fill(0);
  const rev = new Array(RADAR_AXES.length).fill(0);
  let seen = false;
  let seenRev = false;
  for (const r of rows) {
    if (r.metric === INGESTED_BY_DEVICE && r.day >= from30 && r.day <= to) {
      // La dimensión es el tipo, sin nivel. Un tipo fuera de la taxonomía cuenta como «Sin clasificar».
      const i = axis(r.dimension);
      rev[i < 0 ? axis("unknown") : i] += r.value;
      seenRev = true;
      continue;
    }
    if (r.metric !== BY_DEVICE || r.day < from60 || r.day > to) continue;
    seen = true;
    const [lv, type] = levelSplit(r.dimension);
    if (!lv) continue;
    const i = axis(type);
    const k = i < 0 ? axis("unknown") : i;
    if (r.day >= from30) a[k] += r.value;
    else p[k] += r.value;
  }
  const revMax = Math.max(1, ...rev);
  const reviewed = seenRev
    ? { reviewed: rev.map((x) => x / revMax), reviewedCounts: rev, simulatedReviewed: false }
    : { reviewed: DEMO_REV, reviewedCounts: null, simulatedReviewed: true };
  if (!seen) return { ...reviewed, last30: DEMO_AL30, prev30: DEMO_PREV, counts: null, simulatedAlerts: true };
  const max = Math.max(1, ...a, ...p);
  return { ...reviewed, last30: a.map((x) => x / max), prev30: p.map((x) => x / max), counts: { last30: a, prev30: p }, simulatedAlerts: false };
}

// -- O · flujo de fuentes a niveles -----------------------------------------------------------------------

export type FlowTone = "source" | "drop" | "pass" | Lv;
export interface FlowNode {
  id: string;
  label: string;
  col: 0 | 1 | 2;
  tone: FlowTone;
}
export interface FlowGraph {
  nodes: FlowNode[];
  links: { from: string; to: string; value: number }[];
  via: "flow11" | "flow10" | "simulated";
  /** El documento recorta `cves` (`complete: false`): los hilos son un mínimo. */
  partial: boolean;
}

const CLEAN: Record<string, string> = labels({
  rejected: "discard.rejected",
  not_eligible_baseline: "discard.not_eligible_baseline",
  not_eligible_old: "discard.not_eligible_old",
  no_product: "discard.no_product",
});
const RULES: Record<string, string> = labels({
  not_exposed: "discard.not_exposed",
  no_impact: "discard.no_impact",
  no_exploit_evidence: "discard.no_exploit_evidence",
  other: "discard.other",
});
// Rótulo de gráfico: el nombre corto (`level.X.chart`); el largo no cabe a 390 px.
const LEVEL_LABEL: Record<Lv, string> = LEVEL_CHART_TEXT;

/** Del documento del día, CVE a CVE: fuente → limpieza → reglas y nivel. */
export function flowGraph(doc: TodayFlow): FlowGraph {
  const links = new Map<string, number>();
  const add = (a: string, b: string) => links.set(`${a}\u0000${b}`, (links.get(`${a}\u0000${b}`) ?? 0) + 1);
  const nodes = new Map<string, FlowNode>();
  const node = (n: FlowNode) => nodes.get(n.id) ?? (nodes.set(n.id, n), n);
  const with11 = doc.cves.length > 0 && doc.cves.every((c) => discardOf(c) !== null);
  node({ id: "m:pass", label: t("flow.pass"), col: 1, tone: "pass" });
  const w = withdrawnOfFlow(doc);
  for (const c of doc.cves) {
    const s = node({ id: `s:${c.source}`, label: c.source, col: 0, tone: "source" });
    // Una retirada (1.2.0) conserva nivel y motivo `alerted`, pero no es alerta: va a «retirada»,
    // con la misma puerta (`withdrawnOfFlow`) que `dayFromFlow` (Inicio y Hoy) y `flowLevels`.
    const gone = isWithdrawnIn(w, c.id);
    const lv = gone ? "none" : c.level_final;
    if (with11) {
      const r = gone && discardOf(c) === "alerted" ? "rejected" : discardOf(c)!;
      if (CLEAN[r]) {
        add(s.id, node({ id: `m:${r}`, label: CLEAN[r], col: 1, tone: "drop" }).id);
        continue;
      }
      add(s.id, "m:pass");
      if (r === "alerted" && lv !== "none") add("m:pass", node({ id: `l:${lv}`, label: LEVEL_LABEL[lv], col: 2, tone: lv }).id);
      else add("m:pass", node({ id: `r:${r}`, label: RULES[r] ?? RULES.other, col: 2, tone: "drop" }).id);
    } else {
      if (!c.rules.eligible) {
        add(s.id, node({ id: "m:clean", label: t("flow.clean"), col: 1, tone: "drop" }).id);
        continue;
      }
      add(s.id, "m:pass");
      if (lv === "none") add("m:pass", node({ id: "r:none", label: t("level.none.name"), col: 2, tone: "drop" }).id);
      else add("m:pass", node({ id: `l:${lv}`, label: LEVEL_LABEL[lv], col: 2, tone: lv }).id);
    }
  }
  return {
    nodes: [...nodes.values()],
    links: [...links.entries()].map(([k, value]) => {
      const [from, to] = k.split("\u0000");
      return { from, to, value };
    }),
    via: with11 ? "flow11" : "flow10",
    partial: !doc.complete,
  };
}

/** Sin documento del día: el flujo de la demo, rotulado «simulado». */
export function flowSimulated(): FlowGraph {
  const N: FlowNode[] = [
    { id: "s:a", label: t("flow.sim.public"), col: 0, tone: "source" },
    { id: "s:k", label: "KEV", col: 0, tone: "source" },
    { id: "s:f", label: t("flow.sim.vendors"), col: 0, tone: "source" },
    { id: "m:dup", label: t("flow.sim.dup"), col: 1, tone: "drop" },
    { id: "m:no_product", label: t("flow.sim.noProduct"), col: 1, tone: "drop" },
    { id: "m:pass", label: t("flow.pass"), col: 1, tone: "pass" },
    { id: "r:no_impact", label: t("flow.sim.noControl"), col: 2, tone: "drop" },
    { id: "r:no_exploit_evidence", label: t("flow.sim.noEvidence"), col: 2, tone: "drop" },
    { id: "l:A", label: LEVEL_LABEL.A, col: 2, tone: "A" },
    { id: "l:B", label: LEVEL_LABEL.B, col: 2, tone: "B" },
    { id: "l:C", label: LEVEL_LABEL.C, col: 2, tone: "C" },
  ];
  const L: [string, string, number][] = [
    ["s:a", "m:dup", 120], ["s:a", "m:no_product", 300], ["s:a", "m:pass", 220],
    ["s:k", "m:dup", 30], ["s:k", "m:pass", 10],
    ["s:f", "m:dup", 160], ["s:f", "m:no_product", 158], ["s:f", "m:pass", 182],
    ["m:pass", "r:no_impact", 300], ["m:pass", "r:no_exploit_evidence", 106],
    ["m:pass", "l:A", 2], ["m:pass", "l:B", 2], ["m:pass", "l:C", 2],
  ];
  return { nodes: N, links: L.map(([from, to, value]) => ({ from, to, value })), via: "simulated", partial: false };
}
