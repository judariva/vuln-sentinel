/**
 * Forma del documento público del día, `/v1/today/flow.json` (ADR-0029, borrador 1.0.0).
 * Solo lo que usa la escena. La comprobación es estricta en lo que la escena pinta: si algo no
 * cuadra, `isTodayFlow` dice que no y el adaptador trata todo el documento como desconocido.
 */

export type FlowLevel = "A" | "B" | "C" | "none";
export type ControlState = "active" | "blocked" | "degraded" | "planned";

export interface FlowAgent {
  status: "ok" | "rejected" | "needs_human";
  steps: number;
  max_steps: number;
  /** Lecturas por tipo de documento. Solo números: nunca la URL ni el host. */
  fetched: { record: number; advisory: number; code: number };
  blocked_urls: number;
  denied_tools: number;
  claims_accepted: number;
  claims_rejected: number;
  citations_rejected_by_reason?: Partial<Record<CitationReason, number>>;
  /** El esquema los permite a `null` (`nullable_level`). */
  proposed: FlowLevel | null;
  final: FlowLevel | null;
  blocked_downgrade: boolean;
  e5?: "verified" | "not_verified" | null;
  /** El esquema los permite a `null` (`nullable_timestamp`): sin hora, la escena no la inventa. */
  started_at: string | null;
  finished_at: string | null;
  duration_s: number | null;
  cost_usd?: number;
  /**
   * Pasos en orden. Puede faltar: hasta que el agente tenga un registro único de llamadas, la traza
   * llega como recuento por tipo (`fetched`) y el portal no inventa el orden (ADR-0029).
   */
  trace?: { tool: "fetch_url" | "submit_dossier"; doc_kind: "record" | "advisory" | "code" | "other"; result: "ok" | "blocked" | "unavailable" }[] | null;
}

export type CitationReason = "not_found" | "too_short" | "domain" | "unavailable" | "lines" | "other_cve";

export interface FlowCve {
  id: string;
  source: string;
  source_published_at: string | null;
  /** `null` lo permite el esquema (`nullable_timestamp`): la CVE cuenta, pero no tiene hora. */
  observed_at: string | null;
  rules: { eligible: boolean; level: FlowLevel; reason: string[]; evaluated_at: string };
  agent: FlowAgent | null;
  level_final: FlowLevel;
  decided_by: "rules" | "ai";
  published_at: string | null;
  // -- 1.1.0 (VS-API-2, `docs/feed/today-flow-1.x.md`). Opcionales: un 1.0.0 no los trae. Quien los
  // pinte los comprueba (`lib/day.ts`) y, si faltan, rotula «simulado».
  discard_reason?: DiscardReason;
  cvss_version?: string | null;
  cvss_score?: number | null;
  epss?: number | null;
  epss_date?: string | null;
  vendor?: string | null;
  product?: string | null;
  device_type?: FlowDeviceType;
  // -- 1.2.0 (D3-4, VS-DATA-3B). Retirada (REJECTED): conserva su nivel y cuenta en `counts`; quien
  // pinta las alertas la resta (`lib/today.ts`, `withdrawnOfFlow`). Un 1.1.0 no lo trae.
  withdrawn?: boolean;
}

/** Motivos de descarte de flow 1.1.0, en el orden en que los comprueban las reglas. */
export const DISCARD_REASONS = [
  "alerted",
  "rejected",
  "not_eligible_baseline",
  "not_eligible_old",
  "no_product",
  "not_exposed",
  "no_impact",
  "no_exploit_evidence",
  "other",
] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];

/** Tipos que añade flow 1.3.0. Un documento 1.1.0 o 1.2.0 no trae ninguno. */
export const FLOW_DEVICE_TYPES_13 = ["web_app", "library", "iot_ot", "os"] as const;

/** Tipos de equipo (1.1.0, ampliados en 1.3.0). `unknown` se cuenta, no se oculta. */
export const FLOW_DEVICE_TYPES = ["firewall_vpn", "router", "server", "database", "endpoint", "mobile", "cloud", ...FLOW_DEVICE_TYPES_13, "unknown"] as const;
export type FlowDeviceType = (typeof FLOW_DEVICE_TYPES)[number];

