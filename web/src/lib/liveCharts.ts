import type { TodayFlow } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import { t } from "@/i18n";
import "@/i18n/live";
import { discardCounts, sourceRuns } from "./flow11";
import { flowLevels, withdrawnOfFlow } from "./today";
import { SOURCE_RUNS_MAX } from "./sourcesHealth";
import type { Pulse } from "./pulse";

/**
 * Datos de los gráficos de En vivo (VS-FRONT-5, tramo 4): K (embudo 3D), J (latido de las fuentes)
 * y B (reloj de 24 h). Regla D-6: los totales del día salen SOLO de `flow.json` (`counts`,
 * `discard_counts`); sin documento del día, del feed completo, y cada gráfico dice su vía.
 *
 * Lo que falta en la API sale con el comportamiento de la demo aprobada y `simulated: true`.
 */

type Lv = "A" | "B" | "C";

// -- K · embudo ------------------------------------------------------------------------------------

export interface FunnelStage {
  n: number;
  label: string;
  /** Anillo sin etapa propia (la vía no la da con la misma definición): sin rótulo ni fila. */
  hidden?: boolean;
}

export interface FunnelK {
  via: "flow" | "feed" | "simulated";
  /** Los cuatro anillos, de arriba abajo. */
  stages: [FunnelStage, FunnelStage, FunnelStage, FunnelStage];
  out: Record<Lv, number>;
  /** Anillos cuyo recuento no da la API (sale el de la demo). */
  simulatedStages: number[];
  /** Fracción que sale despedida en cada anillo (1, 2 y 3), de los recuentos. */
  drop: [number, number, number];
  /** Reparto de los que llegan abajo entre A, B y C. */
  split: Record<Lv, number>;
  /**
   * Las cifras reales son un mínimo: el feed completo no se leyó entero (`complete: false`). Quien
   * pinta pone «al menos» y, en un cero, «Sin datos».
   */
  partial?: boolean;
  /**
   * VS-DATA-3C: documento 1.2.0 con la lista recortada. Todo menos la primera etapa (las que entran)
   * es una cota superior: puede incluir retiradas que no salen en la lista. Quien pinta pone «como
   * mucho n».
   */
  atMost?: boolean;
}

/** Los de la demo aprobada: 1.180 → 412 → 38 → 6, y 2 · 2 · 2. */
const DEMO_STAGES = [1180, 412, 38, 6];
const DEMO_OUT: Record<Lv, number> = { A: 2, B: 2, C: 2 };

function dropOf(a: number, b: number): number {
  if (a <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - b / a));
}

function finish(via: FunnelK["via"], n: number[], labels: string[], out: Record<Lv, number>, simulatedStages: number[], hidden: number[] = []): FunnelK {
  const tot = out.A + out.B + out.C;
  return {
    via,
    stages: n.map((x, i) => (hidden.includes(i) ? { n: x, label: labels[i], hidden: true } : { n: x, label: labels[i] })) as FunnelK["stages"],
    out,
    simulatedStages,
    drop: [dropOf(n[0], n[1]), dropOf(n[1], n[2]), dropOf(n[2], n[3])],
    split: tot ? { A: out.A / tot, B: out.B / tot, C: out.C / tot } : { A: 1 / 3, B: 1 / 3, C: 1 / 3 },
  };
}

/**
 * Del documento del día. Con `discard_counts` (1.1.0), los anillos de la demo: entran · traen
 * producto y versión · afectan a algo expuesto · piden actuar. Es una partición de `ingested` con una
 * sola definición (el nivel final guardado), así que el embudo nunca crece.
 *
 * Sin ellos (1.0.0): entran · elegibles · piden actuar. La etapa «candidatas» (`counts.candidates`)
 * se deja fuera (C-1): cuenta las que van al agente y no incluye las A de las reglas, así que
 * «piden actuar» podía salir mayor que ella. Su anillo queda sin rótulo y deja pasar a todos.
 */
