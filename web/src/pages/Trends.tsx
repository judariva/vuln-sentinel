import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { getMetricsDaily, getTodayFlow } from "@/api/client";
import type { MetricRow } from "@/api/types";
import { BumpQ } from "@/charts/BumpQ";
import { ChartFrame, type ChartStatus } from "@/charts/ChartFrame";
import { DataTable } from "@/charts/DataTable";
import { FlowO } from "@/charts/FlowO";
import { RadarP } from "@/charts/RadarP";
import { WavesE } from "@/charts/WavesE";
import { YearN } from "@/charts/YearN";
import { formatCount } from "@/components/magicui/number-ticker";
import { LoadError } from "@/components/States";
import { Skeleton } from "@/components/ui/skeleton";
import { STAGE_WIDE, YEAR_HEIGHT } from "@/charts/fx";
import type { TodayFlow } from "@/engine/contract";
import { exampleTrendRows, EXAMPLE_TREND_TO } from "@/fixtures/trendsExample";
import { exampleFlow } from "@/fixtures/todayFlow";
import { useApi } from "@/hooks/useApi";
import { dayEs } from "@/lib/alertDo";
import { bumpOf, flowGraph, flowSimulated, radarOf, RADAR_AXES, waves30, wavesExample, yearExample, yearOf, type FlowGraph } from "@/lib/trendCharts";
import { addDays } from "@/lib/trends";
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
          Cómo va el mes y el año: alertas por día y nivel, qué fabricantes y qué tipos de equipo concentran el riesgo, y de dónde salen las de hoy.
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
    <div className="grid gap-14">
      {year.status === "loading" && <SeriesWaiting source={METRICS} />}
      {year.status === "error" && <LoadError error={year.error} onRetry={year.retry} />}
      {year.status === "ok" && <Series t={year.data} source={METRICS} example={false} />}
      <FlowFrame
        status={flow.status === "ok" && flow.data.status === "ok" ? "real" : "simulated"}
        source={flow.status === "ok" && flow.data.status === "ok" ? "/v1/today/flow.json" : "/v1/today/flow.json (sin documento)"}
      >
        {flow.status === "loading" && <ChartWaiting label="Cargando el flujo de hoy…" />}
        {flow.status === "error" && <LoadError error={flow.error} onRetry={flow.retry} />}
        {flow.status === "ok" && flow.data.status === "error" ? (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>No se pudo leer el documento del día: su estado es desconocido.
          </p>
        ) : null}
        {flow.status === "ok" && flow.data.status === "ok" ? <FlowBody g={flowGraph(flow.data.doc)} doc={flow.data.doc} /> : null}
        {flow.status === "ok" && flow.data.status === "absent" ? <FlowBody g={flowSimulated()} doc={null} /> : null}
      </FlowFrame>
    </div>
  );
}

function TrendsExample() {
  const t: Trend = { to: EXAMPLE_TREND_TO, rows: exampleTrendRows() };
  const { doc } = exampleFlow();
  return (
    <div className="grid gap-14">
      <Series t={t} source="fixtures/trendsExample.ts" example />
      <FlowFrame status="example" source="fixtures/todayFlow.ts">
        <FlowBody g={flowGraph(doc)} doc={doc} />
      </FlowFrame>
    </div>
  );
}

/** Título, frase de datos y métrica de cada serie: los mismos en el gráfico y en su espera. */
const SERIES = {
  ondas: { title: "Ondas de 30 días", data: "alertas de cada nivel por día; los días sin dato, marcados en la base", metric: "funnel.alerted" },
  anio: { title: "Un año de alertas", data: "alertas por día de los últimos 12 meses y días con alguna de nivel A; hueco discontinuo = sin dato", metric: "funnel.alerted" },
  ranking: { title: "Ranking de fabricantes", data: "alertas por fabricante y semana, las 8 últimas; puesto de cada uno", metric: "alerts.by_vendor" },
  radar: { title: "Radar por tipo de equipo", data: "alertas por tipo de equipo, últimos 30 días frente a los 30 anteriores; avisos revisados por tipo, simulados", metric: "alerts.by_device_type" },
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
          cargando…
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
      <ChartFrame {...frame("ondas", source)} status={st(e.simulated, example)} missing={e.simulated ? "funnel.alerted" : undefined}>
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
            ? "La API aún no tiene ningún día con alertas: la serie es la de la demo."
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
      <ChartFrame {...frame("anio", source)} status={st(y.simulated, example)} missing={y.simulated ? "funnel.alerted" : undefined}>
        <YearN data={y} />
        <p className="text-xs text-muted-foreground" data-testid="year-summary">
          {y.simulated
            ? "Aún no hay ningún día con dato: el año es el de la demo."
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
        <DataTable
          caption="Puesto de cada fabricante por semana"
          head={["Fabricante", ...Array.from({ length: 8 }, (_, i) => (i === 7 ? "esta semana" : `sem −${7 - i}`))]}
          rows={q.vendors.map((v, vi) => [v, ...q.rank.map((r, wk) => `${r[vi] + 1}.º (${Math.round(q.score[vi][wk])})`)])}
        />
      </ChartFrame>
      <ChartFrame {...frame("radar", source)} status={st(p.simulatedAlerts, example)}>
        <RadarP data={p} />
        {p.simulatedAlerts ? <PendingNote metric="alerts.by_device_type" /> : null}
        <p className="text-xs text-muted-foreground">Los avisos revisados por tipo de equipo van siempre simulados: la API no publica esa serie.</p>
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
    <p className="text-xs text-muted-foreground" data-testid="pending-metric">
      Simulado hasta que la API publique <code className="font-mono">{metric}</code> (PR #33).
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

function FlowFrame({ status, source, children }: { status: ChartStatus; source: string; children: ReactNode }) {
  return (
    <ChartFrame
      id="flujo"
      className={BARE}
      title="Flujo de fuentes a niveles"
      data="de dónde viene cada aviso de hoy, por qué se descarta y en qué nivel acaba"
      source={source}
      status={status}
      missing={status === "simulated" ? "el documento del día (/v1/today/flow.json responde 404)" : undefined}
    >
      {children}
    </ChartFrame>
  );
}

function FlowBody({ g, doc }: { g: FlowGraph; doc: TodayFlow | null }) {
  const total = g.links.filter((l) => l.from.startsWith("s:")).reduce((n, l) => n + l.value, 0);
  const label = new Map(g.nodes.map((n) => [n.id, n.label]));
  return (
    <>
      <FlowO data={g} />
      <p className="text-xs text-muted-foreground" data-testid="sankey-summary">
        {doc
          ? `${formatCount(total)} CVE del documento del ${doc.day}${doc.complete ? "" : " (recortado: es un mínimo)"}. ${
              g.via === "flow11" ? "Motivo de descarte de cada una, del documento." : "Este documento no trae el motivo de cada descarte (1.0.0): solo si pasa la limpieza y su nivel."
            }`
          : "La API aún no publica el documento del día: el flujo es el de la demo."}
      </p>
      <DataTable caption="Avisos por camino" head={["Desde", "Hasta", "Avisos"]} rows={g.links.map((l) => [label.get(l.from) ?? l.from, label.get(l.to) ?? l.to, formatCount(l.value)])} />
    </>
  );
}
