import { Link, useLocation } from "react-router";
import { getMetricsDaily } from "@/api/client";
import type { MetricRow, MetricsDaily } from "@/api/types";
import { BumpQ } from "@/charts/BumpQ";
import { ChartFrame, type ChartStatus } from "@/charts/ChartFrame";
import { DataTable } from "@/charts/DataTable";
import { RadarP } from "@/charts/RadarP";
import { WavesE } from "@/charts/WavesE";
import { YearN } from "@/charts/YearN";
import { formatCount } from "@/components/magicui/number-ticker";
import { LoadError } from "@/components/States";
import { Skeleton } from "@/components/ui/skeleton";
import { STAGE_WIDE, YEAR_HEIGHT } from "@/charts/fx";
import { exampleTrendRows, EXAMPLE_TREND_TO } from "@/fixtures/trendsExample";
import { useApi } from "@/hooks/useApi";
import { fmtDay as dayEs } from "@/i18n";
import { normVendor } from "@/lib/alertsList";
import { bumpOf, radarOf, RADAR_AXES, waves30, wavesExample, yearExample, yearOf } from "@/lib/trendCharts";
import { addDays, trendSummary } from "@/lib/trends";
import { PeriodCards } from "@/pages/Metrics";
import { PATHS } from "@/routes";

/**
 * Tendencias (VS-FRONT-5b, tramo 5): E ondas de 30 días, N un año, Q ranking de fabricantes, P radar
 * por tipo de equipo y O flujo de fuentes a niveles, portados de la demo aprobada (ADR-0037).
 * E, N, Q y P salen de `/v1/metrics/daily.json` (D-6: el embudo de métricas es para las series);
 * O, del documento del día. Lo que la API aún no da sale como en la demo, rotulado «simulado».
 */

interface Trend {
  to: string;
  rows: MetricRow[];
  /** Los 30 días por defecto de la API: el periodo del embudo y de los tipos de cambio. */
  recent?: MetricsDaily;
}

/**
 * Primero el rango por defecto de la API (30 días hasta ayer): su `to` es el «ayer» de la API, no el
 * del navegador. Después, el año que acaba ese día (como mucho 366 días por consulta).
 */
async function loadYear(signal: AbortSignal): Promise<Trend> {
  const recent = await getMetricsDaily(signal);
  const year = await getMetricsDaily(signal, { from: addDays(recent.to, -363), to: recent.to });
  return { to: recent.to, rows: year.rows, recent };
}

const METRICS = "/v1/metrics/daily.json";
const BARE = "border-0 bg-transparent p-0";

export function TrendsPage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return (
    <section aria-labelledby="tendencias-titulo" className="space-y-6">
      <div className="space-y-2">
        <h1 id="tendencias-titulo" className="text-2xl font-semibold tracking-tight">
          Tendencias
        </h1>
        <p className="max-w-3xl text-muted-foreground">
          Cómo evolucionan las alertas: por día, por mes, por fabricante y por tipo de equipo.
          {example ? (
            <span data-testid="example-tag" className="ml-2 rounded-full border border-dashed border-muted-foreground px-2 text-xs">
              Datos de ejemplo
            </span>
          ) : (
            <>
              {" "}
              <Link className="underline underline-offset-4" to={`${PATHS.trends}?ejemplo`}>
                Ver con datos de ejemplo
              </Link>
            </>
          )}
        </p>
      </div>
      {example ? <TrendsExample /> : <TrendsReal />}
    </section>
  );
}

function TrendsReal() {
  const year = useApi("trends-year", loadYear);
  return (
    <div className="grid gap-14">
      {year.status === "loading" && <SeriesWaiting source={METRICS} />}
      {year.status === "error" && <LoadError error={year.error} onRetry={year.retry} />}
      {year.status === "ok" && <Series t={year.data} source={METRICS} example={false} />}
      {year.status === "ok" && year.data.recent ? <Period doc={year.data.recent} /> : null}
      <FlowMoved />
    </div>
  );
}

function TrendsExample() {
  const t: Trend = { to: EXAMPLE_TREND_TO, rows: exampleTrendRows() };
  return (
    <div className="grid gap-14">
      <Series t={t} source="fixtures/trendsExample.ts" example />
      <FlowMoved example />
    </div>
  );
}

