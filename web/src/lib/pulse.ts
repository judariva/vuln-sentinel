import type { ChangeEntry } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import { flowLevels, isWithdrawnIn, withdrawnOfFlow } from "./today";

/**
 * Datos de B (pulso de 24 h) y J (latido de las fuentes) en En vivo (VS-FRONT-4, tramo 4). Cada uno
 * dice su vía; no se mezclan.
 */

type Lv = "A" | "B" | "C";

export interface PulseHour {
  /** Avisos (CVE distintas) con algún cambio en esa hora. */
  n: number;
  alerts: { id: string; level: Lv }[];
}

export interface Pulse {
  via: "feed" | "flow";
  source: string;
  day: string;
  hours: PulseHour[];
  /** CVE distintas del día, aunque una cambie en varias horas. */
  total: number;
  levels: Record<Lv, number>;
  /** Hora UTC (0–23) del documento: la «ahora» del gráfico. 24 si el día ya acabó. */
  nowHour: number;
  complete: boolean;
}

const isLv = (l: string): l is Lv => l === "A" || l === "B" || l === "C";

function empty(): PulseHour[] {
  return Array.from({ length: 24 }, () => ({ n: 0, alerts: [] }));
}

function nowHourOf(generatedAt: string, day: string): number {
  return generatedAt.slice(0, 10) === day ? Number(generatedAt.slice(11, 13)) : 24;
}

/**
 * Del feed completo salen los cambios; las alertas salen solo de su feed. Una CVE retirada sigue
 * contando como aviso, pero no como alerta ni por su nivel (como `summarizeToday`).
 */
export function pulseFromFeed(generatedAt: string, entries: ChangeEntry[], complete: boolean, alertEntries: ChangeEntry[], withdrawn: ReadonlySet<string> = new Set()): Pulse {
  const day = generatedAt.slice(0, 10);
  const hours = empty();
  const seen = new Set<string>();
  const cves = new Set<string>();
  const latest = new Map<string, ChangeEntry>();
  for (const e of [...entries].sort((a, b) => a.modified.localeCompare(b.modified))) {
    if (!e.modified.startsWith(day)) continue;
    latest.set(e.id, e);
    const h = Number(e.modified.slice(11, 13));
    const key = `${h}:${e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cves.add(e.id);
    hours[h].n += 1;
  }
  const alertSeen = new Set<string>();
  for (const e of [...alertEntries].sort((a, b) => a.modified.localeCompare(b.modified))) {
    if (!e.modified.startsWith(day) || !isLv(e.level) || withdrawn.has(e.id)) continue;
    const h = Number(e.modified.slice(11, 13));
    const key = `${h}:${e.id}`;
    if (alertSeen.has(key)) continue;
    alertSeen.add(key);
    hours[h].alerts.push({ id: e.id, level: e.level });
  }
  const levels = { A: 0, B: 0, C: 0 };
  for (const e of latest.values()) if (isLv(e.level) && !withdrawn.has(e.id)) levels[e.level]++;
  return { via: "feed", source: "/v1/feed/all/changes + /v1/feed/alerts/changes", day, hours, total: cves.size, levels, nowHour: nowHourOf(generatedAt, day), complete };
}

/** Del documento del día: cada CVE en la hora en que se observó, con su nivel final. */
export function pulseFromFlow(doc: TodayFlow): Pulse {
  const hours = empty();
  const w = withdrawnOfFlow(doc);
  for (const c of doc.cves) {
    // Sin `observed_at` (el esquema lo permite) no tiene hora: no se pinta en ninguna.
    if (!c.observed_at?.startsWith(doc.day)) continue;
    const h = Number(c.observed_at.slice(11, 13));
    hours[h].n += 1;
    // Una retirada (1.2.0) conserva su nivel, pero no es una alerta: no se pinta como tal. La decide
    // la misma puerta que los totales (`withdrawnOfFlow`), para que cuadren.
    if (isLv(c.level_final) && !isWithdrawnIn(w, c.id)) hours[h].alerts.push({ id: c.id, level: c.level_final });
  }
  const { A, B, C } = flowLevels(doc).counts;
  return { via: "flow", source: "/v1/today/flow.json", day: doc.day, hours, total: doc.cves.length, levels: { A, B, C }, nowHour: nowHourOf(doc.generated_at, doc.day), complete: doc.complete };
}

// -- latido de las fuentes -------------------------------------------------------------------------------

export interface Beat {
  name: string;
  ok: boolean;
  status: string;
  /**
   * Desde cuándo está en ese estado (minutos desde las 00:00 UTC del día; negativo = antes del día).
   * `null` si el documento del día no lo dice (`since: null`, lo permite el esquema).
   */
  sinceMin: number | null;
  /** Ventanas en UNKNOWN dentro del día, en minutos [desde, hasta]; `hasta` null = sigue abierta. */
  unknown: [number, number | null][];
  /** Lecturas del día. `null` si la vía no lo dice (cabeza del índice). */
  runs: number | null;
}

export interface Heartbeat {
  via: "flow" | "head";
  source: string;
  day: string;
  nowMin: number;
  beats: Beat[];
}

function minOfDay(ts: string, day: string): number {
  return (Date.parse(ts) - Date.parse(`${day}T00:00:00Z`)) / 60_000;
}

export function heartbeatFromFlow(doc: TodayFlow): Heartbeat {
  return {
    via: "flow",
    source: "/v1/today/flow.json",
    day: doc.day,
    nowMin: Math.min(1440, minOfDay(doc.generated_at, doc.day)),
    beats: doc.sources.map((s) => ({
      name: s.name,
      ok: isSourceOk(s.status),
      status: s.status,
      sinceMin: s.since ? minOfDay(s.since, doc.day) : null,
      unknown: (s.unknown_windows ?? []).map(([a, b]) => [minOfDay(a, doc.day), b === null ? null : minOfDay(b, doc.day)]),
      runs: s.runs,
    })),
  };
}

/** De la cabeza del índice: solo el estado actual y desde cuándo. Antes de `since`, no se sabe. */
export function heartbeatFromHead(generatedAt: string, sources: { name: string; status: string; since: string }[]): Heartbeat {
  const day = generatedAt.slice(0, 10);
  return {
    via: "head",
    source: "/v1/feed/all/changes (cabeza)",
    day,
    nowMin: Math.min(1440, minOfDay(generatedAt, day)),
    beats: sources.map((s) => {
      const ok = isSourceOk(s.status);
      const since = minOfDay(s.since, day);
      return { name: s.name, ok, status: s.status, sinceMin: since, unknown: ok ? [] : [[Math.max(0, since), null]], runs: null };
    }),
  };
}
