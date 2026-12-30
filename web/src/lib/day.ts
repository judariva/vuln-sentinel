import {
  DISCARD_REASONS,
  FLOW_DEVICE_TYPES,
  completeDeviceCounts,
  isSourceOk,
  type DiscardReason,
  type FlowCve,
  type FlowDeviceType,
  type TodayFlow,
} from "@/engine/contract";
import { labels, t } from "@/i18n";
import { withdrawnOfFlow } from "@/lib/today";

/**
 * El número del día (D-6 de VS-FRONT-5). Portada, Hoy y En vivo sacan sus totales SOLO de
 * `/v1/today/flow.json` (contrato `docs/feed/today-flow-1.x.md`):
 *
 * - «avisos de hoy» = `counts.ingested`; su desglose, `discard_counts` (suma lo mismo);
 * - «piden actuar» = `discard_counts.alerted` (o `A + B + C` en un 1.0.0), nunca la longitud de
 *   `cves[]`, que puede ir recortado (`complete: false`);
 * - las alertas son las `cves[]` con `level_final` distinto de `none`.
 *
 * Retiradas (1.2.0, D3-4): una CVE con `withdrawn: true` conserva su nivel y cuenta en `counts` y
 * en `discard_counts.alerted`, pero no es una alerta. Si el documento dice cuáles son
 * (`withdrawnOfFlow`), se restan de A, B, C y `alerted`, pasan al motivo `rejected` (el desglose
 * sigue sumando `total`) y no salen en `alerts`. Con 1.1.0, como hasta ahora. Con 1.2.0 y la lista
 * recortada, se restan las que se ven y `atMost` dice que el resto es una cota superior.
 *
 * Los campos de 1.1.0 son opcionales aquí: un 1.0.0 no los trae. Un valor fuera de su contrato
 * (número fuera de rango, enumeración desconocida, recuentos que no suman) cuenta como ausente, y
 * quien lo pinte rotula «simulado». Nunca se mezcla con `/v1/metrics/daily.json`.
 */

export type AlertLevel = "A" | "B" | "C";
export type DeviceKind = Exclude<FlowDeviceType, "unknown">;

/** Los tipos de equipo conocidos, en el orden de las columnas del plano. */
export const DEVICE_KINDS: readonly DeviceKind[] = FLOW_DEVICE_TYPES.filter((t): t is DeviceKind => t !== "unknown");

export const DEVICE_KIND_LABEL: Record<FlowDeviceType, string> = labels({
  firewall_vpn: "device.firewall_vpn",
  router: "device.router",
  server: "device.server",
  database: "device.database",
  endpoint: "device.endpoint",
  mobile: "device.mobile",
  cloud: "device.cloud",
  web_app: "device.web_app",
  library: "device.library",
  iot_ot: "device.iot_ot",
  os: "device.os",
  unknown: "device.unknown",
});

/** Nombre del nivel (`level.X.name`): insignias, títulos y filtros. */
export const LEVEL_TEXT: Record<AlertLevel, string> = labels({ A: "level.A.name", B: "level.B.name", C: "level.C.name" });

/** Plazo que propone el nivel (`level.*.action` del catálogo de textos). */
export const LEVEL_ACTION: Record<AlertLevel, string> = labels({ A: "level.A.action", B: "level.B.action", C: "level.C.action" });

/** Nombre corto del nivel (`level.X.chart`): solo rótulos de gráficos, donde el largo se corta. */
export const LEVEL_CHART_TEXT: Record<AlertLevel, string> = labels({ A: "level.A.chart", B: "level.B.chart", C: "level.C.chart" });

export interface DayAlert {
  id: string;
  level: AlertLevel;
  source: string;
  /** `null` si el documento no trae `observed_at` (el esquema lo permite). */
  observedAt: string | null;
  /** Fecha de publicación en la fuente (`source_published_at`), si la trae. */
  publishedAt: string | null;
  vendor: string | null;
  product: string | null;
  /** `null` si el documento no lo trae (1.0.0). `unknown` es dato: no se sabe de qué equipo es. */
  device: FlowDeviceType | null;
  cvss: number | null;
  epss: number | null;
  /**
   * Fecha límite de KEV (`AAAA-MM-DD`, `signals.kev.due_date`). `undefined`: aún no se sabe (el
   * documento del día no la trae; se completa con la ficha o `latest.json`); `null`: no está en KEV.
   */
  kevDue?: string | null;
}

export interface DaySource {
  name: string;
  ok: boolean;
  status: string;
  /** CVE del documento que vienen de esta fuente (de las listadas). */
  listed: number;
}

