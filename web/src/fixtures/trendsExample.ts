/**
 * Métricas de EJEMPLO para Tendencias (`/tendencias?ejemplo`): un año de `funnel.alerted` por nivel,
 * determinista, con unos días sin dato para que se vea la diferencia entre «cero» y «sin dato».
 * Siempre rotulado «ejemplo».
 */
import type { MetricRow } from "@/api/types";
import { EXAMPLE_DAY } from "@/fixtures/todayFlow";
import { addDays } from "@/lib/trends";

export const EXAMPLE_TREND_TO = addDays(EXAMPLE_DAY, -1);

export function exampleTrendRows(): MetricRow[] {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows: MetricRow[] = [];
  for (let i = 0; i < 364; i++) {
    const day = addDays(EXAMPLE_TREND_TO, -i);
    if (i % 53 === 17 || i % 97 === 40) continue; // sin dato (la fuente o el job no corrieron)
    const wave = 1 + Math.sin(i / 9) * 0.6;
    const a = Math.round(rnd() * 3 * wave);
    const b = Math.round(rnd() * 2 * wave);
    const c = Math.round(rnd() * 1.5);
    rows.push(
      { day, metric: "funnel.alerted", dimension: "A", value: a },
      { day, metric: "funnel.alerted", dimension: "B", value: b },
      { day, metric: "funnel.alerted", dimension: "C", value: c },
    );
  }
  return rows;
}
