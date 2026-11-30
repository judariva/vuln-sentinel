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
import { SIMULATED_OPEN, SIMULATED_TABS, SIMULATED_TREE, blockTree, fTabs, openRows, type OpenRow } from "@/hoy/data";
import { OpenLines } from "@/hoy/OpenLines";
import { Radar, type RadarTab } from "@/hoy/Radar";
import { simulatedDay } from "@/home/simulated";
import { useApi } from "@/hooks/useApi";
import { LEVEL_ACTION } from "@/lib/alertDo";
import { parseFilters, withFilter, type AlertFilters } from "@/lib/alertsList";
import { DEVICE_KIND_LABEL, LEVEL_TEXT, dayFromFlow, type AlertLevel, type Day, type DayAlert } from "@/lib/day";
import { detailOf, loadFeedAlerts, withRecord } from "@/lib/feedAlerts";
import { utcTime } from "@/lib/format";
import { loadRecords, MAX_RECORDS } from "@/lib/records";
import { PATHS } from "@/routes";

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
  const note = bytes ? <SignatureNote check={sig.status === "ok" ? sig.data : null} what="el documento del día" /> : null;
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
  data: { day: string; generatedAt: string; alerts: DayAlert[] };
  recs: Map<string, VulnRecord | "error"> | null;
  why: "absent" | "error";
  recsError?: () => void;
}) {
  // Sin documento del día no hay número del día: F y L, simulados. Las alertas son las del feed.
  // Memorizado: un `day` nuevo en cada pintado rehacía todos los cálculos de la vista (VS-PERF-HOY).
  const day = useMemo((): Day => {
    const sim = simulatedDay(new Date(data.generatedAt));
    return { ...sim, day: data.day, generatedAt: data.generatedAt, alerts: data.alerts.map((a) => withRecord(a, r?.get(a.id))) };
  }, [data, r]);
  return <TodayView day={day} mode="feed" recs={r} why={why} recsError={recsError} />;
}

// -- vista ----------------------------------------------------------------------------------------------

const longDay = (iso: string) =>
  new Date(iso)
    .toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .replace(",", "")
    .replace(/^./, (c) => c.toUpperCase());

