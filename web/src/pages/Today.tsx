import { useMemo, type ReactNode } from "react";
import { SignatureNote } from "@/components/SignatureNote";
import { checkSignature } from "@/lib/signed";
import { Link, useLocation, useNavigate } from "react-router";
import { getTodayFlow } from "@/api/client";
import type { VulnRecord } from "@/api/types";
import { AlertCard, type AlertDetailFields } from "@/components/AlertCard";
import { LoadError, Loading } from "@/components/States";
import { Simulated } from "@/components/Simulated";
import { config } from "@/config";
import type { FlowInput } from "@/engine/adapter";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { BlockTree } from "@/hoy/BlockTree";
import { ChangesSinceBlock } from "@/hoy/ChangesSince";
import { blockTree, fTabs, openRows, simulatedTabs, simulatedTree, type OpenRow } from "@/hoy/data";
import { OpenLines } from "@/hoy/OpenLines";
import { Radar, type RadarTab } from "@/hoy/Radar";
import { simulatedDay } from "@/home/simulated";
import { useActiveAlerts, type Active } from "@/hooks/useActiveAlerts";
import { useApi } from "@/hooks/useApi";
import { fmtDate, t, tp } from "@/i18n";
import "@/i18n/shared";
import "@/i18n/today";
import { rt } from "@/i18n/rich";
import { parseFilters, withFilter, type AlertFilters } from "@/lib/alertsList";
import { DEVICE_KIND_LABEL, LEVEL_ACTION, LEVEL_TEXT, dayFromFlow, sortByUrgency, type AlertLevel, type Day, type DayAlert } from "@/lib/day";
import { detailOf, loadFeedAlerts, withRecord } from "@/lib/feedAlerts";
import { utcTime } from "@/lib/format";
import { loadRecords, MAX_RECORDS } from "@/lib/records";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";

/**
 * Hoy (VS-FRONT-5, tramo 3; ESTILO §5): abre con F («N de M» y la rejilla de todos los avisos),
 * sigue con las alertas del día en tarjetas con su equipo, H (cuánto llevan abiertas) y L (dónde
 * cae el trabajo). Construida desde el contrato de la API (D-8):
 *
 * - Con el documento del día, TODO sale de `/v1/today/flow.json` (D-6): el mismo número y las
 *   mismas alertas que la portada y En vivo.
 * - Sin él, las alertas siguen saliendo del feed de alertas (son hechos firmados y no se esconden),
 *   pero no hay número del día: F y L salen simulados y lo dicen.
 *
 * Los registros firmados (`/v1/vulns/{id}.json`) dan a cada tarjeta y a H el arreglo, el plazo de
 * KEV y las fechas. Con `?ejemplo`, el documento de ejemplo 1.1.0.
 */

const REFRESH_MS = 5 * 60_000;
const LEVELS: AlertLevel[] = ["A", "B", "C"];
/** Los encendidos de F simulada (seis, como la demo). Constante: un array nuevo rehacía la rejilla. */
const SIMULATED_LEVELS: AlertLevel[] = ["A", "A", "B", "B", "C", "C"];

type Mode = "real" | "example" | "feed";

export function TodayPage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return (
    <section aria-labelledby="hoy-titulo" className="space-y-10 pb-8">
      {example ? <TodayExample /> : <TodayReal />}
    </section>
  );
}

function TodayExample() {
  const { doc, solutions } = useMemo(() => exampleFlow11(), []);
  const day = useMemo(() => dayFromFlow(doc), [doc]);
  const details = new Map(Object.entries(solutions).map(([id, s]) => [id, { fix: s.fix, meanwhile: s.mitigation, summary: null } as AlertDetailFields]));
  return <TodayView day={day} mode="example" recs={null} details={details} />;
}

function TodayReal() {
  const flow = useApi<FlowInput>("today-flow", getTodayFlow, REFRESH_MS);
  if (flow.status === "loading") return <Header day={null} mode="real" />;
  if (flow.status === "ok" && flow.data.status === "ok") return <TodayFromFlow doc={flow.data.doc} bytes={flow.data.bytes} />;
  return <TodayFromFeed why={flow.status === "ok" && flow.data.status === "absent" ? "absent" : "error"} />;
}

