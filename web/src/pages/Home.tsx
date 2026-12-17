import { useMemo } from "react";
import { Link, useLocation } from "react-router";
import { getTodayFlow } from "@/api/client";
import type { VulnRecord } from "@/api/types";
import { AlertCard, type AlertDetailFields } from "@/components/AlertCard";
import { PagePurpose } from "@/components/PagePurpose";
import { config } from "@/config";
import type { FlowInput } from "@/engine/adapter";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { Card, Funnel, Kpis, type Kpi } from "@/home/Blocks";
import { h, hp } from "@/home/copy";
import { useActiveAlerts, type Active } from "@/hooks/useActiveAlerts";
import { useApi } from "@/hooks/useApi";
import { fmtDate, fmtNum, t, tp, type PlainKey } from "@/i18n";
import { rt } from "@/i18n/rich";
import { dayFromFlow, funnelSteps, type Day, type FunnelStep } from "@/lib/day";
import { detailOf, loadFeedAlerts, withRecord, type FeedAlerts } from "@/lib/feedAlerts";
import { utcTime } from "@/lib/format";
import { loadRecords, MAX_RECORDS } from "@/lib/records";
import { checkSignature, loadKeys } from "@/lib/signed";
import type { Verdict } from "@/lib/verify";
import { paths } from "@/routes";

/**
 * Inicio (UI-VS-P2, brief 7): cuatro secciones, en este orden: qué es (con la cifra del día y su hora),
 * el problema (el embudo, único gráfico), cómo decide y dos salidas (el portal y el feed firmado).
 *
 * Datos reales o nada. Las cifras del día salen de `/v1/today/flow.json` (`lib/day.ts`); Inicio no lee
 * `/v1/metrics/daily.json`, así que no mezcla poblaciones (I6). Sin documento del día, las alertas
 * salen del feed de alertas firmado (igual que en Hoy) y el recuento del día dice «Sin datos»: ni una
 * cifra, una serie ni una fuente de demo (I4). Con `?ejemplo`, el documento de ejemplo, rotulado.
 *
 * Cifra 1 (consenso MET-VS-1): A, B y C son `counts` menos las retiradas con ese nivel (`dayFromFlow`);
 * las retiradas se publican aparte. Con un 1.1.0, `counts` tal cual y «sin comprobar retiradas».
 */

const REFRESH_MS = 5 * 60_000;
const CARDS = 6;

/** `feed`: sin documento del día; alertas reales del feed, sin recuento del día. */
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
 * Día sin documento: solo las alertas REALES del feed. El total, los descartes y las fuentes no se
 * saben (`HomeView` los pinta «Sin datos» en modo `feed`); aquí no se inventa ninguno.
 */
