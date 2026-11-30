import { getChangesSince, getServerNow } from "@/api/client";
import type { ChangeEntry, VulnRecord } from "@/api/types";
import { loadRecords, MAX_RECORDS } from "@/lib/records";

/**
 * «Cambios desde ayer» de Hoy (VS-FRONT-IA-2, punto 13), de `/v1/feed/alerts/changes?since=`:
 * las alertas nuevas, las que suben de nivel y las que entran en CISA KEV en las últimas 24 horas
 * del reloj de la API.
 *
 * El índice lleva un solo tipo por entrada (el de más prioridad: `new` > `withdrawn` > `level_up` >
 * `kev_added`…, `src/vs/feed/osv.py`). Una entrada en KEV que sube a A sale como `level_up`, no como
 * `kev_added`. Por eso «entran en KEV» junta las `kev_added` con las que, según su registro firmado,
 * se observaron en KEV dentro de la ventana. Si un registro no se puede leer, esa parte es
 * desconocida y se dice.
 */

export const WINDOW_MS = 24 * 3600_000;
/** El ID más bajo posible: el cursor empieza justo antes de cualquier entrada de ese instante. */
const FIRST_ID = "VS-CVE-0000-0000";

export interface ChangeItem {
  id: string;
  /** Nivel actual (el de la última entrada de la ventana). */
  level: string;
  at: string;
}

export interface ChangesSince {
  since: string;
  until: string;
  /** Falso: quedaron páginas sin leer (más de 20): las listas pueden ir cortas. */
  complete: boolean;
  fresh: ChangeItem[];
  up: ChangeItem[];
  kev: ChangeItem[];
  /** CVE de la ventana cuyo registro no se pudo leer o no se leyó (tope): su KEV es desconocido. */
  kevUnknown: number;
}

export function cursorAt(iso: string): string {
  return `${new Date(iso).toISOString()},${FIRST_ID}`;
}

/** Agrupa las entradas de la ventana. Puro: lo prueba `changes-since.test.ts`. */
export function groupChanges(entries: ChangeEntry[], since: string, records: Map<string, VulnRecord | "error"> | null): Omit<ChangesSince, "since" | "until" | "complete"> {
  const last = new Map<string, ChangeEntry>();
  const types = new Map<string, Set<string>>();
  for (const e of entries) {
    const prev = last.get(e.id);
    if (!prev || e.modified >= prev.modified) last.set(e.id, e);
    (types.get(e.id) ?? types.set(e.id, new Set()).get(e.id)!).add(e.type);
  }
  const item = (id: string): ChangeItem => ({ id, level: last.get(id)!.level, at: last.get(id)!.modified });
  const byTime = (a: ChangeItem, b: ChangeItem) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id);
  const ids = [...last.keys()];
  const fresh = ids.filter((id) => types.get(id)!.has("new")).map(item).sort(byTime);
  // Una nueva que además sube en la ventana cuenta como nueva (con su nivel de ahora), no dos veces.
  const up = ids.filter((id) => types.get(id)!.has("level_up") && !types.get(id)!.has("new")).map(item).sort(byTime);
  const sinceMs = Date.parse(since);
  let kevUnknown = 0;
  const kev = ids
    .filter((id) => {
      if (types.get(id)!.has("kev_added")) return true;
      const rec = records?.get(id);
      if (!rec || rec === "error") {
        kevUnknown++;
        return false;
      }
      const k = rec.database_specific.vuln_sentinel.signals.kev;
      const seen = Date.parse(k.observed_at ?? "");
      return k.cisa && Number.isFinite(seen) && seen >= sinceMs;
    })
    .map(item)
    .sort(byTime);
  return { fresh, up, kev, kevUnknown };
}

export async function loadChangesSince(signal: AbortSignal): Promise<ChangesSince> {
  const until = await getServerNow(signal);
  const since = new Date(Date.parse(until) - WINDOW_MS).toISOString();
  const page = await getChangesSince("alerts", cursorAt(since), signal);
  const ids = [...new Set(page.entries.filter((e) => e.type !== "kev_added").map((e) => e.id))];
  const records = ids.length ? await loadRecords(ids.slice(0, MAX_RECORDS), signal) : new Map<string, VulnRecord | "error">();
  return { since, until, complete: page.complete, ...groupChanges(page.entries, since, records) };
}