export function funnelFromFlow(doc: TodayFlow): FunnelK {
  const c = doc.counts;
  // Retiradas con nivel (1.2.0): fuera de A, B y C y de «piden actuar»; se quedan como «retirada»
  // (`rejected`). Con 1.1.0, `w` es null y todo sale como hasta ahora.
  const w = withdrawnOfFlow(doc);
  const out = w ? { A: c.A - w.byLevel.A, B: c.B - w.byLevel.B, C: c.C - w.byLevel.C } : { A: c.A, B: c.B, C: c.C };
  const d0 = discardCounts(doc);
  // Un `alerted` menor que las retiradas con nivel no cuadra: sin desglose (nunca un negativo).
  const d = d0 && w ? (d0.alerted >= w.total ? { ...d0, alerted: d0.alerted - w.total, rejected: d0.rejected + w.total } : null) : d0;
  const bound = (k: FunnelK): FunnelK => (w && !w.exact ? { ...k, atMost: true } : k);
  if (d) {
    const ingested = doc.counts.ingested;
    const withProduct = Math.max(0, ingested - d.rejected - d.not_eligible_baseline - d.not_eligible_old - d.no_product);
    const exposed = Math.max(0, withProduct - d.not_exposed);
    return bound(finish("flow", [ingested, withProduct, exposed, d.alerted], stageLabels(), out, []));
  }
  const alerted = out.A + out.B + out.C;
  return bound(finish("flow", [c.ingested, c.eligible, c.eligible, alerted], [t("live.in.reviewed"), t("live.funnel.eligible"), "", t("live.funnel.act")], out, [], [2]));
}

/**
 * Sin documento del día: el total y los niveles del feed completo (reales); los dos anillos del
 * medio no los da esta vía y salen con la proporción de la demo, rotulados «simulado».
 *
 * El último anillo cuenta CVE **con nivel** A, B o C, no alertas (ADR-0038): en `all` una CVE de la
 * carga inicial tiene nivel y no alerta. Por eso se rotula «con nivel A, B o C» y no «piden actuar»,
 * y sigue cuadrando con el reparto por nivel de abajo, que sale del mismo feed.
 */
export function funnelFromFeed(total: number, levels: Record<Lv, number>, complete = true): FunnelK {
  const leveled = levels.A + levels.B + levels.C;
  const mid1 = Math.max(leveled, Math.round((total * DEMO_STAGES[1]) / DEMO_STAGES[0]));
  const mid2 = Math.max(leveled, Math.min(mid1, Math.round((total * DEMO_STAGES[2]) / DEMO_STAGES[0])));
  const labels = stageLabels();
  labels[0] = t("live.in.changed");
  labels[3] = t("live.funnel.leveled");
  const out = finish("feed", [total, mid1, mid2, leveled], labels, levels, [1, 2]);
  return complete ? out : { ...out, partial: true };
}

/** Sin ningún dato: la demo entera, rotulada «simulado». */
export function funnelSimulated(): FunnelK {
  return finish("simulated", DEMO_STAGES, stageLabels(), DEMO_OUT, [0, 1, 2, 3]);
}

/** Rótulos de los cuatro anillos, en el idioma activo. */
function stageLabels(): string[] {
  return [t("live.in.reviewed"), t("live.funnel.product"), t("live.funnel.exposed"), t("live.funnel.act")];
}

// -- J · latido de las fuentes ---------------------------------------------------------------------

export interface BeatRow {
  name: string;
  /** Estado actual, de la API. */
  ok: boolean;
  status: string;
  /** Lecturas reales en el bucle (fracción 0–1 del tramo y altura 0–1). `null`: ritmo simulado. */
  runs: { at: number; a: number }[] | null;
  /** Lecturas del día, correctas o no, como en Fuentes (`runs` solo trae las correctas). */
  total?: number;
  /** Tramos sin respuesta, en fracción del tramo [desde, hasta]. */
  down: [number, number][];
  /** Desde cuándo está sin respuesta, si lo está ahora (ISO). */
  downSince: string | null;
}

export interface BeatData {
  via: "flow" | "head";
  /** Inicio del tramo que repite el bucle (ms) y su duración (min). */
  startMs: number;
  spanMin: number;
  rows: BeatRow[];
  /** Las lecturas (hora y volumen) no vienen de la API: ritmo de la demo. */
  simulatedRuns: boolean;
  /** `source_runs` llega al tope del contrato: cada recuento de lecturas es «al menos n». */
  runsCut: boolean;
}

