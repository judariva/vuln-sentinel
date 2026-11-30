import type { LatestAlert } from "@/api/types";
import { FLOW_DEVICE_TYPES, type FlowDeviceType } from "@/engine/contract";
import type { AlertLevel } from "@/lib/day";

/**
 * Página Alertas (VS-FRONT-IA-2, punto 12): la lista de `/v1/feed/alerts/latest.json` 1.1.0 con
 * buscador por CVE y filtros en la URL (`?nivel=A&tipo=router&fabricante=cisco&q=2099-1001`).
 *
 * Todo es puro: la página solo pinta. Un parámetro que no se entiende se ignora (no filtra), y la
 * página lo dice; nunca deja la lista vacía por un valor mal escrito.
 */

export const ALERT_LEVELS: AlertLevel[] = ["A", "B", "C"];

export interface AlertFilters {
  nivel: AlertLevel | null;
  tipo: FlowDeviceType | null;
  /** Fabricante normalizado (minúsculas, sin acentos), como lo publica `latest.json`. */
  fabricante: string | null;
  /** Texto del buscador, ya normalizado (mayúsculas, sin espacios). */
  q: string | null;
}

/** Parámetros que estaban en la URL y no se han entendido: la página lo avisa. */
export interface ParsedFilters {
  filters: AlertFilters;
  ignored: string[];
}

/** `Cisco Systems` → `cisco systems`; `Telefónica` → `telefonica`. Igual que `latest.json`. */
export function normVendor(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** `cve-2099-1001`, `VS-CVE-2099-1001` y ` 2099-1001 ` buscan lo mismo. */
export function normQuery(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, "");
}

export function parseFilters(search: string | URLSearchParams): ParsedFilters {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const ignored: string[] = [];
  const nivelRaw = p.get("nivel");
  const nivel = nivelRaw && (ALERT_LEVELS as string[]).includes(nivelRaw.toUpperCase()) ? (nivelRaw.toUpperCase() as AlertLevel) : null;
  if (nivelRaw && !nivel) ignored.push("nivel");
  const tipoRaw = p.get("tipo");
  const tipo = tipoRaw && (FLOW_DEVICE_TYPES as readonly string[]).includes(tipoRaw) ? (tipoRaw as FlowDeviceType) : null;
  if (tipoRaw && !tipo) ignored.push("tipo");
  const fab = p.get("fabricante");
  const q = p.get("q");
  return {
    filters: {
      nivel,
      tipo,
      fabricante: fab && normVendor(fab) ? normVendor(fab) : null,
      q: q && normQuery(q) ? normQuery(q) : null,
    },
    ignored,
  };
}

/** La búsqueda de la URL con un filtro cambiado (o quitado con `null`). Conserva lo demás. */
export function withFilter(search: string, key: "nivel" | "tipo" | "fabricante" | "q", value: string | null): string {
  const p = new URLSearchParams(search);
  if (value === null || value === "") p.delete(key);
  else p.set(key, value);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function hasFilters(f: AlertFilters): boolean {
  return Boolean(f.nivel || f.tipo || f.fabricante || f.q);
}

const RANK: Record<string, number> = { A: 0, B: 1, C: 2 };

/** Solo A, B y C, de la más urgente a la menos; dentro de un nivel, el cambio más reciente primero. */
export function sortAlerts(alerts: LatestAlert[]): LatestAlert[] {
  return alerts
    .filter((a) => a.level in RANK)
    .sort((x, y) => RANK[x.level] - RANK[y.level] || (y.level_changed_at ?? y.modified).localeCompare(x.level_changed_at ?? x.modified) || x.id.localeCompare(y.id));
}

export function filterAlerts(alerts: LatestAlert[], f: AlertFilters): LatestAlert[] {
  return alerts.filter((a) => {
    if (f.nivel && a.level !== f.nivel) return false;
    if (f.tipo && (a.device_type ?? null) !== f.tipo) return false;
    if (f.fabricante && (!a.vendor || normVendor(a.vendor) !== f.fabricante)) return false;
    if (f.q && !a.id.toUpperCase().includes(f.q)) return false;
    return true;
  });
}

/** Fabricantes de la lista, para el selector: cada uno una vez, por orden alfabético. */
export function vendorsOf(alerts: LatestAlert[]): string[] {
  return [...new Set(alerts.map((a) => (a.vendor ? normVendor(a.vendor) : "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
}

/** ¿El documento es 1.1.0 o posterior? Un 1.0.0 no trae tipo ni fabricante: la página lo dice. */
export function hasDetailFields(alerts: LatestAlert[]): boolean {
  return alerts.length === 0 || alerts.some((a) => "device_type" in a || "vendor" in a);
}
