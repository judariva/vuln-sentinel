import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { getMetricsDaily, getTodayFlow } from "@/api/client";
import { METRIC } from "@/api/metrics";
import type { MetricRow, VulnRecord } from "@/api/types";
import { GravityCloud, simulatedCloud, type GravityAlert, type GravityPoint } from "@/charts/GravityCloud";
import { LOOP, RiverFlow, type RiverInput } from "@/charts/RiverFlow";
import { seeded } from "@/charts/fx";
import { AlertCard, type AlertDetailFields } from "@/components/AlertCard";
import { Simulated } from "@/components/Simulated";
import { config } from "@/config";
import type { FlowInput } from "@/engine/adapter";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { Card, Funnel, Kpis, SourcesMonth, TypeBars, type DayState, type Kpi } from "@/home/Blocks";
import { heroPlan } from "@/home/plan";
import { simulatedDay } from "@/home/simulated";
import { useScenes } from "@/home/useScenes";
import { useActiveAlerts, type Active } from "@/hooks/useActiveAlerts";
import { useApi } from "@/hooks/useApi";
import { fmtDate, fmtDay as dayEs, fmtNum, t, tp, type PlainKey } from "@/i18n";
import { rt } from "@/i18n/rich";
import { DEVICE_KIND_LABEL, alertName, dayFromFlow, funnelSteps, riverBounds, riverFates, seriesAvg, type Day, type FunnelStep } from "@/lib/day";
import { detailOf, loadFeedAlerts, withRecord, type FeedAlerts } from "@/lib/feedAlerts";
import { loadRecords, MAX_RECORDS } from "@/lib/records";
import { utcTime } from "@/lib/format";
import { addDays, dailyAlerts } from "@/lib/trends";
import { checkSignature, loadKeys } from "@/lib/signed";
import type { Verdict } from "@/lib/verify";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";
import type { DayCol, PipeStep } from "@/home/Scenes3D";

/**
 * Inicio (VS-FRONT-5, tramo 2): la de la demo aprobada, sección por sección y en el orden de D-2:
 * hero (plano de equipos) → el problema (embudo) → cómo funciona (tubería) → A Río → globo
 * (concepto) → hoy en cifras → I gravedad frente a uso → lo que importa hoy → firma.
 *
 * Un solo número del día (D-6): TODAS las cifras salen de `/v1/today/flow.json` (`lib/day.ts`).
 * Lo que la API aún no da sale con el comportamiento y la densidad de la demo, rotulado «simulado»
 * en su pieza. Con `?ejemplo`, el documento de ejemplo 1.1.0, rotulado «ejemplo».
 *
 * Sin documento del día (VS-FRONT-IA-1, cambio 2), las alertas salen del feed de alertas firmado,
 * igual que en Hoy: nunca alertas simuladas. Solo el recuento del día (embudo, río, cifras) sale
 * simulado y rotulado. Las series de 30 días pintan solo días reales (decisión 5).
 *
 * Las escenas three llegan aparte (`home/Scenes3D.tsx`, `lazy`) y solo con GPU (o `?escena=forzar`).
 */

const HeroPlan3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.HeroPlan3D })));
const Pipe3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Pipe3D })));
const Globe3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Globe3D })));
const Days3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Days3D })));

const REFRESH_MS = 5 * 60_000;
const CARDS = 6;

/** `feed`: sin documento del día; alertas reales del feed, recuento del día simulado. */
type Mode = "real" | "example" | "feed";
type Recs = Map<string, VulnRecord | "error">;

export function HomePage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return example ? <HomeExample /> : <HomeReal />;
}

function HomeReal() {
  const flow = useApi<FlowInput>("home-flow", getTodayFlow, REFRESH_MS);
  if (flow.status === "loading") return <HomeView day={null} mode="real" flow={null} />;
  if (flow.status === "ok" && flow.data.status === "ok") return <HomeView day={dayFromFlow(flow.data.doc)} mode="real" flow={flow.data} />;
  const why = flow.status === "error" || (flow.status === "ok" && flow.data.status === "error") ? "error" : "absent";
  return <HomeFromFeed why={why} />;
}

/**
 * Día sin documento: el recuento del día de la demo (simulado y rotulado) con las alertas REALES del
 * feed. Las cifras de alertas (`alerted`, A, B y C) son las del feed, y el desglose se ajusta para
 * que siga sumando el total: así ninguna cifra contradice a las tarjetas (D-6).
 */
export function feedDay(data: FeedAlerts, recs: Recs | null): Day {
  const base = simulatedDay(new Date(data.generatedAt));
  const alerts = data.alerts.map((a) => withRecord(a, recs?.get(a.id)));
  const byLevel = { A: 0, B: 0, C: 0 };
  for (const a of alerts) byLevel[a.level]++;
  const n = alerts.length;
  const d = base.discards!;
  const others = base.total - d.alerted - d.no_exploit_evidence;
  const room = base.total - others;
  const total = n <= room ? base.total : others + n;
  return {
    ...base,
    day: data.day,
    generatedAt: data.generatedAt,
    total,
    alerted: n,
    byLevel,
    discards: { ...d, alerted: n, no_exploit_evidence: Math.max(0, room - n) },
    devices: base.devices ? { ...base.devices, server: base.devices.server + (total - base.total) } : null,
    alerts,
    alertsComplete: data.complete,
  };
}

function HomeFromFeed({ why }: { why: "absent" | "error" }) {
  const feed = useApi("home-feed", loadFeedAlerts, REFRESH_MS);
  const ids = feed.status === "ok" ? feed.data.alerts.slice(0, MAX_RECORDS).map((a) => a.id) : [];
  const recs = useApi(`home-feed-recs:${ids.join(",")}`, (signal) => (ids.length ? loadRecords(ids, signal) : Promise.resolve<Recs>(new Map())), REFRESH_MS);
  const data = feed.status === "ok" ? feed.data : null;
  const recMap = recs.status === "ok" ? recs.data : null;
  const day = useMemo(() => (data ? feedDay(data, recMap) : null), [data, recMap]);
  if (feed.status === "loading") return <HomeView day={null} mode="feed" flow={null} why={why} />;
  if (feed.status === "error") {
    // Sin feed no se sabe qué pide actuar: ni tarjetas ni «ninguna alerta», y las cifras de alertas
    // dicen «Sin datos», nunca 0 (fail-closed, I3). El resto del recuento sigue simulado y rotulado.
    const now = new Date().toISOString();
    return <HomeView day={feedDay({ day: now.slice(0, 10), generatedAt: now, alerts: [], active: 0, complete: false }, null)} mode="feed" flow={null} why={why} feedError />;
  }
  return <HomeView day={day} mode="feed" flow={null} why={why} recs={recMap} recsError={recs.status === "error"} active={data?.active} />;
}