/** «Embudo del periodo» y «Tipos de cambio», que vienen de Transparencia (VS-FRONT-IA-2, punto 11). */
function Period({ doc }: { doc: MetricsDaily }) {
  return (
    <section aria-labelledby="tendencias-periodo" className="space-y-3">
      <h2 id="tendencias-periodo" className="text-lg font-semibold">
        El periodo en cifras
      </h2>
      <PeriodCards doc={doc} />
    </section>
  );
}

/** El flujo O se ha ido a En vivo: quien lo busque aquí encuentra el camino. */
function FlowMoved({ example = false }: { example?: boolean }) {
  return (
    <p className="text-sm text-muted-foreground">
      El flujo de fuentes a niveles de hoy está en{" "}
      <Link className="underline underline-offset-4" to={`${PATHS.live}${example ? "?ejemplo" : ""}#flujo`}>
        En vivo
      </Link>
      .
    </p>
  );
}

/**
 * Frase de resumen (VS-FRONT-IA-2, punto 11): últimos 30 días frente a los 30 anteriores, con cifras
 * de la API y «La serie empieza el …» si hay menos de 30 días.
 */
function SummaryLine({ t, example }: { t: Trend; example: boolean }) {
  const s = trendSummary(t.rows, t.to);
  if (!s.start) {
    return (
      <p className="max-w-3xl text-base" data-testid="trends-summary">
        Todavía no hay ningún día con alertas hasta el {dayEs(t.to)}: la serie empezará con el primero.
      </p>
    );
  }
  const short = s.start > addDays(t.to, -29);
  const diff = s.last.total - s.prev.total;
  return (
    <p className="max-w-3xl text-base" data-testid="trends-summary">
      {example ? "Ejemplo: " : ""}
      {`Últimos 30 días, hasta el ${dayEs(t.to)}: ${formatCount(s.last.total)} ${s.last.total === 1 ? "alerta" : "alertas"} (A ${formatCount(s.last.A)} · B ${formatCount(s.last.B)} · C ${formatCount(s.last.C)}), en ${s.last.days} ${s.last.days === 1 ? "día" : "días"} con dato.`}{" "}
      {s.prev.days === 0
        ? "De los 30 anteriores no hay dato para comparar."
        : `Los 30 anteriores: ${formatCount(s.prev.total)}, en ${s.prev.days} ${s.prev.days === 1 ? "día" : "días"} con dato (${diff === 0 ? "igual" : diff > 0 ? `${formatCount(diff)} más ahora` : `${formatCount(-diff)} menos ahora`}).`}
      {short ? ` La serie empieza el ${dayEs(s.start)}.` : ""}
    </p>
  );
}

/** Título, frase de datos y métrica de cada serie: los mismos en el gráfico y en su espera. */
const SERIES = {
  ondas: { title: "Alertas por día y nivel, últimos 30 días", data: "Alertas de cada nivel por día. Los días sin dato, marcados en la base.", metric: "funnel.alerted" },
  anio: { title: "Un año de alertas", data: "Alertas por día de los últimos 12 meses, y días con alguna A. Discontinuo: sin dato.", metric: "funnel.alerted" },
  ranking: { title: "Puesto de cada fabricante por semana", data: "Alertas por fabricante y semana, las 8 últimas.", metric: "alerts.by_vendor" },
  radar: { title: "Alertas por tipo de equipo", data: "Últimos 30 días frente a los 30 anteriores. Los avisos revisados por tipo, simulados.", metric: "alerts.by_device_type" },
} as const;
type SeriesId = keyof typeof SERIES;
const SERIES_IDS = Object.keys(SERIES) as SeriesId[];

/** Props comunes del recuadro de una serie. */
const frame = (id: SeriesId, source: string) => ({ id, className: BARE, title: SERIES[id].title, data: SERIES[id].data, source: `${source} (${SERIES[id].metric})` });

/**
 * Espera de un gráfico con su tamaño definitivo (VS-FRONT-6, CLS): el recuadro, la línea del resumen
 * y la de «Ver los datos». Al llegar los datos no se mueve nada de lo que hay debajo.
 */
