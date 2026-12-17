import { getChangesHead, getTodayFlow } from "@/api/client";
import { isSourceOk } from "@/engine/contract";

/**
 * Salud de las fuentes (VS-FRONT-IA-2, punto 10). Dos lecturas públicas:
 *
 * - Cabecera de todas las páginas: `sources` de la cabeza del índice (`/v1/feed/all/changes`), que no
 *   depende del documento del día. `{name, status, since}`: estado y desde cuándo lo tiene.
 * - Página `/fuentes`: además, `source_runs` del documento del día (`/v1/today/flow.json`), de donde
 *   sale la última lectura correcta. Sin documento, esa columna dice «sin datos».
 *
 * Nunca se enseñan el texto del error ni los umbrales internos: solo estado y fechas.
 */

export interface SourceState {
  name: string;
  ok: boolean;
  status: string;
  /**
   * Desde cuándo tiene el estado actual. Si falla, desde cuándo falla. `null` si viene del documento
   * del día con `since: null` (el esquema lo permite): la página dice «—», no se inventa una fecha.
   */
  since: string | null;
}

export type HeaderSources = { status: "ok"; sources: SourceState[] } | { status: "nodata" } | { status: "error" };

export function toStates(raw: { name: string; status: string; since: string | null }[]): SourceState[] {
  return raw.map((s) => ({ name: s.name, ok: isSourceOk(s.status), status: s.status.toLowerCase(), since: s.since })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadHeaderSources(signal: AbortSignal): Promise<HeaderSources> {
  try {
    const head = await getChangesHead(signal);
    if (!head.sources || head.sources.length === 0) return { status: "nodata" };
    return { status: "ok", sources: toStates(head.sources) };
  } catch (err) {
    if (signal.aborted) throw err;
    return { status: "error" };
  }
}

export interface SourceRow extends SourceState {
  /**
   * Última lectura correcta del día: su fin o, si el documento no lo trae (`finished_at: null`, que el
   * esquema permite), su inicio. `null` si no hay ninguna o no hay documento.
   */
  lastOk: string | null;
  /** Lecturas del día (de `source_runs`); `null` sin documento. Con `runsCut`, un mínimo. */
  runs: number | null;
  /**
   * F3: el estado sale de la cabecera del feed y las lecturas del documento del día, dos instantes
   * distintos. `true` si el documento dice otro estado para esta fuente: manda la cabecera y la fila lo avisa.
   */
  conflict: boolean;
}

export interface SourcesPageData {
  rows: SourceRow[];
  /** Hay documento del día: la última lectura correcta es un dato, no un «sin datos». */
  withRuns: boolean;
  /**
   * `source_runs` llega al tope del contrato (`docs/feed/today-flow-1.x.md`: como mucho 1 000, las
   * últimas): puede ir recortado y cada recuento de lecturas es «al menos n».
   */
  runsCut: boolean;
  modified: string | null;
}

/** Tope de `source_runs` en el documento del día (contrato 1.1.0). */
export const SOURCE_RUNS_MAX = 1000;

interface RunLike {
  source?: unknown;
  status?: unknown;
  started_at?: unknown;
  finished_at?: unknown;
}

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** Une el estado de cada fuente con su última lectura correcta. Puro. */
export function sourceRows(states: SourceState[], runs: RunLike[] | null, docStatus: ReadonlyMap<string, string> | null = null): SourceRow[] {
  return states.map((s) => {
    const other = docStatus?.get(s.name.toLowerCase());
    const conflict = other !== undefined && other.toLowerCase() !== s.status;
    if (!runs) return { ...s, lastOk: null, runs: null, conflict };
    const mine = runs.filter((r) => r.source === s.name);
    // Una lectura correcta sin `finished_at` (lo permite el esquema) cuenta, con su hora de inicio.
    const oks = mine
      .filter((r) => typeof r.status === "string" && isSourceOk(r.status))
      .map((r) => (isIso(r.finished_at) ? r.finished_at : isIso(r.started_at) ? r.started_at : null))
      .filter((at): at is string => at !== null)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return { ...s, lastOk: oks.at(-1) ?? null, runs: mine.length, conflict };
  });
}

type RawSource = { name: string; status: string; since: string | null };

export async function loadSourcesPage(signal: AbortSignal): Promise<SourcesPageData> {
  const [head, flow] = await Promise.all([getChangesHead(signal), getTodayFlow(signal)]);
  const doc = flow.status === "ok" ? (flow.doc as unknown as { sources?: unknown; source_runs?: unknown }) : null;
  const docSources = Array.isArray(doc?.sources) ? (doc.sources as RawSource[]) : null;
  // Una cabeza con `sources: []` no dice nada de las fuentes: manda el documento del día (F4).
  const raw: RawSource[] = head.sources?.length ? head.sources : (docSources ?? head.sources ?? []);
  const runs = Array.isArray(doc?.source_runs) ? (doc.source_runs as RunLike[]) : null;
  // Solo hay discrepancia que avisar si la cabecera trajo estados propios: sin ella manda el documento.
  const docStatus = head.sources?.length && docSources ? new Map(docSources.map((d) => [d.name.toLowerCase(), d.status])) : null;
  return { rows: sourceRows(toStates(raw), runs, docStatus), withRuns: runs !== null, runsCut: runs !== null && runs.length >= SOURCE_RUNS_MAX, modified: head.modified };
}
