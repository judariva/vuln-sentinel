import { getVuln } from "@/api/client";
import type { VulnRecord } from "@/api/types";

/** Como mucho se leen tantos registros (una petición por CVE). Quien los pinte dice cuántos leyó. */
export const MAX_RECORDS = 24;

/**
 * Registros firmados de las alertas (`/v1/vulns/{id}.json`), las primeras `MAX_RECORDS` en el orden
 * dado. Un registro que no se puede leer queda como `"error"`: su detalle es desconocido, nunca
 * inventado. Fuera del tope, no hay entrada.
 */
export async function loadRecords(ids: string[], signal: AbortSignal): Promise<Map<string, VulnRecord | "error">> {
  const head = ids.slice(0, MAX_RECORDS);
  const got = await Promise.allSettled(head.map((id) => getVuln(id, signal)));
  if (signal.aborted) throw new DOMException("abortado", "AbortError");
  return new Map(head.map((id, i) => [id, got[i].status === "fulfilled" ? (got[i] as PromiseFulfilledResult<VulnRecord>).value : "error"]));
}