/**
 * `device_type_counts` con las claves de 1.3.0. Un documento anterior no conoce los tipos nuevos: ahí
 * valen 0, y su desglose sigue siendo bueno. Si trae unos sí y otros no, no se completa nada y quien
 * lo lea lo da por ausente.
 */
export function completeDeviceCounts<T>(raw: T): T {
  if (typeof raw !== "object" || raw === null || FLOW_DEVICE_TYPES_13.some((k) => k in raw)) return raw;
  return { ...raw, ...Object.fromEntries(FLOW_DEVICE_TYPES_13.map((k) => [k, 0])) };
}

/** Lectura de una fuente (flow 1.1.0, `source_runs[]`). */
export interface FlowSourceRun {
  source: string;
  started_at: string;
  finished_at: string | null;
  status: "ok" | "partial" | "unknown";
  items_seen: number;
  items_new: number;
  error_class: string | null;
}

export interface FlowSource {
  name: string;
  status: string;
  /** `null` lo permite el esquema: no se sabe desde cuándo tiene el estado. */
  since: string | null;
  runs: number;
  unknown_windows: [string, string | null][];
}

export interface FlowControl {
  id: string;
  state: ControlState;
  events: number;
  evidence: string;
}

export interface TodayFlow {
  schema_version: string;
  kind: "today-flow";
  day: string;
  generated_at: string;
  complete: boolean;
  counts: { ingested: number; eligible: number; candidates: number; A: number; B: number; C: number; none: number };
  sources: FlowSource[];
  cves: FlowCve[];
  in_progress: { id: string; phase: "queue" | "agent"; since: string; steps_so_far?: number }[];
  publish_runs: { at: string; documents: number }[];
  agent_day: { investigations: number; cost_usd: number; cap_usd: number; blocked_downgrades: number };
  controls: FlowControl[];
  // -- 1.1.0, opcionales (ver `FlowCve`).
  /** Recuentos de TODAS las CVE del día aunque `cves` vaya recortado; suman `counts.ingested`. */
  discard_counts?: Partial<Record<DiscardReason, number>>;
  device_type_counts?: Partial<Record<FlowDeviceType, number>>;
  source_runs?: FlowSourceRun[];
}

// -- comprobación de forma ----------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isTime = (v: unknown): v is string => isStr(v) && !Number.isNaN(Date.parse(v));
/** `nullable_timestamp` del esquema: una fecha o `null`. Descartar el documento por un `null` válido era I10. */
const isTimeOrNull = (v: unknown): v is string | null => v === null || isTime(v);
const LEVELS = new Set(["A", "B", "C", "none"]);
/** `nullable_level` del esquema: un nivel o `null`. */
const isLevelOrNull = (v: unknown) => v === null || LEVELS.has(v as string);
const STATES = new Set(["active", "blocked", "degraded", "planned"]);
const ID_RE = /^VS-CVE-\d{4}-\d{4,}$/;
/** Recuento: entero no negativo (VS-REV-1: antes valía cualquier número). */
const isCount = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
/** Motivo de las reglas, como lo filtra `src/vs/feed/today.py` (`REASON_RE`, como mucho 8). */
const REASON_RE = /^[ABC]\.[a-z_]{1,40}(:[a-z0-9_.-]{1,40})?$/i;
const MAX_REASONS = 8;
export const isReasonList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_REASONS && v.every((r) => isStr(r) && REASON_RE.test(r));

/**
 * Recuentos del día coherentes (VS-REV-1), como los construye `build_today_flow`: cada CVE cuenta una
 * vez en su nivel (A + B + C + none = ingested), las elegibles no superan a las revisadas y las
 * candidatas son las B y C.
 */
