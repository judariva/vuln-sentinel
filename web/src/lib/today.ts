import type { ChangeEntry, LatestAlert } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { ALERT_LEVELS, asLevel, type Level } from "@/theme/tokens";

type AlertLevel = "A" | "B" | "C";

/** Retiradas con nivel del documento del día (1.2.0): cuáles son y cuántas hay de cada nivel. */
export interface FlowWithdrawn {
  ids: ReadonlySet<string>;
  byLevel: Record<AlertLevel, number>;
  total: number;
}

const isAlertLevel = (v: unknown): v is AlertLevel => v === "A" || v === "B" || v === "C";

/**
 * Retiradas con nivel según `cves[].withdrawn` (D3-4, today-flow 1.2.0). Conservan su nivel y
 * cuentan en `counts` y en `discard_counts.alerted`; quien pinta las alertas con novedad hoy las
 * resta con esto.
 *
 * `null` (no se sabe; no se resta nada, como con 1.1.0) si alguna CVE con nivel no trae el campo
 * (documento 1.1.0) o si la lista no trae todas las CVE con nivel del día (`complete: false` con el
 * recorte antes de llegar a ellas). Nunca se inventa cuáles están retiradas.
 */
export function withdrawnOfFlow(doc: TodayFlow): FlowWithdrawn | null {
  const leveled = doc.cves.filter((c) => isAlertLevel(c.level_final));
  if (leveled.some((c) => typeof c.withdrawn !== "boolean")) return null;
  if (leveled.length !== doc.counts.A + doc.counts.B + doc.counts.C) return null;
  const byLevel: Record<AlertLevel, number> = { A: 0, B: 0, C: 0 };
  const ids = new Set<string>();
  for (const c of leveled) {
    if (c.withdrawn !== true || !isAlertLevel(c.level_final)) continue;
    ids.add(c.id);
    byLevel[c.level_final]++;
  }
  return { ids, byLevel, total: ids.size };
}

/**
 * A, B y C del documento del día sin las retiradas (que pasan a «sin nivel»), y cuántas retiradas
 * con nivel hay. `withdrawn: null` si el documento no lo dice (`withdrawnOfFlow`): entonces los
 * recuentos son los de `counts`, como con 1.1.0.
 */
export function flowLevels(doc: TodayFlow): { counts: Record<AlertLevel | "none", number>; withdrawn: number | null } {
  const c = doc.counts;
  const w = withdrawnOfFlow(doc);
  if (!w) return { counts: { A: c.A, B: c.B, C: c.C, none: c.none }, withdrawn: null };
  return {
    counts: { A: c.A - w.byLevel.A, B: c.B - w.byLevel.B, C: c.C - w.byLevel.C, none: c.none + w.total },
    withdrawn: w.total,
  };
}

export interface TodayAlert {
  id: string;
  level: Level;
  types: string[];
  lastChange: string;
}

export interface TodaySummary {
  day: string;
  /** Hora del documento de la API: el «ahora» de los gráficos (nunca el reloj del navegador). */
  generatedAt: string;
  byLevel: Record<"A" | "B" | "C", TodayAlert[]>;
  changes: ChangeEntry[];
}

/**
 * CVE retiradas según `latest.json`. Conservan su nivel, pero no cuentan como alerta ni en el reparto
 * por nivel.
 */
export function withdrawnIds(latest: LatestAlert[]): Set<string> {
  return new Set(latest.filter((a) => a.withdrawn === true).map((a) => a.id));
}

/**
 * Alertas del día (UTC del `generated_at` de la API) agrupadas por nivel ACTUAL, con los tipos de
 * cambio del día. El nivel sale de `latest.json` (estado actual); si falta, del último cambio.
 */
export function summarizeToday(
  generatedAt: string,
  entries: ChangeEntry[],
  latest: LatestAlert[],
): TodaySummary {
  const day = generatedAt.slice(0, 10);
  const current = new Map(latest.map((a) => [a.id, asLevel(a.level)]));
  const changes = entries
    .filter((e) => e.modified.startsWith(day))
    .sort((a, b) => b.modified.localeCompare(a.modified) || a.id.localeCompare(b.id));
  const acc = new Map<string, TodayAlert>();
  for (const e of [...changes].reverse()) {
    const item = acc.get(e.id) ?? { id: e.id, level: "none" as Level, types: [], lastChange: e.modified };
    if (!item.types.includes(e.type)) item.types.push(e.type);
    item.lastChange = e.modified;
    item.level = current.get(e.id) ?? asLevel(e.level);
    acc.set(e.id, item);
  }
  // Una CVE retirada conserva su nivel en `latest.json`, pero no es una alerta del día. Su cambio
  // sigue en `changes`.
  const withdrawn = withdrawnIds(latest);
  const byLevel = { A: [], B: [], C: [] } as TodaySummary["byLevel"];
  for (const item of acc.values()) {
    if (item.level !== "none" && !withdrawn.has(item.id)) byLevel[item.level].push(item);
  }
  for (const lv of ALERT_LEVELS) byLevel[lv].sort((a, b) => b.lastChange.localeCompare(a.lastChange));
  return { day, generatedAt, byLevel, changes };
}