function HomeExample() {
  const flow = useMemo<FlowInput>(() => ({ status: "ok", doc: exampleFlow11().doc, example: true }), []);
  return <HomeView day={dayFromFlow((flow as Extract<FlowInput, { status: "ok" }>).doc)} mode="example" flow={flow as Extract<FlowInput, { status: "ok" }>} />;
}

// -- maqueta ------------------------------------------------------------------------------------------

const longDay = (iso: string) =>
  fmtDate(new Date(iso), { weekday: "long", day: "numeric", month: "long" })
    .replace(",", "")
    .replace(/^./, (c) => c.toUpperCase());

function HomeView({
  day,
  mode,
  flow,
  why,
  recs,
  recsError,
  feedError,
  active,
}: {
  day: Day | null;
  mode: Mode;
  flow: Extract<FlowInput, { status: "ok" }> | null;
  why?: "absent" | "error";
  recs?: Recs | null;
  recsError?: boolean;
  /** No se pudo leer el feed de alertas: las cifras de alertas no se saben (I3). */
  feedError?: boolean;
  /** Sin documento del día: alertas vigentes en `latest.json`, hayan cambiado hoy o no (I5). */
  active?: number;
}) {
  const scenes = useScenes();
  // Con documento y sin ninguna alerta del día, ¿quedan vigentes de días anteriores? (I5 / H9)
  const fetched = useActiveAlerts(mode === "real" && !!day && day.alerted === 0, "home", REFRESH_MS);
  const act: Active = mode === "feed" ? active : fetched;
  // Sin documento del día, el recuento del día es simulado (las alertas, no).
  const sim = mode === "feed";
  const P = paths();
  return (
    <article aria-labelledby="h-hero" className="pb-8" data-mode={mode}>
      {/* 1 · Portada: mapa de lo afectado */}
      <section className="pb-10 pt-2" aria-labelledby="h-hero">
        <p className="vs-eyebrow">
          {day ? `${longDay(day.generatedAt)} · ${utcTime(day.generatedAt)}` : t("nav.today")}
          {mode === "example" ? (
            <span data-testid="example-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
              {t("data.example.badge")}
            </span>
          ) : null}
          {sim ? (
            <span data-testid="simulated-page-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
              {t("home.simCount")}
            </span>
          ) : null}
        </p>
        <h1 id="h-hero" className="vs-h1">
          {t("home.h1")}
        </h1>
        <PagePurpose k="purpose.home" className="mt-2" />
        <p className="vs-lead">{t("home.lead", { brand: config.brandName })}</p>
        {sim ? (
          <p role="status" data-testid="flow-missing" className="mt-4 max-w-[62ch] text-sm text-muted-foreground">
            {why === "error" ? t("home.flow.error") : t("home.flow.absent")} {t("home.flow.fromFeed")}
          </p>
        ) : null}
        {/* VS-DATA-3C: 1.2.0 con la lista recortada; las cifras de alertas de hoy son un máximo. */}
        {day?.atMost ? (
          <p role="status" data-testid="home-atmost" className="mt-4 max-w-[62ch] text-sm text-muted-foreground">
            {t("home.atMost")}
          </p>
        ) : null}
        <div className="mt-[22px] flex flex-wrap gap-2.5">
          <Link className="vs-btn vs-btn-primary" to={P.today}>
            {t("home.cta.today")}
          </Link>
          <a className="vs-btn" href="#como">
            {t("nav.howto")}
          </a>
          {mode === "example" ? (
            <Link className="vs-btn" to={P.home}>
              {t("data.example.off")}
            </Link>
          ) : (
            <Link className="vs-btn" to={`${P.home}?ejemplo`}>
              {t("data.example.on")}
            </Link>
          )}
        </div>
        <div className="mt-7">{day ? <Hero day={day} mode={mode} scenes={scenes} unknown={feedError} active={act} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 2 · El problema */}
      <section id="problema" className="vs-section" aria-labelledby="h-prob">
        <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
          <div className="grid gap-3.5">
            <p className="vs-eyebrow">{t("home.prob.eyebrow")}</p>
            <h2 id="h-prob" className="vs-h2">
              {t("home.prob.title")}
            </h2>
            <p className="max-w-[62ch]">{t("home.prob.p1")}</p>
            <p className="max-w-[62ch]">{t("home.prob.p2")}</p>
            <p className="max-w-[62ch]">{t("home.prob.p3")}</p>
          </div>
          <Card title={t("home.prob.card")}>
            {/* Sin feed de alertas, o leído a medias, las etapas de alertas no se saben (D3-5). Con la
                lista del día recortada (1.2.0), tampoco exactas: «Sin datos» (VS-DATA-3C). */}
            {/* Con la lista recortada sí hay documento: sin desglose, «elegibles» y «candidatas» salen de
                sus `counts` (exactas), nunca de `d.total` (VS-DATA-3D). */}
            {day ? <Funnel steps={feedError || day.alertsComplete === false ? withoutAlerts(funnelSteps(day, null)) : day.atMost ? withoutAlerts(funnelSteps(day, flow ? flow.doc.counts : null)) : funnelSteps(day, flow ? flow.doc.counts : null)} /> : null}
            <p className="vs-sub">
              <Via mode={mode} what={t("home.via.counts")} />
            </p>
          </Card>
        </div>
      </section>

      {/* 3 · Cómo funciona */}
      <HowItWorks scenes={scenes} />

      {/* A · Río de avisos */}
      <section className="vs-section" aria-labelledby="h-rio">
        <p className="vs-eyebrow">{t("home.river.eyebrow")}</p>
        <h2 id="h-rio" className="vs-h2">
          {t("home.river.title", { s: String(LOOP) })}
        </h2>
        <p className="vs-lead">{t("home.river.lead")}</p>
        <div className="mt-6">{day ? <River day={day} flow={flow} mode={mode} unknown={feedError} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 4 · Globo (concepto) */}
      <section className="vs-section" aria-labelledby="h-globe">
        <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
          <div className="grid gap-3.5">
            <p className="vs-eyebrow">
              {t("home.globe.later")} · <span className="vs-concept">{t("home.globe.concept")}</span>
            </p>
            <h2 id="h-globe" className="vs-h2">
              {t("home.globe.title")}
            </h2>
            <p className="max-w-[62ch]">{t("home.globe.p1")}</p>
            <p className="max-w-[62ch]">{t("home.globe.p2")}</p>
            <Card title={t("home.globe.card")}>
              <div className="grid tabular-nums">
                {[
                  [t("home.globe.row1"), t("home.globe.row1.v")],
                  [t("home.globe.row2"), t("home.globe.row2.v")],
                  [t("home.globe.row3"), t("home.globe.row3.v")],
                ].map(([a, b], i) => (
                  <div key={a} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2 text-sm ${i ? "border-t" : ""}`}>
                    <span>{a}</span>
                    <span className="font-mono text-muted-foreground">{b}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
          {scenes ? (
            <Suspense fallback={<Placeholder className="vs-globe-stage" />}>
              <Globe3D />
            </Suspense>
          ) : (
            <Placeholder className="vs-globe-stage" note={t("home.globe.note")} />
          )}
        </div>
      </section>

      {/* 5 · Hoy en cifras */}
      {day ? <Figures day={day} mode={mode} scenes={scenes} unknown={feedError} /> : null}

      {/* I · Gravedad frente a uso real */}
      <section className="vs-section" aria-labelledby="h-gravedad">
        <p className="vs-eyebrow">{t("home.gravity.eyebrow")}</p>
        <h2 id="h-gravedad" className="vs-h2">
          {t("home.gravity.title")}
        </h2>
        <p className="vs-lead">{t("home.gravity.lead")}</p>
        <div className="mt-6">{day ? <Gravity day={day} mode={mode} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 6 · Lo que importa hoy */}
      <section id="hoy" className="vs-section" aria-labelledby="h-hoy">
        <p className="vs-eyebrow">{t("home.cards.eyebrow")}</p>
        <h2 id="h-hoy" className="vs-h2">
          {day && !feedError ? cardsTitle(day, mode, act) : t("home.cards.title.unknown")}
        </h2>
        <p className="vs-lead">{sim ? t("home.cards.lead.feed") : mode === "example" ? t("home.cards.lead.example") : t("home.cards.lead.real")}</p>
        {feedError ? (
          <p role="status" className="mt-5 text-sm" data-testid="feed-error">
            <span aria-hidden="true">! </span>
            {t("home.cards.feedError")}
          </p>
        ) : day ? (
          <Cards day={day} mode={mode} recs={recs} recsError={recsError} active={act} />
        ) : null}
      </section>

      {/* 7 · Firma */}
      <Signature day={day} mode={mode} bytes={flow && "bytes" in flow ? flow.bytes : undefined} />
    </article>
  );
}

/** Cota superior (VS-DATA-3C): «como mucho n»; un máximo de 0 es 0. */
function atMostText(n: number): string {
  return n ? t("home.types.atMost", { n: String(n) }) : "0";
}

/** Embudo sin el feed de alertas: las etapas de alertas no se saben (`null` = «Sin datos»), nunca 0. */
function withoutAlerts(steps: FunnelStep[]): FunnelStep[] {
  return steps.map((s, i) => (i >= steps.length - 2 ? { ...s, n: null } : s));
}

function cardsTitle(d: Day, mode: Mode, active: Active): string {
  const n = d.alerted;
  // Feed de alertas a medias: las del día son un mínimo; sin ninguna leída, el título no afirma nada.
  if (d.alertsComplete === false) return n ? tp("home.cards.title.min", n) : t("home.cards.title.unknown");
  // Lista del día recortada (1.2.0): pueden ir retiradas dentro; un máximo, nunca una cifra exacta.
  if (d.atMost && n) return tp("home.cards.title.max", n);
  if (!n) {
    if (mode === "example") return t("home.cards.title.none");
    // Hoy no hay ninguna del día, pero quedan vigentes: no es «Ninguna alerta» (I5 / H9). Sin saberlo
    // (leyendo o sin feed), el título no afirma nada.
    if (typeof active !== "number") return t("home.cards.title.unknown");
    return active ? t("home.cards.title.active") : t("home.cards.title.none");
  }
  // Hasta seis, en letra (`home.cards.words`, separadas por comas); más, con cifra.
  const words = t("home.cards.words").split(",");
  const head = n < words.length ? words[n] : tp("home.cards.n", n);
  return t("home.cards.title", { head });
}

/** Vía de los datos, en el pie de cada pieza: real, ejemplo o simulado. */
function Via({ mode, what }: { mode: Mode; what: string }) {
  if (mode === "feed") return <>{t("home.via.feed")}</>;
  if (mode === "example") return <>{t("home.via.example", { what })}</>;
  return (
    <>
      {what} · <code className="font-mono">/v1/today/flow.json</code>
    </>
  );
}

function Placeholder({ className, note }: { className: string; note?: string }) {
  return (
    <div className={`vs-stage ${className}`} aria-hidden="true">
      {note ? <span className="vs-note">{note}</span> : null}
    </div>
  );
}

/** «Ver los datos»: la tabla que repite lo que dice cada escena (ESTILO §3, D-5). */
function DataTable({ caption, head, rows, simulated }: { caption: string; head: string[]; rows: (string | number)[][]; simulated?: boolean }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">{t("chart.showData")}</summary>
      <table className="mt-2 w-full text-left font-mono text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="py-1 pr-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* Quien solo lee la tabla no ve el rótulo de la escena: la marca va dentro (como D3-3 en Hoy). */}
          {simulated ? (
            <tr data-testid="table-simulated">
              <td colSpan={head.length} className="py-1 font-sans font-semibold">
                {t("home.table.simulated")}
              </td>
            </tr>
          ) : null}
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => (
                <td key={j} className="py-1 pr-3">
                  {typeof c === "number" ? fmtNum(c) : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

// -- 1 · Hero ------------------------------------------------------------------------------------------

/**
 * Plano sin ningún equipo: «ninguno afectado» solo si además no queda ninguna alerta vigente, como en
 * las tarjetas y su título (I5 / H9). Mientras se lee `latest.json`, no se afirma nada.
 */
function emptyPlan(day: Day, mode: Mode, active: Active): string | null {
  if (day.alertsComplete === false) return t("home.hero.cut");
  if (mode === "example" || day.alerted > 0 || active === 0) return t("home.hero.none");
  if (active === undefined) return null;
  return active === "error" ? t("home.hero.none.unknown") : tp("home.hero.none.active", active);
}

function Hero({ day, mode, scenes, unknown, active }: { day: Day; mode: Mode; scenes: boolean; unknown?: boolean; active: Active }) {
  // Con documento 1.0.0 (sin tipo de equipo en ninguna alerta) el plano sale simulado y rotulado.
  // Sin documento, las alertas son las del feed: el plano pinta las que traen tipo en su registro y
  // cuenta las demás; nunca alertas simuladas (VS-FRONT-IA-1, cambio 2).
  const real = heroPlan(day);
  const simulated = mode === "real" && day.alerts.length > 0 && real.typed === 0;
  const plan = simulated ? heroPlan(simulatedDay()) : real;
  const shown = plan.cells.filter((c) => c.alert);
  const summary = unknown
    ? t("home.hero.noData")
    : shown.length
      ? // Con el feed de alertas a medias, los equipos pintados son un mínimo.
        tp(day.alertsComplete === false && !simulated ? "home.hero.shown.min" : "home.hero.shown", shown.length)
      : !simulated && plan.hidden
        ? t("home.hero.noType")
        : emptyPlan(day, mode, active);
  return (
    <div data-chart="plano" data-status={simulated ? "simulated" : mode === "example" ? "example" : "real"}>
      <div className="relative">
        {scenes ? (
          <Suspense fallback={<Placeholder className="vs-hero-stage" />}>
            <HeroPlan3D plan={plan} />
          </Suspense>
        ) : (
          <Placeholder className="vs-hero-stage" note={t("home.hero.note")} />
        )}
        {simulated ? <Simulated missing={t("home.hero.missing")} /> : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="plan-summary">
        {summary}
        {!simulated && plan.hidden ? ` · ${t("home.hero.hidden", { n: String(plan.hidden) })}` : ""}
        {summary === null ? "" : "."}
      </p>
      <DataTable
        caption={t("home.hero.table")}
        head={[t("home.hero.col.type"), t("home.hero.col.vendor"), t("home.hero.col.alert")]}
        rows={(simulated ? simulatedDay().alerts : day.alerts).map((a) => [
          a.device ? DEVICE_KIND_LABEL[a.device] : t("home.unknown"),
          a.vendor ?? t("home.unknown"),
          `${a.level} · ${alertName(a, 60)}`,
        ])}
        simulated={simulated}
      />
    </div>
  );
}

// -- 3 · Cómo funciona ---------------------------------------------------------------------------------

/** Pasos de la tubería: claves `home.how.<paso>.n|title|text`. */
const STEPS: { st: PipeStep; k: "src" | "clas" | "agent" | "sign" }[] = [
  { st: "src", k: "src" },
  { st: "clas", k: "clas" },
  { st: "agent", k: "agent" },
  { st: "sign", k: "sign" },
];

const LEVELS: { lv: "A" | "B" | "C"; title: PlainKey; text: PlainKey }[] = [
  { lv: "A", title: "home.how.lv.A.title", text: "home.how.lv.A.text" },
  { lv: "B", title: "home.how.lv.B.title", text: "home.how.lv.B.text" },
  { lv: "C", title: "home.how.lv.C.title", text: "home.how.lv.C.text" },
];

function HowItWorks({ scenes }: { scenes: boolean }) {
  const [selected, setSelected] = useState<PipeStep>("clas");
  const [kevDown, setKevDown] = useState(false);
  return (
    <section id="como" className="vs-section" aria-labelledby="h-como">
      <p className="vs-eyebrow">{t("nav.howto")}</p>
      <h2 id="h-como" className="vs-h2">
        {t("home.how.title")}
      </h2>
      <p className="vs-lead">{t("home.how.lead")}</p>
      <div className="relative mt-6" data-chart="tuberia" data-status="simulated">
        {scenes ? (
          <Suspense fallback={<Placeholder className="vs-pipe-stage" />}>
            <Pipe3D selected={selected} kevDown={kevDown} />
          </Suspense>
        ) : (
          <Placeholder className="vs-pipe-stage" />
        )}
        <div className="absolute left-3 top-2.5">
          <button type="button" className="vs-btn" aria-pressed={kevDown} onClick={() => setKevDown((v) => !v)}>
            {kevDown ? t("home.how.reconnect") : t("home.how.simulate")}
          </button>
        </div>
        <Simulated missing={t("home.how.missing")}>{t("home.how.tag")}</Simulated>
      </div>
      <p role="status" className="sr-only">
        {kevDown ? t("home.how.kevDown") : ""}
      </p>
      <div className="mt-5 grid grid-cols-1 gap-3 min-[521px]:grid-cols-2 min-[861px]:grid-cols-4">
        {STEPS.map((s) => (
          <button key={s.st} type="button" className="vs-step" aria-pressed={selected === s.st} onClick={() => setSelected(s.st)}>
            <span className="vs-n">{t(`home.how.${s.k}.n`)}</span>
            <h3 className="text-base font-semibold tracking-tight">{t(`home.how.${s.k}.title`)}</h3>
            <p>{t(`home.how.${s.k}.text`)}</p>
          </button>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 min-[701px]:grid-cols-3" aria-label={t("home.how.levels")} role="list">
        {LEVELS.map((l) => (
          <div key={l.lv} role="listitem" className="grid gap-1.5 rounded-[10px] border bg-card p-3.5">
            <span className={`vs-lv-${l.lv.toLowerCase()} grid size-6 place-items-center rounded-[5px] font-mono text-[13px] font-semibold`}>{l.lv}</span>
            <h3 className="text-base font-semibold tracking-tight">{t(l.title)}</h3>
            <p className="text-muted-foreground">{t(l.text)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// -- A · Río ---------------------------------------------------------------------------------------------

function River({ day, flow, mode, unknown }: { day: Day; flow: Extract<FlowInput, { status: "ok" }> | null; mode: Mode; unknown?: boolean }) {
  const fates = riverFates(day, { eligible: flow ? flow.doc.counts.eligible : day.total });
  const data: RiverInput = useMemo(() => {
    const rows = [...day.sources].sort((a, b) => b.listed - a.listed).slice(0, 4);
    return { sources: rows.map((s) => ({ name: s.ok ? s.name : `${s.name} · ${t("home.unknown")}`, weight: s.listed || 1 })), fates, bounds: riverBounds(day) };
    // `fates` es un objeto nuevo en cada pintado: se compara por sus cifras.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day.sources, day.atMost, day.discards, fates.d1, fates.d2, fates.A, fates.B, fates.C]);
  const sim = mode === "feed";
  return (
    <div data-chart="rio" data-status={sim ? "simulated" : mode === "example" ? "example" : "real"}>
      <RiverFlow data={data} simulated={sim} />
      <p className="mt-2 text-xs text-muted-foreground" data-testid="river-summary">
        {unknown
          ? t("home.river.summary.noAlerts", { total: fmtNum(day.total), d1: fmtNum(fates.d1) })
          : day.alertsComplete === false
          ? t("home.river.summary.cut", { total: fmtNum(day.total), d1: fmtNum(fates.d1) })
          : day.atMost
          ? // Lista del día recortada (VS-DATA-3C): A, B y C son un máximo; las descartadas, un mínimo.
            t("home.river.summary.atMost", { total: fmtNum(day.total), a: atMostText(fates.A), b: atMostText(fates.B), c: atMostText(fates.C) })
          : t("home.river.summary", { total: fmtNum(day.total), d1: fmtNum(fates.d1), d2: fmtNum(fates.d2), a: String(fates.A), b: String(fates.B), c: String(fates.C) })}{" "}
        <Via mode={mode} what={t("home.via.fates")} />
        {day.discards || sim ? "" : ` ${t("home.river.v10")}`}
      </p>
    </div>
  );
}

// -- 5 · Hoy en cifras --------------------------------------------------------------------------------

/** Serie de ejemplo (solo con `?ejemplo`): 29 días por semilla y hoy, el del documento de ejemplo. */
function exampleSeries(day: Day): { cols: DayCol[]; ingested: number[] } {
  const rnd = seeded(42);
  const end = Date.parse(`${day.day}T12:00:00Z`);
  const cols = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(end - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    if (i === 29) return { day: d, ...day.byLevel };
    return { day: d, A: rnd() < 0.35 ? 1 + (rnd() < 0.3 ? 1 : 0) : 0, B: Math.floor(rnd() * 4), C: 1 + Math.floor(rnd() * 5) };
  });
  const r2 = seeded(9);
  const ingested = cols.map((_, i) => (i === 29 ? day.total : Math.round(day.total * (0.83 + r2() * 0.27))));
  return { cols, ingested };
}

/**
 * Serie REAL de 30 días (decisión 5): los días anteriores con fila en `/v1/metrics/daily.json`
 * (alertas por nivel y CVE revisadas) y hoy, del documento del día o del feed. Los días sin dato
 * no se pintan ni se rellenan: la serie empieza en el primer día que hay.
 *
 * Revisadas de días anteriores: la suma de `ingested.by_device_type`, que cuenta las mismas CVE que
 * `counts.ingested` del documento de ese día (`docs/feed/today-flow-1.x.md`, «Los números del día»).
 * Nunca `funnel.ingested`, que cuenta otra cosa (solo las observadas por primera vez, sin carga
 * inicial): mezclarlas en una línea compara cifras distintas (VS-DATA-3, D3-7).
 */
export function realSeries(rows: MetricRow[], day: Day): { cols: DayCol[]; ingested: (number | null)[] } {
  const from = addDays(day.day, -29);
  const alerted = new Map(dailyAlerts(rows).map((d) => [d.day, d]));
  const ingested = new Map<string, number>();
  // Un día con `funnel.ingested` tiene métricas: sale en la serie, aunque sin cifra de revisadas.
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.metric === METRIC.ingested) seen.add(r.day);
    if (r.metric === METRIC.ingestedByDevice) ingested.set(r.day, (ingested.get(r.day) ?? 0) + r.value);
  }
  const days = [...new Set([...alerted.keys(), ...ingested.keys(), ...seen])].filter((d) => d >= from && d < day.day).sort();
  const cols: DayCol[] = days.map((d) => {
    const a = alerted.get(d);
    return { day: d, A: a?.A ?? 0, B: a?.B ?? 0, C: a?.C ?? 0 };
  });
  // Lista del día recortada (VS-DATA-3D): la columna de hoy es una cota superior y va marcada.
  cols.push(day.atMost ? { day: day.day, ...day.byLevel, atMost: true } : { day: day.day, ...day.byLevel });
  return { cols, ingested: [...days.map((d) => ingested.get(d) ?? null), day.total] };
}

function Figures({ day, mode, scenes, unknown }: { day: Day; mode: Mode; scenes: boolean; unknown?: boolean }) {
  const example = mode === "example";
  const sim = mode === "feed";
  const metrics = useApi(example ? "home-metrics:none" : "home-metrics", (signal) => (example ? Promise.resolve(null) : getMetricsDaily(signal)), REFRESH_MS);
  const series = useMemo(() => {
    if (example) return exampleSeries(day);
    const s = realSeries(metrics.status === "ok" && metrics.data ? metrics.data.rows : [], day);
    // Sin el feed de alertas, hoy no tiene dato: la serie acaba en el último día con métricas (I3).
    return unknown ? { cols: s.cols.slice(0, -1), ingested: s.ingested.slice(0, -1) } : s;
  }, [example, day, metrics, unknown]);
  const days = series.cols;
  const n = days.length;
  const sum = (k: "A" | "B" | "C") => days.reduce((s, d) => s + d[k], 0);
  // Avisos revisados y descartados: en el modo sin documento, los de hoy son simulados y no entran en
  // la línea real (sin días anteriores, la línea es solo el punto de hoy).
  // Sin el feed de alertas, la serie ya no trae hoy: todo lo que queda es real.
  const upto = sim && !unknown ? n - 1 : n;
  const inSeries = series.ingested.slice(0, upto).filter((v): v is number => v !== null);
  // Descartados = revisadas − alertas con novedad hoy, que solo da el día de hoy. Los días anteriores
  // solo tienen `funnel.alerted` (evaluaciones con alerta, otra cifra): restarlas de las revisadas
  // mezclaría dos cuentas (D3-7), así que la línea de descartados es solo hoy.
  // Sin el feed de alertas (`unknown`), la serie ya no trae hoy: su último punto es un día anterior,
  // cuyas A, B y C son `funnel.alerted`. Restarlas de las revisadas mezclaría las dos cuentas: nada.
  const discSeries = example || unknown ? [] : series.ingested.slice(0, upto).flatMap((v, i) => (v === null || i < n - 1 ? [] : [v - days[i].A - days[i].B - days[i].C]));
  const sIn = inSeries.length ? inSeries : [day.total];
  const ok = day.sources.filter((s) => s.ok).length;
  const inDays = example ? t("home.kpi.in30") : tp("home.kpi.inDays", n);
  // Sin el feed de alertas, las cifras de alertas de hoy no se saben: «Sin datos», nunca 0 (I3).
  // Con el feed de alertas a medias, cada nivel de hoy es un mínimo; un cero no se sabe.
  const cut = sim && day.alertsComplete === false;
  // Documento 1.2.0 con la lista recortada (VS-DATA-3C): hoy, A, B y C son un máximo (pueden ir
  // retiradas dentro). Un máximo de 0 es 0.
  const atMost = !sim && day.atMost === true;
  const most = (v: number): number | string => (atMost && v ? t("home.types.atMost", { n: String(v) }) : v);
  // La suma lleva la columna de hoy: con el feed a medias, también es un mínimo; con la lista del día
  // recortada, un máximo. Un mínimo de 0 no se sabe: «Sin datos», nunca «al menos 0».
  const levelNote = (k: "A" | "B" | "C") =>
    unknown && !n ? t("home.kpi.noFeed") : cut && !sum(k) ? t("home.noData") : `${cut ? t("home.types.atLeast", { n: String(sum(k)) }) : most(sum(k))} ${inDays}`;
  const levelValue = (k: "A" | "B" | "C"): number | string =>
    unknown ? t("home.noData") : cut ? (day.byLevel[k] ? t("home.types.atLeast", { n: String(day.byLevel[k]) }) : t("home.noData")) : most(day.byLevel[k]);
  const kpis: Kpi[] = [
    { label: t("home.kpi.reviewed"), value: day.total, note: t("home.kpi.at", { at: utcTime(day.generatedAt) }), series: sIn, color: "--line-strong" },
    {
      label: t("home.kpi.discarded"),
      // Con el feed a medias, `alerted` es un mínimo: total − mínimo no es una cifra de descartados.
      // Con la lista del día recortada, `alerted` es un máximo: total − máximo es un mínimo.
      value:
        unknown || cut || (atMost && day.total === day.alerted)
          ? t("home.noData")
          : atMost
            ? t("home.types.atLeast", { n: String(day.total - day.alerted) })
            : day.total - day.alerted,
      note: unknown ? t("home.kpi.noFeed") : cut ? t("home.kpi.cut") : atMost ? t("home.kpi.atMost") : t("home.kpi.pct", { pct: fmtNum(((day.total - day.alerted) / Math.max(1, day.total)) * 100, { maximumFractionDigits: 1 }) }),
      series: example ? sIn.map((v, i) => (i === 29 ? day.total - day.alerted : v - 5)) : discSeries.length ? discSeries : unknown || cut ? [] : [day.total - day.alerted],
      color: "--muted-foreground",
    },
    { label: t("home.kpi.level", { level: "A" }), value: levelValue("A"), level: "A", note: levelNote("A"), series: days.map((d) => d.A), color: "--lvl-a" },
    { label: t("home.kpi.level", { level: "B" }), value: levelValue("B"), level: "B", note: levelNote("B"), series: days.map((d) => d.B), color: "--lvl-b" },
    { label: t("home.kpi.level", { level: "C" }), value: levelValue("C"), level: "C", note: levelNote("C"), series: days.map((d) => d.C), color: "--lvl-c" },
    {
      label: t("home.kpi.sources"),
      value: t("home.kpi.sources.value", { ok: String(ok), total: String(day.sources.length) }),
      note: ok === day.sources.length ? t("home.kpi.sources.allOk") : t("home.kpi.sources.unknown", { n: String(day.sources.length - ok) }),
      // La API no publica el estado diario de cada fuente: solo hoy (en el ejemplo, la serie de la demo).
      series: example ? Array.from({ length: 30 }, (_, i) => (i === 29 ? ok : i === 17 ? day.sources.length - 1 : day.sources.length)) : [ok],
      color: "--ok",
    },
  ];
  const today = (s: { ok: boolean; status: string }): DayState => (s.ok ? "ok" : s.status.toLowerCase() === "partial" ? "partial" : "unknown");
  const states = (i: number, s: { ok: boolean; status: string }): DayState[] =>
    example
      ? Array.from({ length: 30 }, (_, d) => (d === 29 ? today(s) : i === 1 && d === 17 ? "unknown" : i === 2 && (d === 9 || d === 22) ? "partial" : "ok"))
      : [today(s)];
  const avg = days.reduce((s, d) => s + d.A + d.B + d.C, 0) / Math.max(1, n);
  const avgPast = days.slice(0, -1).reduce((s, d) => s + d.A + d.B + d.C, 0) / Math.max(1, n - 1);
  // Columna de hoy marcada como máximo (VS-DATA-3D): la media no la cuenta, como `seriesAvg` en Days3D.
  const todayMax = days.at(-1)?.atMost === true;
  const past = todayMax ? seriesAvg(days) : null;
  const starts = example || !n ? null : t("home.seriesStarts", { date: dayEs(days[0].day) });
  return (
    <section id="cifras" className="vs-section" aria-labelledby="h-kpi">
      <p className="vs-eyebrow">
        {t("home.kpi.eyebrow")}
        {sim ? ` · ${t("home.kpi.eyebrow.sim")}` : example ? ` · ${t("home.kpi.eyebrow.example")}` : ""}
      </p>
      <h2 id="h-kpi" className="vs-h2">
        {t("home.kpi.title")}
      </h2>
      <Kpis items={kpis} />
      {starts ? (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="series-start">
          {starts} {rt("home.kpi.linesNote", {})}
          {metrics.status === "error" ? t("home.kpi.linesError") : ""}.
        </p>
      ) : null}
      <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card title={t("home.days.title")} sub={t("home.days.sub")}>
          <div className="relative min-w-0" data-chart="dias" data-status={example ? "example" : "real"} data-days={n} data-today-at-most={todayMax ? "true" : undefined}>
            {scenes ? (
              <Suspense fallback={<div className="vs-days-stage" />}>
                <Days3D days={days} />
              </Suspense>
            ) : (
              <div className="vs-stage vs-days-stage" aria-hidden="true" />
            )}
          </div>
          <p className="sr-only">
            {unknown && !n
              ? // Ni hoy ni días anteriores: no hay media (una de 0,0 sería falsa).
                t("home.days.sr.noData")
              : unknown
              ? t("home.days.sr.noFeed", { span: tp("home.days.withData", n), avg: fmtNum(avg, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }) })
              : cut && n > 1
              ? // Feed a medias: hoy es un mínimo; la media, solo de los días anteriores.
                t("home.days.sr.cut", { span: tp("home.days.withData", n - 1), avg: fmtNum(avgPast, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }) })
              : cut
              ? t("home.days.sr.noData.cut")
              : todayMax
              ? // Lista del día recortada (VS-DATA-3D): hoy es un máximo; la media, solo de los días anteriores.
                past
                ? t("home.days.sr.atMost", { span: tp("home.days.withData", past.n), avg: fmtNum(past.avg, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }), n: String(most(day.alerted)), a: String(most(day.byLevel.A)), b: String(most(day.byLevel.B)), c: String(most(day.byLevel.C)) })
                : t("home.days.sr.noData.atMost", { n: String(most(day.alerted)), a: String(most(day.byLevel.A)), b: String(most(day.byLevel.B)), c: String(most(day.byLevel.C)) })
              : t("home.days.sr", {
                  span: example ? t("home.days.last30") : tp("home.days.withData", n),
                  avg: fmtNum(avg, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }),
                  n: String(most(day.alerted)),
                  a: String(most(day.byLevel.A)),
                  b: String(most(day.byLevel.B)),
                  c: String(most(day.byLevel.C)),
                })}
          </p>
        </Card>
        <Card title={t("home.types.title")} sub={t("home.types.sub")}>
          <TypeBars day={day} unknown={unknown} />
        </Card>
        <Card
          className="md:col-span-2"
          title={example ? t("home.sources.title.30") : t("home.sources.title.today")}
          sub={example ? t("home.sources.sub.30") : t("home.sources.sub.today")}
          tag={sim ? <Simulated className="static" missing={t("home.sources.missing")} /> : null}
        >
          <SourcesMonth rows={day.sources.map((s, i) => ({ name: s.name, states: states(i, s) }))} days={example ? days.map((d) => d.day) : [day.day]} />
        </Card>
      </div>
    </section>
  );
}

// -- I · Gravedad ----------------------------------------------------------------------------------------

function Gravity({ day, mode }: { day: Day; mode: Mode }) {
  const { cloud, alerts, simulatedPts, simulatedAlerts } = useMemo(() => {
    const pts: GravityPoint[] = [];
    for (const c of day.listed) {
      if (c.level_final !== "none") continue;
      const cv = typeof c.cvss_score === "number" ? c.cvss_score : null;
      const ep = typeof c.epss === "number" ? c.epss : null;
      if (cv !== null && ep !== null && cv >= 0 && cv <= 10 && ep >= 0 && ep <= 1) pts.push({ cvss: cv, epss: ep });
    }
    const al: GravityAlert[] = day.alerts
      .filter((a) => a.cvss !== null && a.epss !== null)
      .map((a) => ({ cvss: a.cvss!, epss: a.epss!, level: a.level, name: alertName(a, 22) }));
    // Sin documento, las alertas son las del feed y no traen nota ni EPSS: no se pintan, y nunca se
    // ponen simuladas en su lugar (VS-FRONT-IA-1, cambio 2).
    const noAlerts = mode === "real" && !al.length && day.alerts.length > 0;
    const simAl = noAlerts
      ? simulatedDay().alerts.map((a) => ({ cvss: a.cvss!, epss: a.epss!, level: a.level, name: alertName(a, 22) }))
      : al;
    return { cloud: pts.length ? pts : simulatedCloud(), alerts: simAl, simulatedPts: !pts.length, simulatedAlerts: noAlerts };
  }, [day, mode]);
  const sim = simulatedPts || simulatedAlerts;
  return (
    <div data-chart="gravedad" data-status={sim ? "simulated" : mode === "example" ? "example" : "real"}>
      <div className="relative">
        <GravityCloud cloud={cloud} alerts={alerts} />
        {sim ? (
          <Simulated missing={t("home.gravity.missing")}>
            {simulatedAlerts ? t("home.gravity.tag.all") : t("home.gravity.tag.cloud", { n: fmtNum(cloud.length) })}
          </Simulated>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {simulatedPts
          ? t("home.gravity.cloudSim")
          : day.complete
            ? t("home.gravity.cloud", { n: fmtNum(cloud.length) })
            : t("home.gravity.cloud.cut", { n: fmtNum(cloud.length), total: fmtNum(day.total) })}{" "}
        {simulatedAlerts
          ? t("home.gravity.alertsSim")
          : mode === "feed"
            ? t("home.gravity.alertsFeed")
            : t("home.gravity.alerts", { n: String(alerts.length), total: day.atMost ? atMostText(day.alerted) : String(day.alerted) })}
      </p>
      <DataTable
        caption={t("home.gravity.table")}
        head={[t("home.hero.col.alert"), t("home.gravity.col.level"), "CVSS", "EPSS"]}
        rows={alerts.map((a) => [a.name, a.level, fmtNum(a.cvss), fmtNum(a.epss, { maximumFractionDigits: 3 })])}
      />
    </div>
  );
}

// -- 6 · Tarjetas ---------------------------------------------------------------------------------------

function Cards({ day, mode, recs: given, recsError, active }: { day: Day; mode: Mode; recs?: Recs | null; recsError?: boolean; active: Active }) {
  const top = day.alerts.slice(0, CARDS);
  // Sin documento, los registros ya los leyó quien construyó el día (`HomeFromFeed`).
  const ids = mode === "real" ? top.map((a) => a.id) : [];
  const recs = useApi(`home-recs:${ids.join(",")}`, (signal) => (ids.length ? loadRecords(ids, signal) : Promise.resolve<Recs>(new Map())), REFRESH_MS);
  if (!top.length && mode !== "example") {
    // Leyendo `latest.json`: todavía no se sabe si queda alguna vigente; no se afirma nada.
    if (active === undefined) return null;
    if (active === "error") {
      return (
        <p role="status" className="mt-5 text-sm" data-testid="cards-empty">
          <span aria-hidden="true">! </span>
          {t("home.cards.activeError")}
        </p>
      );
    }
  }
  if (!top.length) {
    // Feed de alertas a medias: ninguna leída no es ninguna del día.
    if (day.alertsComplete === false) {
      return (
        <p role="status" className="mt-5 text-sm" data-testid="cards-empty">
          <span aria-hidden="true">! </span>
          {t("home.cards.cut")}
        </p>
      );
    }
    // Hoy no hay ninguna del día, pero quedan vigentes en `latest.json`: no es «nada que actuar» (I5 / H9).
    if (typeof active === "number" && active > 0) {
      return (
        <p className="mt-5 text-sm" data-testid="cards-empty">
          {tp("home.cards.empty.active", active)}{" "}
          <Link className="underline underline-offset-4" to={paths().alerts}>
            {t("home.cards.empty.activeLink")}
          </Link>
        </p>
      );
    }
    return (
      <p className="mt-5 text-sm text-muted-foreground" data-testid="cards-empty">
        {mode === "feed" ? t("home.cards.empty.feed") : t("home.cards.empty")}
      </p>
    );
  }
  const detail = (id: string): AlertDetailFields | "unknown" | null => {
    if (mode === "example") {
      const s = exampleFlow11().solutions[id];
      return s ? { fix: s.fix, meanwhile: s.mitigation, summary: null } : "unknown";
    }
    if (mode === "feed") return recsError ? "unknown" : given ? detailOf(given.get(id)) : null;
    if (recs.status !== "ok") return null;
    return detailOf(recs.data.get(id));
  };
  return (
    <>
      <div className="mt-[22px] grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="alert-cards" data-source={mode === "feed" ? "feed" : mode}>
        {top.map((a) => (
          <AlertCard key={a.id} alert={a} detail={detail(a.id)} />
        ))}
      </div>
      {day.alerted > top.length ? (
        <p className="mt-3 text-sm">
          <Link className="underline underline-offset-4" to={paths().today}>
            {t(day.alertsComplete === false ? "home.cards.all.min" : day.atMost ? "home.cards.all.max" : "home.cards.all", { n: day.alerted })}
          </Link>
        </p>
      ) : null}
    </>
  );
}

// -- 7 · Firma -------------------------------------------------------------------------------------------

/**
 * La firma del documento del día se comprueba sobre los MISMOS bytes que pinta la portada (`bytes`, de
 * `getTodayFlow`). Antes se pedía otra copia del documento para comprobarla (hallazgo de VS-REV-1):
 * entre las dos lecturas el documento podía cambiar, y el «Firma válida» no hablaba de lo pintado.
 */
async function loadSignature(bytes: ArrayBuffer, signal: AbortSignal): Promise<{ verdict: Verdict } | null> {
  const check = await checkSignature(FLOW_PATH, bytes, signal);
  // Sin firma que leer, «sin comprobar» (la vista ya lo dice cuando no hay veredicto).
  if (!check.ok && check.reason === "unavailable") throw new Error("firma no disponible");
  return { verdict: check as Verdict };
}

const FLOW_PATH = "/v1/today/flow.json";

function Signature({ day, mode, bytes }: { day: Day | null; mode: Mode; bytes?: ArrayBuffer }) {
  const real = mode === "real" && day ? day : null;
  const keys = useApi("home-keys", loadKeys, REFRESH_MS);
  const sig = useApi(real && bytes ? `home-sig:${real.generatedAt}` : "home-sig:none", (signal) => (real && bytes ? loadSignature(bytes, signal) : Promise.resolve(null)));
  const verdict = sig.status === "ok" ? sig.data?.verdict : undefined;
  const key = keys.status === "ok" ? (keys.data.keys.find((k) => verdict && k.kid === verdict.kid) ?? keys.data.keys[0]) : undefined;
  const alg = key?.alg ? `${key.alg}${key.crv ? ` (ECDSA ${key.crv})` : ""}` : keys.status === "error" ? t("home.sig.alg.unknown") : "…";
  const keysLink = (c: string) => (
    <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`}>
      {c}
    </a>
  );
  return (
    <section id="firma" className="vs-section" aria-labelledby="h-firma">
      <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
        <div className="grid gap-3.5">
          <p className="vs-eyebrow">{t("home.sig.eyebrow")}</p>
          <h2 id="h-firma" className="vs-h2">
            {t("home.sig.title")}
          </h2>
          <p className="max-w-[62ch]">{t("home.sig.p1", { brand: config.brandName })}</p>
          <p className="max-w-[62ch]">{t("home.sig.p2")}</p>
        </div>
        <div className="vs-verify" aria-label={t("home.sig.group")} role="group" data-testid="signature">
          <div data-verdict={verdict ? (verdict.ok ? "ok" : verdict.reason) : sig.status}>
            <span aria-hidden="true">{verdict ? (verdict.ok ? "✓" : "!") : "·"}</span>
            <div>
              {verdict?.ok ? (
                <b className="font-medium text-ok">{t("home.sig.valid")}</b>
              ) : verdict ? (
                <b className="font-medium text-destructive">{verdict.reason === "signature" ? t("home.sig.bad") : t("home.sig.unchecked")}</b>
              ) : (
                <b className="font-medium">{real ? (sig.status === "error" ? t("home.sig.unreadable") : t("home.sig.checking")) : t("home.sig.signed")}</b>
              )}{" "}
              <span className="text-muted-foreground">
                · {real ? t("home.sig.doc", { at: utcTime(real.generatedAt) }) : mode === "example" ? t("home.sig.example") : t("home.sig.noDoc")}
              </span>
            </div>
          </div>
          <dl>
            <dt>{t("home.sig.alg")}</dt>
            <dd>{alg}</dd>
            <dt>{t("home.sig.key")}</dt>
            <dd>{verdict?.kid ?? key?.kid ?? (keys.status === "loading" ? "…" : t("home.sig.key.unknown"))}</dd>
            <dt>{t("home.sig.content")}</dt>
            <dd>
              {real
                ? `${verdict?.sha256 ? `sha256:${verdict.sha256.slice(0, 4)}…${verdict.sha256.slice(-4)} ` : ""}${t("home.sig.content.v", { n: real.atMost ? atMostText(real.alerted) : String(real.alerted), total: fmtNum(real.total) })}`
                : "—"}
            </dd>
            <dt>{t("home.sig.when")}</dt>
            <dd>{real ? real.generatedAt : "—"}</dd>
            <dt>{t("home.sig.verify")}</dt>
            <dd>{rt(verdict?.ok ? "home.sig.verify.ok" : "home.sig.verify.todo", { keys: keysLink })}</dd>
          </dl>
        </div>
      </div>
    </section>
  );
}
