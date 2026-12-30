import { DEVICE_KINDS, type Day, type DayAlert, type DeviceKind } from "@/lib/day";

/**
 * Plano de equipos de la portada (hero de la demo): siete tipos × tres fabricantes. Los tipos son
 * once y en el plano caben siete: salen los que tienen alertas más urgentes y, después, los que
 * tienen más avisos hoy. En cada columna, los tres fabricantes con más avisos hoy de ese tipo, con
 * los que tienen alerta delante. Cada casilla lleva como mucho una alerta (la más urgente); las demás
 * se cuentan en `hidden` y están en la tabla de datos.
 */

export const PLAN_COLS = 7;
export const PLAN_ROWS = 3;

export interface PlanCell {
  type: DeviceKind;
  row: number;
  vendor: string | null;
  alert: DayAlert | null;
}

export interface Plan {
  /** Los tipos del plano, en el orden de sus columnas. */
  types: DeviceKind[];
  cells: PlanCell[];
  /** Alertas que no caben en el plano (más de una por casilla, sin columna o de tipo desconocido). */
  hidden: number;
  /** Alertas con tipo de equipo: si no hay ninguna, el plano no tiene de dónde salir. */
  typed: number;
}

const RANK = { A: 0, B: 1, C: 2 } as const;

/** Los tipos con columna: por la alerta más urgente, por alertas y por avisos; en el orden del contrato. */
function planTypes(day: Day): DeviceKind[] {
  const of = (type: DeviceKind) => {
    const alerts = day.alerts.filter((a) => a.device === type);
    return {
      type,
      best: Math.min(9, ...alerts.map((a) => RANK[a.level])),
      alerts: alerts.length,
      seen: day.devices?.[type] ?? day.listed.filter((c) => c.device_type === type).length,
    };
  };
  const top = DEVICE_KINDS.map(of)
    .sort((x, y) => x.best - y.best || y.alerts - x.alerts || y.seen - x.seen)
    .slice(0, PLAN_COLS)
    .map((x) => x.type);
  return DEVICE_KINDS.filter((type) => top.includes(type));
}

export function heroPlan(day: Day): Plan {
  const types = planTypes(day);
  const cells: PlanCell[] = [];
  let hidden = 0;
  const typed = day.alerts.filter((a) => a.device && a.device !== "unknown").length;
  for (const type of types) {
    const alerts = day.alerts.filter((a) => a.device === type);
    const seen = new Map<string, number>();
    for (const c of day.listed) if (c.device_type === type && c.vendor) seen.set(c.vendor, (seen.get(c.vendor) ?? 0) + 1);
    for (const a of alerts) if (a.vendor && !seen.has(a.vendor)) seen.set(a.vendor, 1);
    const best = new Map<string, number>();
    for (const a of alerts) if (a.vendor) best.set(a.vendor, Math.min(best.get(a.vendor) ?? 9, RANK[a.level]));
    const vendors = [...seen.keys()]
      .sort((x, y) => (best.get(x) ?? 9) - (best.get(y) ?? 9) || (seen.get(y) ?? 0) - (seen.get(x) ?? 0) || x.localeCompare(y))
      .slice(0, PLAN_ROWS);
    const row: PlanCell[] = Array.from({ length: PLAN_ROWS }, (_, i) => ({ type, row: i, vendor: vendors[i] ?? null, alert: null }));
    // Alertas por urgencia: cada una a la casilla de su fabricante; sin fabricante (o fuera de los
    // tres), a la primera casilla libre sin fabricante.
    for (const a of [...alerts].sort((x, y) => RANK[x.level] - RANK[y.level])) {
      let cell = row.find((c) => c.vendor !== null && c.vendor === a.vendor && !c.alert);
      cell ??= row.find((c) => c.vendor === null && !c.alert);
      if (cell) cell.alert = a;
      else hidden++;
    }
    cells.push(...row);
  }
  hidden += day.alerts.filter((a) => !(types as (string | null)[]).includes(a.device)).length;
  return { types, cells, hidden, typed };
}
