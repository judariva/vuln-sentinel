import { FLOW_DEVICE_TYPES, completeDeviceCounts, type FlowCve, type FlowDeviceType, type TodayFlow } from "@/engine/contract";

/**
 * Campos de `/v1/today/flow.json` 1.1.0 (VS-API-2, `docs/feed/today-flow-1.x.md`) que usan En vivo y
 * Tendencias. Todos OPCIONALES para el portal: un documento 1.0.0 no los trae. Regla de VS-FRONT-5:
 * campo presente = dato real; campo ausente = el gráfico sale como en la demo aprobada, rotulado
 * «simulado». Nunca se inventa un valor por defecto (`null` es «no hay dato»).
 *
 * Se leen con comprobación propia: si un campo nuevo no tiene la forma del contrato, se trata como
 * ausente (el resto del documento, que ya validó `isTodayFlow`, sigue valiendo).
 */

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

export const DEVICE_TYPES = FLOW_DEVICE_TYPES;
export type DeviceType = FlowDeviceType;

export interface SourceRun {
  source: string;
  started_at: string;
  finished_at: string | null;
  status: "ok" | "partial" | "unknown";
  items_seen: number;
  items_new: number;
  error_class: string | null;
}

export interface FlowCve11 extends FlowCve {
  discard_reason?: DiscardReason;
  vendor?: string | null;
  product?: string | null;
  device_type?: DeviceType;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

function counts<K extends string>(v: unknown, keys: readonly K[]): Record<K, number> | null {
  if (!isObj(v) || !keys.every((k) => isCount(v[k]))) return null;
  return Object.fromEntries(keys.map((k) => [k, v[k] as number])) as Record<K, number>;
}

/** `discard_counts`: una clave por motivo, todas presentes. Sin ellas, `null`. */
export function discardCounts(doc: TodayFlow): Record<DiscardReason, number> | null {
  return counts((doc as unknown as Record<string, unknown>).discard_counts, DISCARD_REASONS);
}

/** `device_type_counts`: una clave por tipo de equipo (los de 1.3.0 valen 0 en uno anterior). Sin ellas, `null`. */
export function deviceTypeCounts(doc: TodayFlow): Record<DeviceType, number> | null {
  return counts(completeDeviceCounts((doc as unknown as Record<string, unknown>).device_type_counts), DEVICE_TYPES);
}

function isRun(r: unknown): r is SourceRun {
  return (
    isObj(r) &&
    typeof r.source === "string" &&
    isTime(r.started_at) &&
    (r.finished_at === null || isTime(r.finished_at)) &&
    (r.status === "ok" || r.status === "partial" || r.status === "unknown") &&
    isCount(r.items_seen) &&
    isCount(r.items_new)
  );
}

/** `source_runs[]`: cada lectura con su hora y su volumen. Sin la lista (1.0.0), `null`. */
export function sourceRuns(doc: TodayFlow): SourceRun[] | null {
  const v = (doc as unknown as Record<string, unknown>).source_runs;
  if (!Array.isArray(v)) return null;
  return v.filter(isRun).sort((a, b) => a.started_at.localeCompare(b.started_at));
}

/** Motivo de descarte de una CVE, si el documento lo trae y es de la enumeración. */
export function discardOf(c: FlowCve): DiscardReason | null {
  const r = (c as FlowCve11).discard_reason;
  return r && (DISCARD_REASONS as readonly string[]).includes(r) ? r : null;
}