const MIN = 60_000;

function frac(ms: number, start: number, span: number) {
  return Math.min(1, Math.max(0, (ms - start) / (span * MIN)));
}

/**
 * Del documento del día. El bucle repite el tramo con actividad (de la primera lectura o CVE del día
 * hasta `generated_at`, como poco una hora). Con `source_runs` (1.1.0), cada latido es una lectura
 * real y su altura, los registros que trajo; sin ellos, el ritmo es el de la demo («simulado»). Los
 * tramos sin respuesta son reales: `unknown_windows` y las lecturas que no salieron `ok`.
 */
export function beatsFromFlow(doc: TodayFlow): BeatData {
  const end = Date.parse(doc.generated_at);
  const runs = sourceRuns(doc);
  const first = Math.min(
    ...(runs?.map((r) => Date.parse(r.started_at)) ?? []),
    ...doc.cves.flatMap((c) => (c.observed_at ? [Date.parse(c.observed_at)] : [])),
    ...doc.sources.flatMap((s) => (s.unknown_windows ?? []).map(([a]) => Date.parse(a))),
    end - 60 * MIN,
  );
  const startMs = Math.floor(first / (10 * MIN)) * 10 * MIN;
  const spanMin = Math.max(60, (end - startMs) / MIN);
  const maxSeen = Math.max(1, ...(runs?.map((r) => r.items_seen) ?? [1]));
  const rows = doc.sources.map((s): BeatRow => {
    const ok = isSourceOk(s.status);
    const mine = runs?.filter((r) => r.source.toLowerCase() === s.name.toLowerCase()) ?? null;
    const down: [number, number][] = (s.unknown_windows ?? []).map(([a, b]) => [frac(Date.parse(a), startMs, spanMin), b === null ? 1 : frac(Date.parse(b), startMs, spanMin)]);
    if (mine) {
      // Una lectura que no salió bien deja la fuente sin respuesta hasta la siguiente que sí.
      mine.forEach((r, i) => {
        if (r.status === "ok") return;
        const next = mine.slice(i + 1).find((x) => x.status === "ok");
        down.push([frac(Date.parse(r.started_at), startMs, spanMin), next ? frac(Date.parse(next.started_at), startMs, spanMin) : 1]);
      });
    }
    // Caída sin `since` (el esquema lo permite): no se sabe desde cuándo, así que toda la ventana
    // sale sin respuesta (fail-closed), nunca como si respondiera.
    if (!ok) down.push([s.since ? frac(Date.parse(s.since), startMs, spanMin) : 0, 1]);
    return {
      name: s.name,
      ok,
      status: s.status,
      runs: mine && mine.length ? mine.filter((r) => r.status === "ok").map((r) => ({ at: frac(Date.parse(r.started_at), startMs, spanMin), a: 0.35 + 0.65 * (r.items_seen / maxSeen) })) : null,
      total: mine?.length,
      down: merge(down),
      downSince: ok ? null : s.since,
    };
  });
  const runsCut = (doc.source_runs?.length ?? 0) >= SOURCE_RUNS_MAX;
  return { via: "flow", startMs, spanMin, rows, simulatedRuns: rows.some((r) => r.runs === null), runsCut };
}

/**
 * El estado de cada fuente es el de la cabeza del feed (CTL-012), también con documento del día: el
 * documento da las lecturas, la cabeza el estado actual. Si discrepan, manda la cabeza.
 */
export function applyHeadState(beat: BeatData, head: { name: string; status: string; since: string | null }[] | null): BeatData {
  if (!head?.length) return beat;
  const rows = beat.rows.map((r) => {
    const h = head.find((x) => x.name.toLowerCase() === r.name.toLowerCase());
    if (!h) return r;
    const ok = isSourceOk(h.status);
    if (ok === r.ok && h.status === r.status) return r;
    // Sin respuesta: tramo abierto desde `since` (o todo el bucle, fail-closed). Con respuesta, fuera los tramos abiertos.
    const down: [number, number][] = ok ? r.down.filter(([, b]) => b < 1) : [...r.down, [h.since ? frac(Date.parse(h.since), beat.startMs, beat.spanMin) : 0, 1]];
    return { ...r, ok, status: h.status, down: merge(down), downSince: ok ? null : h.since };
  });
  return { ...beat, rows };
}

