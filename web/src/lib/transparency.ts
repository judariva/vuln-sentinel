import type { MetricRow } from "@/api/types";
import { tp } from "@/i18n";
import "@/i18n/transparency";

/**
 * Cifras de confianza de Transparencia (VS-FRONT-IA-2, puntos 14 y 16), de `/v1/metrics/daily.json`.
 * Cada cifra lleva su número de casos. Si la API no publica una métrica en el periodo, sale `null`
 * («todavía sin datos»); un 0 publicado es un dato y se enseña como 0.
 *
 * - V5 tiempo de detección: casos = alertas de ese nivel el mismo día (`funnel.alerted`).
 * - V6 ventaja sobre KEV: la mediana diaria (`kev_lead.p50_minutes`) y, desde VS-API-5, el número de
 *   casos de cada día (`kev_lead.n`, `kevLeadCases`). Sin `kev_lead.n`, se cuentan los días con caso
 *   (`kevLeadDays`) y se dice que falta el resto.
 * - V7 explotadas sin alerta: `misses.count` por día.
 * - V8 coste: `cost.eur` por proveedor.
 * - V10 coherencia de A con KEV: `kev_coherence.*` (contrato `docs/feed/alerts-latest-1.x.md`).
 */

const sum = (rows: MetricRow[]) => rows.reduce((n, r) => n + r.value, 0);

export function detectionCases(rows: MetricRow[], day: string | null): Record<"A" | "B" | "C", number | null> {
  const out = { A: null, B: null, C: null } as Record<"A" | "B" | "C", number | null>;
  if (!day) return out;
  for (const lv of ["A", "B", "C"] as const) {
    const r = rows.filter((x) => x.day === day && x.metric === "funnel.alerted" && x.dimension === lv);
    out[lv] = r.length ? sum(r) : null;
  }
  return out;
}

export function kevLeadDays(rows: MetricRow[]): number {
  return new Set(rows.filter((r) => r.metric === "kev_lead.p50_minutes").map((r) => r.day)).size;
}

/**
 * V6: número de casos del periodo (`kev_lead.n`, VS-API-5), la suma de los de cada día. `null` si la
 * API todavía no publica `kev_lead.n` en el periodo: entonces solo se sabe `kevLeadDays`.
 * Si solo algunos días lo traen (despliegue a mitad de periodo), los días con mediana y sin `n`
 * cuentan como desconocidos: `unknownDays`.
 */
export function kevLeadCases(rows: MetricRow[]): { cases: number; unknownDays: number } | null {
  const n = rows.filter((r) => r.metric === "kev_lead.n");
  if (!n.length) return null;
  const withN = new Set(n.map((r) => r.day));
  const unknownDays = new Set(rows.filter((r) => r.metric === "kev_lead.p50_minutes" && !withN.has(r.day)).map((r) => r.day)).size;
  return { cases: sum(n), unknownDays };
}

export interface Misses {
  total: number;
  days: number;
}

/** V7. `null`: la API no publica `misses.count` en el periodo. */
export function misses(rows: MetricRow[]): Misses | null {
  const r = rows.filter((x) => x.metric === "misses.count");
  if (!r.length) return null;
  return { total: sum(r), days: new Set(r.map((x) => x.day)).size };
}

/** V8. `null`: sin filas de coste en el periodo. */
export function cost(rows: MetricRow[]): { total: number; byProvider: { provider: string; eur: number }[] } | null {
  const r = rows.filter((x) => x.metric === "cost.eur");
  if (!r.length) return null;
  const by = new Map<string, number>();
  for (const x of r) by.set(x.dimension || "otros", (by.get(x.dimension || "otros") ?? 0) + x.value);
  return { total: sum(r), byProvider: [...by.entries()].map(([provider, eur]) => ({ provider, eur })).sort((a, b) => b.eur - a.eur) };
}

export interface KevCoherence {
  days: number;
  aTotal: number;
  aInKev: number;
  kevTotal: number;
  kevNotA: number;
  /** CVE que entraron en KEV sin haber tenido nunca A. */
  kevNotACves: string[];
  /** Mediana de días de ventaja (KEV `dateAdded` menos nuestra primera A), con todas las filas del periodo. */
  leadP50: number | null;
  leadN: number;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** V10. `null`: todavía no hay ninguna fila `kev_coherence.*` (aparecen tras el job `daily`). */
export function kevCoherence(rows: MetricRow[]): KevCoherence | null {
  const r = rows.filter((x) => x.metric.startsWith("kev_coherence."));
  if (!r.length) return null;
  const m = (name: string) => r.filter((x) => x.metric === `kev_coherence.${name}`);
  // La mediana del periodo sale de las filas por CVE, nunca de las medianas diarias.
  const leads = m("lead_days").map((x) => x.value);
  return {
    days: new Set(m("a_total").map((x) => x.day)).size,
    aTotal: sum(m("a_total")),
    aInKev: sum(m("a_in_kev")),
    kevTotal: sum(m("kev_total")),
    kevNotA: sum(m("kev_not_a")),
    kevNotACves: [...new Set(m("kev_not_a_cve").map((x) => x.dimension))].sort(),
    leadP50: median(leads),
    leadN: leads.length,
  };
}

export const casos = (n: number) => tp("transparency.cases", n);
