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
// En `events`, `t` es un campo de tiempo: el texto va con `tr`.
import { t, t as tr, tk } from "@/i18n";
import "@/i18n/live";
import "@/i18n/shared";

export interface HeadSource {
  name: string;
  status: string;
  /** `null` en el documento del día (`nullable_timestamp`): no se sabe desde cuándo. */
  since: string | null;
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

const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : "—");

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

/** Códigos de evidencia que publica la API (`src/vs/feed/today.py`, `controls`): cada uno con su texto. */
const EVIDENCE_CODES = new Set([
  "source_runs_unknown", "source_runs_ok", "documents_signed", "not_in_product", "agent_disabled", "no_event_today",
  "investigations", "blocked_downgrades", "claims_rejected", "claims_verified", "tools_denied", "content_as_data",
  "urls_blocked", "fetches_allowed", "budget_stops", "impact_inflation_blocked", "investigations_ok", "e5_refused", "e5_confirmed",
]);

/**
 * Texto de la evidencia de un control. La API publica un código (`agent_disabled`): ese código nunca
 * sale tal cual; pasa por i18n, y uno que la web no conoce sale como «no sé describirlo». Una frase
 * (el documento de ejemplo) se deja como viene.
 */
export function evidenceText(c: { evidence: string; events: number }): string {
  const code = c.evidence.trim();
  if (!/^[a-z][a-z0-9_]*$/.test(code)) return c.evidence;
  return tk(`live.evc.${EVIDENCE_CODES.has(code) ? code : "unknown"}`, { n: c.events });
}

/** Estado de una estación a partir de `controls` del documento: lo decide el servidor. */
function fromControls(doc: TodayFlow, key: StationKey): StationState {
  const ids = STATIONS[key].ctl;
  const got = ids.map((id) => doc.controls.find((c) => c.id === id));
  const missing = ids.filter((_, i) => !got[i]);
  if (missing.length) {
    return { st: "degraded", ev: t("live.ev.missingControls", { ids: missing.join(", ") }) };
  }
  const list = got as NonNullable<(typeof got)[number]>[];
  const bad = list.find((c) => c.state === "degraded");
  if (bad) return { st: "degraded", ev: evidenceText(bad) };
  if (list.every((c) => c.state === "planned")) return { st: "planned", ev: evidenceText(list[0]) };
  const blocked = list.filter((c) => c.state === "blocked");
  if (blocked.length) {
    return { st: "blocked", n: blocked.reduce((s, c) => s + c.events, 0), ev: blocked.map(evidenceText).join(" ") };
  }
  // «activo» exige que TODOS los controles de la estación digan activo con evidencia.
  if (list.every((c) => c.state === "active" && c.events > 0 && c.evidence.trim())) {
    return { st: "active", ev: list.map(evidenceText).join(" ") };
  }
  return { st: "degraded", ev: t("live.ev.noEvidence") };
}

/** CTL-012 desde la cabeza del índice: la única estación con dato real sin el documento del día. */
function fromHead(head: HeadInput): StationState {
  if (head.status !== "ok") return { st: "degraded", ev: t("live.ev.headError") };
  if (!head.sources || head.sources.length === 0) {
    return { st: "degraded", ev: t("live.ev.headNoSources") };
  }
  const down = head.sources.filter((s) => !isSourceOk(s.status));
  if (down.length) {
    // El estado con el nombre del glosario («Parcial», «Sin datos»), no el valor de la API.
    const state = (status: string) => t(status.toLowerCase() === "partial" ? "source.partial" : "source.unknown");
    return { st: "degraded", ev: down.map((s) => t("live.ev.down", { name: s.name, status: state(s.status), since: hhmm(s.since) })).join(" ") + ` ${t("live.ev.downTail")}` };
  }
  const when = head.modified ? ` ${t("live.ev.lastPublish", { at: hhmm(head.modified) })}` : "";
  return { st: "active", ev: `${t("live.ev.allOk", { n: String(head.sources.length) })}${when}` };
}

