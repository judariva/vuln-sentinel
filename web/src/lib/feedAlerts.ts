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
  /** Las alertas que cambiaron hoy (las del día). */
  alerts: DayAlert[];
  /**
   * Alertas vigentes en `latest.json` (A, B o C y sin retirar), hayan cambiado hoy o no. Que hoy no
   * cambie ninguna no es «ninguna alerta»: solo lo es si no queda ninguna vigente (I5 / H9).
   */
  active: number;
  /**
   * `false` si el feed de cambios de alertas tenía más páginas de las que se leen: las alertas del
   * día son un mínimo y «ninguna» no se puede afirmar.
   */
  complete: boolean;
}

/** Vigente: con nivel A, B o C y sin retirar (`withdrawn: true` conserva el nivel, pero no cuenta). */
export const isActive = (a: { level: string; withdrawn?: boolean }) => (LEVELS as string[]).includes(a.level) && a.withdrawn !== true;

const isDevice = (t: unknown): t is FlowDeviceType => typeof t === "string" && (FLOW_DEVICE_TYPES as readonly string[]).includes(t);

/**
 * Sin documento del día: las alertas del feed, como `DayAlert`. Con `latest.json` 1.1.0, el tipo de
 * equipo, el fabricante, el producto y el CVSS salen de su entrada (VS-FRONT-IA-2, punto 9: así el
 * filtro por tipo de Hoy funciona sin esperar a los registros). Con un 1.0.0, los da el registro.
 */
export async function loadFeedAlerts(signal: AbortSignal): Promise<FeedAlerts> {
  const [changes, latest] = await Promise.all([getAllChanges("alerts", signal), getAlertsLatest(signal)]);
  const s = summarizeToday(changes.generatedAt || latest.generated_at, changes.entries, latest.alerts);
  const byId = new Map(latest.alerts.map((a) => [a.id, a]));
  const alerts = LEVELS.flatMap((lv) =>
    s.byLevel[lv].map((a) => {
      const l = byId.get(a.id);
      return {
        id: a.id,
        level: lv,
        source: "feed",
        observedAt: a.lastChange,
        publishedAt: null,
        vendor: l?.vendor ?? null,
        product: l?.product ?? null,
        device: isDevice(l?.device_type) ? l.device_type : null,
        cvss: typeof l?.cvss_score === "number" ? l.cvss_score : null,
        epss: null,
        kevDue: typeof l?.kev_due_date === "string" ? l.kev_due_date : l ? null : undefined,
      };
    }),
  );
  return { day: s.day, generatedAt: s.generatedAt, alerts, active: latest.alerts.filter(isActive).length, complete: changes.complete };
}

/** Completa una alerta del feed con su registro: fabricante, producto y tipo (si el registro lo trae). */
export function withRecord(a: DayAlert, rec: VulnRecord | "error" | undefined): DayAlert {
  if (!rec || rec === "error") return a;
  const kev = rec.database_specific.vuln_sentinel.signals.kev;
  const kevDue = kev.cisa && typeof kev.due_date === "string" ? kev.due_date : null;
  const named = rec.affected?.find((x) => x.database_specific?.vendor || x.database_specific?.product)?.database_specific;
  const dt = rec.database_specific.vuln_sentinel.device_type;
  const device = isDevice(dt) ? dt : a.device;
  // El nombre del registro manda: `latest.json` lo trae normalizado (minúsculas) y la tarjeta lo enseña.
  return { ...a, vendor: named?.vendor ?? a.vendor ?? null, product: named?.product ?? a.product ?? null, device, publishedAt: a.publishedAt ?? rec.published, kevDue: a.kevDue ?? kevDue };
}

/** Lo que dicen las tarjetas de su registro firmado: arreglo, mientras tanto y resumen. */
export function detailOf(rec: VulnRecord | "error" | undefined): AlertDetailFields | "unknown" {
  if (!rec || rec === "error") return "unknown";
  const s = rec.database_specific.vuln_sentinel.signals;
  const summary = rec.summary ? (rec.summary.length > 180 ? `${rec.summary.slice(0, 179)}…` : rec.summary) : null;
  return { fix: s.fix.available && s.fix.versions.length ? s.fix.versions.join(", ") : null, meanwhile: s.mitigation?.[0]?.text ?? null, summary };
}
