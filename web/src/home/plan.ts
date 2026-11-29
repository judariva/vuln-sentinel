import { DEVICE_KINDS, type Day, type DayAlert, type DeviceKind } from "@/lib/day";

/**
 * Plano de equipos de la portada (hero de la demo): siete tipos × tres fabricantes. En cada columna,
 * los tres fabricantes con más avisos hoy de ese tipo, con los que tienen alerta delante. Cada
 * casilla lleva como mucho una alerta (la más urgente); las demás se cuentan en `hidden` y están en
 * la tabla de datos.
 */

export const PLAN_ROWS = 3;

export interface PlanCell {
  type: DeviceKind;
  row: number;
  vendor: string | null;
  alert: DayAlert | null;
}

export interface Plan {
  cells: PlanCell[];
  /** Alertas que no caben en el plano (más de una por casilla, o de tipo desconocido). */
  hidden: number;
  /** Alertas con tipo de equipo: si no hay ninguna, el plano no tiene de dónde salir. */
  typed: number;
}

const RANK = { A: 0, B: 1, C: 2 } as const;

export function heroPlan(day: Day): Plan {
  const cells: PlanCell[] = [];
  let hidden = 0;
  let typed = 0;
  for (const type of DEVICE_KINDS) {
    const alerts = day.alerts.filter((a) => a.device === type);
    typed += alerts.length;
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
  hidden += day.alerts.filter((a) => !a.device || a.device === "unknown").length;
  return { cells, hidden, typed };
}
