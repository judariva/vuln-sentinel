import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { getAlertsLatest, getAllChanges, getChangesHead, getTodayFlow, getVuln } from "@/api/client";
import type { ChangeEntry, VulnRecord } from "@/api/types";
import { FlowSection } from "@/charts/FlowSection";
import { GLYPH, IsoScene, stateColor, type IsoSceneHandle } from "@/components/live/IsoScene";
import { LoadError, Loading } from "@/components/States";
import { Button } from "@/components/ui/button";
import { buildModel, type FlowInput, type HeadInput, type LogEvent, type Model } from "@/engine/adapter";
import { AGENT_LIMITS, AGENT_TOOLS, STATE_LONG, STATE_TEXT, STATIONS, type StationKey } from "@/engine/catalog";
import type { ControlState, TodayFlow } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import { useReplay } from "@/engine/player";
import { afterLoadIdle } from "@/lib/capabilities";
import { scenesAllowed } from "@/home/useScenes";
import { phaseAt, plan, type Plan } from "@/engine/sim";
import { exampleFlow, type ExampleSolution } from "@/fixtures/todayFlow";
import { useApi } from "@/hooks/useApi";
import { INHERITED, liveText, solutionFromRecord, topItems, visibleTop, whyText, type Solution, type Tone, type TopItem } from "@/lib/live";
import { summarizeToday, type TodaySummary } from "@/lib/today";
import { cn } from "@/lib/utils";
import { PATHS } from "@/routes";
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
 */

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
  /** Nivel actual de cada CVE con cambios hoy en el feed completo (para los recuentos sin documento). */
  dayLevels: { counts: Record<"A" | "B" | "C" | "none", number>; total: number; complete: boolean } | null;
  example: Record<string, ExampleSolution> | null;
  /** B · pulso de 24 h: del feed completo (la misma petición que `dayLevels`) o, en el ejemplo, del documento. */
  pulse: Pulse | null;
}

function dayLevels(generatedAt: string, entries: ChangeEntry[], complete: boolean): LiveData["dayLevels"] {
  const day = generatedAt.slice(0, 10);
  const last = new Map<string, ChangeEntry>();
  for (const e of entries) if (e.modified.startsWith(day) && (last.get(e.id)?.modified ?? "") <= e.modified) last.set(e.id, e);
  const counts = { A: 0, B: 0, C: 0, none: 0 };
  for (const e of last.values()) counts[e.level === "A" || e.level === "B" || e.level === "C" ? e.level : "none"]++;
  return { counts, total: last.size, complete };
}

async function loadReal(signal: AbortSignal): Promise<LiveData> {
  const [flow, head, alerts, all] = await Promise.all([
    getTodayFlow(signal),
    getChangesHead(signal).then((h): HeadInput => ({ status: "ok", ...h })).catch((): HeadInput => ({ status: "error" })),
    Promise.all([getAllChanges("alerts", signal), getAlertsLatest(signal)])
      .then(([c, l]) => summarizeToday(c.generatedAt || l.generated_at, c.entries, l.alerts))
      .catch(() => null),
    getAllChanges("all", signal)
      .then((r) => ({ levels: dayLevels(r.generatedAt, r.entries, r.complete), pulse: pulseFromFeed(r.generatedAt, r.entries, r.complete) }))
      .catch(() => null),
  ]);
  if (signal.aborted) throw new DOMException("abortado", "AbortError");
  return { flow, flowDoc: flow.status === "ok" ? flow.doc : null, head, summary: alerts, dayLevels: all?.levels ?? null, example: null, pulse: all?.pulse ?? null };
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
    </section>
  );
}