export interface Day {
  day: string;
  generatedAt: string;
  /** Falso: `cves[]` va recortado; los recuentos siguen siendo del día entero. */
  complete: boolean;
  /**
   * Solo sin documento del día: `false` si el feed de cambios de alertas quedó a medias. Entonces
   * `alerts`, `alerted` y `byLevel` son un mínimo y cero no es «ninguna».
   */
  alertsComplete?: boolean;
  /** Avisos de hoy (`counts.ingested`). */
  total: number;
  /** Piden actuar (`discard_counts.alerted`, o `A + B + C`). */
  alerted: number;
  byLevel: Record<AlertLevel, number>;
  /** Desglose del día entero por motivo (1.1.0); `null` si falta o no suma `total`. */
  discards: Record<DiscardReason, number> | null;
  /** Avisos del día por tipo de equipo (1.1.0); `null` si falta o no suma `total`. */
  devices: Record<FlowDeviceType, number> | null;
  /** Las alertas listadas, por urgencia (A → C) y, dentro de cada nivel, la más reciente primero. */
  alerts: DayAlert[];
  /**
   * Retiradas con nivel ya restadas de `alerted` y `byLevel` (documento 1.2.0). `null`: el documento
   * no dice cuáles están retiradas (1.1.0 o lista recortada) y no se ha restado nada.
   */
  withdrawn?: number | null;
  /**
   * VS-DATA-3C: documento 1.2.0 con la lista recortada (`withdrawnOfFlow` no exacto). `alerted` y
   * `byLevel` son una cota superior: pueden incluir retiradas que no salen en la lista. Quien los
   * pinta pone «como mucho n» y lo explica.
   */
  atMost?: boolean;
  /** Todas las CVE listadas (para las nubes y los ríos). */
  listed: FlowCve[];
  sources: DaySource[];
}

const RANK: Record<AlertLevel, number> = { A: 0, B: 1, C: 2 };
const VENDOR_RE = /^[a-z0-9][a-z0-9 ._+&/,()'-]{0,63}$/;

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Orden de urgencia de las alertas (H7): primero el nivel (A, B, C); dentro de cada nivel, la fecha
 * límite de KEV más próxima (las vencidas, primero); las que no la tienen o no se sabe, después, y
 * entre ellas la más reciente. Devuelve una copia.
 */
export function sortByUrgency<T extends Pick<DayAlert, "id" | "level" | "observedAt" | "kevDue">>(alerts: readonly T[]): T[] {
  const due = (a: T) => (typeof a.kevDue === "string" && DUE_RE.test(a.kevDue) ? a.kevDue : null);
  return [...alerts].sort((a, b) => {
    const da = due(a);
    const db = due(b);
    return (
      RANK[a.level] - RANK[b.level] ||
      (da === null ? 1 : 0) - (db === null ? 1 : 0) ||
      (da && db ? da.localeCompare(db) : 0) ||
      (b.observedAt ?? "").localeCompare(a.observedAt ?? "") ||
      a.id.localeCompare(b.id)
    );
  });
}

/** Recuentos con TODAS las claves del contrato y que suman `total`; si no, `null`. */
function counts<K extends string>(raw: Partial<Record<K, number>> | undefined, keys: readonly K[], total: number): Record<K, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out = {} as Record<K, number>;
  let sum = 0;
  for (const k of keys) {
    const v = raw[k];
    if (!isCount(v)) return null;
    out[k] = v;
    sum += v;
  }
  return sum === total ? out : null;
}

const score = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const name = (v: unknown): string | null => (typeof v === "string" && VENDOR_RE.test(v) ? v : null);
const device = (v: unknown): FlowDeviceType | null => ((FLOW_DEVICE_TYPES as readonly string[]).includes(v as string) ? (v as FlowDeviceType) : null);

export function dayAlert(c: FlowCve): DayAlert | null {
  if (c.level_final === "none") return null;
  return {
    id: c.id,
    level: c.level_final,
    source: c.source,
    observedAt: c.observed_at,
    publishedAt: c.source_published_at && !Number.isNaN(Date.parse(c.source_published_at)) ? c.source_published_at : null,
    vendor: name(c.vendor),
    product: name(c.product),
    device: device(c.device_type),
    cvss: score(c.cvss_score, 10),
    epss: score(c.epss, 1),
  };
}

