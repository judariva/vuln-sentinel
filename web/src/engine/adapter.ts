/**
 * adapter/ (ADR-0028): convierte lo que sirve la API en el modelo de la escena.
 *
 * Reglas, en código y probadas en `test/engine-adapter.test.ts`:
 * 1. Sin evidencia no hay ACTIVO. Un control sin dato sale «desconocido», nunca «activo».
 * 2. «Previsto» solo cuando el dato todavía no se publica (el documento del día no existe: 404) o
 *    cuando el documento lo dice. Si el documento falla o llega roto, «desconocido».
 * 3. Nada se inventa: sin documento del día no hay recorridos ni orden de pasos, solo recuentos.
 */
import type { ControlState, FlowAgent, FlowCve, TodayFlow } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import { STATIONS, type StationKey } from "@/engine/catalog";

export interface HeadSource {
  name: string;
  status: string;
  since: string;
}

/** Cabeza del índice `changes` (CTL-012): `modified` y `sources`, si la API los trae. */
export type HeadInput =
  | { status: "ok"; generatedAt: string; modified: string | null; sources: HeadSource[] | null }
  | { status: "error" };

export type FlowInput =
  /** `bytes`: los bytes exactos que llegaron de la API, para comprobar su firma (V9). */
  | { status: "ok"; doc: TodayFlow; example: boolean; bytes?: ArrayBuffer }
  | { status: "absent" }
  | { status: "error"; shape: boolean };

export interface StationState {
  st: ControlState;
  /** Número de bloqueos (solo con `blocked`). */
  n?: number;
  /** Qué dato lo demuestra o qué falta, en lenguaje llano. */
  ev: string;
}

export type Outcome = "confirma" | "bloqueada" | "sube" | "humano" | "rechazada";

/** Un CVE del documento, con sus tiempos en minutos desde el inicio de la ventana de repetición. */
export interface Track {
  id: string;
  source: string;
  srcIndex: number;
  rulesLevel: FlowCve["rules"]["level"];
  final: FlowCve["level_final"];
  reason: string[];
  agent: FlowAgent | null;
  outcome: Outcome | null;
  tObs: number;
  tRules: number;
  tStart: number | null;
  tEnd: number | null;
  tPub: number | null;
  /** Llegó tarde porque su fuente estuvo en UNKNOWN (fail-closed). */
  late: boolean;
}

export interface LogEvent {
  t: number;
  ctl: string;
  st: ControlState;
  txt: string;
}

export interface Model {
  /** Datos de ejemplo (fixture): se rotula siempre. */
  example: boolean;
  flow: FlowInput["status"];
  /** Inicio (ms) y longitud (min) de la ventana que se repite: las últimas 2 h del documento. */
  windowStart: number;
  windowMin: number;
  /** Hasta cuándo son los datos. */
  asOf: string | null;
  sources: HeadSource[];
  stations: Record<StationKey, StationState>;
  tracks: Track[];
  events: LogEvent[];
  counts: TodayFlow["counts"] | null;
  countsComplete: boolean;
  agentDay: TodayFlow["agent_day"] | null;
  inProgress: TodayFlow["in_progress"];
}

export const WINDOW_MIN = 120;
const MIN = 60_000;
export const RACKS = 4;

const hhmm = (iso: string) => iso.slice(11, 16);

function outcomeOf(c: FlowCve): Outcome | null {
  const a = c.agent;
  if (!a) return null;
  if (a.status === "needs_human") return "humano";
  if (a.status === "rejected") return "rechazada";
  if (a.blocked_downgrade) return "bloqueada";
  const rank = { none: 0, C: 1, B: 2, A: 3 };
  if (rank[c.level_final] > rank[c.rules.level]) return "sube";
  return "confirma";
}