function Header({ day, mode, why }: { day: Day | null; mode: Mode; why?: "absent" | "error" }) {
  return (
    <header className="space-y-3">
      <p className="vs-eyebrow">
        {day ? `${longDay(day.generatedAt)} · ${utcTime(day.generatedAt)} UTC` : "Hoy"}
        {mode === "example" ? (
          <span data-testid="example-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
            Datos de ejemplo
          </span>
        ) : null}
      </p>
      <h1 id="hoy-titulo" className="vs-h1">
        Hoy
      </h1>
      {mode === "feed" ? (
        <p role="status" data-testid="flow-missing" className="max-w-[62ch] text-sm text-muted-foreground">
          {why === "error" ? "El documento del día no se pudo leer: su estado es desconocido." : "La API aún no publica el documento del día (/v1/today/flow.json)."} Las
          alertas salen del feed de alertas; el recuento del día y el reparto por tipo y fabricante, simulados.
        </p>
      ) : null}
      {!day && mode !== "feed" ? <Loading label="Cargando el documento del día…" /> : null}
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
}: {
  day: Day;
  mode: Mode;
  recs: Map<string, VulnRecord | "error"> | null;
  details?: Map<string, AlertDetailFields>;
  why?: "absent" | "error";
  recsError?: () => void;
  /** Lo que dice la firma del documento del día (V9), bajo la cabecera. */
  note?: ReactNode;
}) {
  const fromDoc = mode !== "feed";
  const { search } = useLocation();
  const navigate = useNavigate();
  // Filtros de la URL (VS-FRONT-IA-2, punto 9): `?nivel=` y `?tipo=`. `?ejemplo` se conserva.
  const { filters, ignored } = useMemo(() => parseFilters(search), [search]);
  const filtered = Boolean(filters.nivel || filters.tipo);
  const setFilter = (key: "nivel" | "tipo", value: string | null) => navigate({ search: withFilter(search, key, value) }, { replace: true });
  const shownLevels = filters.nivel ? [filters.nivel] : LEVELS;
  const shownAlerts = useMemo(() => day.alerts.filter((a) => (!filters.nivel || a.level === filters.nivel) && (!filters.tipo || a.device === filters.tipo)), [day, filters]);
  // Con documento, el número del día; sin él, las del feed (no hay otro número).
  const count = fromDoc ? day.alerted : day.alerts.length;
  const tabs = useMemo((): RadarTab[] => {
    const t = fromDoc ? fTabs(day) : null;
    const listedNote = day.complete ? undefined : `De las ${day.listed.length.toLocaleString("es-ES")} CVE que lista el documento (va recortado).`;
    return [
      t?.motivo
        ? { key: "motivo", label: "Por qué no alerta", bars: t.motivo, of: day.total, simulated: null }
        : { key: "motivo", label: "Por qué no alerta", bars: SIMULATED_TABS.motivo, of: 1180, simulated: "discard_counts (flow 1.1.0)" },
      t?.fab
        ? { key: "fab", label: "Por fabricante", bars: t.fab.bars, of: t.fab.of, simulated: null, note: listedNote }
        : { key: "fab", label: "Por fabricante", bars: SIMULATED_TABS.fab.bars, of: SIMULATED_TABS.fab.of, simulated: "cves[].vendor (flow 1.1.0)" },
      t?.tipo
        ? { key: "tipo", label: "Por tipo de equipo", bars: t.tipo, of: day.total, simulated: null }
        : { key: "tipo", label: "Por tipo de equipo", bars: SIMULATED_TABS.tipo, of: 1180, simulated: "device_type_counts (flow 1.1.0)" },
    ];
  }, [day, fromDoc]);
  const levels = useMemo(() => day.alerts.map((a) => a.level), [day]);
  const now = Date.parse(day.generatedAt);
  const open = useMemo(() => {
    if (mode === "example") return { rows: exampleOpen(day.alerts), simulated: false };
    const r = openRows(day.alerts, recs, now);
    return r.rows.length ? { rows: r.rows.slice(0, 10), simulated: false, withFixDate: r.withFixDate, withRecord: r.withRecord } : { rows: SIMULATED_OPEN, simulated: true };
  }, [day, recs, mode, now]);
  const tree = useMemo(() => {
    const t = fromDoc ? blockTree(day) : null;
    return t ? { tree: t.tree, of: t.of, simulated: false } : { tree: SIMULATED_TREE, of: 1180, simulated: true };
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

      {/* F · «N de M» */}
      <div data-chart="radar" data-status={fromDoc ? (mode === "example" ? "example" : "real") : "simulated"}>
        <Radar total={fromDoc ? day.total : 1180} alerted={fromDoc ? day.alerted : 6} levels={fromDoc ? levels : SIMULATED_LEVELS} tabs={tabs} simulated={!fromDoc} />
        <p className="mt-2 text-xs text-muted-foreground">
          {fromDoc ? (
            <>
              {mode === "example" ? "Datos de ejemplo · " : "Fuente: "}
              <code className="font-mono">{mode === "example" ? "fixtures/todayFlow11.ts" : "/v1/today/flow.json"}</code> · counts.ingested y discard_counts del día
              entero.
            </>
          ) : (
            "Simulado: sin documento del día no hay recuento del día."
          )}
        </p>
      </div>

      {/* Cambios desde ayer (VS-FRONT-IA-2, punto 13): del feed real; en el ejemplo no hay ayer. */}
      {mode !== "example" ? <ChangesSinceBlock /> : null}

      {/* Las alertas, por nivel, con su equipo */}
      <section aria-labelledby="hoy-alertas" className="vs-section">
        <p className="vs-eyebrow">Lo que pide actuar</p>
        <h2 id="hoy-alertas" className="vs-h2">
          {count === 0 ? "Ninguna alerta hoy" : count === 1 ? "Una alerta" : `${count.toLocaleString("es-ES")} alertas, ordenadas por urgencia`}
        </h2>
        <p className="vs-lead">
          {mode === "feed"
            ? "Del feed de alertas (sin documento del día). El arreglo y qué hacer mientras tanto salen de la ficha firmada de cada una."
            : mode === "example"
              ? "Fabricantes y productos ficticios del documento de ejemplo."
              : "Del documento del día. El arreglo y qué hacer mientras tanto salen de la ficha firmada de cada una."}
        </p>
        {recsError ? (
          <p role="status" className="mt-3 text-sm">
            <span aria-hidden="true">! </span>No se pudieron leer las fichas de las alertas: su arreglo es desconocido.{" "}
            <button type="button" className="underline underline-offset-4" onClick={recsError}>
              Reintentar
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
                  {LEVEL_ACTION[lv]} · {items.length} {items.length === 1 ? "alerta" : "alertas"}
                </h3>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{filtered ? "Ninguna con estos filtros." : "Ninguna hoy."}</p>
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
          {mode !== "feed" && day.alerts.length < day.alerted ? (
            <p className="text-sm text-muted-foreground">
              El documento lista {day.alerts.length} de las {day.alerted} alertas del día; el resto, en{" "}
              <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/v1/feed/alerts/latest.json`}>
                el feed de alertas
              </a>
              .
            </p>
          ) : null}
          {day.alerts.length > MAX_RECORDS && mode !== "example" ? (
            <p className="text-sm text-muted-foreground">Fichas leídas: las {MAX_RECORDS} más urgentes. Las demás, en su enlace.</p>
          ) : null}
        </div>
      </section>

      {/* H · Cuánto llevan abiertas */}
      <section aria-labelledby="hoy-abiertas" className="vs-section">
        <p className="vs-eyebrow">Cuánto llevan abiertas</p>
        <h2 id="hoy-abiertas" className="vs-h2">
          Lo que lleva días con arreglo sin aplicar
        </h2>
        <p className="vs-lead">
          Cada alerta abierta como una línea de tiempo: cuándo se publicó, cuándo salió el aviso con el arreglo y cuánto tiempo lleva
          disponible sin aplicar. En las de CISA KEV, el plazo que marca.
        </p>
        <div className="relative mt-6" data-chart="abiertas" data-status={open.simulated ? "simulated" : mode === "example" ? "example" : "real"}>
          <OpenLines rows={open.rows} />
          {open.simulated ? <Simulated missing="las fichas de las alertas de hoy">alertas de un día normal</Simulated> : null}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {open.simulated
            ? "Simulado: no hay fichas de alertas de hoy que leer."
            : mode === "example"
              ? "Datos de ejemplo."
              : `Fuente: /v1/vulns/{id}.json · publicación, signals.fix.first_fixed_at (fecha del aviso que trae el arreglo, no la del arreglo) y signals.kev.due_date. ${
                  "withFixDate" in open && open.withFixDate === 0 ? "Ninguna ficha trae aún la fecha del arreglo: va en gris discontinuo." : ""
                }`}
        </p>
        <OpenTable rows={open.rows} />
      </section>

      {/* L · Avisos por tipo de equipo (`today.blocks.title`) */}
      <section aria-labelledby="hoy-bloques" className="vs-section">
        <p className="vs-eyebrow">Avisos por tipo de equipo</p>
        <h2 id="hoy-bloques" className="vs-h2">
          Los avisos de hoy por tipo de equipo y fabricante
        </h2>
        <p className="vs-lead">El tamaño es la cantidad. Los bloques con alerta laten en su color.</p>
        <div className="relative mt-6" data-chart="bloques" data-status={tree.simulated ? "simulated" : mode === "example" ? "example" : "real"}>
          <BlockTree
            tree={tree.tree}
            selected={filters.tipo}
            onSelect={(t) => setFilter("tipo", t)}
            onOpenAlert={tree.simulated ? undefined : (id) => navigate(`${PATHS.detail}/${encodeURIComponent(id)}`, { state: { from: `${PATHS.today}${search}` } })}
          />
          {tree.simulated ? <Simulated missing="cves[].device_type y cves[].vendor (flow 1.1.0)">reparto de un día normal</Simulated> : null}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {tree.simulated
            ? "Simulado: falta el tipo de equipo y el fabricante de cada aviso."
            : `${mode === "example" ? "Datos de ejemplo" : "Fuente: /v1/today/flow.json"} · cves[].device_type y cves[].vendor de ${tree.of.toLocaleString("es-ES")} avisos${
                day.complete ? "" : " listados (el documento va recortado)"
              }.`}
        </p>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Ver los datos</summary>
          <table className="mt-2 w-full text-left font-mono text-xs">
            <caption className="sr-only">Avisos de hoy por tipo de equipo y fabricante</caption>
            <thead>
              <tr>
                <th scope="col">Tipo</th>
                <th scope="col">Fabricante</th>
                <th scope="col">Avisos</th>
                <th scope="col">Alerta</th>
              </tr>
            </thead>
            <tbody>
              {tree.tree.flatMap((t) =>
                t.vendors.map((v) => (
                  <tr key={`${t.type}-${v.name}`} className="border-t">
                    <td>{t.label}</td>
                    <td>{v.name}</td>
                    <td>{v.n}</td>
                    <td>
                      {v.alert && v.alertId && !tree.simulated ? (
                        <Link className="underline underline-offset-4" to={`${PATHS.detail}/${encodeURIComponent(v.alertId)}`} state={{ from: `${PATHS.today}${search}` }}>
                          {`${v.level} · ${v.alert}`}
                          <span className="sr-only">: ficha de {v.alertId}</span>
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
        <Link className="underline underline-offset-4" to={PATHS.home}>
          ← Inicio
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
  const to = (key: "nivel" | "tipo", value: string | null) => ({ pathname: PATHS.today, search: withFilter(search, key, value) });
  return (
    <div className="mt-4 space-y-2" data-testid="today-filters">
      <nav aria-label="Filtrar por nivel" className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="mr-1 text-xs text-muted-foreground">Nivel:</span>
        {[null, ...LEVELS].map((lv) => {
          const on = (filters.nivel ?? null) === lv;
          return (
            <Link key={lv ?? "todos"} to={to("nivel", lv)} replace aria-current={on ? "true" : undefined} className={`${chip} ${on ? "bg-secondary font-semibold" : "text-muted-foreground"}`}>
              {lv ? LEVEL_TEXT[lv] : "Todos"}
            </Link>
          );
        })}
      </nav>
      {filters.tipo ? (
        <p className="text-sm">
          Tipo de equipo: <b className="font-medium">{DEVICE_KIND_LABEL[filters.tipo]}</b>.{" "}
          <button type="button" className="underline underline-offset-4" onClick={() => onChange("tipo", null)}>
            Quitar el filtro de tipo
          </button>
        </p>
      ) : null}
      {ignored.length ? (
        <p role="status" className="text-sm">
          <span aria-hidden="true">! </span>No se entiende el filtro {ignored.join(" ni el filtro ")} de la dirección. No se aplica.
        </p>
      ) : null}
      {filters.nivel || filters.tipo ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" data-testid="today-filter-count">
          {`Alertas listadas con estos filtros: ${shown.toLocaleString("es-ES")} de ${total.toLocaleString("es-ES")}.`}
          {filters.tipo ? " El tipo sale de cada alerta; si no se conoce, la alerta no entra en el filtro." : ""}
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

function OpenTable({ rows }: { rows: OpenRow[] }) {
  const d = (n: number) => (n === 0 ? "hoy" : n < 0 ? `hace ${-n} d` : `en ${n} d`);
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">Ver los datos</summary>
      <table className="mt-2 w-full text-left font-mono text-xs">
        <caption className="sr-only">Cuánto llevan abiertas las alertas de hoy</caption>
        <thead>
          <tr>
            <th scope="col">Alerta</th>
            <th scope="col">Nivel</th>
            <th scope="col">Publicada</th>
            <th scope="col">Aviso con arreglo</th>
            <th scope="col">Plazo KEV</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t">
              <td>{r.name}</td>
              <td>{r.level}</td>
              <td>{d(r.pub)}</td>
              <td>{r.fix === null ? "sin arreglo" : r.fix === "unknown" ? "hay arreglo; fecha desconocida" : d(r.fix)}</td>
              <td>{r.due === null ? "—" : d(r.due)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