function LiveHeader({ example, onTour }: { example: boolean; onTour: () => void }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
      <div>
        <h1 id="vivo-titulo" className="text-2xl font-semibold tracking-tight">
          Hoy en vivo
        </h1>
        <p className="max-w-[70ch] text-muted-foreground">
          Las CVE pasan por las fuentes, las reglas y la firma. Puedes ver el estado de cada control y las alertas que requieren atención.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onTour}>
          Recorrido (5 pasos)
        </Button>
        {example ? null : (
          <Button variant="outline" size="sm" asChild>
            <Link to={`${PATHS.live}?ejemplo`}>Ver con datos de ejemplo</Link>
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
  if (data.dayLevels) return funnelFromFeed(data.dayLevels.total, data.dayLevels.counts);
  return funnelSimulated();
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
        Cargando la escena…
      </span>
    </div>
  );
  return (
    <ChartFrame
      id="embudo"
      className={FRAME_BARE}
      title="Embudo del día"
      data={
        k.via === "flow"
          ? "Recuento por etapa y alertas por nivel, del documento del día."
          : k.via === "feed"
            ? "CVE revisadas hoy y su nivel, del feed completo. Las etapas intermedias no salen por esta vía."
            : "No responden las fuentes. Se muestran datos de ejemplo."
      }
      source={example ? "fixtures/todayFlow.ts" : k.via === "flow" ? "/v1/today/flow.json" : k.via === "feed" ? "/v1/feed/all/changes" : "—"}
      status={status}
      missing={status === "simulated" ? "recuento por etapa del día (/v1/today/flow.json)" : undefined}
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
            {k.stages.filter((s) => !s.hidden).map((s) => (
              <li key={s.label}>
                <strong>{formatCount(s.n)}</strong> <span className="text-muted-foreground">{s.label}</span>
              </li>
            ))}
            <li className="pt-2">
              {(["A", "B", "C"] as const).map((l) => (
                <span key={l} className="mx-2">
                  {l} <strong>{formatCount(k.out[l])}</strong>
                </span>
              ))}
            </li>
          </ol>
        </div>
      ) : (
        waiting
      )}
      <DataTable
        caption="Recuento por etapa del embudo del día"
        head={["Etapa", "Avisos", "Dato"]}
        rows={[
          ...k.stages.flatMap((s, i) => (s.hidden ? [] : [[s.label, formatCount(s.n), k.via === "simulated" ? "ejemplo" : k.simulatedStages.includes(i) ? "simulado" : "real"]])),
          ...(["A", "B", "C"] as const).map((l) => [`Nivel ${l}`, formatCount(k.out[l]), k.via === "simulated" ? "ejemplo" : "real"]),
        ]}
      />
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
        title="Latido de las fuentes"
        data={
          beat?.via === "flow"
            ? beat.simulatedRuns
              ? "Estado de cada fuente y sus tramos sin respuesta. La hora y el volumen de cada lectura, simulados."
              : "Cada lectura de cada fuente, con su hora y lo que trajo, y los tramos sin respuesta."
            : "Estado actual de cada fuente y desde cuándo. Las lecturas, simuladas."
        }
        source={example ? "fixtures/todayFlow.ts" : beat?.via === "flow" ? "/v1/today/flow.json" : "/v1/feed/all/changes (cabeza)"}
        status={example ? "example" : "real"}
        missing={beat?.simulatedRuns ? "source_runs" : undefined}
      >
        {beat ? (
          <div className="space-y-2">
            <SourceBeat data={beat} />
            <ul className="sr-only">
              {beat.rows.map((b) => (
                <li key={b.name}>
                  {b.name}: {b.ok ? "OK" : `${b.status}, desconocido`}
                  {b.downSince ? ` desde las ${hhmmUtc(b.downSince)}` : ""}
                  {b.down.length ? `; ${b.down.length} tramo(s) sin respuesta en el periodo` : ""}
                </li>
              ))}
            </ul>
            <DataTable
              caption="Estado de cada fuente"
              head={["Fuente", "Estado", "Tramos sin respuesta", "Lecturas"]}
              rows={beat.rows.map((b) => [b.name, b.ok ? "OK" : `${b.status} (desconocido)`, String(b.down.length), b.runs ? String(b.runs.length) : "simulado"])}
            />
          </div>
        ) : (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>No se pudo leer el estado de las fuentes: no sabemos si hay novedades.
          </p>
        )}
      </ChartFrame>
      <ChartFrame
        id="pulso"
        className={FRAME_BARE}
        title="Pulso de las 24 horas"
        data={
          data.pulse?.via === "flow"
            ? "CVE revisadas en cada hora del día (UTC) y las que acabaron en alerta."
            : "CVE con cambios en cada hora del día (UTC) en el feed completo, y las que tenían nivel."
        }
        source={example ? "fixtures/todayFlow.ts" : (data.pulse?.source ?? "/v1/feed/all/changes")}
        status={example ? "example" : "real"}
      >
        {clock ? (
          <div className="space-y-2">
            <Clock24 data={clock} />
            <p className="text-xs text-muted-foreground" data-testid="pulse-summary">
              {formatCount(clock.total)} avisos y {formatCount(clock.levels.A + clock.levels.B + clock.levels.C)} con nivel A, B o C el {clock.day} (UTC). El reloj enseña
              las últimas 24 h, con «ahora» arriba; las horas sin dato (antes de las 00:00 UTC), en discontinuo.
              {clock.complete ? "" : " La vía no se leyó entera: las cifras son un mínimo."}
            </p>
            <DataTable
              caption="Avisos y alertas por hora, últimas 24 horas"
              head={["Hora (UTC)", "Avisos", "Alertas"]}
              rows={clock.slots.map((s) => [
                `${String(s.hour).padStart(2, "0")} h`,
                s.v === null ? "sin dato" : formatCount(s.v),
                s.v === null ? "—" : clock.windowAlerts.filter((a) => a.hour === s.hour).map((a) => `${a.level} ${a.id}`).join(", ") || "—",
              ])}
            />
          </div>
        ) : (
          <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
            <span aria-hidden="true">! </span>No se pudo leer el feed completo: no sabemos cómo va el día.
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
    <span aria-label={l === "none" ? "sin alerta" : `nivel ${l}`} className={cn("inline-grid min-w-[18px] place-items-center rounded px-1 text-[11.5px] font-extrabold", levelClass[l], className)}>
      {l === "none" ? "—" : l}
    </span>
  );
}

