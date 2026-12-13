import type { ChangeEntry, LatestAlert } from "@/api/types";
import { ALERT_LEVELS, asLevel, type Level } from "@/theme/tokens";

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