function events(doc: TodayFlow, w0: number, tracks: Track[]): LogEvent[] {
  const at = (iso: string) => (Date.parse(iso) - w0) / MIN;
  const E: LogEvent[] = [];
  for (const s of doc.sources) {
    for (const [from, to] of s.unknown_windows ?? []) {
      E.push({ t: at(from), ctl: "CTL-012", st: "degraded", txt: tr("live.log.srcDown", { name: s.name }) });
      if (to) E.push({ t: at(to), ctl: "CTL-012", st: "active", txt: tr("live.log.srcBack", { name: s.name }) });
    }
  }
  for (const c of tracks) {
    const a = c.agent;
    if (!a || c.tEnd === null) continue;
    // Sin traza en orden, los bloqueos de URL y de herramientas se cuentan al terminar: no se
    // inventa en qué paso ocurrieron.
    if (a.blocked_urls) E.push({ t: c.tEnd, ctl: "CTL-004", st: "blocked", txt: tr("live.log.blockedUrls", { n: String(a.blocked_urls), id: c.id }) });
    if (a.denied_tools) E.push({ t: c.tEnd, ctl: "CTL-003", st: "blocked", txt: tr("live.log.deniedTools", { n: String(a.denied_tools), id: c.id }) });
    if (c.outcome === "humano") {
      E.push({ t: c.tEnd, ctl: "CTL-006", st: "blocked", txt: tr("live.log.human", { max: String(a.max_steps), id: c.id }) });
      continue;
    }
    const total = a.claims_accepted + a.claims_rejected;
    const rejected = a.claims_rejected ? tr("live.log.cites.rejected", { n: String(a.claims_rejected) }) : "";
    E.push({ t: c.tEnd, ctl: "CTL-002", st: a.claims_rejected ? "blocked" : "active", txt: tr("live.log.cites", { ok: String(a.claims_accepted), total: String(total), rejected, id: c.id }) });
    if (c.outcome === "bloqueada") E.push({ t: c.tEnd, ctl: "CTL-001", st: "blocked", txt: a.proposed === null ? tr("live.log.proposes.unknown", { final: c.final, id: c.id }) : tr("live.log.proposes", { proposed: a.proposed, rules: c.rulesLevel, final: c.final, id: c.id }) });
    if (c.outcome === "sube" && a.e5 === "verified") E.push({ t: c.tEnd, ctl: "CTL-028", st: "active", txt: tr("live.log.e5", { rules: c.rulesLevel, final: c.final, id: c.id }) });
  }
  for (const r of doc.publish_runs) {
    E.push({ t: at(r.at), ctl: "CTL-014", st: "active", txt: r.documents ? tr("live.log.published", { n: String(r.documents) }) : tr("live.log.published.none") });
  }
  return E.filter((e) => e.t >= 0 && e.t <= WINDOW_MIN).sort((a, b) => a.t - b.t);
}

/**
 * Estado de cada fuente: el de la cabeza del feed (`/v1/feed/all/changes`) cuando la trae, y el del
 * documento del día si no. El documento da la lista y el orden; si discrepan, manda la cabeza.
 */
function sourcesOf(doc: TodayFlow, head: HeadInput): HeadSource[] {
  const fromHead = head.status === "ok" ? head.sources : null;
  return doc.sources.map(({ name, status, since }) => {
    const h = fromHead?.find((x) => x.name.toLowerCase() === name.toLowerCase());
    return h ? { name, status: h.status, since: h.since } : { name, status, since };
  });
}

export function buildModel(flow: FlowInput, head: HeadInput): Model {
  const absentWhy = t("live.ev.absent");
  const errorWhy = (shape: boolean) => (shape ? t("live.ev.shape") : t("live.ev.flowError"));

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
      stations: { src: fromHead(head), agent: st, sign: st, watch: flow.status === "absent" ? { st: "planned", ev: t("live.ev.watchPlanned") } : st },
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
  // Una CVE sin `observed_at` (el esquema lo permite) cuenta en los recuentos, pero no tiene sitio en
  // la escena: no se le inventa una hora.
  const timed = doc.cves.filter((c): c is FlowCve & { observed_at: string } => c.observed_at !== null);
  const tracks: Track[] = timed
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
        tStart: c.agent?.started_at ? at(c.agent.started_at) : null,
        tEnd: c.agent?.finished_at ? at(c.agent.finished_at) : null,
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
    sources: sourcesOf(doc, head),
    stations: { src: fromControls(doc, "src"), agent: fromControls(doc, "agent"), sign: fromControls(doc, "sign"), watch: fromControls(doc, "watch") },
    tracks,
    events: events(doc, w0, tracks),
    counts: doc.counts,
    countsComplete: doc.complete,
    agentDay: doc.agent_day,
    inProgress: doc.in_progress,
  };
}
