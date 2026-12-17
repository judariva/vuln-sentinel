/**
 * Cliente de la API pública (T6). El portal es un consumidor más (D10): solo `GET` sobre las rutas
 * públicas. La URL base sale de la configuración (ADR-0016).
 */

import { config } from "@/config";
import type { FlowInput } from "@/engine/adapter";
import { isTodayFlow } from "@/engine/contract";
import type { AlertsLatest, ChangeEntry, ChangesPage, CostDoc, MetricsDaily, VulnRecord } from "./types";

/**
 * Por qué falló una lectura. Decide el texto que ve la persona (`components/States.tsx`):
 * - `network`: no hubo respuesta (sin red, API caída, CORS).
 * - `session`: llegó HTML en vez de JSON. Delante del despliegue hay un proxy de identidad: cuando la
 *   sesión caduca, responde con su página de inicio de sesión.
 * - `server`: la API respondió 5xx.
 * - `notfound`: 404.
 * - `shape`: JSON válido sin la forma que espera el portal (nunca se pinta a medias).
 * - `http`: cualquier otro estado.
 */
export type ApiErrorKind = "network" | "session" | "server" | "notfound" | "shape" | "http";

export class ApiError extends Error {
  readonly status: number;
  readonly kind: ApiErrorKind;
  constructor(status: number, message: string, kind?: ApiErrorKind) {
    super(message);
    this.status = status;
    this.kind = kind ?? (status === 404 ? "notfound" : status >= 500 ? "server" : "http");
  }
}

/** Comprobación mínima de la forma de un documento: lo justo para que pintar no lance. */
type Guard<T> = (doc: unknown) => doc is T;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export const isAlertsLatest: Guard<AlertsLatest> = (d): d is AlertsLatest =>
  isObject(d) && Array.isArray(d.alerts) && d.alerts.every((a) => isObject(a) && typeof a.id === "string");

const isChangesPage: Guard<ChangesPage> = (d): d is ChangesPage =>
  isObject(d) && Array.isArray(d.entries) && d.entries.every((e) => isObject(e) && typeof e.id === "string");

export const isVulnRecord: Guard<VulnRecord> = (d): d is VulnRecord => {
  if (!isObject(d) || typeof d.id !== "string" || !isObject(d.database_specific)) return false;
  const vs = d.database_specific.vuln_sentinel;
  return (
    isObject(vs) &&
    typeof vs.level === "string" &&
    Array.isArray(vs.level_reason) &&
    Array.isArray(vs.level_history) &&
    Array.isArray(vs.sources) &&
    Array.isArray(vs.changes) &&
    isObject(vs.signals) &&
    Array.isArray(vs.signals.exploits) &&
    isObject(vs.signals.kev) &&
    isObject(vs.signals.fix) &&
    Array.isArray(vs.signals.fix.versions) &&
    isObject(vs.ai)
  );
};

const isMetricsDaily: Guard<MetricsDaily> = (d): d is MetricsDaily =>
  isObject(d) && Array.isArray(d.rows) && d.rows.every((r) => isObject(r) && typeof r.metric === "string");

/** IDs de alerta estables (PLAN.md §3): `VS-CVE-AAAA-NNNN…`. */
export const ALERT_ID_RE = /^VS-CVE-\d{4}-\d{4,}$/;
const MAX_PAGES = 20;

export async function getJson<T>(
  path: string,
  signal?: AbortSignal,
  base = config.apiBaseUrl,
  guard?: Guard<T>,
): Promise<T> {
  return (await getJsonBytes(path, signal, base, guard)).doc;
}

/**
 * Como `getJson`, pero devuelve también los bytes exactos que llegaron. La firma se comprueba sobre
 * ESOS bytes y lo que se pinta sale de ellos (VS-FRONT-IA-2, hallazgo de VS-REV-1: antes la portada
 * comprobaba otra copia del documento).
 */
