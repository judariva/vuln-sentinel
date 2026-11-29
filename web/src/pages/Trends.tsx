import { Link, useLocation } from "react-router";
import { getMetricsDaily, getTodayFlow } from "@/api/client";
import type { MetricRow } from "@/api/types";
import { ChartFrame } from "@/charts/ChartFrame";
import { Sankey } from "@/charts/Sankey";
import { Waves } from "@/charts/Waves";
import { YearGrid } from "@/charts/YearGrid";
import { formatCount } from "@/components/magicui/number-ticker";
import { LoadError, Loading } from "@/components/States";
import type { TodayFlow } from "@/engine/contract";
import { exampleTrendRows, EXAMPLE_TREND_TO } from "@/fixtures/trendsExample";
import { exampleFlow } from "@/fixtures/todayFlow";
import { useApi } from "@/hooks/useApi";
import { addDays, dailyAlerts, sankeyFromFlow, series, yearGrid } from "@/lib/trends";
import { PATHS } from "@/routes";

/**
 * Tendencias (VS-FRONT-4, tramo 5): E Ondas de 30 días, N Un año, O Flujo de fuentes a niveles, y
 * Q (ranking de fabricantes) y P (radar por tipo de equipo) como PREVISTO: la API aún no publica
 * esos agregados. Cada gráfico, su petición y su recuadro.
 */

interface Trend {
  to: string;
  rows: MetricRow[];
}

/**
 * Primero el rango por defecto de la API (30 días hasta ayer): su `to` es el «ayer» de la API, no el
 * del navegador. Después, el año que acaba ese día (como mucho 366 días por consulta).
 */
async function loadYear(signal: AbortSignal): Promise<Trend> {
  const recent = await getMetricsDaily(signal);
  const year = await getMetricsDaily(signal, { from: addDays(recent.to, -363), to: recent.to });
  return { to: recent.to, rows: year.rows };
}

async function loadFlow(signal: AbortSignal) {
  return getTodayFlow(signal);
}

const SOURCE_METRICS = "/v1/metrics/daily.json (funnel.alerted)";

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
          Cómo va el mes y el año: alertas por día y nivel, de dónde salen las de hoy y lo que aún falta por publicar.
          {example ? (
            <span data-testid="example-tag" className="ml-2 rounded-full border border-dashed border-muted-foreground px-2 text-xs">
              datos de ejemplo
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
  const flow = useApi("trends-flow", loadFlow);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartFrame id="ondas" title="Alertas de los últimos 30 días" data="alertas por día y nivel; los días sin dato, en discontinuo" source={SOURCE_METRICS}>
        {year.status === "loading" && <Loading />}
        {year.status === "error" && <LoadError error={year.error} onRetry={year.retry} />}
        {year.status === "ok" && <WavesBody t={year.data} />}
      </ChartFrame>
      <ChartFrame id="anio" title="Un año de alertas" data="alertas A, B y C por día; hueco punteado = sin dato" source={SOURCE_METRICS}>
        {year.status === "loading" && <Loading />}
        {year.status === "error" && <LoadError error={year.error} onRetry={year.retry} />}
        {year.status === "ok" && <YearBody t={year.data} />}
      </ChartFrame>
      <ChartFrame
        id="flujo"
        className="lg:col-span-2"
        title="De las fuentes a los niveles, hoy"
        data="CVE del documento del día: fuente, si pasan la limpieza y nivel final de las elegibles"
        source="/v1/today/flow.json"
        status={flow.status === "ok" && flow.data.status === "absent" ? "planned" : "real"}
        missing="la API aún no ha publicado el documento del día (/v1/today/flow.json responde 404)."
      >
        {flow.status === "loading" && <Loading />}
        {flow.status === "error" && <LoadError error={flow.error} onRetry={flow.retry} />}
        {flow.status === "ok" && flow.data.status === "error" ? (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>No se pudo leer el documento del día: su estado es desconocido.
          </p>
        ) : null}
        {flow.status === "ok" && flow.data.status === "ok" ? <SankeyBody doc={flow.data.doc} /> : null}
      </ChartFrame>
      <Planned />
    </div>
  );
}