function ChartWaiting({ year = false, label }: { year?: boolean; label?: string }) {
  return (
    <>
      <div className={year ? "vs-stage w-full" : STAGE_WIDE} style={year ? { height: YEAR_HEIGHT } : undefined}>
        {label ? (
          <span role="status" className="sr-only">
            {label}
          </span>
        ) : null}
        <span className="vs-lb" style={{ left: 12, bottom: 10 }} aria-hidden="true">
          Cargando…
        </span>
      </div>
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-5 w-28" />
    </>
  );
}

function SeriesWaiting({ source }: { source: string }) {
  return (
    <>
      {SERIES_IDS.map((id, i) => (
        <ChartFrame key={id} {...frame(id, source)} busy>
          <ChartWaiting year={id === "anio"} label={i === 0 ? "Cargando las series del año…" : undefined} />
        </ChartFrame>
      ))}
    </>
  );
}

/** Estado del recuadro: «simulado» manda sobre «ejemplo» (lo que no da la API no es ejemplo de nada). */
const st = (simulated: boolean, example: boolean): ChartStatus => (simulated ? "simulated" : example ? "example" : "real");

function Series({ t, source, example }: { t: Trend; source: string; example: boolean }) {
  // Decisión 5 (VS-FRONT-IA-1): con datos reales, solo los días que hay, sin relleno de demo. La
  // demo queda para `?ejemplo`.
  const e = example ? wavesExample(t.rows, t.to) : waves30(t.rows, t.to);
  const y = example ? yearExample(t.rows, t.to) : yearOf(t.rows, t.to);
  const q = bumpOf(t.rows, t.to);
  const p = radarOf(t.rows, t.to);
  const eDays = e.days.filter((d) => d.v);
  const sum = (lv: "A" | "B" | "C") => eDays.reduce((n, d) => n + d.v![lv], 0);
  const yData = y.days.filter((d) => d.v !== null);
  const window0 = addDays(t.to, -29);
  return (
    <>
      <SummaryLine t={t} example={example} />
      {/* Sin ningún día, la serie es la de la demo: datos inventados, «ejemplo» (glosario). */}
      <ChartFrame {...frame("ondas", source)} status={e.simulated || example ? "example" : "real"}>
        {e.days.length ? (
          <WavesE data={e} />
        ) : (
          <div className={STAGE_WIDE} data-testid="waves-empty">
            <span className="vs-lb" style={{ left: 12, bottom: 10 }}>
              sin días con dato
            </span>
          </div>
        )}
        <p className="text-xs text-muted-foreground" data-testid="waves-summary">
          {e.simulated
            ? "La API aún no tiene ningún día con alertas: la serie es de ejemplo."
            : !e.days.length
              ? `Todavía no hay ningún día con alertas hasta el ${t.to}: la serie empezará con el primero.`
              : `Del ${e.days[0].day} al ${t.to}: A ${formatCount(sum("A"))} · B ${formatCount(sum("B"))} · C ${formatCount(sum("C"))}. Días con dato: ${eDays.length} de 30.${
                  e.days[0].day > window0 ? ` La serie empieza el ${dayEs(e.days[0].day)}.` : ""
                }`}
        </p>
        <DataTable
          caption="Alertas por día y nivel, últimos 30 días"
          head={["Día", "A", "B", "C"]}
          rows={e.days.map((d) => [d.day, ...(d.v ? [d.v.A, d.v.B, d.v.C].map(String) : ["sin dato", "", ""])])}
        />
      </ChartFrame>
      <ChartFrame {...frame("anio", source)} status={y.simulated || example ? "example" : "real"}>
        <YearN data={y} />
        <p className="text-xs text-muted-foreground" data-testid="year-summary">
          {y.simulated
            ? "Aún no hay ningún día con dato: el año es de ejemplo."
            : !yData.length
              ? "Todavía no hay ningún día con dato: cada cuadro sale como «sin dato»."
              : `${formatCount(yData.reduce((n, d) => n + (d.v ?? 0), 0))} alertas en ${yData.length} días con dato, desde el ${yData[0]?.day}; ${y.days.filter((d) => d.A).length} días con nivel A.`}
        </p>
        <DataTable
          caption="Alertas por mes"
          head={["Mes", "Alertas", "Días con A", "Días sin dato"]}
          rows={months(y.days)}
        />
      </ChartFrame>
      <ChartFrame {...frame("ranking", source)} status={st(q.simulated, example)}>
        <BumpQ data={q} />
        {q.simulated ? <PendingNote metric="alerts.by_vendor" /> : null}
        {!q.simulated && !example ? (
          <ToAlerts
            label="Ver sus alertas en Alertas"
            testId="ranking-links"
            items={q.vendors.filter((v) => v && v !== "Otros").map((v) => ({ text: v, to: `${PATHS.alerts}?fabricante=${encodeURIComponent(normVendor(v))}` }))}
          />
        ) : null}
        <DataTable
          caption="Puesto de cada fabricante por semana"
          head={["Fabricante", ...Array.from({ length: 8 }, (_, i) => (i === 7 ? "esta semana" : `sem −${7 - i}`))]}
          rows={q.vendors.map((v, vi) => [v, ...q.rank.map((r, wk) => `${r[vi] + 1}.º (${Math.round(q.score[vi][wk])})`)])}
        />
      </ChartFrame>
      <ChartFrame {...frame("radar", source)} status={st(p.simulatedAlerts, example)}>
        <RadarP data={p} />
        {p.simulatedAlerts ? <PendingNote metric="alerts.by_device_type" /> : null}
        {!p.simulatedAlerts && !example && p.counts ? (
          <ToAlerts
            label="Ver las alertas de un tipo en Alertas"
            testId="radar-links"
            items={RADAR_AXES.filter((_, i) => p.counts!.last30[i] > 0).map((a) => ({ text: a.label, to: `${PATHS.alerts}?tipo=${a.type}` }))}
          />
        ) : null}
        <p className="text-xs text-muted-foreground">Los avisos revisados por tipo de equipo van simulados: la API no publica esa serie.</p>
        <DataTable
          caption="Alertas por tipo de equipo"
          head={["Tipo", "Últimos 30 días", "30 anteriores", "Avisos revisados"]}
          rows={RADAR_AXES.map((a, i) => [
            a.label,
            p.counts ? String(p.counts.last30[i]) : "simulado",
            p.counts ? String(p.counts.prev30[i]) : "simulado",
            "simulado",
          ])}
        />
      </ChartFrame>
    </>
  );
}