export function feedDay(data: FeedAlerts, recs: Recs | null): Day {
  const alerts = data.alerts.map((a) => withRecord(a, recs?.get(a.id)));
  const byLevel = { A: 0, B: 0, C: 0 };
  for (const a of alerts) byLevel[a.level]++;
  return {
    day: data.day,
    generatedAt: data.generatedAt,
    complete: true,
    total: 0,
    alerted: alerts.length,
    byLevel,
    discards: null,
    devices: null,
    alerts,
    alertsComplete: data.complete,
    listed: [],
    sources: [],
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

const LEVELS: { lv: "A" | "B" | "C"; title: PlainKey; text: PlainKey }[] = [
  { lv: "A", title: "home.how.lv.A.title", text: "home.how.lv.A.text" },
  { lv: "B", title: "home.how.lv.B.title", text: "home.how.lv.B.text" },
  { lv: "C", title: "home.how.lv.C.title", text: "home.how.lv.C.text" },
];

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
  // Con documento y sin ninguna alerta del día, ¿quedan vigentes de días anteriores? (I5 / H9)
  const fetched = useActiveAlerts(mode === "real" && !!day && day.alerted === 0, "home", REFRESH_MS);
  const act: Active = mode === "feed" ? active : fetched;
  const noDoc = mode === "feed";
  const P = paths();
  return (
    <article aria-labelledby="h-hero" className="pb-8" data-mode={mode}>
      {/* 1 · Qué es, con la cifra del día y su hora */}
      <section className="pb-10 pt-2" aria-labelledby="h-hero">
        <p className="vs-eyebrow">
          {day ? `${longDay(day.generatedAt)}${noDoc ? "" : ` · ${utcTime(day.generatedAt)}`}` : t("nav.today")}
          {mode === "example" ? (
            <span data-testid="example-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
              {t("data.example.badge")}
            </span>
          ) : null}
        </p>
        <h1 id="h-hero" className="vs-h1">
          {t("home.h1")}
        </h1>
        <PagePurpose k="purpose.home" className="mt-2" />
        <p className="vs-lead">{t("home.lead", { brand: config.brandName })}</p>
        {noDoc ? (
          <p role="status" data-testid="flow-missing" className="mt-4 max-w-[62ch] text-sm text-muted-foreground">
            {why === "error" ? t("home.flow.error") : t("home.flow.absent")} {h("homeP2.flow.fromFeed")}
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
        {day ? <Figures day={day} mode={mode} why={why} unknown={feedError} /> : <Placeholder className="vs-hero-stage" />}
      </section>

      {/* 2 · El problema: un solo gráfico */}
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
            {day ? <FunnelChart day={day} mode={mode} flow={flow} unknown={feedError} /> : null}
          </Card>
        </div>
      </section>

      {/* 3 · Cómo decide */}
      <section id="como" className="vs-section" aria-labelledby="h-como">
        <p className="vs-eyebrow">{h("homeP2.decide.eyebrow")}</p>
        <h2 id="h-como" className="vs-h2">
          {h("homeP2.decide.title")}
        </h2>
        <p className="vs-lead">{h("homeP2.decide.lead")}</p>
        <div className="mt-5 grid grid-cols-1 gap-3 min-[701px]:grid-cols-3" aria-label={t("home.how.levels")} role="list">
          {LEVELS.map((l) => (
            <div key={l.lv} role="listitem" className="grid gap-1.5 rounded-[10px] border bg-card p-3.5">
              <span className={`vs-lv-${l.lv.toLowerCase()} grid size-6 place-items-center rounded-[5px] font-mono text-[13px] font-semibold`}>{l.lv}</span>
              <h3 className="text-base font-semibold tracking-tight">{t(l.title)}</h3>
              <p className="text-muted-foreground">{t(l.text)}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 max-w-[62ch]">{h("homeP2.decide.ai")}</p>
        <p className="mt-2 text-sm">
          <Link className="underline underline-offset-4" to={P.howto}>
            {h("homeP2.decide.more")}
          </Link>
        </p>
      </section>

      {/* 4 · Dos salidas: el portal y el feed firmado */}
      <section id="salidas" className="vs-section" aria-labelledby="h-out">
        <p className="vs-eyebrow">{h("homeP2.out.eyebrow")}</p>
        <h2 id="h-out" className="vs-h2">
          {h("homeP2.out.title")}
        </h2>
        <div id="hoy" className="mt-5 grid gap-3.5">
          <h3 className="text-lg font-semibold tracking-tight">{h("homeP2.out.web.title")}</h3>
          <p className="max-w-[62ch]">{h("homeP2.out.web.text")}</p>
          <h4 id="h-hoy" className="text-base font-semibold tracking-tight">{day && !feedError ? cardsTitle(day, mode, act) : t("home.cards.title.unknown")}</h4>
          <p className="text-sm text-muted-foreground">{noDoc ? t("home.cards.lead.feed") : mode === "example" ? t("home.cards.lead.example") : t("home.cards.lead.real")}</p>
          {feedError ? (
            <p role="status" className="mt-2 text-sm" data-testid="feed-error">
              <span aria-hidden="true">! </span>
              {t("home.cards.feedError")}
            </p>
          ) : day ? (
            <Cards day={day} mode={mode} recs={recs} recsError={recsError} active={act} />
          ) : null}
          <p className="text-sm">
            <Link className="underline underline-offset-4" to={P.alerts}>
              {h("homeP2.out.web.alerts")}
            </Link>
          </p>
        </div>
        <Signature day={day} mode={mode} bytes={flow && "bytes" in flow ? flow.bytes : undefined} />
      </section>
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

/** El único gráfico de Inicio: de las CVE revisadas hoy a las que tienen alerta, del día entero. */
function FunnelChart({ day, mode, flow, unknown }: { day: Day; mode: Mode; flow: Extract<FlowInput, { status: "ok" }> | null; unknown?: boolean }) {
  const none = mode === "feed";
  // Sin documento no hay ninguna etapa; sin el feed de alertas, o con la lista recortada, las de alertas no se saben.
  const base = funnelSteps(day, flow ? flow.doc.counts : null);
  const steps = none ? base.map((s) => ({ ...s, n: null })) : unknown || day.alertsComplete === false || day.atMost ? withoutAlerts(base) : base;
  return (
    <div data-chart="embudo" data-status={none ? "unavailable" : mode === "example" ? "example" : "real"}>
      <Funnel steps={steps} />
      <p className="vs-sub">{none ? h("homeP2.via.none") : <Via mode={mode} what={t("home.via.counts")} />}</p>
      <DataTable caption={h("homeP2.problem.table")} head={[t("home.prob.card"), "n"]} rows={steps.map((s) => [s.label, s.n === null ? t("home.noData") : s.n])} />
    </div>
  );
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

/** Vía de los datos, en el pie del gráfico: real o ejemplo. */
function Via({ mode, what }: { mode: Mode; what: string }) {
  if (mode === "example") return <>{t("home.via.example", { what })}</>;
  return (
    <>
      {what} · <code className="font-mono">/v1/today/flow.json</code>
    </>
  );
}

function Placeholder({ className }: { className: string }) {
  return <div className={`vs-stage ${className}`} aria-hidden="true" />;
}

/** «Ver los datos»: la tabla que repite lo que dice el gráfico (ESTILO §3, D-5). */
function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">{t("chart.showData")}</summary>
      <table className="mt-2 w-full text-left font-mono text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((x) => (
              <th key={x} scope="col" className="py-1 pr-3 font-medium">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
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

// -- 1 · La cifra del día --------------------------------------------------------------------------------

/**
 * Revisadas y A, B y C del día, con su hora (cifra 1). Sin documento del día no hay revisadas: «Sin
 * datos». Sin el feed de alertas, A, B y C tampoco. Con el feed a medias, cada nivel es «al menos»; con
 * la lista recortada (1.2.0), «como mucho». Un mínimo de 0 no se sabe: «Sin datos», nunca 0.
 */
function Figures({ day, mode, why, unknown }: { day: Day; mode: Mode; why?: "absent" | "error"; unknown?: boolean }) {
  const noDoc = mode === "feed";
  const cut = noDoc && day.alertsComplete === false;
  const atMost = !noDoc && day.atMost === true;
  const levelValue = (k: "A" | "B" | "C"): number | string => {
    const v = day.byLevel[k];
    if (unknown) return t("home.noData");
    if (cut) return v ? t("home.types.atLeast", { n: String(v) }) : t("home.noData");
    return atMost && v ? t("home.types.atMost", { n: String(v) }) : v;
  };
  const ok = day.sources.filter((s) => s.ok).length;
  const kpis: Kpi[] = [
    {
      label: t("home.kpi.reviewed"),
      value: noDoc ? t("home.noData") : day.total,
      note: noDoc ? (why === "error" ? t("home.flow.error") : t("home.flow.absent")) : t("home.kpi.at", { at: utcTime(day.generatedAt) }),
    },
    ...(["A", "B", "C"] as const).map((k) => ({ label: t("home.kpi.level", { level: k }), value: levelValue(k), level: k, note: t(LEVELS.find((l) => l.lv === k)!.title) })),
    {
      label: t("home.kpi.sources"),
      value: noDoc || !day.sources.length ? t("home.noData") : t("home.kpi.sources.value", { ok: String(ok), total: String(day.sources.length) }),
      note: noDoc || !day.sources.length ? "" : ok === day.sources.length ? t("home.kpi.sources.allOk") : t("home.kpi.sources.unknown", { n: String(day.sources.length - ok) }),
    },
  ];
  // Retiradas (cifra 1): se restan de A, B y C y se publican aparte. Sin 1.2.0 no se pueden comprobar.
  const withdrawn = noDoc || unknown ? null : day.withdrawn === null || day.withdrawn === undefined ? "none" : atMost ? null : day.withdrawn;
  return (
    <div className="mt-7" role="group" aria-label={h("homeP2.figures.title")}>
      <Kpis items={kpis} />
      <p className="mt-2 text-xs text-muted-foreground" data-testid="levels-note">
        {h("homeP2.figures.levels")}{" "}
        {withdrawn === "none" ? h("homeP2.figures.noCheck") : typeof withdrawn === "number" ? hp("homeP2.figures.withdrawn", withdrawn) : ""}
      </p>
      {/* VS-DATA-3C: 1.2.0 con la lista recortada; las cifras de alertas de hoy son un máximo. */}
      {atMost ? (
        <p role="status" data-testid="home-atmost" className="mt-2 max-w-[62ch] text-sm text-muted-foreground">
          {h("homeP2.atMost")}
        </p>
      ) : null}
    </div>
  );
}

// -- 4 · Tarjetas ---------------------------------------------------------------------------------------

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

// -- 5 · Firma -------------------------------------------------------------------------------------------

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
    <div id="firma" className="mt-10 grid gap-3.5">
      <h3 className="text-lg font-semibold tracking-tight">{h("homeP2.out.feed.title")}</h3>
      <p className="max-w-[62ch]">{h("homeP2.out.feed.text", { brand: config.brandName })}</p>
      <p className="text-sm">
        <Link className="underline underline-offset-4" to={paths().docs}>
          {h("homeP2.out.feed.docs")}
        </Link>
      </p>
      <div className="mt-2 grid items-start gap-6 md:grid-cols-2 md:gap-10">
        <div className="grid gap-3.5">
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
    </div>
  );
}
