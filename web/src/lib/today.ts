import type { ChangeEntry, LatestAlert } from "@/api/types";
import { withWithdrawn, type TodayFlow } from "@/engine/contract";
import { ALERT_LEVELS, asLevel, type Level } from "@/theme/tokens";

type AlertLevel = "A" | "B" | "C";

/**
 * Retiradas con nivel del documento del día (1.2.0): cuáles son y cuántas hay de cada nivel.
 *
 * `exact: false` (VS-DATA-3C): la lista no trae todas las CVE con nivel del día (recortada,
 * `complete: false`) o lo que trae no cuadra con `counts`. Entonces `ids` y `byLevel` son las
 * retiradas que se ven (un mínimo) y `counts` menos ellas es una COTA SUPERIOR de las alertas: las
 * que faltan en la lista pueden estar retiradas. Quien pinta lo dice («como mucho n»).
 */
export interface FlowWithdrawn {
  ids: ReadonlySet<string>;
  byLevel: Record<AlertLevel, number>;
  total: number;
  exact: boolean;
}

const isAlertLevel = (v: unknown): v is AlertLevel => v === "A" || v === "B" || v === "C";

/**
 * La única puerta de las retiradas del documento del día (D3-4, today-flow 1.2.0). Conservan su
 * nivel y cuentan en `counts` y en `discard_counts.alerted`; todo lo que pinta alertas del documento
 * (Inicio, Hoy, En vivo, Tendencias) las resta o las aparta con esto, nunca CVE a CVE por su cuenta.
 *
 * `null`: documento anterior a 1.2.0 (ADR-0029): no se sabe nada de retiradas y no se resta nada.
 * Con 1.2.0, cada nivel se compara con su `counts`: si la lista trae todas las CVE de ese nivel y
 * todas dicen si están retiradas, ese nivel es exacto. Si no, `exact: false` (ver `FlowWithdrawn`).
 * Nunca se resta más que `counts` de un nivel: ningún resultado sale negativo.
 */
export function withdrawnOfFlow(doc: TodayFlow): FlowWithdrawn | null {
  // Lo decide `schema_version`, no la presencia del campo: un 1.1.0 sin ninguna CVE con nivel no
  // dice «0 retiradas».
  if (!withWithdrawn(doc.schema_version)) return null;
  // `listed` cuenta CVE distintas, no filas (VS-DATA-3D): dos filas de la misma A no tapan una A que
  // falta en la lista. Una fila repetida que no coincide con la primera (nivel o `withdrawn`) no deja
  // saber cuál vale: no es exacto.
  const listed: Record<AlertLevel, number> = { A: 0, B: 0, C: 0 };
  const byLevel: Record<AlertLevel, number> = { A: 0, B: 0, C: 0 };
  const ids = new Set<string>();
  const seen = new Map<string, string>();
  let unknown = false;
  for (const c of doc.cves) {
    const sig = `${c.level_final}:${String(c.withdrawn)}`;
    const first = seen.get(c.id);
    if (first !== undefined) {
      if (first !== sig) unknown = true;
      continue;
    }
    seen.set(c.id, sig);
    if (!isAlertLevel(c.level_final)) continue;
    listed[c.level_final]++;
    if (typeof c.withdrawn !== "boolean") unknown = true;
    if (c.withdrawn !== true) continue;
    ids.add(c.id);
    byLevel[c.level_final]++;
  }
  const lv = ["A", "B", "C"] as const;
  for (const l of lv) byLevel[l] = Math.min(byLevel[l], doc.counts[l]);
  const exact = !unknown && lv.every((l) => listed[l] === doc.counts[l]);
  return { ids, byLevel, total: byLevel.A + byLevel.B + byLevel.C, exact };
}

/** ¿Está retirada esta CVE según la puerta? Sin puerta (1.1.0), ninguna. */
export const isWithdrawnIn = (w: FlowWithdrawn | null, id: string): boolean => w?.ids.has(id) ?? false;

/**
 * A, B y C del documento del día sin las retiradas (que pasan a «sin nivel»), y cuántas retiradas
 * con nivel hay. `withdrawn: null` si el documento no lo dice (anterior a 1.2.0): entonces los
 * recuentos son los de `counts`, como con 1.1.0. `exact: false`: 1.2.0 con la lista recortada;
 * A, B y C son una cota superior, y `none` y `withdrawn`, un mínimo.
 */
export function flowLevels(doc: TodayFlow): { counts: Record<AlertLevel | "none", number>; withdrawn: number | null; exact: boolean } {
  const c = doc.counts;
  const w = withdrawnOfFlow(doc);
  if (!w) return { counts: { A: c.A, B: c.B, C: c.C, none: c.none }, withdrawn: null, exact: true };
  return {
    counts: { A: c.A - w.byLevel.A, B: c.B - w.byLevel.B, C: c.C - w.byLevel.C, none: c.none + w.total },
    withdrawn: w.total,
    exact: w.exact,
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