/** De la cabeza del índice: solo el estado actual y desde cuándo. Las lecturas, con el ritmo de la demo. */
export function beatsFromHead(generatedAt: string, sources: { name: string; status: string; since: string | null }[]): BeatData {
  const end = Date.parse(generatedAt);
  const startMs = end - 24 * 60 * MIN;
  const spanMin = 24 * 60;
  const rows = sources.map((s): BeatRow => {
    const ok = isSourceOk(s.status);
    return { name: s.name, ok, status: s.status, runs: null, down: ok ? [] : [[s.since ? frac(Date.parse(s.since), startMs, spanMin) : 0, 1]], downSince: ok ? null : s.since };
  });
  return { via: "head", startMs, spanMin, rows, simulatedRuns: true, runsCut: false };
}

function merge(xs: [number, number][]): [number, number][] {
  const s = xs.filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// -- B · reloj de 24 h -----------------------------------------------------------------------------

export interface ClockData {
  via: Pulse["via"];
  day: string;
  /** Avisos por hora (0–23, UTC). */
  hours: number[];
  /** Alertas en su hora, con su posición dentro de la hora (0–1). */
  alerts: { id: string; level: Lv; h: number }[];
  /**
   * Ventana móvil de la demo: las últimas 24 h, de «hace 24 h» (0) a la hora en curso (23). `null` =
   * hora sin dato (antes de las 00:00 UTC del día que publica la vía), nunca cero.
   */
  slots: { hour: number; v: number | null }[];
  /** Cada alerta en la ventana: posición 0–24 (24 = ahora) y su orden dentro de su hora. */
  windowAlerts: { id: string; level: Lv; pos: number; k: number; hour: number }[];
  nowHour: number;
  /** Total del día y por nivel: en el documento del día, sus `counts` (D-6), no la lista recortada. */
  total: number;
  levels: Record<Lv, number>;
  complete: boolean;
  /** VS-DATA-3C: documento 1.2.0 con la lista recortada; `levels` es una cota superior. */
  atMost?: boolean;
  /**
   * V9: CVE del día que no caen en ninguna hora de hoy (vistas otro día, sin hora, o fuera de una
   * lista recortada). No se les inventa hora: se cuentan aparte.
   */
  unplaced: number;
}

export function clockFrom(pulse: Pulse, doc: TodayFlow | null): ClockData {
  const fl = doc ? flowLevels(doc) : null;
  const alerts = pulse.hours.flatMap((h, i) => h.alerts.map((a, k) => ({ ...a, h: i + (k + 0.5) / h.alerts.length })));
  // Hora en curso: la del documento; si el día ya acabó, la última del día.
  const cur = Math.min(23, pulse.nowHour);
  const slots = Array.from({ length: 24 }, (_, i) => {
    const hour = cur - 23 + i;
    return { hour: hour < 0 ? hour + 24 : hour, v: hour < 0 ? null : pulse.hours[hour].n };
  });
  const windowAlerts = pulse.hours.flatMap((h, hour) =>
    hour > cur ? [] : h.alerts.map((a, k) => ({ ...a, hour, k, pos: 23 - (cur - hour) + (k + 0.5) / h.alerts.length })),
  );
  return {
    via: pulse.via,
    day: pulse.day,
    hours: pulse.hours.map((h) => h.n),
    alerts,
    slots,
    windowAlerts,
    nowHour: pulse.nowHour,
    total: doc ? doc.counts.ingested : pulse.total,
    // Sin las retiradas con nivel si el documento (1.2.0) dice cuáles son.
    levels: fl ? { A: fl.counts.A, B: fl.counts.B, C: fl.counts.C } : pulse.levels,
    complete: doc ? doc.complete : pulse.complete,
    atMost: fl ? !fl.exact : false,
    unplaced: doc ? Math.max(0, doc.counts.ingested - (pulse.via === "flow" ? pulse.hours.reduce((a, h) => a + h.n, 0) : pulse.total)) : 0,
  };
}