export async function getJsonBytes<T>(
  path: string,
  signal?: AbortSignal,
  base = config.apiBaseUrl,
  guard?: Guard<T>,
): Promise<{ doc: T; bytes: ArrayBuffer }> {
  let resp: Response;
  try {
    resp = await fetch(`${base}${path}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      // same-origin: la cookie de sesión del proxy de identidad que proteja el despliegue (p. ej. un
      // control de acceso delante del portal) viaja solo cuando portal y API comparten origen. Con
      // `omit` esas peticiones salían sin sesión y el proxy las redirigía al login (bloqueado por CORS).
      // A una API en otro origen no se envía ninguna credencial.
      credentials: "same-origin",
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, `Sin respuesta de la API en ${path}`, "network");
  }
  if (!resp.ok) {
    throw new ApiError(resp.status, `La API respondió ${resp.status} en ${path}`);
  }
  const type = resp.headers.get("content-type") ?? "";
  if (type.includes("text/html")) {
    throw new ApiError(resp.status, `Llegó HTML en vez de JSON en ${path}`, "session");
  }
  let doc: unknown;
  let bytes: ArrayBuffer;
  try {
    bytes = await resp.arrayBuffer();
    doc = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(resp.status, `Respuesta que no es JSON en ${path}`, "shape");
  }
  if (guard && !guard(doc)) {
    throw new ApiError(resp.status, `Documento con una forma inesperada en ${path}`, "shape");
  }
  return { doc: doc as T, bytes };
}

export function getAlertsLatest(signal?: AbortSignal) {
  return getJson("/v1/feed/alerts/latest.json", signal, undefined, isAlertsLatest);
}

/**
 * Todo el índice «head» de un feed, siguiendo el cursor (como mucho `MAX_PAGES` páginas).
 * `complete` es falso si quedaron páginas sin leer: quien pinte cifras con esto debe decirlo.
 */
export async function getAllChanges(
  feed: "all" | "alerts",
  signal?: AbortSignal,
): Promise<{ generatedAt: string; entries: ChangeEntry[]; complete: boolean }> {
  const entries: ChangeEntry[] = [];
  let since: string | null = null;
  let generatedAt = "";
  let complete = false;
  for (let i = 0; i < MAX_PAGES; i++) {
    const q: string = since ? `?since=${encodeURIComponent(since)}` : "";
    const page: ChangesPage = await getJson(`/v1/feed/${feed}/changes${q}`, signal, undefined, isChangesPage);
    generatedAt ||= page.generated_at;
    entries.push(...page.entries);
    if (!page.has_more || !page.next) {
      complete = true;
      break;
    }
    since = page.next;
  }
  return { generatedAt, entries, complete };
}

/**
 * Las entradas de un feed desde un cursor (`?since=`), siguiendo el cursor (VS-FRONT-IA-2, punto 13).
 * El cursor es `AAAA-MM-DDTHH:MM:SS(.fff)Z,VS-CVE-…` (`src/vs/feed/changes.py`). Un 410 (más allá
 * de la retención) o un 400 salen como error: quien pinte lo dice, nunca «sin cambios».
 */
export async function getChangesSince(
  feed: "all" | "alerts",
  since: string,
  signal?: AbortSignal,
): Promise<{ generatedAt: string; entries: ChangeEntry[]; complete: boolean }> {
  const entries: ChangeEntry[] = [];
  let cursor = since;
  let generatedAt = "";
  for (let i = 0; i < MAX_PAGES; i++) {
    const page: ChangesPage = await getJson(`/v1/feed/${feed}/changes?since=${encodeURIComponent(cursor)}`, signal, undefined, isChangesPage);
    generatedAt ||= page.generated_at;
    entries.push(...page.entries);
    if (!page.has_more || !page.next) return { generatedAt, entries, complete: true };
    cursor = page.next;
  }
  return { generatedAt, entries, complete: false };
}

/** Hora del servidor (`generated_at` de la cabeza del índice): el «ahora» de la API, no del navegador. */
export async function getServerNow(signal?: AbortSignal): Promise<string> {
  const page: ChangesPage = await getJson("/v1/feed/alerts/changes?limit=1", signal, undefined, isChangesPage);
  return page.generated_at;
}

export function getVuln(id: string, signal?: AbortSignal) {
  if (!ALERT_ID_RE.test(id)) {
    return Promise.reject(new ApiError(404, `Identificador no válido: ${id}`));
  }
  return getJson(`/v1/vulns/${encodeURIComponent(id)}.json`, signal, undefined, isVulnRecord);
}

/**
 * Cabeza del índice `changes` (primera página): `modified` y `sources` son la salud de las fuentes
 * (CTL-012). Si la API no los trae, salen `null`: quien los pinte no puede dar «activo».
 */
export async function getChangesHead(signal?: AbortSignal) {
  // `limit=1`: solo hace falta la cabecera; la usa el indicador de fuentes de todas las páginas.
  const page = (await getJson("/v1/feed/all/changes?limit=1", signal, undefined, isChangesPage)) as ChangesPage & { modified?: unknown; sources?: unknown };
  const ok = (s: unknown): s is { name: string; status: string; since: string } =>
    isObject(s) && typeof s.name === "string" && typeof s.status === "string" && typeof s.since === "string";
  return {
    generatedAt: page.generated_at,
    modified: typeof page.modified === "string" ? page.modified : null,
    sources: Array.isArray(page.sources) && page.sources.every(ok) ? page.sources : null,
  };
}

/**
 * Documento del día (ADR-0029). `absent` si la API aún no lo publica (404); cualquier otro fallo es
 * un error, y uno de forma lo dice (el adaptador lo trata como desconocido).
 */
export async function getTodayFlow(signal?: AbortSignal): Promise<FlowInput> {
  try {
    const { doc, bytes } = await getJsonBytes("/v1/today/flow.json", signal, undefined, isTodayFlow);
    return { status: "ok", doc, example: false, bytes };
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof ApiError && err.status === 404) return { status: "absent" };
    return { status: "error", shape: err instanceof ApiError && err.kind === "shape" };
  }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const isCost: Guard<CostDoc> = (d): d is CostDoc => isObject(d) && Array.isArray(d.months) && d.months.every((m) => isObject(m) && typeof m.month === "string");

/** Coste real por mes (por defecto, los 12 meses que acaban en el actual). */
export function getMetricsCost(signal?: AbortSignal) {
  return getJson("/v1/metrics/cost.json", signal, undefined, isCost);
}

/** Métricas diarias. Sin rango, los últimos 30 días hasta ayer (lo decide la API); con rango, `from`–`to`. */
export function getMetricsDaily(signal?: AbortSignal, range?: { from: string; to: string }) {
  if (range && !(DAY_RE.test(range.from) && DAY_RE.test(range.to))) {
    return Promise.reject(new ApiError(400, "Rango de días no válido", "http"));
  }
  const q = range ? `?from=${range.from}&to=${range.to}` : "";
  return getJson(`/v1/metrics/daily.json${q}`, signal, undefined, isMetricsDaily);
}
