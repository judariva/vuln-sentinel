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
  /** Desde cuándo tiene el estado actual. Si falla, desde cuándo falla. */
  since: string;
}

export type HeaderSources = { status: "ok"; sources: SourceState[] } | { status: "nodata" } | { status: "error" };

export function toStates(raw: { name: string; status: string; since: string }[]): SourceState[] {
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
  /** Fin de la última lectura correcta del día; `null` si no hay ninguna o no hay documento. */
  lastOk: string | null;
  /** Lecturas del día (de `source_runs`); `null` sin documento. */
  runs: number | null;
}

export interface SourcesPageData {
  rows: SourceRow[];
  /** Hay documento del día: la última lectura correcta es un dato, no un «sin datos». */
  withRuns: boolean;
  modified: string | null;
}

interface RunLike {
  source?: unknown;
  status?: unknown;
  finished_at?: unknown;
}

/** Une el estado de cada fuente con su última lectura correcta. Puro. */
export function sourceRows(states: SourceState[], runs: RunLike[] | null): SourceRow[] {
  return states.map((s) => {
    if (!runs) return { ...s, lastOk: null, runs: null };
    const mine = runs.filter((r) => r.source === s.name);
    const oks = mine
      .filter((r) => typeof r.status === "string" && isSourceOk(r.status) && typeof r.finished_at === "string")
      .map((r) => r.finished_at as string)
      .sort();
    return { ...s, lastOk: oks.at(-1) ?? null, runs: mine.length };
  });
}

export async function loadSourcesPage(signal: AbortSignal): Promise<SourcesPageData> {
  const [head, flow] = await Promise.all([getChangesHead(signal), getTodayFlow(signal)]);
  const doc = flow.status === "ok" ? (flow.doc as unknown as { sources?: unknown; source_runs?: unknown }) : null;
  const docSources = Array.isArray(doc?.sources) ? (doc.sources as { name: string; status: string; since: string }[]) : null;
  const raw = head.sources ?? docSources ?? [];
  const runs = Array.isArray(doc?.source_runs) ? (doc.source_runs as RunLike[]) : null;
  return { rows: sourceRows(toStates(raw), runs), withRuns: runs !== null, modified: head.modified };
}