function TrendsExample() {
  const t: Trend = { to: EXAMPLE_TREND_TO, rows: exampleTrendRows() };
  const { doc } = exampleFlow();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartFrame id="ondas" title="Alertas de los últimos 30 días" data="alertas por día y nivel; los días sin dato, en discontinuo" source="fixtures/trendsExample.ts" status="example">
        <WavesBody t={t} />
      </ChartFrame>
      <ChartFrame id="anio" title="Un año de alertas" data="alertas A, B y C por día; hueco punteado = sin dato" source="fixtures/trendsExample.ts" status="example">
        <YearBody t={t} />
      </ChartFrame>
      <ChartFrame
        id="flujo"
        className="lg:col-span-2"
        title="De las fuentes a los niveles, hoy"
        data="CVE del documento del día: fuente, si pasan la limpieza y nivel final de las elegibles"
        source="fixtures/todayFlow.ts"
        status="example"
      >
        <SankeyBody doc={doc} />
      </ChartFrame>
      <Planned />
    </div>
  );
}

function Planned() {
  return (
    <>
      <ChartFrame
        id="ranking"
        title="Fabricantes que suben y bajan"
        data="alertas por fabricante y semana"
        source="—"
        status="planned"
        missing="la API no publica alertas por fabricante y semana (tarea de API: métrica alerts.by_vendor)."
      />
      <ChartFrame
        id="radar"
        title="Riesgo por tipo de equipo, este mes y el anterior"
        data="alertas por tipo de equipo y mes"
        source="—"
        status="planned"
        missing="la API no publica el tipo de equipo de cada CVE (tarea de API: device_type)."
      />
    </>
  );
}

function WavesBody({ t }: { t: Trend }) {
  const days = dailyAlerts(t.rows);
  const pts = series(days, t.to, 30);
  const withData = pts.filter((p) => p.v);
  const sum = (lv: "A" | "B" | "C") => withData.reduce((n, p) => n + p.v![lv], 0);
  return (
    <div className="space-y-2">
      <Waves points={pts} />
      <p className="text-xs text-muted-foreground" data-testid="waves-summary">
        Del {pts[0].day} al {t.to}: A {formatCount(sum("A"))} · B {formatCount(sum("B"))} · C {formatCount(sum("C"))}. Días con dato:{" "}
        {withData.length} de 30.
      </p>
    </div>
  );
}

function YearBody({ t }: { t: Trend }) {
  const days = dailyAlerts(t.rows);
  const cells = yearGrid(days, t.to);
  const withData = cells.filter((c) => c.total !== null);
  const first = withData[0]?.day;
  return (
    <div className="space-y-2">
      <YearGrid cells={cells} />
      <p className="text-xs text-muted-foreground" data-testid="year-summary">
        {withData.length === 0
          ? "Aún no hay ningún día con dato."
          : `${formatCount(withData.reduce((n, c) => n + (c.total ?? 0), 0))} alertas en ${withData.length} días con dato, desde el ${first}.`}{" "}
        Más intenso, más alertas.
      </p>
    </div>
  );
}

function SankeyBody({ doc }: { doc: TodayFlow }) {
  const s = sankeyFromFlow(doc);
  return (
    <div className="space-y-2">
      <Sankey data={s} />
      <p className="text-xs text-muted-foreground" data-testid="sankey-summary">
        {formatCount(s.total)} CVE del documento del {s.day}: {formatCount(s.middle[0].value)} elegibles y {formatCount(s.middle[1].value)} descartadas
        en la limpieza. De las elegibles: {s.levels.map((l) => `${l.key === "none" ? "sin nivel" : l.key} ${l.value}`).join(" · ")}. El motivo de cada
        descarte está previsto (la API aún no lo publica).
      </p>
    </div>
  );
}