/** Estado de una estación a partir de `controls` del documento: lo decide el servidor. */
function fromControls(doc: TodayFlow, key: StationKey): StationState {
  const ids = STATIONS[key].ctl;
  const got = ids.map((id) => doc.controls.find((c) => c.id === id));
  const missing = ids.filter((_, i) => !got[i]);
  if (missing.length) {
    return { st: "degraded", ev: `El documento del día no trae el estado de ${missing.join(", ")}. Sin dato no se pinta activo.` };
  }
  const list = got as NonNullable<(typeof got)[number]>[];
  const bad = list.find((c) => c.state === "degraded");
  if (bad) return { st: "degraded", ev: bad.evidence };
  if (list.every((c) => c.state === "planned")) return { st: "planned", ev: list[0].evidence };
  const blocked = list.filter((c) => c.state === "blocked");
  if (blocked.length) {
    return { st: "blocked", n: blocked.reduce((s, c) => s + c.events, 0), ev: blocked.map((c) => c.evidence).join(" ") };
  }
  // «activo» exige que TODOS los controles de la estación digan activo con evidencia.
  if (list.every((c) => c.state === "active" && c.events > 0 && c.evidence.trim())) {
    return { st: "active", ev: list.map((c) => c.evidence).join(" ") };
  }
  return { st: "degraded", ev: "Algún control de esta estación no trae evidencia del día. Sin dato no se pinta activo." };
}

/** CTL-012 desde la cabeza del índice: la única estación con dato real sin el documento del día. */
function fromHead(head: HeadInput): StationState {
  if (head.status !== "ok") return { st: "degraded", ev: "No se pudo leer el índice del feed: el estado de las fuentes es desconocido." };
  if (!head.sources || head.sources.length === 0) {
    return { st: "degraded", ev: "El índice del feed no trae el estado de las fuentes. Sin dato no se pinta activo." };
  }
  const down = head.sources.filter((s) => !isSourceOk(s.status));
  if (down.length) {
    return { st: "degraded", ev: down.map((s) => `${s.name} en ${s.status.toUpperCase()} desde las ${hhmm(s.since)} UTC.`).join(" ") + " Lo que publique entrará al volver." };
  }
  const when = head.modified ? ` Última publicación completa a las ${hhmm(head.modified)} UTC.` : "";
  return { st: "active", ev: `${head.sources.length} de ${head.sources.length} fuentes con estado OK en el índice del feed.${when}` };
}

function events(doc: TodayFlow, w0: number, tracks: Track[]): LogEvent[] {
  const at = (iso: string) => (Date.parse(iso) - w0) / MIN;
  const E: LogEvent[] = [];
  for (const s of doc.sources) {
    for (const [from, to] of s.unknown_windows ?? []) {
      E.push({ t: at(from), ctl: "CTL-012", st: "degraded", txt: `${s.name} no responde: UNKNOWN, nada se registra` });
      if (to) E.push({ t: at(to), ctl: "CTL-012", st: "active", txt: `${s.name} vuelve: entra el atraso` });
    }
  }
  for (const c of tracks) {
    const a = c.agent;
    if (!a || c.tEnd === null) continue;
    // Sin traza en orden, los bloqueos de URL y de herramientas se cuentan al terminar: no se
    // inventa en qué paso ocurrieron.
    if (a.blocked_urls) E.push({ t: c.tEnd, ctl: "CTL-004", st: "blocked", txt: `${a.blocked_urls} URL fuera de la lista: no salen · ${c.id}` });
    if (a.denied_tools) E.push({ t: c.tEnd, ctl: "CTL-003", st: "blocked", txt: `${a.denied_tools} herramienta(s) desconocida(s) denegada(s) · ${c.id}` });
    if (c.outcome === "humano") {
      E.push({ t: c.tEnd, ctl: "CTL-006", st: "blocked", txt: `Tope de ${a.max_steps} pasos: revisión humana · ${c.id}` });
      continue;
    }
    const total = a.claims_accepted + a.claims_rejected;
    E.push({ t: c.tEnd, ctl: "CTL-002", st: a.claims_rejected ? "blocked" : "active", txt: `${a.claims_accepted}/${total} citas verificadas${a.claims_rejected ? `; ${a.claims_rejected} descartada(s)` : ""} · ${c.id}` });
    if (c.outcome === "bloqueada") E.push({ t: c.tEnd, ctl: "CTL-001", st: "blocked", txt: `IA propone ${a.proposed}: max(${c.rulesLevel}, ${a.proposed}) = ${c.final} · ${c.id}` });
    if (c.outcome === "sube" && a.e5 === "verified") E.push({ t: c.tEnd, ctl: "CTL-028", st: "active", txt: `E5 verificado en el código: ${c.rulesLevel}→${c.final} · ${c.id}` });
  }
  for (const r of doc.publish_runs) {
    E.push({ t: at(r.at), ctl: "CTL-014", st: "active", txt: r.documents ? `Publicación firmada: ${r.documents} documento(s) nuevo(s)` : "Publicación firmada: sin cambios" });
  }
  return E.filter((e) => e.t >= 0 && e.t <= WINDOW_MIN).sort((a, b) => a.t - b.t);
}