export function dayFromFlow(doc: TodayFlow): Day {
  const c = doc.counts;
  const total = c.ingested;
  const raw = counts(doc.discard_counts, DISCARD_REASONS, total);
  const w = withdrawnOfFlow(doc);
  // Un `alerted` menor que las retiradas con nivel no cuadra: sin desglose (nunca un negativo).
  const discards = raw && w ? (raw.alerted >= w.total ? { ...raw, alerted: raw.alerted - w.total, rejected: raw.rejected + w.total } : null) : raw;
  const byLevel = w ? { A: c.A - w.byLevel.A, B: c.B - w.byLevel.B, C: c.C - w.byLevel.C } : { A: c.A, B: c.B, C: c.C };
  const alerts = sortByUrgency(
    doc.cves
      .filter((x) => !w?.ids.has(x.id))
      .map(dayAlert)
      .filter((a): a is DayAlert => a !== null),
  );
  const listedBy = new Map<string, number>();
  for (const x of doc.cves) listedBy.set(x.source, (listedBy.get(x.source) ?? 0) + 1);
  const names = [...new Set([...doc.sources.map((s) => s.name), ...listedBy.keys()])];
  const status = new Map(doc.sources.map((s) => [s.name, s.status]));
  return {
    day: doc.day,
    generatedAt: doc.generated_at,
    complete: doc.complete,
    total,
    alerted: discards ? discards.alerted : byLevel.A + byLevel.B + byLevel.C,
    byLevel,
    discards,
    devices: counts(completeDeviceCounts(doc.device_type_counts), FLOW_DEVICE_TYPES, total),
    alerts,
    withdrawn: w ? w.total : null,
    atMost: w ? !w.exact : false,
    listed: doc.cves,
    sources: names.map((n) => {
      const st = status.get(n) ?? "unknown";
      return { name: n, status: st, ok: isSourceOk(st), listed: listedBy.get(n) ?? 0 };
    }),
  };
}

/** Las etapas del embudo del día (de lo publicado a lo que se explota ya), del día entero. */
export interface FunnelStep {
  /** `null`: la etapa no se sabe (sin el feed de alertas). Se pinta «Sin datos», nunca 0. */
  n: number | null;
  label: string;
}

export function funnelSteps(d: Day, fromCounts: { eligible: number; candidates: number } | null): FunnelStep[] {
  if (d.discards) {
    const x = d.discards;
    const clean = d.total - x.rejected - x.not_eligible_baseline - x.not_eligible_old - x.no_product;
    const exposed = clean - x.not_exposed - x.no_impact;
    return [
      { n: d.total, label: t("day.funnel.total") },
      { n: clean, label: t("day.funnel.clean") },
      { n: exposed, label: t("day.funnel.exposed") },
      { n: d.alerted, label: t("day.funnel.alerted") },
      { n: d.byLevel.A, label: t("day.funnel.exploited") },
    ];
  }
  const e = fromCounts ?? { eligible: d.total, candidates: d.alerted };
  return [
    { n: d.total, label: t("day.funnel.total") },
    { n: e.eligible, label: t("day.funnel.eligible") },
    { n: e.candidates, label: t("day.funnel.candidates") },
    { n: d.alerted, label: t("day.funnel.alerted") },
    { n: d.byLevel.A, label: t("day.funnel.exploited") },
  ];
}

/** Destinos del río: descartados en la limpieza, los que no llegan a C, y A, B o C. */
export type Fate = "d1" | "d2" | AlertLevel;

export function riverFates(d: Day, fromCounts: { eligible: number }): Record<Fate, number> {
  const { A, B, C } = d.byLevel;
  if (d.discards) {
    const x = d.discards;
    const d1 = x.rejected + x.not_eligible_baseline + x.not_eligible_old + x.no_product;
    return { d1, d2: d.total - d1 - d.alerted, A, B, C };
  }
  const d1 = Math.max(0, d.total - fromCounts.eligible);
  return { d1, d2: Math.max(0, d.total - d1 - d.alerted), A, B, C };
}

/** Alertas por tipo de equipo. Sin tipo (`null`) cuenta como `unknown`: la suma da el total. */
export function alertsByDevice(alerts: readonly DayAlert[]): Record<FlowDeviceType, Record<AlertLevel, number>> {
  const out = Object.fromEntries(FLOW_DEVICE_TYPES.map((t) => [t, { A: 0, B: 0, C: 0 }])) as Record<FlowDeviceType, Record<AlertLevel, number>>;
  for (const a of alerts) out[a.device ?? "unknown"][a.level]++;
  return out;
}

/** Nombre corto de una alerta para un rótulo: producto, o fabricante, o el identificador. */
export function alertName(a: Pick<DayAlert, "id" | "vendor" | "product">, max = 26): string {
  const raw = a.product ? (a.vendor && !a.product.startsWith(a.vendor) ? `${a.vendor} ${a.product}` : a.product) : (a.vendor ?? a.id);
  return raw.length > max ? `${raw.slice(0, max - 1)}…` : raw;
}
