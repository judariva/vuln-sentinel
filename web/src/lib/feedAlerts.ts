import { getAlertsLatest, getAllChanges } from "@/api/client";
import type { VulnRecord } from "@/api/types";
import type { AlertDetailFields } from "@/components/AlertCard";
import { FLOW_DEVICE_TYPES, type FlowDeviceType } from "@/engine/contract";
import type { AlertLevel, DayAlert } from "@/lib/day";
import { summarizeToday } from "@/lib/today";

/**
 * Las alertas del día cuando no hay documento del día: salen del feed de alertas firmado, que es un
 * hecho y no se esconde. Lo usan Hoy y, desde VS-FRONT-IA-1 (cambio 2), también Inicio: así las dos
 * pantallas enseñan las mismas alertas reales y nunca unas simuladas.
 */

const LEVELS: AlertLevel[] = ["A", "B", "C"];

export interface FeedAlerts {
  day: string;
  generatedAt: string;
  alerts: DayAlert[];
}

/** Sin documento del día: las alertas del feed, como `DayAlert` (sin tipo ni nota: los da el registro). */
export async function loadFeedAlerts(signal: AbortSignal): Promise<FeedAlerts> {
  const [changes, latest] = await Promise.all([getAllChanges("alerts", signal), getAlertsLatest(signal)]);
  const s = summarizeToday(changes.generatedAt || latest.generated_at, changes.entries, latest.alerts);
  const alerts = LEVELS.flatMap((lv) =>
    s.byLevel[lv].map((a) => ({ id: a.id, level: lv, source: "feed", observedAt: a.lastChange, publishedAt: null, vendor: null, product: null, device: null, cvss: null, epss: null })),
  );
  return { day: s.day, generatedAt: s.generatedAt, alerts };
}

/** Completa una alerta del feed con su registro: fabricante, producto y tipo (si el registro lo trae). */
export function withRecord(a: DayAlert, rec: VulnRecord | "error" | undefined): DayAlert {
  if (!rec || rec === "error") return a;
  const named = rec.affected?.find((x) => x.database_specific?.vendor || x.database_specific?.product)?.database_specific;
  const dt = rec.database_specific.vuln_sentinel.device_type;
  const device = (FLOW_DEVICE_TYPES as readonly string[]).includes(dt ?? "") ? (dt as FlowDeviceType) : a.device;
  return { ...a, vendor: a.vendor ?? named?.vendor ?? null, product: a.product ?? named?.product ?? null, device, publishedAt: a.publishedAt ?? rec.published };
}

/** Lo que dicen las tarjetas de su registro firmado: arreglo, mientras tanto y resumen. */
export function detailOf(rec: VulnRecord | "error" | undefined): AlertDetailFields | "unknown" {
  if (!rec || rec === "error") return "unknown";
  const s = rec.database_specific.vuln_sentinel.signals;
  const summary = rec.summary ? (rec.summary.length > 180 ? `${rec.summary.slice(0, 179)}…` : rec.summary) : null;
  return { fix: s.fix.available && s.fix.versions.length ? s.fix.versions.join(", ") : null, meanwhile: s.mitigation?.[0]?.text ?? null, summary };
}