export function buildModel(flow: FlowInput, head: HeadInput): Model {
  const absentWhy = "El documento del día (ADR-0029) aún no se publica. Sin ese dato este control no se pinta activo.";
  const errorWhy = (shape: boolean) =>
    shape ? "El documento del día llegó con una forma inesperada: todo lo que depende de él es desconocido." : "No se pudo leer el documento del día: lo que depende de él es desconocido.";

  if (flow.status !== "ok") {
    const st: StationState =
      flow.status === "absent" ? { st: "planned", ev: absentWhy } : { st: "degraded", ev: errorWhy(flow.shape) };
    const asOf = head.status === "ok" ? head.modified ?? head.generatedAt : null;
    return {
      example: false,
      flow: flow.status,
      windowStart: asOf ? Date.parse(asOf) - WINDOW_MIN * MIN : 0,
      windowMin: WINDOW_MIN,
      asOf,
      sources: head.status === "ok" ? head.sources ?? [] : [],
      stations: { src: fromHead(head), agent: st, sign: st, watch: flow.status === "absent" ? { st: "planned", ev: "Implementado y probado en CI, pero no publica su estado en ningún dato del producto (ADR-0029)." } : st },
      tracks: [],
      events: [],
      counts: null,
      countsComplete: false,
      agentDay: null,
      inProgress: [],
    };
  }

  const doc = flow.doc;
  const end = Date.parse(doc.generated_at);
  const w0 = end - WINDOW_MIN * MIN;
  const at = (iso: string) => (Date.parse(iso) - w0) / MIN;
  const names = doc.sources.map((s) => s.name).slice(0, RACKS);
  const tracks: Track[] = doc.cves
    .filter((c) => at(c.observed_at) >= 0 && at(c.observed_at) <= WINDOW_MIN)
    .map((c) => {
      const src = doc.sources.find((s) => s.name === c.source);
      const tObs = at(c.observed_at);
      const late = !!src?.unknown_windows?.some(([f, t]) => t !== null && Math.abs(at(t) - tObs) < 2 && Date.parse(f) < Date.parse(c.observed_at));
      return {
        id: c.id,
        source: c.source,
        srcIndex: Math.max(0, names.indexOf(c.source)),
        rulesLevel: c.rules.level,
        final: c.level_final,
        reason: c.rules.reason,
        agent: c.agent,
        outcome: outcomeOf(c),
        tObs,
        tRules: Math.max(tObs, at(c.rules.evaluated_at)),
        tStart: c.agent ? at(c.agent.started_at) : null,
        tEnd: c.agent ? at(c.agent.finished_at) : null,
        tPub: c.published_at ? at(c.published_at) : null,
        late,
      };
    })
    .sort((a, b) => a.tObs - b.tObs);

  return {
    example: flow.example,
    flow: "ok",
    windowStart: w0,
    windowMin: WINDOW_MIN,
    asOf: doc.generated_at,
    sources: doc.sources.map(({ name, status, since }) => ({ name, status, since })),
    stations: { src: fromControls(doc, "src"), agent: fromControls(doc, "agent"), sign: fromControls(doc, "sign"), watch: fromControls(doc, "watch") },
    tracks,
    events: events(doc, w0, tracks),
    counts: doc.counts,
    countsComplete: doc.complete,
    agentDay: doc.agent_day,
    inProgress: doc.in_progress,
  };
}