function useRecords(alerts: DayAlert[]) {
  const ids = alerts.slice(0, MAX_RECORDS).map((a) => a.id);
  return useApi(`today-records:${ids.join(",")}`, (signal) => (ids.length ? loadRecords(ids, signal) : Promise.resolve(new Map<string, VulnRecord | "error">())), REFRESH_MS);
}

function TodayFromFlow({ doc, bytes }: { doc: Parameters<typeof dayFromFlow>[0]; bytes?: ArrayBuffer }) {
  // Memorizado: el `day` es la base de todos los cálculos de la vista (VS-PERF-HOY).
  const day = useMemo(() => dayFromFlow(doc), [doc]);
  const recs = useRecords(day.alerts);
  // V9: la firma del documento del día, sobre los mismos bytes que se pintan.
  const sig = useApi(bytes ? `today-sig:${doc.generated_at}` : "today-sig:none", (signal) => (bytes ? checkSignature("/v1/today/flow.json", bytes, signal) : Promise.resolve(null)));
  const note = bytes ? <SignatureNote check={sig.status === "ok" ? sig.data : null} what={t("today.signature.what")} /> : null;
  return <TodayView day={day} mode="real" recs={recs.status === "ok" ? recs.data : null} recsError={recs.status === "error" ? recs.retry : undefined} note={note} />;
}

function TodayFromFeed({ why }: { why: "absent" | "error" }) {
  const feed = useApi("today-feed", loadFeedAlerts, REFRESH_MS);
  const alerts = feed.status === "ok" ? feed.data.alerts : [];
  const recs = useRecords(alerts);
  if (feed.status === "loading") return <Header day={null} mode="feed" />;
  if (feed.status === "error") return <LoadError error={feed.error} onRetry={feed.retry} />;
  return <TodayFeedView data={feed.data} recs={recs.status === "ok" ? recs.data : null} why={why} recsError={recs.status === "error" ? recs.retry : undefined} />;
}

function TodayFeedView({
  data,
  recs: r,
  why,
  recsError,
}: {
  data: { day: string; generatedAt: string; alerts: DayAlert[]; active: number; complete: boolean };
  recs: Map<string, VulnRecord | "error"> | null;
  why: "absent" | "error";
  recsError?: () => void;
}) {
  // Sin documento del día no hay número del día: F y L, simulados. Las alertas son las del feed.
  // Memorizado: un `day` nuevo en cada pintado rehacía todos los cálculos de la vista (VS-PERF-HOY).
  const day = useMemo((): Day => {
    const sim = simulatedDay(new Date(data.generatedAt));
    return { ...sim, day: data.day, generatedAt: data.generatedAt, alerts: data.alerts.map((a) => withRecord(a, r?.get(a.id))), alertsComplete: data.complete };
  }, [data, r]);
  return <TodayView day={day} mode="feed" recs={r} why={why} recsError={recsError} active={data.active} />;
}

// -- vista ----------------------------------------------------------------------------------------------

const longDay = (iso: string) =>
  fmtDate(new Date(iso), { weekday: "long", day: "numeric", month: "long" })
    .replace(",", "")
    .replace(/^./, (c) => c.toUpperCase());

function Header({ day, mode, why }: { day: Day | null; mode: Mode; why?: "absent" | "error" }) {
  return (
    <header className="space-y-3">
      <p className="vs-eyebrow">
        {day ? `${longDay(day.generatedAt)} · ${utcTime(day.generatedAt)} UTC` : t("today.title")}
        {mode === "example" ? (
          <span data-testid="example-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
            {t("data.example.badge")}
          </span>
        ) : null}
      </p>
      <h1 id="hoy-titulo" className="vs-h1">
        {t("today.title")}
      </h1>
      <PagePurpose k="purpose.today" />
      {mode === "feed" ? (
        <p role="status" data-testid="flow-missing" className="max-w-[62ch] text-sm text-muted-foreground">
          {why === "error" ? t("today.flow.error") : t("today.flow.absent")} {t("today.flow.fromFeed")}
        </p>
      ) : null}
      {!day && mode !== "feed" ? <Loading label={t("today.loading")} /> : null}
    </header>
  );
}