const toneColor: Record<Tone, string> = { signal: "var(--signal)", muted: "var(--muted-foreground)", active: "var(--state-active)" };
const hhmm = (iso: string) => iso.slice(11, 16);
const clockOf = (model: Model, t: number) => hhmm(new Date(model.windowStart + t * 60_000).toISOString());
const fmtUsd = (n: number) => n.toFixed(2).replace(".", ",");
const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

function SolutionLine({ sol, short }: { sol: Solution | "error" | undefined; short?: boolean }) {
  if (sol === undefined) return <span className="text-muted-foreground">Buscando la versión corregida en su registro…</span>;
  if (sol === "error") return <span className="text-muted-foreground">No se pudo leer su registro: abre la ficha.</span>;
  if (sol.fix) {
    return short ? (
      <span>
        Actualiza{sol.product ? <> <b>{sol.product}</b></> : null} a <b>{sol.fix}</b>
      </span>
    ) : (
      <span>
        Actualiza {sol.product ? <b>{sol.product}</b> : "el producto"} a <b>{sol.fix}</b> o posterior.
      </span>
    );
  }
  if (sol.mitigation) return short ? <span>Sin versión corregida · <b>Mientras tanto</b></span> : <span>Mientras tanto: {sol.mitigation}</span>;
  return <span className="text-muted-foreground">El registro no trae versión corregida. Sigue el aviso del fabricante.</span>;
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
  const ranked = useMemo(() => topItems(model, data.summary, data.flowDoc?.cves), [model, data.summary, data.flowDoc]);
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
    ? `repetición ×60 de las últimas 2 h · ${clockOf(model, t)} UTC`
    : model.asOf
      ? `datos de las ${hhmm(model.asOf)} UTC · sin documento del día no hay recorrido que repetir`
      : "sin datos de hora";

  return (
    <>
      {data.flow.status !== "ok" ? <FlowNotice flow={data.flow} /> : null}

      <FunnelSection data={data} />

      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card aria-label="Tubería de hoy, control a control" className="relative overflow-hidden">
          {/* En móvil va encima de la escena, en flujo; desde `sm`, flotando sobre ella. */}
          <div className="flex flex-wrap justify-between gap-2 px-3.5 pt-3 text-[12.5px] text-muted-foreground sm:pointer-events-none sm:absolute sm:inset-x-3.5 sm:top-3 sm:p-0">
            <span className="inline-flex items-center gap-2 rounded-full border bg-surface-2 px-3 py-1">
              <span className="size-2 rounded-full bg-signal" aria-hidden="true" />
              <span data-testid="live-clock">{timeLabel}</span>
            </span>
            <span className="pointer-events-auto flex items-center gap-1.5">
              {data.example ? <span className="rounded-full border border-dashed border-muted-foreground px-2" data-testid="example-tag">Datos de ejemplo</span> : null}
              {animated && !reduced ? (
                <Button variant="outline" size="sm" aria-pressed={replay.paused} onClick={replay.toggle}>
                  {replay.paused ? "Seguir" : "Pausar"}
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
            Lo que importa hoy <span className="text-xs font-normal text-muted-foreground">De A a C, y lo más reciente primero.</span>
          </h2>
          <TopList model={model} items={top} planById={planById} t={t} follow={follow} summaryOk={data.flow.status === "ok" || data.summary !== null} anyToday={ranked.length > 0}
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
              <p className="text-xs text-muted-foreground">Pulsa una CVE para ver qué hacer. Pulsa un control para ver su estado y su prueba.</p>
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
        <span>
          {data.example ? "Datos de ejemplo con la forma de " : "Fuente: "}
          <code className="font-mono">/v1/today/flow.json</code> (ADR-0029){data.example ? "" : ", cabeza del índice del feed y registros firmados"}
        </span>
        <span>Controles e IDs: <code className="font-mono">docs/architecture/architecture.yaml</code> · proyección isométrica inspirada en SIMULAB (KAPRI LAB, MIT)</span>
      </p>
    </>
  );
}

function FlowNotice({ flow }: { flow: FlowInput }) {
  const text =
    flow.status === "absent"
      ? "La API todavía no publica el documento del día. Aquí solo sale lo real que ya existe: estado de las fuentes, alertas del día y su versión corregida. Agente, citas y firma salen como «previsto»."
      : "No se pudo leer el documento del día: lo que depende de él sale como «sin datos», nunca como un día tranquilo.";
  return (
    <p role="note" className="rounded-lg border border-dashed px-3 py-2 text-[13px] text-muted-foreground" data-testid="flow-notice" data-flow={flow.status}>
      {text}
    </p>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 pb-3 text-[12.5px] text-muted-foreground">
      <span>Estado de cada control:</span>
      {(["active", "blocked", "degraded", "planned"] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <StatePill st={s} /> {STATE_LONG[s]}
        </span>
      ))}
      <span>· sin dato no hay «activo»</span>
      <span>Lo previsto sale en gris discontinuo.</span>
    </div>
  );
}

function TopList({ model, items, planById, t, follow, onPick, solutionOf, summaryOk, anyToday }: {
  model: Model; items: TopItem[]; planById: Map<string, Plan>; t: number; follow: string | null; onPick: (id: string) => void;
  solutionOf: (id: string) => Solution | "error" | undefined; summaryOk: boolean; anyToday: boolean;
}) {
  const { pathname, search } = useLocation();
  const from = `${pathname}${search}`;
  if (!summaryOk) return <p className="text-xs text-muted-foreground">No se pudo leer el feed de alertas: no sabemos qué pide actuar hoy.</p>;
  if (!items.length) {
    return (
      <p className="text-xs text-muted-foreground">
        {anyToday ? "Aún nada con nivel en este momento de la repetición." : "Hoy no hay ninguna CVE con nivel A, B o C."}
      </p>
    );
  }
  return (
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
              <Link to={`${PATHS.detail}/${encodeURIComponent(it.id)}`} state={{ from }} className="inline-flex min-h-6 items-center justify-self-start font-mono text-[12.5px] font-semibold underline underline-offset-4">
                {it.id}
                <span className="sr-only">: ficha</span>
              </Link>
            )}
            <button type="button" aria-pressed={follow === it.id} onClick={() => onPick(it.id)} className="col-start-2 grid w-full gap-y-1 text-left">
              <span className="sr-only">{it.id}: ver su camino. </span>
              <span className="text-[12.5px]" style={{ color: toneColor[tone] }}>{lt}</span>
              <SolutionLine sol={solutionOf(it.id)} short />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function CveDetail({ item, plan, model, t, sol, record }: { item?: TopItem; plan?: Plan; model: Model; t: number; sol: Solution | "error" | undefined; record?: VulnRecord | "error" }) {
  if (!item) return null;
  const steps: [string, ReactNode, boolean][] = [];
  if (plan) {
    const c = plan.track, a = c.agent, at = (x: number) => clockOf(model, x);
    steps.push([at(c.tObs), <>Entra por {c.source}{c.late ? " (con retraso: la fuente estuvo sin datos)" : ""}</>, c.tObs > t]);
    steps.push([at(plan.tRules), <>Reglas: nivel <Lv lv={c.rulesLevel} /> · <code className="font-mono text-[11.5px]">{c.reason[0]}</code></>, plan.tRules > t]);
    if (a && c.tStart !== null && c.tEnd !== null) {
      steps.push([at(c.tStart), <>El agente lee con <code className="font-mono text-[11.5px]">fetch_url</code> (solo GET, dominios permitidos): {a.fetched.record} registro, {a.fetched.advisory} aviso, {a.fetched.code} código{a.blocked_urls ? `; ${a.blocked_urls} host fuera de la lista, bloqueado (CTL-004)` : ""}. {a.steps} de {a.max_steps} pasos</>, c.tStart > t]);
      if (c.outcome !== "humano") {
        steps.push([at(c.tEnd), <>Expediente con esquema válido (CTL-022); {a.claims_accepted} de {a.claims_accepted + a.claims_rejected} citas verificadas (CTL-002)</>, c.tEnd > t]);
      }
      steps.push([at(c.tEnd), c.outcome === "bloqueada" ? <>La IA propone {a.proposed} · nivel final <Lv lv={c.final} /></> : c.outcome === "sube" ? <>Exploit verificado (E5) · nivel final <Lv lv={c.final} /></> : c.outcome === "humano" ? <>Tope de pasos alcanzado: pasa a revisión humana</> : <>Confirma <Lv lv={c.final} /></>, c.tEnd > t]);
    }
    if (plan.pub !== null) steps.push([at(plan.pub), <>Firmada en la publicación de las {at(plan.pub)} (CTL-014)</>, plan.pub > t]);
  } else if (record && record !== "error") {
    // Sin documento del día: su historial de nivel, del registro firmado (hechos con hora).
    for (const h of record.database_specific.vuln_sentinel.level_history) {
      steps.push([hhmm(h.at), <>Nivel {h.from} → <Lv lv={h.level} /> · <code className="font-mono text-[11.5px]">{h.reason[0]}</code>{h.decided_by ? ` · ${h.decided_by}` : ""}</>, false]);
    }
  }
  return (
    <>
      <h3 className="text-xs font-semibold text-muted-foreground">{item.id}</h3>
      <p><b>Qué hacer.</b> <SolutionLine sol={sol} /></p>
      <p><b>Por qué es {item.level}.</b> {whyText(item.level, item.reason.includes(INHERITED) ? item.reason : plan ? plan.track.reason : item.reason.length ? item.reason : record && record !== "error" ? record.database_specific.vuln_sentinel.level_reason : [], item.outcome)}</p>
      {steps.length ? (
        <>
          <h3 className="text-xs font-semibold text-muted-foreground">{plan ? "Su camino hoy" : "Su historial de nivel"}</h3>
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
          <Link className="underline underline-offset-4" to={`${PATHS.detail}/${encodeURIComponent(item.id)}`} state={{ from: PATHS.live }}>Ficha completa: productos, rangos y fuentes</Link>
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
      <h3 className="text-xs font-semibold text-muted-foreground">{info.ctl.join(" · ")} · frena {info.thr.join(" · ")}</h3>
      <p className="text-[15px] font-semibold">{info.title}</p>
      <div><StatePill st={s.st} n={s.n} /></div>
      <p className="text-xs text-muted-foreground">{s.ev}</p>
      <p><b>Qué hace.</b> {info.does}</p>
      <p><b>Qué frena.</b> {info.threat}.</p>
      <p><b>Último evento.</b> {last ? `${clockOf(model, last.t)} · ${last.txt}` : "Ninguno en esta ventana."}</p>
      <p><b>Prueba.</b> {info.proof.map((p, i) => <span key={p}>{i ? ", " : ""}<code className="font-mono text-[11.5px]">{p}</code></span>)}</p>
      {info.validation ? (
        <>
          <h3 className="text-xs font-semibold text-muted-foreground">Cómo se valida lo que dice la IA, en orden</h3>
          <ol className="grid gap-1.5">
            {info.validation.map(([h, tx, id], i) => (
              <li key={h} className="grid grid-cols-[22px_minmax(0,1fr)] gap-2">
                <span className="font-mono text-[11.5px] text-muted-foreground">{i + 1}</span>
                <span><b>{h}.</b> {tx} <code className="font-mono text-[11.5px]">{id}</code></span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {info.statics.map(([id, tx]) => (
        <p key={id}><code className="font-mono text-[11.5px]">{id}</code> {tx} <span className="text-xs text-muted-foreground">(control fijo, sin estado)</span></p>
      ))}
      <div><Button variant="outline" size="sm" onClick={onClose}>Cerrar</Button></div>
    </>
  );
}

const TOUR: [string, string][] = [
  ["Entrada", "Las CVE llegan de fuentes públicas. Si una no responde, sale «sin datos» y nunca se toma por un día tranquilo."],
  ["Reglas", "Reglas fijas y públicas deciden el nivel. Sin IA."],
  ["Agente acotado", "El agente investiga candidatas a B y C. Lee el código sin ejecutarlo. Un verificador comprueba cada cita."],
  ["Firma", "Todo lo publicado va firmado con una clave que la API no tiene. Cualquiera puede comprobarlo."],
  ["Lo previsto se ve como previsto", "Lo previsto sale en gris discontinuo."],
];

function Tour({ step, onNext, onSkip }: { step: number; onNext: () => void; onSkip: () => void }) {
  const [h, tx] = TOUR[step];
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus({ preventScroll: true }), [step]);
  return (
    <>
      <h3 className="text-xs font-semibold text-muted-foreground">Recorrido · {step + 1} de {TOUR.length}</h3>
      <p className="text-[15px] font-semibold">{h}</p>
      <p>{tx}</p>
      <div className="flex gap-2">
        <Button ref={next} variant="outline" size="sm" onClick={onNext}>{step === TOUR.length - 1 ? "Terminar" : "Siguiente"}</Button>
        <Button variant="ghost" size="sm" onClick={onSkip}>Saltar</Button>
      </div>
    </>
  );
}

// -- tarjetas -----------------------------------------------------------------------------------

function Bay({ title, chip, children, id }: { title: string; chip?: ReactNode; children: ReactNode; id: string }) {
  return (
    <Card aria-labelledby={id} className="grid content-start gap-2.5 px-4 py-3.5">
      <h2 id={id} className="flex items-center justify-between gap-2 text-sm font-semibold">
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
    <Bay id="bay-in" title="Entrada" chip={model.asOf ? `${hhmm(model.asOf)} UTC` : undefined}>
      <div className="text-[34px] leading-none font-semibold tabular-nums" data-testid="bay-ingested">
        {total === null ? "—" : `${complete ? "" : "al menos "}${total}`}
        <small className="ml-1 text-sm font-normal text-muted-foreground">CVE hoy</small>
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
                <span className="text-right whitespace-nowrap tabular-nums" style={down ? { color: stateColor("degraded") } : undefined}>{down ? (s.status.toLowerCase() === "partial" ? "PAR" : "SIN DATOS") : per ? per[i] : "OK"}</span>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs" style={{ color: stateColor("degraded") }}>Estado de las fuentes desconocido.</p>
      )}
      {per ? null : <p className="text-xs text-muted-foreground">Sin documento del día no hay recuento por fuente: solo su estado.</p>}
    </Bay>
  );
}

function DecisionsBay({ model, data }: { model: Model; data: LiveData }) {
  const lv = model.counts ?? data.dayLevels?.counts ?? null;
  return (
    <Bay id="bay-dec" title="Decisiones" chip={lv ? `${lv.A + lv.B + lv.C} alertas` : undefined}>
      {lv ? (
        <div className="grid grid-cols-4 gap-1.5" data-testid="bay-levels">
          {(["A", "B", "C", "none"] as const).map((l) => (
            <div key={l} className="grid justify-items-center gap-1 rounded-lg bg-surface-2 px-1 py-2 text-center">
              <Lv lv={l} />
              <b className="text-2xl leading-none tabular-nums">{lv[l]}</b>
              {l === "none" ? <span className="text-[11px] leading-tight text-muted-foreground">solo feed</span> : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No se pudieron leer los niveles del día.</p>
      )}
      <p className="text-xs text-muted-foreground">Toda CVE entra en el feed; solo A, B y C avisan.</p>
    </Bay>
  );
}

function AgentBay({ model, plans, t }: { model: Model; plans: Plan[]; t: number }) {
  const st = model.stations.agent;
  if (!model.agentDay) {
    return (
      <Bay id="bay-ag" title="Agente investigador">
        <div>
          <StatePill st={st.st} />
        </div>
        <p className="text-xs text-muted-foreground">{st.ev}</p>
        <p className="text-xs text-muted-foreground">Herramientas: {AGENT_TOOLS.map((x, i) => <span key={x}>{i ? " y " : ""}<code className="font-mono">{x}</code></span>)}. Topes: {AGENT_LIMITS.steps} pasos y {AGENT_LIMITS.usdDay} USD al día.</p>
      </Bay>
    );
  }
  const busy = plans.find((p) => phaseAt(p, t) === "agent");
  const queue = plans.filter((p) => phaseAt(p, t) === "queue").length;
  const a = busy?.track.agent;
  const d = model.agentDay;
  return (
    <Bay id="bay-ag" title="Agente investigador" chip={busy ? "investiga" : queue ? `${queue} en cola` : "en espera"}>
      {busy && a ? (
        <>
          <div className="font-mono text-[12.5px] font-semibold">{busy.track.id} <Lv lv={busy.track.rulesLevel} /></div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">{a.steps} pasos de {a.max_steps} (tope)</div>
            <div className="grid grid-cols-12 gap-[3px]" aria-hidden="true">
              {Array.from({ length: a.max_steps }, (_, i) => <i key={i} className={cn("h-1.5 rounded-sm border", i < a.steps ? "border-signal bg-signal" : "bg-surface-2")} />)}
            </div>
          </div>
          {/* Sin registro único de llamadas no hay orden de pasos: recuento por tipo (ADR-0029). */}
          <p className="text-[12.5px]">
            Leyó {plural(a.fetched.record, "registro", "registros")}, {plural(a.fetched.advisory, "aviso", "avisos")} y {plural(a.fetched.code, "fichero de código", "ficheros de código")} (se leen, no se ejecutan).
            {a.blocked_urls ? ` ${a.blocked_urls} bloqueada (CTL-004).` : ""}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Sin investigación en curso en este momento de la repetición.{queue ? ` ${queue} en cola.` : ""}</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[12.5px]">
        <dt className="text-muted-foreground">Investigaciones hoy</dt><dd className="text-right tabular-nums">{d.investigations}</dd>
        <dt className="text-muted-foreground">Coste hoy</dt><dd className="text-right tabular-nums">{fmtUsd(d.cost_usd)} de {fmtUsd(d.cap_usd)} USD</dd>
        <dt className="text-muted-foreground">Bajadas bloqueadas</dt><dd className="text-right tabular-nums">{d.blocked_downgrades}</dd>
      </dl>
    </Bay>
  );
}

function LogBay({ model, t }: { model: Model; t: number }) {
  const shown: LogEvent[] = model.events.filter((e) => e.t <= t).slice(-9).reverse();
  return (
    <Bay id="bay-log" title="Registro de controles" chip="Hora · control · qué hizo">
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
        <p className="text-xs text-muted-foreground">
          {model.flow === "ok" ? "Ningún evento todavía en esta ventana." : "Sin documento del día no hay registro de controles: solo se publican hechos con dato."}
        </p>
      )}
    </Bay>
  );
}
