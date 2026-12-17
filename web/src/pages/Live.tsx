import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { getAlertsLatest, getAllChanges, getChangesHead, getTodayFlow, getVuln } from "@/api/client";
import type { ChangeEntry, VulnRecord } from "@/api/types";
import { FlowSection } from "@/charts/FlowSection";
import { GLYPH, IsoScene, stateColor, type IsoSceneHandle } from "@/components/live/IsoScene";
import { LoadError, Loading } from "@/components/States";
import { Button } from "@/components/ui/button";
import { buildModel, type FlowInput, type HeadInput, type LogEvent, type Model } from "@/engine/adapter";
import { AGENT_TOOLS, agentLimits, STATE_LONG, STATE_TEXT, STATIONS, type StationKey } from "@/engine/catalog";
import type { ControlState, TodayFlow } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import { useReplay } from "@/engine/player";
import { fmtNum, ready, t as tr, tp, type PlainKey } from "@/i18n";
import "@/i18n/live";
import "@/i18n/shared";
import { rt, type RichMap } from "@/i18n/rich";
import { afterLoadIdle } from "@/lib/capabilities";
import { scenesAllowed } from "@/home/useScenes";
import { phaseAt, plan, type Plan } from "@/engine/sim";
import { exampleFlow, type ExampleSolution } from "@/fixtures/todayFlow";
import { useApi } from "@/hooks/useApi";
import { INHERITED, liveText, solutionFromRecord, topItems, visibleTop, whyText, type Solution, type Tone, type TopItem } from "@/lib/live";
import { flowLevels, summarizeToday, withdrawnIds, type TodaySummary } from "@/lib/today";
import { cn } from "@/lib/utils";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";
import { levelClass } from "@/theme/tokens";
import { ChartFrame } from "@/charts/ChartFrame";
import { Clock24 } from "@/charts/Clock24";
import { DataTable } from "@/charts/DataTable";
import { STAGE_WIDE } from "@/charts/fx";
import { SourceBeat } from "@/charts/SourceBeat";
import { formatCount } from "@/components/magicui/number-ticker";
import { beatsFromFlow, beatsFromHead, clockFrom, funnelFromFeed, funnelFromFlow, funnelSimulated, type FunnelK as FunnelKData } from "@/lib/liveCharts";
import { pulseFromFeed, pulseFromFlow, type Pulse } from "@/lib/pulse";

/**
 * «En vivo» (ADR-0028/0029): la tubería de hoy, control a control. Convive con Hoy y su embudo 3D
 * hasta que Juan valide la escena con datos reales.
 *
 * Datos: el documento del día si existe; si no (la API aún no lo publica), lo real que ya hay:
 * salud de las fuentes (cabeza del índice, CTL-012), alertas del día del feed firmado y la solución
 * de cada una desde su registro firmado. El resto de estaciones sale «previsto», nunca «activo».
 * Con `?ejemplo`, el documento de ejemplo del contrato, rotulado.
 *
 * Textos: `t` es el instante de la repetición en este fichero; el texto va con `tr` (VS-I18N-1).
 */

/** Estado de una fuente que no está bien, con el nombre del glosario: «Parcial» o «Sin datos». */
function sourceState(status: string): string {
  return tr(status.toLowerCase() === "partial" ? "source.partial" : "source.unknown");
}

/**
 * K lleva three: se carga en diferido (D-1.3), después del texto y de los datos de la pantalla.
 * `npm run budget` lo suma a En vivo («En vivo con su 3D»).
 */
const FunnelK = lazy(() => import("@/charts/FunnelK").then((m) => ({ default: m.FunnelK })));

const REFRESH_MS = 5 * 60_000;
const TOUR_KEY = "vs-hoy-recorrido-v1";

interface LiveData {
  flow: FlowInput;
  flowDoc: TodayFlow | null;
  head: HeadInput;
  summary: TodaySummary | null;
  /**
   * Nivel actual de cada CVE con cambios hoy en el feed completo (para los recuentos sin documento).
   * `withdrawn`: cuántas de `none` son retiradas con nivel; `null` si no se pudo leer `latest.json` y
   * no se sabe cuáles lo están: entonces el reparto por nivel no es fiable y no se pinta (fail-closed).
   */
  dayLevels: { counts: Record<"A" | "B" | "C" | "none", number>; withdrawn: number | null; total: number; complete: boolean } | null;
  example: Record<string, ExampleSolution> | null;
  /** B · pulso de 24 h: del feed completo (la misma petición que `dayLevels`) o, en el ejemplo, del documento. */
  pulse: Pulse | null;
  /**
   * Qué feed faltó para el pulso. Sin el de alertas no se pinta (fail-closed): unas horas sin alertas
   * se leerían como «ninguna alerta», y no lo sabemos.
   */
  pulseMissing: "all" | "alerts" | null;
  /** Si el feed de alertas se leyó entero. Si no, el chip de «Decisiones» es un mínimo. */
  alertsComplete: boolean;
}

/** Alertas del día del feed de alertas (sin documento del día): las que cuenta «Decisiones». */
function alertsOfDay(summary: TodaySummary): number {
  return summary.byLevel.A.length + summary.byLevel.B.length + summary.byLevel.C.length;
}

/**
 * Una CVE retirada cuenta en el total del día, pero sin nivel (como `summarizeToday`). Sin el conjunto
 * de retiradas (`null`), los niveles no se saben: `withdrawn: null`.
 */
function dayLevels(generatedAt: string, entries: ChangeEntry[], complete: boolean, withdrawn: ReadonlySet<string> | null): LiveData["dayLevels"] {
  const day = generatedAt.slice(0, 10);
  const last = new Map<string, ChangeEntry>();
  for (const e of entries) if (e.modified.startsWith(day) && (last.get(e.id)?.modified ?? "") <= e.modified) last.set(e.id, e);
  const counts = { A: 0, B: 0, C: 0, none: 0 };
  let out = 0;
  for (const e of last.values()) {
    const leveled = e.level === "A" || e.level === "B" || e.level === "C";
    const gone = withdrawn?.has(e.id) ?? false;
    if (leveled && gone) out++;
    counts[leveled && !gone ? e.level : "none"]++;
  }
  return { counts, withdrawn: withdrawn ? out : null, total: last.size, complete };
}