function TodayView({
  day,
  mode,
  recs,
  details,
  why,
  recsError,
  note,
  active: given,
}: {
  day: Day;
  mode: Mode;
  recs: Map<string, VulnRecord | "error"> | null;
  details?: Map<string, AlertDetailFields>;
  why?: "absent" | "error";
  recsError?: () => void;
  /** Lo que dice la firma del documento del día (V9), bajo la cabecera. */
  note?: ReactNode;
  /** Sin documento: alertas vigentes en `latest.json`, hayan cambiado hoy o no (I5 / H9). */
  active?: number;
}) {
  const fromDoc = mode !== "feed";
  const { search } = useLocation();
  const navigate = useNavigate();
  const P = paths();
  // Filtros de la URL (VS-FRONT-IA-2, punto 9): `?nivel=` y `?tipo=`. `?ejemplo` se conserva.
  const { filters, ignored } = useMemo(() => parseFilters(search), [search]);
  const filtered = Boolean(filters.nivel || filters.tipo);
  const setFilter = (key: "nivel" | "tipo", value: string | null) => navigate({ search: withFilter(search, key, value) }, { replace: true });
  const shownLevels = filters.nivel ? [filters.nivel] : LEVELS;
  // H7: por nivel y, dentro de cada uno, la fecha límite de KEV más próxima (la de la ficha firmada).
  const ordered = useMemo(
    () =>
      sortByUrgency(
        day.alerts.map((a) => {
          const rec = recs?.get(a.id);
          if (!rec || rec === "error") return a;
          const kev = rec.database_specific.vuln_sentinel.signals.kev;
          return { ...a, kevDue: a.kevDue ?? (kev.cisa && typeof kev.due_date === "string" ? kev.due_date : null) };
        }),
      ),
    [day.alerts, recs],
  );
  const shownAlerts = useMemo(() => ordered.filter((a) => (!filters.nivel || a.level === filters.nivel) && (!filters.tipo || a.device === filters.tipo)), [ordered, filters]);
  // Con documento, el número del día; sin él, las del feed (no hay otro número).
  const count = fromDoc ? day.alerted : day.alerts.length;
  // Ninguna del día no es «ninguna alerta»: con documento, se mira cuántas siguen activas (I5 / H9).
  const fetched = useActiveAlerts(mode === "real" && count === 0, "today", REFRESH_MS);
  const active: Active = mode === "feed" ? given : fetched;
  // Sin documento y con el feed de alertas a medias, las del día son un mínimo: ni «ninguna» ni una
  // cifra exacta (fail-closed).
  const cut = mode === "feed" && day.alertsComplete === false;
  const noneTitle = cut
    ? t("today.alerts.title.cut")
    : mode === "example" || active === 0
      ? t("today.alerts.title.none")
      : typeof active === "number"
        ? t("today.alerts.title.active")
        : t("today.alerts.title.unknown");
  // Documento 1.2.0 con la lista recortada (VS-DATA-3C): la cifra del documento es un máximo (puede
  // incluir retiradas que no salen en la lista). Un máximo de 0 es 0.
  const atMost = fromDoc && day.atMost === true;
  const countTitle = cut
    ? tp("today.alerts.title.min", count)
    : atMost
      ? tp("today.alerts.title.max", count)
      : count === 1
        ? t("today.alerts.title.one")
        : t("today.alerts.title.other", { n: count });
  const tabs = useMemo((): RadarTab[] => {
    const ft = fromDoc ? fTabs(day) : null;
    const sim = simulatedTabs();
    const listedNote = day.complete ? undefined : t("today.tabs.listedNote", { n: day.listed.length });
    return [
      ft?.motivo
        ? { key: "motivo", label: t("discard.title"), bars: ft.motivo, of: day.total, simulated: null }
        : { key: "motivo", label: t("discard.title"), bars: sim.motivo, of: 1180, simulated: "discard_counts (flow 1.1.0)" },
      ft?.fab
        ? { key: "fab", label: t("today.tabs.vendor"), bars: ft.fab.bars, of: ft.fab.of, simulated: null, note: listedNote }
        : { key: "fab", label: t("today.tabs.vendor"), bars: sim.fab.bars, of: sim.fab.of, simulated: "cves[].vendor (flow 1.1.0)" },
      ft?.tipo
        ? { key: "tipo", label: t("today.tabs.type"), bars: ft.tipo, of: day.total, simulated: null }
        : { key: "tipo", label: t("today.tabs.type"), bars: sim.tipo, of: 1180, simulated: "device_type_counts (flow 1.1.0)" },
    ];
  }, [day, fromDoc]);
  const levels = useMemo(() => day.alerts.map((a) => a.level), [day]);
  const now = Date.parse(day.generatedAt);
  const open = useMemo(() => {
    if (mode === "example") return { rows: exampleOpen(day.alerts), simulated: false };
    // H11: sin filas no se pinta una serie simulada: «Sin datos».
    const r = openRows(ordered, recs, now, !!recsError);
    return { rows: r.rows.slice(0, 10), simulated: false, withFixDate: r.withFixDate, withRecord: r.withRecord, noPubDate: r.noPubDate };
  }, [day, ordered, recs, mode, now, recsError]);
  const tree = useMemo(() => {
    const bt = fromDoc ? blockTree(day) : null;
    return bt ? { tree: bt.tree, of: bt.of, simulated: false } : { tree: simulatedTree(), of: 1180, simulated: true };
  }, [day, fromDoc]);
  const detail = (id: string): AlertDetailFields | "unknown" | null => {
    if (details) return details.get(id) ?? "unknown";
    if (!recs) return null;
    return detailOf(recs.get(id));
  };
  return (
    <>
      <Header day={day} mode={mode} why={why} />
      {note}
      {/* VS-DATA-3C: encima del radar, para que cubra todas las cifras de alertas de la página. */}
      {atMost && count ? (
        <p role="status" className="mt-3 text-sm" data-testid="today-atmost">
          <span aria-hidden="true">! </span>
          {t("today.alerts.atMost")}
        </p>
      ) : null}

      {/* Cifra 1: las retiradas ya están restadas de las cifras de alertas; se publican aparte. */}
      {fromDoc ? (
        <p className="mt-3 text-sm text-muted-foreground" data-testid="today-withdrawn">
          {day.withdrawn === null || day.withdrawn === undefined
            ? t("today.withdrawn.unchecked")
            : tp(atMost ? "today.withdrawn.min" : "today.withdrawn", day.withdrawn)}
        </p>
      ) : null}

      {/* F · «N de M» */}
      <div data-chart="radar" data-status={fromDoc ? (mode === "example" ? "example" : "real") : "simulated"}>
        <Radar total={fromDoc ? day.total : 1180} alerted={fromDoc ? day.alerted : 6} levels={fromDoc ? levels : SIMULATED_LEVELS} tabs={tabs} simulated={!fromDoc} atMost={atMost} />
        <p className="mt-2 text-xs text-muted-foreground">
          {fromDoc
            ? rt(mode === "example" ? "today.radar.foot.example" : "today.radar.foot.real", {
                src: () => <code className="font-mono">{mode === "example" ? "fixtures/todayFlow11.ts" : "/v1/today/flow.json"}</code>,
              })
            : t("today.radar.foot.simulated")}
        </p>
      </div>

      {/* Cambios desde ayer (VS-FRONT-IA-2, punto 13): del feed real; en el ejemplo no hay ayer. */}
      {mode !== "example" ? <ChangesSinceBlock /> : null}

      {/* Las alertas, por nivel, con su equipo */}
      <section aria-labelledby="hoy-alertas" className="vs-section">
        <p className="vs-eyebrow">{t("today.alerts.eyebrow")}</p>
        <h2 id="hoy-alertas" className="vs-h2">
          {count === 0 ? noneTitle : countTitle}
        </h2>
        <p className="vs-lead">
          {mode === "feed" ? t("today.alerts.lead.feed") : mode === "example" ? t("today.alerts.lead.example") : t("today.alerts.lead.real")}
        </p>
        {cut ? (
          <p role="status" className="mt-3 text-sm" data-testid="today-cut">
            <span aria-hidden="true">! </span>
            {t("today.alerts.cut")}
          </p>
        ) : null}
        {!cut && count === 0 && mode !== "example" && active !== undefined && active !== 0 ? (
          <p role="status" className="mt-3 text-sm" data-testid="today-active">
            {active === "error" ? (
              <>
                <span aria-hidden="true">! </span>
                {t("today.alerts.active.error")}
              </>
            ) : (
              <>
                {tp("today.alerts.active", active)}{" "}
                <Link className="underline underline-offset-4" to={P.alerts}>
                  {t("today.alerts.active.link")}
                </Link>
              </>
            )}
          </p>
        ) : null}
        {recsError ? (
          <p role="status" className="mt-3 text-sm">
            <span aria-hidden="true">! </span>
            {t("today.alerts.recsError")}{" "}
            <button type="button" className="underline underline-offset-4" onClick={recsError}>
              {t("state.retry")}
            </button>
          </p>
        ) : null}
        <TodayFilters filters={filters} ignored={ignored} shown={shownAlerts.length} total={day.alerts.length} onChange={setFilter} />
        <div className="mt-6 space-y-8">
          {shownLevels.map((lv) => {
            const items = shownAlerts.filter((a) => a.level === lv);
            return (
              <div key={lv} data-testid={`level-${lv}`} aria-labelledby={`hoy-nivel-${lv}`} role="region">
                <h3 id={`hoy-nivel-${lv}`} className="vs-lvhead">
                  <span className={`vs-lv-${lv.toLowerCase()} grid size-6 place-items-center rounded-[5px] font-mono text-xs font-semibold`}>{lv}</span>
                  {LEVEL_ACTION[lv]} · {tp("today.group.count", items.length)}
                </h3>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{filtered ? t("today.filter.empty") : t("today.group.none")}</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((a) => (
                      <AlertCard key={`${lv}-${a.id}`} alert={a} detail={detail(a.id)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {/* Con la lista recortada (1.2.0), `alerted` es un máximo: «n de las total» sería falso. */}
          {mode !== "feed" && !atMost && day.alerts.length < day.alerted ? (
            <p className="text-sm text-muted-foreground">
              {rt(
                "today.alerts.listed",
                {
                  link: (c) => (
                    <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/v1/feed/alerts/latest.json`}>
                      {c}
                    </a>
                  ),
                },
                { n: String(day.alerts.length), total: String(day.alerted) },
              )}
            </p>
          ) : null}
          {day.alerts.length > MAX_RECORDS && mode !== "example" ? <p className="text-sm text-muted-foreground">{t("today.alerts.maxRecords", { n: String(MAX_RECORDS) })}</p> : null}
        </div>
      </section>

      {/* H · Días desde la publicación */}
      <section aria-labelledby="hoy-abiertas" className="vs-section">
        <p className="vs-eyebrow">{t("today.age.title")}</p>
        <h2 id="hoy-abiertas" className="vs-h2">
          {t("today.age.h2")}
        </h2>
        <p className="vs-lead">{t("today.age.lead")}</p>
        {open.rows.length === 0 ? (
          <p className="mt-6 text-sm" data-testid="today-open-empty">
            <b>{t("today.age.noData")}</b> · {t("today.age.empty")}
          </p>
        ) : (
          <div className="relative mt-6" data-chart="abiertas" data-status={mode === "example" ? "example" : "real"}>
            <OpenLines rows={open.rows} />
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {open.rows.length === 0
            ? ""
            : mode === "example"
              ? t("today.age.foot.example")
              : `${t("today.age.foot.real", { id: "{id}" })} ${"withFixDate" in open && open.withFixDate === 0 && open.withRecord ? t("today.age.foot.noFixDate") : ""}`}
          {"noPubDate" in open && open.noPubDate ? ` ${tp("today.age.foot.noPub", open.noPubDate)}` : ""}
        </p>
        {open.rows.length ? <OpenTable rows={open.rows} simulated={false} /> : null}
      </section>

      {/* L · Avisos por tipo de equipo (`today.blocks.title`) */}
      <section aria-labelledby="hoy-bloques" className="vs-section">
        <p className="vs-eyebrow">{t("today.blocks.title")}</p>
        <h2 id="hoy-bloques" className="vs-h2">
          {t("today.blocks.h2")}
        </h2>
        <p className="vs-lead">{t("today.blocks.lead")}</p>
        <div className="relative mt-6" data-chart="bloques" data-status={tree.simulated ? "simulated" : mode === "example" ? "example" : "real"}>
          <BlockTree
            tree={tree.tree}
            selected={filters.tipo}
            onSelect={(dt) => setFilter("tipo", dt)}
            onOpenAlert={tree.simulated ? undefined : (id) => navigate(`${P.detail}/${encodeURIComponent(id)}`, { state: { from: `${P.today}${search}` } })}
          />
          {tree.simulated ? <Simulated missing="cves[].device_type y cves[].vendor (flow 1.1.0)">{t("today.blocks.simulated")}</Simulated> : null}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {tree.simulated
            ? t("today.blocks.foot.simulated")
            : t(day.complete ? "today.blocks.foot" : "today.blocks.foot.cut", {
                src: mode === "example" ? t("data.example.badge") : t("today.blocks.foot.source"),
                n: tree.of,
              })}
        </p>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">{t("chart.showData")}</summary>
          <table className="mt-2 w-full text-left font-mono text-xs">
            <caption className="sr-only">{t("today.blocks.table")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("today.blocks.col.type")}</th>
                <th scope="col">{t("today.blocks.col.vendor")}</th>
                <th scope="col">{t("today.blocks.col.n")}</th>
                <th scope="col">{t("today.blocks.col.alert")}</th>
              </tr>
            </thead>
            <tbody>
              {tree.simulated ? <TableSimulated cols={4} /> : null}
              {tree.tree.flatMap((tt) =>
                tt.vendors.map((v) => (
                  <tr key={`${tt.type}-${v.name}`} className="border-t">
                    <td>{tt.label}</td>
                    <td>{v.name}</td>
                    <td>{v.n}</td>
                    <td>
                      {v.alert && v.alertId && !tree.simulated ? (
                        <Link className="underline underline-offset-4" to={`${P.detail}/${encodeURIComponent(v.alertId)}`} state={{ from: `${P.today}${search}` }}>
                          {`${v.level} · ${v.alert}`}
                          <span className="sr-only">{t("card.record", { id: v.alertId })}</span>
                        </Link>
                      ) : v.alert ? (
                        `${v.level} · ${v.alert}`
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </details>
      </section>

      <p className="text-sm">
        <Link className="underline underline-offset-4" to={P.home}>
          {t("today.home")}
        </Link>
      </p>
    </>
  );
}

const chip = "inline-flex h-7 items-center rounded-md border px-2 text-xs underline-offset-4 hover:underline";

/**
 * Filtros de Hoy (VS-FRONT-IA-2, punto 9). Enlaces, no botones: cada filtro es una dirección que se
 * puede guardar y compartir (`/hoy?nivel=A&tipo=router`). El tipo se elige también en el mapa de
 * bloques y en la etiqueta de tipo de cada tarjeta.
 */
function TodayFilters({
  filters,
  ignored,
  shown,
  total,
  onChange,
}: {
  filters: AlertFilters;
  ignored: string[];
  shown: number;
  total: number;
  onChange: (key: "nivel" | "tipo", value: string | null) => void;
}) {
  const { search } = useLocation();
  const to = (key: "nivel" | "tipo", value: string | null) => ({ pathname: paths().today, search: withFilter(search, key, value) });
  return (
    <div className="mt-4 space-y-2" data-testid="today-filters">
      <nav aria-label={t("today.filter.nav")} className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="mr-1 text-xs text-muted-foreground">{t("today.filter.level")}</span>
        {[null, ...LEVELS].map((lv) => {
          const on = (filters.nivel ?? null) === lv;
          return (
            <Link key={lv ?? "todos"} to={to("nivel", lv)} replace aria-current={on ? "true" : undefined} className={`${chip} ${on ? "bg-secondary font-semibold" : "text-muted-foreground"}`}>
              {lv ? LEVEL_TEXT[lv] : t("today.filter.all")}
            </Link>
          );
        })}
      </nav>
      {filters.tipo ? (
        <p className="text-sm">
          {rt("today.filter.type", { b: (c) => <b className="font-medium">{c}</b> }, { type: DEVICE_KIND_LABEL[filters.tipo] })}{" "}
          <button type="button" className="underline underline-offset-4" onClick={() => onChange("tipo", null)}>
            {t("today.filter.clearType")}
          </button>
        </p>
      ) : null}
      {ignored.length ? (
        <p role="status" className="text-sm">
          <span aria-hidden="true">! </span>
          {t("today.filter.ignored", { x: ignored.join(t("today.filter.ignored.join")) })}
        </p>
      ) : null}
      {filters.nivel || filters.tipo ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" data-testid="today-filter-count">
          {t("today.filter.count", { n: shown, total })}
          {filters.tipo ? ` ${t("today.filter.typeNote")}` : ""}
        </p>
      ) : null}
    </div>
  );
}

/** En el ejemplo no hay fichas: fechas fijas por semilla, con la misma forma que las reales. */
function exampleOpen(alerts: DayAlert[]): OpenRow[] {
  let s = 31;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return alerts.slice(0, 8).map((a) => {
    const pub = -Math.round(2 + rnd() * 14);
    const fixed = rnd() < 0.75;
    return {
      id: a.id,
      level: a.level,
      name: a.product ?? a.id,
      pub,
      fix: fixed ? Math.min(0, pub + Math.round(rnd() * 5)) : null,
      due: a.level === "A" ? Math.round(1 + rnd() * 18) : null,
    };
  });
}

/**
 * Marca «simulado» dentro de la tabla de datos (la alternativa accesible del gráfico): quien solo lee
 * la tabla no ve el rótulo de la escena. Es la primera fila del cuerpo, visible y leída.
 */
function TableSimulated({ cols }: { cols: number }) {
  return (
    <tr data-testid="table-simulated">
      <td colSpan={cols} className="py-1 font-sans font-semibold">
        {t("today.table.simulated")}
      </td>
    </tr>
  );
}

function OpenTable({ rows, simulated }: { rows: OpenRow[]; simulated: boolean }) {
  const d = (n: number) => (n === 0 ? t("today.open.today") : n < 0 ? t("today.open.ago", { d: String(-n) }) : t("today.open.in", { d: String(n) }));
  const fix = (f: OpenRow["fix"]) =>
    f === null ? t("today.open.noFix") : f === "unknown" ? t("today.open.fixUnknown") : f === "norecord" ? t("today.open.fixNoRecord") : f === "loading" ? t("today.open.fixLoading") : d(f);
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">{t("chart.showData")}</summary>
      <table className="mt-2 w-full text-left font-mono text-xs">
        <caption className="sr-only">{t("today.age.title")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("today.open.col.alert")}</th>
            <th scope="col">{t("today.open.col.level")}</th>
            <th scope="col">{t("today.open.col.published")}</th>
            <th scope="col">{t("today.open.col.fix")}</th>
            <th scope="col">{t("today.open.col.due")}</th>
          </tr>
        </thead>
        <tbody>
          {simulated ? <TableSimulated cols={5} /> : null}
          {rows.map((r) => (
            <tr key={r.id} className="border-t">
              <td>{r.name}</td>
              <td>{r.level}</td>
              <td>{d(r.pub)}</td>
              <td>{fix(r.fix)}</td>
              <td>{r.due === null ? "—" : d(r.due)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