export function countsAddUp(c: Record<string, unknown>): boolean {
  const k = ["ingested", "eligible", "candidates", "A", "B", "C", "none"];
  if (!k.every((x) => isCount(c[x]))) return false;
  const n = c as Record<string, number>;
  return n.A + n.B + n.C + n.none === n.ingested && n.eligible <= n.ingested && n.candidates === n.B + n.C;
}

function isAgent(a: unknown): a is FlowAgent {
  if (!isObj(a) || !isObj(a.fetched)) return false;
  const f = a.fetched;
  return (
    ["ok", "rejected", "needs_human"].includes(a.status as string) &&
    isNum(a.steps) && isNum(a.max_steps) && isNum(f.record) && isNum(f.advisory) && isNum(f.code) &&
    isNum(a.blocked_urls) && isNum(a.denied_tools) && isNum(a.claims_accepted) && isNum(a.claims_rejected) &&
    isLevelOrNull(a.proposed) && isLevelOrNull(a.final) && typeof a.blocked_downgrade === "boolean" &&
    isTimeOrNull(a.started_at) && isTimeOrNull(a.finished_at) && (a.duration_s === null || isNum(a.duration_s)) &&
    (a.trace === undefined || a.trace === null || Array.isArray(a.trace))
  );
}

/**
 * `withdrawn` (1.2.0): obligatorio y booleano en un documento 1.2.0 o posterior, como en
 * `schema/today-flow-1.2.0.json` y `prodcheck.py`; sin él, el portal no sabría qué restar. En uno
 * anterior, ausente es lo correcto.
 */
export const withWithdrawn = (version: string): boolean => {
  const m = /^1\.(\d+)\./.exec(version);
  return m !== null && Number(m[1]) >= 2;
};

function isCve(c: unknown, needsWithdrawn: boolean): c is FlowCve {
  if (!isObj(c) || !isObj(c.rules)) return false;
  return (
    isStr(c.id) && ID_RE.test(c.id) && isStr(c.source) && isTimeOrNull(c.observed_at) &&
    LEVELS.has(c.rules.level as string) && isReasonList(c.rules.reason) && isTime(c.rules.evaluated_at) &&
    (c.agent === null || isAgent(c.agent)) && LEVELS.has(c.level_final as string) &&
    (c.published_at === null || isTime(c.published_at)) &&
    (!needsWithdrawn || typeof c.withdrawn === "boolean")
  );
}

export function isTodayFlow(d: unknown): d is TodayFlow {
  if (!isObj(d) || d.kind !== "today-flow" || !isStr(d.schema_version) || !d.schema_version.startsWith("1.")) return false;
  if (!isStr(d.day) || !isTime(d.generated_at) || typeof d.complete !== "boolean") return false;
  const c = d.counts;
  if (!isObj(c) || !countsAddUp(c)) return false;
  if (!Array.isArray(d.sources) || !d.sources.every((s) => isObj(s) && isStr(s.name) && isStr(s.status) && isTimeOrNull(s.since))) return false;
  const needsWithdrawn = withWithdrawn(d.schema_version);
  if (!Array.isArray(d.cves) || !d.cves.every((x) => isCve(x, needsWithdrawn))) return false;
  if (!Array.isArray(d.in_progress) || !Array.isArray(d.publish_runs)) return false;
  if (!d.publish_runs.every((r) => isObj(r) && isTime(r.at) && isNum(r.documents))) return false;
  const a = d.agent_day;
  if (!isObj(a) || !isNum(a.investigations) || !isNum(a.cost_usd) || !isNum(a.cap_usd) || !isNum(a.blocked_downgrades)) return false;
  return Array.isArray(d.controls) && d.controls.every((k) => isObj(k) && isStr(k.id) && STATES.has(k.state as string) && isNum(k.events) && isStr(k.evidence));
}

/**
 * ¿Fuente sana? El estado viene del contrato del feed (`schema/feed-1.1.0.json`: `ok` | `partial` |
 * `unknown`, en minúsculas). Comparar con "OK" marcaba todas las fuentes reales como caídas.
 */
export function isSourceOk(status: string): boolean {
  return status.toLowerCase() === "ok";
}