async function loadReal(signal: AbortSignal): Promise<LiveData> {
  // `latest.json` va aparte de los cambios de alertas: si fallan solo los cambios, sigue diciendo qué
  // CVE están retiradas.
  const [flow, head, alertChanges, latest, all] = await Promise.all([
    getTodayFlow(signal),
    getChangesHead(signal).then((h): HeadInput => ({ status: "ok", ...h })).catch((): HeadInput => ({ status: "error" })),
    getAllChanges("alerts", signal).catch(() => null),
    getAlertsLatest(signal).catch(() => null),
    getAllChanges("all", signal).catch(() => null),
  ]);
  if (signal.aborted) throw new DOMException("abortado", "AbortError");
  const alerts =
    alertChanges && latest
      ? { summary: summarizeToday(alertChanges.generatedAt || latest.generated_at, alertChanges.entries, latest.alerts), entries: alertChanges.entries, complete: alertChanges.complete, withdrawn: withdrawnIds(latest.alerts) }
      : null;
  // Solo sin documento del día: con él, los totales son los suyos y las retiradas no se restan aquí.
  // Sin `latest.json` no se sabe cuáles están retiradas: `null`, y el reparto por nivel no se pinta.
  const withdrawn = flow.status === "ok" ? new Set<string>() : latest ? withdrawnIds(latest.alerts) : null;
  return {
    flow,
    flowDoc: flow.status === "ok" ? flow.doc : null,
    head,
    summary: alerts?.summary ?? null,
    dayLevels: all ? dayLevels(all.generatedAt, all.entries, all.complete, withdrawn) : null,
    example: null,
    // Con `alerts` hay `latest.json`: `withdrawn` solo es `null` sin él.
    pulse: all && alerts ? pulseFromFeed(all.generatedAt, all.entries, all.complete && alerts.complete, alerts.entries, withdrawn ?? new Set<string>()) : null,
    pulseMissing: !all ? "all" : !alerts ? "alerts" : null,
    alertsComplete: alerts?.complete ?? false,
  };
}

function loadExample(): Promise<LiveData> {
  // Con una fuente sin respuesta un rato: el ejemplo enseña cómo sale lo desconocido (fail-closed).
  const { doc, solutions } = exampleFlow({ down: true });
  return Promise.resolve({
    flow: { status: "ok", doc, example: true },
    flowDoc: doc,
    head: { status: "ok", generatedAt: doc.generated_at, modified: doc.generated_at, sources: doc.sources },
    summary: null,
    dayLevels: null,
    example: solutions,
    pulse: pulseFromFlow(doc),
    pulseMissing: null,
    alertsComplete: true,
  });
}

export function LivePage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  const state = useApi(example ? "live-example" : "live", example ? loadExample : loadReal, example ? undefined : REFRESH_MS);
  // «Recorrido» está en la cabecera, que se pinta sin esperar a los datos (LCP, VS-FRONT-6); la vista
  // lo recibe como una petición numerada.
  const [tourAsk, setTourAsk] = useState(0);
  return (
    <section aria-labelledby="vivo-titulo" className="space-y-4">
      <LiveHeader example={example} onTour={() => setTourAsk((n) => n + 1)} />
      {state.status === "loading" && <Loading />}
      {state.status === "error" && <LoadError error={state.error} onRetry={state.retry} />}
      {state.status === "ok" && <LiveView data={state.data} tourAsk={tourAsk} />}
      {state.status === "ok" && <LiveCharts data={state.data} />}
      {/* Fuentes, como sección (VS-NAV-1). Bloque aparte: no suma al presupuesto de En vivo. Se
          monta cuando En vivo ya tiene su contenido: antes, la escena llegaba después y empujaba la
          sección dentro de la vista (CLS 0,52 en Lighthouse escritorio). */}
      {state.status !== "loading" && (
        <Suspense fallback={null}>
          <SourcesSection />
        </Suspense>
      )}
    </section>
  );
}

// Como las pantallas de App.tsx: el módulo registra «sources» al evaluarse y el inglés llega aparte,
// así que se espera a `ready()` antes de pintar (si no, en /en/live faltaban sus claves).
const SourcesSection = lazy(() =>
  import("@/pages/Sources").then(async (m) => {
    await ready();
    return { default: m.SourcesSection };
  }),
);

