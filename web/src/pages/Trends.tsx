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
import { fmtDay, t as tr, tp } from "@/i18n";
import "@/i18n/trends";
import { rt } from "@/i18n/rich";
import { normVendor } from "@/lib/alertsList";
import { bumpOf, daysWithData, radarOf, RADAR_AXES, waves30, wavesExample, yearExample, yearOf, YEAR_MIN_DAYS } from "@/lib/trendCharts";
import { addDays, trendSummary } from "@/lib/trends";
import { PeriodCards } from "@/pages/Metrics";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";

/**
 * Tendencias (VS-FRONT-5b, tramo 5): E ondas de 30 días, N un año, Q ranking de fabricantes, P radar
 * por tipo de equipo y O flujo de fuentes a niveles, portados de la demo aprobada (ADR-0037).
 * E, N, Q y P salen de `/v1/metrics/daily.json` (D-6: el embudo de métricas es para las series);
 * O, del documento del día. Lo que la API aún no da sale como en la demo, rotulado «simulado».
 *
 * Textos: `t` es la serie del año en este fichero; el texto va con `tr` (VS-I18N-1).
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
          {tr("trends.title")}
        </h1>
        <PagePurpose k="purpose.trends" />
        <p className="max-w-3xl text-muted-foreground">
          {tr("trends.lead")}
          {example ? (
            <span data-testid="example-tag" className="ml-2 rounded-full border border-dashed border-muted-foreground px-2 text-xs">
              {tr("data.example.badge")}
            </span>
          ) : (
            <>
              {" "}
              <Link className="underline underline-offset-4" to={`${paths().trends}?ejemplo`}>
                {tr("data.example.on")}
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
        {tr("trends.period.title")}
      </h2>
      <PeriodCards doc={doc} />
    </section>
  );
}

/** El flujo O se ha ido a En vivo: quien lo busque aquí encuentra el camino. */
function FlowMoved({ example = false }: { example?: boolean }) {
  return (
    <p className="text-sm text-muted-foreground">
      {rt("trends.flowMoved", {
        link: (c) => (
          <Link className="underline underline-offset-4" to={`${paths().live}${example ? "?ejemplo" : ""}#flujo`}>
            {c}
          </Link>
        ),
      })}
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
        {tr("trends.summary.empty", { date: fmtDay(t.to) })}
      </p>
    );
  }
  const short = s.start > addDays(t.to, -29);
  const diff = s.last.total - s.prev.total;
  return (
    <p className="max-w-3xl text-base" data-testid="trends-summary">
      {example ? tr("trends.summary.example") : ""}
      {tr("trends.summary.last", {
        date: fmtDay(t.to),
        alerts: tp("trends.alerts", s.last.total),
        a: formatCount(s.last.A),
        b: formatCount(s.last.B),
        c: formatCount(s.last.C),
        days: tp("trends.days", s.last.days),
      })}{" "}
      {s.prev.days === 0
        ? tr("trends.summary.prev.none")
        : tr("trends.summary.prev", {
            total: formatCount(s.prev.total),
            days: tp("trends.days", s.prev.days),
            diff: diff === 0 ? tr("trends.summary.same") : diff > 0 ? tr("trends.summary.more", { n: formatCount(diff) }) : tr("trends.summary.less", { n: formatCount(-diff) }),
          })}
      {short ? ` ${tr("trends.seriesStarts", { date: fmtDay(s.start) })}` : ""}
    </p>
  );
}

/** Título, frase de datos y métrica de cada serie: los mismos en el gráfico y en su espera. */
const SERIES = {
  ondas: { title: "trends.days.title", data: "trends.days.caption", metric: "funnel.alerted" },
  anio: { title: "trends.year.title", data: "trends.year.caption", metric: "funnel.alerted" },
  ranking: { title: "trends.vendors.title", data: "trends.vendors.caption", metric: "alerts.by_vendor" },
  radar: { title: "trends.devices.title", data: "trends.devices.caption", metric: "alerts.by_device_type" },
} as const;
type SeriesId = keyof typeof SERIES;
const SERIES_IDS = Object.keys(SERIES) as SeriesId[];