/** Q y P sin su métrica: la API la añade en el PR #33 (VS-API-2); hasta entonces, «simulado». */
function PendingNote({ metric }: { metric: string }) {
  return (
    // La métrica que falta queda en `data-metric` (y en la fuente del recuadro), no en el texto.
    <p className="text-xs text-muted-foreground" data-testid="pending-metric" data-metric={metric}>
      Simulado hasta que la API publique esta serie.
    </p>
  );
}

function months(days: { day: string; v: number | null; A: number }[]) {
  const m = new Map<string, { n: number; a: number; none: number }>();
  for (const d of days) {
    const k = d.day.slice(0, 7);
    const x = m.get(k) ?? { n: 0, a: 0, none: 0 };
    x.n += d.v ?? 0;
    x.a += d.A ? 1 : 0;
    x.none += d.v === null ? 1 : 0;
    m.set(k, x);
  }
  return [...m.entries()].map(([k, x]) => [k, formatCount(x.n), String(x.a), String(x.none)]);
}

/**
 * Enlaces de Q y P a Alertas filtrada (VS-FRONT-IA-2, punto 11): cada fabricante del ranking y cada
 * tipo del radar abre la lista de alertas de ese fabricante o tipo. Solo con datos reales.
 */
function ToAlerts({ label, items, testId }: { label: string; items: { text: string; to: string }[]; testId: string }) {
  if (!items.length) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid={testId}>
      <span className="text-xs text-muted-foreground">{label}:</span>
      {items.map((i) => (
        <Link key={i.to} className="underline underline-offset-4" to={i.to}>
          {i.text}
        </Link>
      ))}
    </nav>
  );
}