function LiveHeader({ example, onTour }: { example: boolean; onTour: () => void }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
      <div>
        <h1 id="vivo-titulo" className="text-2xl font-semibold tracking-tight">
          {tr("live.title")}
        </h1>
        <PagePurpose k="purpose.live" />
        <p className="max-w-[70ch] text-muted-foreground">{tr("live.lead")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onTour}>
          {tr("live.tour")}
        </Button>
        {example ? null : (
          <Button variant="outline" size="sm" asChild>
            <Link to={`${paths().live}?ejemplo`}>{tr("data.example.on")}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * K (three) se pide y se monta cuando la página ya cargó y se pintó (`afterLoadIdle`, como las
 * escenas de la portada): ni su bloque ni su montaje compiten con el texto y los datos.
 */
function useAfterLoad(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => afterLoadIdle(() => setReady(true)), []);
  return ready;
}

// -- K · embudo 3D (VS-FRONT-5, tramo 4) --------------------------------------------------------

/** Mismo número del día que el resto de la pantalla (D-6): `flow.json` y, sin él, el feed completo. */
function funnelOf(data: LiveData): FunnelKData {
  if (data.flowDoc) return funnelFromFlow(data.flowDoc);
  // Sin saber cuáles están retiradas, los niveles del feed no son fiables: la demo, rotulada.
  // Con el feed leído a medias, las cifras son un mínimo (`partial`) y se pintan así.
  if (data.dayLevels && data.dayLevels.withdrawn !== null) return funnelFromFeed(data.dayLevels.total, data.dayLevels.counts, data.dayLevels.complete);
  return funnelSimulated();
}

/** Cota superior (VS-DATA-3C): «como mucho n»; un máximo de 0 es 0. */
function upTo(n: number, atMost = false): string {
  return atMost && n ? `${tr("live.bay.atMost")}${formatCount(n)}` : formatCount(n);
}

/**
 * Una cifra real del embudo: con el feed a medias, «al menos n» y, si es cero, «Sin datos». Con la
 * lista del día recortada (`atMost`), todo menos la entrada (`entry`) es «como mucho n».
 */
function funnelCount(k: FunnelKData, n: number, simulated = false, entry = false): string {
  if (k.atMost && !simulated && !entry) return upTo(n, true);
  if (!k.partial || simulated) return formatCount(n);
  return n ? `${tr("live.bay.atLeast")}${formatCount(n)}` : tr("live.count.noData");
}

const FRAME_BARE = "border-0 bg-transparent p-0";

function FunnelSection({ data }: { data: LiveData }) {
  const k = funnelOf(data);
  const example = !!data.example;
  // Sin ninguna vía, las cifras son las de la demo: «ejemplo» (glosario). «Simulado» queda para las
  // etapas que la vía del feed no da.
  const status = example || k.via === "simulated" ? "example" : k.simulatedStages.length ? "simulated" : "real";
  const ready = useAfterLoad();
  const [scene] = useState(() => scenesAllowed());
  const waiting = (
    <div className={STAGE_WIDE} data-testid="funnel-k-loading">
      <span className="vs-lb" style={{ left: 12, bottom: 10 }}>
        {tr("state.loading.scene")}
      </span>
    </div>
  );
  const dataTag = (sim: boolean) => (k.via === "simulated" ? tr("data.example.tag") : sim ? tr("data.simulated.tag") : tr("live.real"));
  return (
    <ChartFrame
      id="embudo"
      className={FRAME_BARE}
      title={tr("live.funnel.title")}
      data={k.via === "flow" ? tr("live.funnel.caption.flow") : k.via === "feed" ? tr("live.funnel.caption.feed") : tr("live.funnel.caption.demo")}
      source={example ? "fixtures/todayFlow.ts" : k.via === "flow" ? "/v1/today/flow.json" : k.via === "feed" ? "/v1/feed/all/changes" : "—"}
      status={status}
      missing={status === "simulated" ? tr("live.funnel.missing.frame") : undefined}
    >
      {ready && scene ? (
        <Suspense fallback={waiting}>
          <FunnelK data={k} />
        </Suspense>
      ) : ready ? (
        <div className={STAGE_WIDE} data-testid="funnel-k-static">
          {/* Sin GPU (WebGL por software o ninguno), la misma política que la portada (ADR-0024):
              no se carga three; las cifras de cada etapa, quietas, y la tabla debajo. */}
          <ol className="flex h-full flex-col items-center justify-center gap-2 font-mono text-sm">
            {k.stages.map((s, i) => (s.hidden ? null : (
              <li key={s.label}>
                <strong>{funnelCount(k, s.n, k.simulatedStages.includes(i), i === 0)}</strong> <span className="text-muted-foreground">{s.label}</span>
              </li>
            )))}
            <li className="pt-2">
              {(["A", "B", "C"] as const).map((l) => (
                <span key={l} className="mx-2">
                  {l} <strong>{funnelCount(k, k.out[l])}</strong>
                </span>
              ))}
            </li>
          </ol>
        </div>
      ) : (
        waiting
      )}
      <DataTable
        caption={tr("live.funnel.table")}
        head={[tr("live.funnel.col.stage"), tr("live.funnel.col.n"), tr("live.funnel.col.data")]}
        rows={[
          ...k.stages.flatMap((s, i) => (s.hidden ? [] : [[s.label, funnelCount(k, s.n, k.simulatedStages.includes(i), i === 0), dataTag(k.simulatedStages.includes(i))]])),
          ...(["A", "B", "C"] as const).map((l) => [tr("live.funnel.level", { level: l }), funnelCount(k, k.out[l]), dataTag(false)]),
        ]}
      />
      {k.partial ? (
        <p role="status" className="mt-2 text-xs text-muted-foreground" data-testid="funnel-partial">
          {tr("live.funnel.partial")}
        </p>
      ) : null}
      {k.atMost ? (
        <p role="status" className="mt-2 text-xs text-muted-foreground" data-testid="funnel-atmost">
          {tr("live.funnel.atMost")}
        </p>
      ) : null}
    </ChartFrame>
  );
}

// -- J y B: latido de las fuentes y reloj de 24 h (VS-FRONT-5, tramo 4) -------------------------

const hhmmUtc = (iso: string) => `${iso.slice(11, 16)} UTC`;

function LiveCharts({ data }: { data: LiveData }) {
  const example = !!data.example;
  const beat = data.flowDoc
    ? beatsFromFlow(data.flowDoc)
    : data.head.status === "ok" && data.head.sources
      ? beatsFromHead(data.head.generatedAt, data.head.sources)
      : null;
  const clock = data.pulse ? clockFrom(data.pulse, data.flowDoc) : null;
  return (
    <div className="grid gap-10" data-testid="live-charts">
      <ChartFrame
        id="latido"
        className={FRAME_BARE}
        title={tr("live.beat.title")}
        data={beat?.via === "flow" ? (beat.simulatedRuns ? tr("live.beat.caption.sim") : tr("live.beat.caption")) : tr("live.beat.caption.head")}
        source={example ? "fixtures/todayFlow.ts" : beat?.via === "flow" ? "/v1/today/flow.json" : tr("live.src.head")}
        status={example ? "example" : "real"}
        missing={beat?.simulatedRuns ? "source_runs" : undefined}
      >
        {beat ? (
          <div className="space-y-2">
            <SourceBeat data={beat} />
            <ul className="sr-only">
              {beat.rows.map((b) => (
                <li key={b.name}>
                  {b.name}: {b.ok ? "OK" : sourceState(b.status)}
                  {b.downSince ? tr("live.beat.sr.since", { at: hhmmUtc(b.downSince) }) : ""}
                  {b.down.length ? tr("live.beat.sr.gaps", { n: String(b.down.length) }) : ""}
                </li>
              ))}
            </ul>
            <DataTable
              caption={tr("live.beat.table")}
              head={[tr("live.beat.col.source"), tr("live.beat.col.state"), tr("live.beat.col.gaps"), tr("live.beat.col.runs")]}
              rows={beat.rows.map((b) => [b.name, b.ok ? "OK" : sourceState(b.status), String(b.down.length), b.runs ? `${beat.runsCut ? tr("live.bay.atLeast") : ""}${b.total}` : tr("data.simulated.tag")])}
            />
          </div>
        ) : (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>
            {tr("error.sources")}
          </p>
        )}
      </ChartFrame>
      <ChartFrame
        id="pulso"
        className={FRAME_BARE}
        title={tr("live.pulse.title")}
        data={data.pulse?.via === "flow" ? tr("live.pulse.caption") : tr("live.pulse.caption.feed")}
        source={example ? "fixtures/todayFlow.ts" : (data.pulse?.source ?? (data.pulseMissing === "alerts" ? "/v1/feed/alerts/changes" : "/v1/feed/all/changes"))}
        status={example ? "example" : "real"}
      >
        {clock ? (
          <div className="space-y-2">
            <Clock24 data={clock} />
            <p className="text-xs text-muted-foreground" data-testid="pulse-summary">
              {tr("live.pulse.summary", { n: formatCount(clock.total), a: upTo(clock.levels.A + clock.levels.B + clock.levels.C, clock.atMost), day: clock.day })}
              {clock.complete ? "" : ` ${tr("live.pulse.partial")}`}
            </p>
            <DataTable
              caption={tr("live.pulse.table")}
              head={[tr("live.pulse.axis"), tr("live.pulse.col.n"), tr("live.pulse.col.alerts")]}
              rows={clock.slots.map((s) => [
                `${String(s.hour).padStart(2, "0")} h`,
                s.v === null ? tr("live.noData") : formatCount(s.v),
                s.v === null ? "—" : clock.windowAlerts.filter((a) => a.hour === s.hour).map((a) => `${a.level} ${a.id}`).join(", ") || "—",
              ])}
            />
          </div>
        ) : (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>
            {tr(data.pulseMissing === "alerts" ? "error.feedAlerts" : "error.feedAll")}
          </p>
        )}
      </ChartFrame>
      {/* O, el flujo del día (antes en Tendencias, VS-FRONT-IA-2, punto 11): el mismo documento. */}
      <FlowSection flow={data.flow} example={example} />
    </div>
  );
}

// -- piezas pequeñas ----------------------------------------------------------------------------

const Card = ({ className, children, ...rest }: React.HTMLAttributes<HTMLElement>) => (
  <section className={cn("min-w-0 rounded-xl border bg-card text-card-foreground", className)} {...rest}>
    {children}
  </section>
);

function Glyph({ st }: { st: ControlState }) {
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" className="size-3">
      <path d={GLYPH[st]} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StatePill({ st, n }: { st: ControlState; n?: number }) {
  return (
    <span
      data-state={st}
      className={cn("inline-flex items-center gap-1 rounded-full border-[1.5px] px-2 py-px text-xs font-semibold whitespace-nowrap", (st === "degraded" || st === "planned") && "border-dashed")}
      style={{ color: stateColor(st), borderColor: "currentColor" }}
    >
      <Glyph st={st} />
      {STATE_TEXT[st]}
      {n ? ` ${n}` : ""}
    </span>
  );
}

function Lv({ lv, className }: { lv: string; className?: string }) {
  const l = lv === "A" || lv === "B" || lv === "C" ? lv : "none";
  return (
    <span aria-label={l === "none" ? tr("live.lv.none") : tr("live.lv", { level: l })} className={cn("inline-grid min-w-[18px] place-items-center rounded px-1 text-[11.5px] font-extrabold", levelClass[l], className)}>
      {l === "none" ? "—" : l}
    </span>
  );
}

const toneColor: Record<Tone, string> = { signal: "var(--signal)", muted: "var(--muted-foreground)", active: "var(--state-active)" };
const hhmm = (iso: string) => iso.slice(11, 16);
const clockOf = (model: Model, t: number) => hhmm(new Date(model.windowStart + t * 60_000).toISOString());
const fmtUsd = (n: number) => fmtNum(n, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
/** Código en línea de los pasos y del detalle de estación. */
const code = (c: string) => <code className="font-mono text-[11.5px]">{c}</code>;

function SolutionLine({ sol, short }: { sol: Solution | "error" | undefined; short?: boolean }) {
  if (sol === undefined) return <span className="text-muted-foreground">{tr("live.fix.loading")}</span>;
  if (sol === "error") return <span className="text-muted-foreground">{tr("live.fix.error")}</span>;
  if (sol.fix) {
    return short ? (
      <span>{sol.product ? rt("live.fix.short.product", {}, { product: sol.product, fix: sol.fix }) : rt("live.fix.short", {}, { fix: sol.fix })}</span>
    ) : (
      <span>{sol.product ? rt("live.fix.version.product", {}, { product: sol.product, fix: sol.fix }) : rt("live.fix.version.generic", {}, { fix: sol.fix })}</span>
    );
  }
  if (sol.mitigation) return short ? <span>{rt("live.fix.mitigation.short", {})}</span> : <span>{tr("live.fix.mitigation", { measure: sol.mitigation })}</span>;
  return <span className="text-muted-foreground">{tr("live.fix.none")}</span>;
}

// -- vista --------------------------------------------------------------------------------------

const REDUCE = "(prefers-reduced-motion: reduce)";

/**
 * `prefers-reduced-motion`, también si cambia con la página abierta (VS-FRONT-IA-2): al activarlo, la
 * escena se para en su fotograma quieto sin recargar.
 */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia(REDUCE).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(REDUCE);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return reduced;
}

function LiveView({ data, tourAsk }: { data: LiveData; tourAsk: number }) {
  const model = useMemo(() => buildModel(data.flow, data.head), [data.flow, data.head]);
  const plans = useMemo(() => plan(model.tracks), [model]);
  const planById = useMemo(() => new Map(plans.map((p) => [p.track.id, p])), [plans]);
  const ranked = useMemo(() => topItems(model, data.summary, data.flowDoc ?? undefined), [model, data.summary, data.flowDoc]);
  const reduced = useReducedMotion();
  const animated = model.tracks.length > 0;

  const [selected, setSelected] = useState<StationKey | null>(null);
  const [follow, setFollow] = useState<string | null>(null);
  const [tour, setTour] = useState<number>(() => {
    try {
      return window.localStorage.getItem(TOUR_KEY) === "1" ? -1 : 0;
    } catch {
      return 0;
    }
  });
  // «Recorrido» en la cabecera: cada pulsación nueva lo abre desde el paso 1 (ajuste de estado al
  // cambiar la prop, sin efecto).
  const [tourSeen, setTourSeen] = useState(tourAsk);
  if (tourAsk !== tourSeen) {
    setTourSeen(tourAsk);
    setSelected(null);
    setFollow(null);
    setTour(0);
  }

  const scene = useRef<IsoSceneHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const onFrame = useCallback((t: number) => scene.current?.draw(t), []);
  // La animación de la escena arranca cuando la página ya cargó y se pintó (como K, J y B): hasta
  // entonces, el primer fotograma quieto. Así no compite con la carga (Lighthouse En vivo móvil).
  const loaded = useAfterLoad();
  const replay = useReplay({
    enabled: animated && !reduced && loaded,
    windowMin: model.windowMin,
    startPaused: reduced,
    startAt: animated ? (reduced ? model.windowMin : 0) : model.windowMin,
    target: box,
    onFrame,
  });
  const t = replay.t;
  const top = useMemo(() => visibleTop(ranked, planById, t), [ranked, planById, t]);

  // Soluciones: del registro firmado de cada una (ADR-0029); en el ejemplo, del fixture.
  const ids = top.map((x) => x.id).join(",");
  const records = useApi<Record<string, VulnRecord | "error">>(
    `live-records:${data.example ? "ej" : ids}`,
    async (signal) => {
      if (data.example || !ids) return {};
      const got = await Promise.allSettled(top.map((x) => getVuln(x.id, signal)));
      return Object.fromEntries(top.map((x, i) => [x.id, got[i].status === "fulfilled" ? (got[i] as PromiseFulfilledResult<VulnRecord>).value : "error"]));
    },
  );
  const solutionOf = (id: string): Solution | "error" | undefined => {
    if (data.example) {
      const s = data.example[id];
      return s ? { product: s.product, fix: s.fix, mitigation: s.mitigation } : "error";
    }
    if (records.status !== "ok") return records.status === "error" ? "error" : undefined;
    const r = records.data[id];
    return r === undefined ? undefined : r === "error" ? "error" : solutionFromRecord(r);
  };

  const openStation = (k: StationKey) => {
    setSelected((s) => (s === k ? null : k));
    setFollow(null);
    setTour(-1);
  };
  const endTour = () => {
    setTour(-1);
    try {
      window.localStorage.setItem(TOUR_KEY, "1");
    } catch {
      /* sin almacenamiento: se volverá a ofrecer */
    }
  };

  const timeLabel = animated
    ? tr("live.clock.replay", { at: clockOf(model, t) })
    : model.asOf
      ? tr("live.clock.asOf", { at: hhmm(model.asOf) })
      : tr("live.clock.none");

  return (
    <>
      {data.flow.status !== "ok" ? <FlowNotice flow={data.flow} /> : null}

      <FunnelSection data={data} />

      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card aria-label={tr("live.scene.title")} className="relative overflow-hidden">
          {/* En móvil va encima de la escena, en flujo; desde `sm`, flotando sobre ella. */}
          <div className="flex flex-wrap justify-between gap-2 px-3.5 pt-3 text-[12.5px] text-muted-foreground sm:pointer-events-none sm:absolute sm:inset-x-3.5 sm:top-3 sm:p-0">
            <span className="inline-flex items-center gap-2 rounded-full border bg-surface-2 px-3 py-1">
              <span className="size-2 rounded-full bg-signal" aria-hidden="true" />
              <span data-testid="live-clock">{timeLabel}</span>
            </span>
            <span className="pointer-events-auto flex items-center gap-1.5">
              {data.example ? (
                <span className="rounded-full border border-dashed border-muted-foreground px-2" data-testid="example-tag">
                  {tr("data.example.badge")}
                </span>
              ) : null}
              {animated && !reduced ? (
                <Button variant="outline" size="sm" aria-pressed={replay.paused} onClick={replay.toggle}>
                  {replay.paused ? tr("live.play") : tr("live.pause")}
                </Button>
              ) : null}
            </span>
          </div>
          <div ref={box} className="overflow-x-auto pt-2 sm:pt-10">
            <IsoScene ref={scene} model={model} plans={plans} selected={selected} follow={follow} onOpen={openStation} reduced={reduced} />
          </div>
          <Legend />
        </Card>

        <Card aria-labelledby="top-h" className={cn("grid gap-2.5 px-4 py-3.5", tour >= 0 && "border-signal")} data-testid="top-panel">
          <h2 id="top-h" className="flex items-center justify-between gap-2 text-sm font-semibold">
            {tr("live.top.title")} <span className="text-xs font-normal text-muted-foreground">{tr("live.top.caption")}</span>
          </h2>
          <TopList model={model} items={top} planById={planById} t={t} follow={follow} summaryOk={data.flow.status === "ok" || data.summary !== null} anyToday={ranked.length > 0}
            cut={data.flow.status !== "ok" && !data.alertsComplete}
            solutionOf={solutionOf}
            onPick={(id) => { setFollow((f) => (f === id ? null : id)); setSelected(null); setTour(-1); }} />
          <div className="grid gap-2 border-t pt-2.5 text-[13px]" aria-live="polite" data-testid="detail">
            {tour >= 0 ? (
              <Tour step={tour} onNext={() => (tour >= TOUR.length - 1 ? endTour() : setTour(tour + 1))} onSkip={endTour} />
            ) : selected ? (
              <StationPanel k={selected} model={model} t={t} onClose={() => setSelected(null)} />
            ) : follow ? (
              <CveDetail item={top.find((x) => x.id === follow)} plan={planById.get(follow)} model={model} t={t} sol={solutionOf(follow)} record={records.status === "ok" ? records.data[follow] : undefined} />
            ) : (
              <p className="text-xs text-muted-foreground">{tr("live.hint")}</p>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.5fr]">
        <InputBay model={model} data={data} />
        <DecisionsBay model={model} data={data} />
        <AgentBay model={model} plans={plans} t={t} />
        <LogBay model={model} t={t} />
      </div>
      <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{rt(data.example ? "live.foot.example" : "live.foot.real", {})}</span>
        <span>{rt("live.foot.ids", {})}</span>
      </p>
    </>
  );
}

function FlowNotice({ flow }: { flow: FlowInput }) {
  const text = flow.status === "absent" ? tr("live.notice.noFlow") : tr("error.flow");
  return (
    <p role="note" className="rounded-lg border border-dashed px-3 py-2 text-[13px] text-muted-foreground" data-testid="flow-notice" data-flow={flow.status}>
      {text}
    </p>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 pb-3 text-[12.5px] text-muted-foreground">
      <span>{tr("live.legend.title")}</span>
      {(["active", "blocked", "degraded", "planned"] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <StatePill st={s} /> {STATE_LONG[s]}
        </span>
      ))}
      <span>{tr("live.legend.noData")}</span>
      <span>{tr("data.planned")}</span>
    </div>
  );
}

function TopList({ model, items, planById, t, follow, onPick, solutionOf, summaryOk, anyToday, cut }: {
  model: Model; items: TopItem[]; planById: Map<string, Plan>; t: number; follow: string | null; onPick: (id: string) => void;
  solutionOf: (id: string) => Solution | "error" | undefined; summaryOk: boolean; anyToday: boolean;
  /** Sin documento, el feed de alertas se leyó a medias: una lista vacía no es «ninguna». */
  cut: boolean;
}) {
  const { pathname, search } = useLocation();
  const from = `${pathname}${search}`;
  if (!summaryOk) return <p className="text-xs text-muted-foreground">{tr("error.feedAlerts")}</p>;
  if (!items.length) {
    if (cut && !anyToday) return <p role="status" className="text-xs text-muted-foreground">{tr("live.top.cut")}</p>;
    return <p className="text-xs text-muted-foreground">{anyToday ? tr("live.top.replayEmpty") : tr("live.top.empty")}</p>;
  }
  return (
    <>
    {/* Con el feed de alertas a medias, la lista no es «todo lo que importa hoy»: lo dice. */}
    {cut ? <p role="status" className="text-xs text-muted-foreground" data-testid="top-cut">{tr("live.top.cutMore")}</p> : null}
    <ol className="grid content-start gap-2" data-testid="top-list">
      {items.map((it) => {
        const [lt, tone] = liveText(model, planById.get(it.id), t, it);
        return (
          // El ID enlaza a la ficha (VS-FRONT-IA-1, cambio 3); debajo, el botón que sigue la CVE en
          // la escena. Dos objetivos separados, sin anidar ni solapar (WCAG 2.5.8, tamaño mínimo).
          <li
            key={it.id}
            className={cn("grid grid-cols-[30px_minmax(0,1fr)] gap-x-2.5 rounded-[10px] border bg-surface-2 px-2.5 py-2 text-[13px] hover:border-signal", follow === it.id && "border-signal shadow-[inset_3px_0_0_var(--signal)]")}
          >
            <Lv lv={it.level} className="row-span-2 size-[26px] text-[13px]" />
            {model.example ? (
              <span className="inline-flex min-h-6 items-center font-mono text-[12.5px] font-semibold">{it.id}</span>
            ) : (
              <Link to={`${paths().detail}/${encodeURIComponent(it.id)}`} state={{ from }} className="inline-flex min-h-6 items-center justify-self-start font-mono text-[12.5px] font-semibold underline underline-offset-4">
                {it.id}
                <span className="sr-only">{tr("live.top.record")}</span>
              </Link>
            )}
            <button type="button" aria-pressed={follow === it.id} onClick={() => onPick(it.id)} className="col-start-2 grid w-full gap-y-1 text-left">
              <span className="sr-only">{tr("live.top.follow", { id: it.id })}</span>
              <span className="text-[12.5px]" style={{ color: toneColor[tone] }}>{lt}</span>
              <SolutionLine sol={solutionOf(it.id)} short />
            </button>
          </li>
        );
      })}
    </ol>
    </>
  );
}

function CveDetail({ item, plan, model, t, sol, record }: { item?: TopItem; plan?: Plan; model: Model; t: number; sol: Solution | "error" | undefined; record?: VulnRecord | "error" }) {
  if (!item) return null;
  const steps: [string, ReactNode, boolean][] = [];
  const lvTag = (level: string): RichMap => ({ lv: () => <Lv lv={level} />, code });
  if (plan) {
    const c = plan.track, a = c.agent, at = (x: number) => clockOf(model, x);
    steps.push([at(c.tObs), <>{tr("live.step.in", { source: c.source })}{c.late ? ` ${tr("source.late")}` : ""}</>, c.tObs > t]);
    steps.push([at(plan.tRules), rt("live.step.rules", lvTag(c.rulesLevel), { reason: c.reason[0] ?? "" }), plan.tRules > t]);
    if (a && c.tStart !== null && c.tEnd !== null) {
      const blocked = a.blocked_urls ? tr("live.step.agent.blocked", { n: String(a.blocked_urls) }) : "";
      steps.push([
        at(c.tStart),
        rt("live.step.agent", { code }, { r: String(a.fetched.record), a: String(a.fetched.advisory), c: String(a.fetched.code), blocked, steps: String(a.steps), max: String(a.max_steps) }),
        c.tStart > t,
      ]);
      if (c.outcome !== "humano") {
        steps.push([at(c.tEnd), <>{tr("live.step.dossier", { ok: String(a.claims_accepted), total: String(a.claims_accepted + a.claims_rejected) })}</>, c.tEnd > t]);
      }
      steps.push([
        at(c.tEnd),
        c.outcome === "bloqueada"
          ? a.proposed === null
            ? rt("live.step.propose.unknown", lvTag(c.final))
            : rt("live.step.propose", lvTag(c.final), { proposed: a.proposed })
          : c.outcome === "sube"
            ? rt("live.step.e5", lvTag(c.final))
            : c.outcome === "humano"
              ? <>{tr("live.step.human")}</>
              : rt("live.step.confirm", lvTag(c.final)),
        c.tEnd > t,
      ]);
    }
    if (plan.pub !== null) steps.push([at(plan.pub), <>{tr("live.step.signed", { at: at(plan.pub) })}</>, plan.pub > t]);
  } else if (record && record !== "error") {
    // Sin documento del día: su historial de nivel, del registro firmado (hechos con hora).
    for (const h of record.database_specific.vuln_sentinel.level_history) {
      steps.push([hhmm(h.at), rt("live.step.history", lvTag(h.level), { from: h.from, reason: h.reason[0] ?? "", by: h.decided_by ? ` · ${h.decided_by}` : "" }), false]);
    }
  }
  return (
    <>
      <h3 className="text-xs font-semibold text-muted-foreground">
        {item.id}
        {record && record !== "error" && record.database_specific.vuln_sentinel.disputed
          ? <span className="ml-2 rounded border px-1 text-xs" data-testid="live-disputed">{tr("live.cve.disputed")}</span>
          : null}
      </h3>
      <p><b>{tr("live.cve.what")}</b> <SolutionLine sol={sol} /></p>
      <p><b>{tr("live.cve.why", { level: item.level })}</b> {whyText(item.level, item.reason.includes(INHERITED) ? item.reason : plan ? plan.track.reason : item.reason.length ? item.reason : record && record !== "error" ? record.database_specific.vuln_sentinel.level_reason : [], item.outcome)}</p>
      {steps.length ? (
        <>
          <h3 className="text-xs font-semibold text-muted-foreground">{plan ? tr("live.cve.path") : tr("live.cve.history")}</h3>
          <ol className="grid gap-1.5">
            {steps.map(([tm, tx, future], i) => (
              <li key={i} className={cn("grid grid-cols-[42px_minmax(0,1fr)] gap-2", future && "opacity-40")}>
                <time className="font-mono text-[11.5px] text-muted-foreground tabular-nums">{tm}</time>
                <span>{tx}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {model.example ? null : (
        <p>
          <Link className="underline underline-offset-4" to={`${paths().detail}/${encodeURIComponent(item.id)}`} state={{ from: paths().live }}>{tr("live.cve.full")}</Link>
        </p>
      )}
    </>
  );
}

function StationPanel({ k, model, t, onClose }: { k: StationKey; model: Model; t: number; onClose: () => void }) {
  const info = STATIONS[k], s = model.stations[k];
  const last = [...model.events].reverse().find((e) => e.t <= t && info.ctl.includes(e.ctl));
  return (
    <>
      <h3 className="text-xs font-semibold text-muted-foreground">{tr("live.station.head", { ctl: info.ctl.join(" · "), thr: info.thr.join(" · ") })}</h3>
      <p className="text-[15px] font-semibold">{info.title}</p>
      <div><StatePill st={s.st} n={s.n} /></div>
      <p className="text-xs text-muted-foreground">{s.ev}</p>
      <p><b>{tr("live.station.does")}</b> {info.does}</p>
      <p><b>{tr("live.station.stops")}</b> {info.threat}.</p>
      <p><b>{tr("live.station.last")}</b> {last ? `${clockOf(model, last.t)} · ${last.txt}` : tr("live.station.none")}</p>
      <p><b>{tr("live.station.proof")}</b> {info.proof.map((p, i) => <span key={p}>{i ? ", " : ""}{code(p)}</span>)}</p>
      {info.validation ? (
        <>
          <h3 className="text-xs font-semibold text-muted-foreground">{tr("live.station.order")}</h3>
          <ol className="grid gap-1.5">
            {info.validation.map(([h, tx, id], i) => (
              <li key={h} className="grid grid-cols-[22px_minmax(0,1fr)] gap-2">
                <span className="font-mono text-[11.5px] text-muted-foreground">{i + 1}</span>
                <span><b>{h}.</b> {tx} {code(id)}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {info.statics.map(([id, tx]) => (
        <p key={id}>{code(id)} {tx} <span className="text-xs text-muted-foreground">{tr("live.station.fixed")}</span></p>
      ))}
      <div><Button variant="outline" size="sm" onClick={onClose}>{tr("live.tour.close")}</Button></div>
    </>
  );
}

/** Los cinco pasos del recorrido: título y texto (`live.tour.*`). */
const TOUR: [PlainKey, PlainKey][] = [
  ["live.tour.1.title", "live.tour.1"],
  ["live.tour.2.title", "live.tour.2"],
  ["live.tour.3.title", "live.tour.3"],
  ["live.tour.4.title", "live.tour.4"],
  ["live.tour.5.title", "data.planned"],
];

function Tour({ step, onNext, onSkip }: { step: number; onNext: () => void; onSkip: () => void }) {
  const [h, tx] = TOUR[step];
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus({ preventScroll: true }), [step]);
  return (
    <>
      <h3 className="text-xs font-semibold text-muted-foreground">{tr("live.tour.step", { n: String(step + 1), total: String(TOUR.length) })}</h3>
      <p className="text-[15px] font-semibold">{tr(h)}</p>
      <p>{tr(tx)}</p>
      <div className="flex gap-2">
        <Button ref={next} variant="outline" size="sm" onClick={onNext}>{step === TOUR.length - 1 ? tr("live.tour.end") : tr("live.tour.next")}</Button>
        <Button variant="ghost" size="sm" onClick={onSkip}>{tr("live.tour.skip")}</Button>
      </div>
    </>
  );
}

// -- tarjetas -----------------------------------------------------------------------------------

function Bay({ title, chip, children, id }: { title: string; chip?: ReactNode; children: ReactNode; id: string }) {
  return (
    <Card aria-labelledby={id} className="grid content-start gap-2.5 px-4 py-3.5">
      <h2 id={id} className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
        {title} {chip ? <span className="rounded-md border px-1.5 text-[11.5px] font-normal whitespace-nowrap text-muted-foreground tabular-nums">{chip}</span> : null}
      </h2>
      {children}
    </Card>
  );
}

function InputBay({ model, data }: { model: Model; data: LiveData }) {
  const total = model.counts ? model.counts.ingested : data.dayLevels?.total ?? null;
  const complete = model.counts ? model.countsComplete : data.dayLevels?.complete ?? false;
  const per = data.flowDoc ? model.sources.map((s) => data.flowDoc!.cves.filter((c) => c.source === s.name).length) : null;
  const mx = per ? Math.max(1, ...per) : 1;
  return (
    <Bay id="bay-in" title={tr("live.bay.in")} chip={model.asOf ? `${hhmm(model.asOf)} UTC` : undefined}>
      <div className="text-[34px] leading-none font-semibold tabular-nums" data-testid="bay-ingested">
        {total === null ? "—" : `${complete ? "" : tr("live.bay.atLeast")}${total}`}
        <small className="ml-1 text-sm font-normal text-muted-foreground">{tr("live.bay.cveToday")}</small>
      </div>
      {model.sources.length ? (
        <div className="grid grid-cols-[minmax(0,90px)_minmax(0,1fr)_minmax(34px,max-content)] items-center gap-x-2 gap-y-1.5 text-[12.5px]">
          {model.sources.map((s, i) => {
            const down = !isSourceOk(s.status);
            return (
              <span key={s.name} className="contents">
                <span className={cn("truncate", down && "font-semibold")} style={down ? { color: stateColor("degraded") } : undefined}>{s.name}</span>
                <span className="h-1.5 overflow-hidden rounded bg-surface-2">
                  {per ? <i className="block h-full rounded" style={{ width: `${((per[i] / mx) * 100).toFixed(0)}%`, background: down ? stateColor("degraded") : "var(--signal)" }} /> : null}
                </span>
                <span className="text-right whitespace-nowrap tabular-nums" style={down ? { color: stateColor("degraded") } : undefined}>{down ? (s.status.toLowerCase() === "partial" ? tr("live.bay.partial") : tr("source.unknown.short")) : per ? per[i] : "OK"}</span>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs" style={{ color: stateColor("degraded") }}>{tr("live.bay.srcUnknown")}</p>
      )}
      {per ? null : <p className="text-xs text-muted-foreground">{tr("live.beat.noFlow")}</p>}
    </Bay>
  );
}

function DecisionsBay({ model, data }: { model: Model; data: LiveData }) {
  // Sin documento ni `latest.json`, el feed completo no dice cuáles están retiradas: sin reparto.
  const noWithdrawn = !model.counts && data.dayLevels !== null && data.dayLevels.withdrawn === null;
  // Con documento 1.2.0, sus retiradas con nivel pasan a «sin nivel» (D3-4); con 1.1.0, `counts` tal cual.
  const fromFlow = model.counts && data.flowDoc ? flowLevels(data.flowDoc) : null;
  const lv = fromFlow?.counts ?? model.counts ?? (noWithdrawn ? null : data.dayLevels?.counts ?? null);
  const withdrawn = model.counts ? fromFlow?.withdrawn ?? 0 : data.dayLevels?.withdrawn ?? 0;
  // Con documento, sus A, B y C son alertas (nivel final guardado). Sin él, los niveles salen de
  // `all`, que no son alertas (ADR-0038): el chip cuenta las del feed de alertas, o no sale. Si ese
  // feed no se leyó entero, la cifra es un mínimo y lo dice.
  const alerts = lv && model.counts ? lv.A + lv.B + lv.C : data.summary ? alertsOfDay(data.summary) : null;
  const minimum = !model.counts && !data.alertsComplete;
  // Sin documento y con el feed completo leído a medias, cada nivel es un mínimo: un cero no se sabe.
  const cut = !model.counts && data.dayLevels?.complete === false;
  // Documento 1.2.0 con la lista recortada (VS-DATA-3C): A, B y C pueden incluir retiradas que no se
  // ven; son un máximo. «Sin alerta» y las retiradas, un mínimo. Un máximo de 0 es 0.
  const atMost = fromFlow !== null && !fromFlow.exact;
  const cell = (n: number, l: "A" | "B" | "C" | "none") => {
    if (atMost) return l === "none" ? (n ? `${tr("live.bay.atLeast")}${n}` : tr("live.count.noData")) : n ? `${tr("live.bay.atMost")}${n}` : "0";
    return !cut ? String(n) : n ? `${tr("live.bay.atLeast")}${n}` : tr("live.count.noData");
  };
  const small = cut || atMost;
  const chip = alerts === null ? undefined : tp(minimum ? "live.bay.dec.chip.min" : atMost && alerts ? "live.bay.dec.chip.max" : "live.bay.dec.chip", alerts);
  return (
    <Bay id="bay-dec" title={tr("live.bay.dec")} chip={chip}>
      {lv ? (
        <div className="grid grid-cols-4 gap-1.5" data-testid="bay-levels" data-partial={cut ? "true" : undefined} data-at-most={atMost ? "true" : undefined}>
          {(["A", "B", "C", "none"] as const).map((l) => (
            <div key={l} className="grid justify-items-center gap-1 rounded-lg bg-surface-2 px-1 py-2 text-center">
              <Lv lv={l} />
              <b className={cn("leading-none tabular-nums", small ? "text-sm" : "text-2xl")}>{cell(lv[l], l)}</b>
              {l === "none" ? <span className="text-[11px] leading-tight text-muted-foreground">{tr("live.bay.dec.feedOnly")}</span> : null}
              {l === "none" && withdrawn ? (
                <span className="text-[11px] leading-tight text-muted-foreground">
                  {atMost ? tr("live.bay.atLeast") : ""}
                  {tp("live.bay.dec.withdrawn", withdrawn)}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{tr(noWithdrawn ? "live.bay.dec.noLatest" : "error.levels")}</p>
      )}
      {lv && cut ? <p role="status" className="text-xs text-muted-foreground" data-testid="bay-dec-cut">{tr("live.bay.dec.cut")}</p> : null}
      {lv && atMost ? <p role="status" className="text-xs text-muted-foreground" data-testid="bay-dec-atmost">{tr("live.bay.dec.atMost")}</p> : null}
      <p className="text-xs text-muted-foreground" data-testid="bay-dec-note">{tr(model.counts ? "live.funnel.note" : "live.funnel.note.feed")}</p>
    </Bay>
  );
}

function AgentBay({ model, plans, t }: { model: Model; plans: Plan[]; t: number }) {
  const st = model.stations.agent;
  // Con el agente apagado el documento del día trae `agent_day` a cero y sus controles «previsto»
  // (`agent_disabled`): ni «en espera» ni investigaciones de hoy, que dirían que está funcionando.
  if (!model.agentDay || st.st === "planned") {
    const lim = agentLimits();
    return (
      <Bay id="bay-ag" title={tr("live.agent.title")}>
        <div>
          <StatePill st={st.st} />
        </div>
        {/* Con documento, la evidencia de la estación es un código de la API, no una frase. */}
        {model.agentDay ? null : <p className="text-xs text-muted-foreground">{st.ev}</p>}
        <p className="text-xs text-muted-foreground">
          {rt("live.agent.tools.label", { tools: () => AGENT_TOOLS.map((x, i) => <span key={x}>{i ? tr("live.agent.tools.and") : ""}<code className="font-mono">{x}</code></span>) }, { steps: lim.steps, usd: lim.usd })}
        </p>
      </Bay>
    );
  }
  const busy = plans.find((p) => phaseAt(p, t) === "agent");
  const queue = plans.filter((p) => phaseAt(p, t) === "queue").length;
  const a = busy?.track.agent;
  const d = model.agentDay;
  return (
    <Bay id="bay-ag" title={tr("live.agent.title")} chip={busy ? tr("live.agent.busy") : queue ? tr("live.agent.queue", { n: String(queue) }) : tr("live.agent.idle")}>
      {busy && a ? (
        <>
          <div className="font-mono text-[12.5px] font-semibold">{busy.track.id} <Lv lv={busy.track.rulesLevel} /></div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">{tr("live.agent.steps", { n: String(a.steps), max: String(a.max_steps) })}</div>
            <div className="grid grid-cols-12 gap-[3px]" aria-hidden="true">
              {Array.from({ length: a.max_steps }, (_, i) => <i key={i} className={cn("h-1.5 rounded-sm border", i < a.steps ? "border-signal bg-signal" : "bg-surface-2")} />)}
            </div>
          </div>
          {/* Sin registro único de llamadas no hay orden de pasos: recuento por tipo (ADR-0029). */}
          <p className="text-[12.5px]">
            {tr("live.agent.reads", { r: tp("live.agent.record", a.fetched.record), a: tp("live.agent.advisory", a.fetched.advisory), c: tp("live.agent.code", a.fetched.code) })}
            {a.blocked_urls ? ` ${tr("live.agent.blocked.n", { n: String(a.blocked_urls) })}` : ""}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          {tr("live.agent.none")}
          {queue ? ` ${tr("live.agent.none.queue", { n: String(queue) })}` : ""}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[12.5px]">
        <dt className="text-muted-foreground">{tr("live.agent.today")}</dt><dd className="text-right tabular-nums">{d.investigations}</dd>
        <dt className="text-muted-foreground">{tr("live.agent.cost")}</dt><dd className="text-right tabular-nums">{tr("live.agent.cost.value", { cost: fmtUsd(d.cost_usd), cap: fmtUsd(d.cap_usd) })}</dd>
        <dt className="text-muted-foreground">{tr("live.agent.blocked")}</dt><dd className="text-right tabular-nums">{d.blocked_downgrades}</dd>
      </dl>
    </Bay>
  );
}

function LogBay({ model, t }: { model: Model; t: number }) {
  const shown: LogEvent[] = model.events.filter((e) => e.t <= t).slice(-9).reverse();
  return (
    <Bay id="bay-log" title={tr("live.log.title")} chip={tr("live.log.caption")}>
      {shown.length ? (
        <ol className="grid gap-1 text-[12.5px]" aria-live="polite" aria-relevant="additions" data-testid="control-log">
          {shown.map((e, i) => (
            <li key={`${e.t}-${e.ctl}-${i}`} className="grid grid-cols-[40px_62px_minmax(0,1fr)] gap-1.5">
              <time className="font-mono text-[11.5px] text-muted-foreground tabular-nums">{clockOf(model, e.t)}</time>
              <span className="font-mono text-[11.5px] font-semibold" style={{ color: stateColor(e.st) }}>{e.ctl}</span>
              <span>{e.txt}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">{model.flow === "ok" ? tr("live.log.empty") : tr("live.log.noFlow")}</p>
      )}
    </Bay>
  );
}