/** Props comunes del recuadro de una serie. */
const frame = (id: SeriesId, source: string) => ({ id, className: BARE, title: tr(SERIES[id].title), data: tr(SERIES[id].data), source: `${source} (${SERIES[id].metric})` });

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
          {tr("state.loading")}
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
          <ChartWaiting year={id === "anio"} label={i === 0 ? tr("trends.loading") : undefined} />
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
  // N: el año solo se dibuja con YEAR_MIN_DAYS días con dato; antes, se dice cuántos hay.
  const yearShown = daysWithData(y) >= YEAR_MIN_DAYS;
  const window0 = addDays(t.to, -29);
  const P = paths();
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
              {tr("trends.days.none")}
            </span>
          </div>
        )}
        <p className="text-xs text-muted-foreground" data-testid="waves-summary">
          {e.simulated
            ? tr("trends.days.demo")
            : !e.days.length
              ? tr("trends.summary.empty", { date: t.to })
              : `${tr("trends.days.summary", { from: e.days[0].day, to: t.to, a: formatCount(sum("A")), b: formatCount(sum("B")), c: formatCount(sum("C")), n: String(eDays.length) })}${
                  e.days[0].day > window0 ? ` ${tr("trends.seriesStarts", { date: fmtDay(e.days[0].day) })}` : ""
                }`}
        </p>
        <DataTable
          caption={tr("trends.days.title")}
          head={[tr("trends.col.day"), "A", "B", "C"]}
          rows={e.days.map((d) => [d.day, ...(d.v ? [d.v.A, d.v.B, d.v.C].map(String) : [tr("trends.noData"), "", ""])])}
        />
      </ChartFrame>
      <ChartFrame {...frame("anio", source)} status={y.simulated || example ? "example" : "real"}>
        {yearShown ? <YearN data={y} /> : null}
        <p className="text-xs text-muted-foreground" data-testid="year-summary">
          {y.simulated
            ? tr("trends.year.demo")
            : !yData.length
              ? tr("trends.year.none")
              : !yearShown
                ? tp("trends.year.few", yData.length, { min: String(YEAR_MIN_DAYS) })
                : tr("trends.year.summary", {
                    n: formatCount(yData.reduce((n, d) => n + (d.v ?? 0), 0)),
                    days: String(yData.length),
                    from: yData[0]?.day ?? "",
                    a: String(y.days.filter((d) => d.A).length),
                  })}
        </p>
        <DataTable
          caption={tr("trends.months.caption")}
          head={[tr("trends.months.col.month"), tr("trends.months.col.alerts"), tr("trends.year.withA"), tr("trends.year.noData")]}
          rows={months(y.days)}
        />
      </ChartFrame>
      <ChartFrame {...frame("ranking", source)} status={st(q.simulated, example)}>
        {q.vendors.length ? (
          <BumpQ data={q} />
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="ranking-empty">
            {tr("trends.vendors.empty")}
          </p>
        )}
        {q.simulated ? <PendingNote metric="alerts.by_vendor" /> : null}
        {/* Total, ranking, fuera del ranking y sin fabricante (T6): nada se esconde en silencio. */}
        {!q.simulated ? (
          <p className="text-xs text-muted-foreground" data-testid="ranking-totals">
            {tr("trends.vendors.totals", { total: formatCount(q.total), shown: formatCount(q.shown), hidden: formatCount(q.hidden), unattributed: formatCount(q.unattributed) })}
          </p>
        ) : null}
        {!q.simulated && !example ? (
          <ToAlerts
            label={tr("trends.links.vendor")}
            testId="ranking-links"
            items={q.vendors.filter((v) => v && v !== "Otros").map((v) => ({ text: v, to: `${P.alerts}?fabricante=${encodeURIComponent(normVendor(v))}` }))}
          />
        ) : null}
        <DataTable
          caption={tr("trends.vendors.title")}
          head={[tr("trends.col.vendor"), ...Array.from({ length: 8 }, (_, i) => (i === 7 ? tr("trends.bump.this") : tr("trends.bump.wk", { n: String(7 - i) })))]}
          rows={q.vendors.map((v, vi) => [v, ...q.rank.map((r, wk) => tr("trends.rank.cell", { rank: tr("trends.bump.rank", { n: String(r[vi] + 1) }), score: String(Math.round(q.score[vi][wk])) }))])}
        />
      </ChartFrame>
      <ChartFrame {...frame("radar", source)} data={p.simulatedReviewed ? tr("trends.devices.caption") : tr("trends.devices.caption.real")} status={example ? "example" : st(p.simulatedAlerts || p.simulatedReviewed, false)}>
        <RadarP data={p} />
        {p.simulatedAlerts ? <PendingNote metric="alerts.by_device_type" /> : null}
        {!p.simulatedAlerts && !example && p.counts ? (
          <ToAlerts
            label={tr("trends.links.type")}
            testId="radar-links"
            items={RADAR_AXES.filter((_, i) => p.counts!.last30[i] > 0).map((a) => ({ text: a.label, to: `${P.alerts}?tipo=${a.type}` }))}
          />
        ) : null}
        {p.simulatedReviewed ? <p className="text-xs text-muted-foreground">{tr("trends.devices.simNote")}</p> : null}
        <DataTable
          caption={tr("trends.devices.title")}
          head={[tr("trends.col.type"), tr("trends.devices.last30"), tr("trends.devices.prev30"), tr("trends.devices.reviewed")]}
          rows={[
            ...RADAR_AXES.map((a, i) => [
              a.label,
              p.counts ? String(p.counts.last30[i]) : tr("data.simulated.tag"),
              p.counts ? String(p.counts.prev30[i]) : tr("data.simulated.tag"),
              p.reviewedCounts ? formatCount(p.reviewedCounts[i]) : tr("data.simulated.tag"),
            ]),
            // Con «Sin clasificar» como un tipo más, la suma por tipo es el total del periodo (T6).
            [
              tr("trends.col.total"),
              p.counts ? String(p.counts.last30.reduce((n, v) => n + v, 0)) : tr("data.simulated.tag"),
              p.counts ? String(p.counts.prev30.reduce((n, v) => n + v, 0)) : tr("data.simulated.tag"),
              p.reviewedCounts ? formatCount(p.reviewedCounts.reduce((n, v) => n + v, 0)) : tr("data.simulated.tag"),
            ],
          ]}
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
      {tr("data.simulated.until")}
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
