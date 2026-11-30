import type { VulnRecord } from "@/api/types";
import { DISCARD_REASONS, FLOW_DEVICE_TYPES, type DiscardReason, type FlowDeviceType } from "@/engine/contract";
import { DEVICE_KIND_LABEL, alertName, type AlertLevel, type Day, type DayAlert } from "@/lib/day";

/**
 * Datos de Hoy (VS-FRONT-5, tramo 3) desde el contrato de la API (D-8). Cada pieza dice si es real
 * o simulada y, si es simulada, qué campo falta:
 *
 * - F «N de M»: `counts.ingested` y `discard_counts.alerted`; pestañas con `discard_counts`
 *   (motivo), `cves[].vendor` (fabricante, de las listadas) y `device_type_counts` (tipo).
 * - H «cuánto llevan abiertas»: `published` del registro OSV (o `source_published_at`),
 *   `signals.fix.first_fixed_at` y `signals.kev.due_date` (VS-API-2, opcionales).
 * - L «mapa de bloques»: `cves[].device_type` y `cves[].vendor` de las CVE listadas.
 */

const RANK: Record<AlertLevel, number> = { A: 0, B: 1, C: 2 };

// -- F ------------------------------------------------------------------------------------------------

export interface Bar {
  label: string;
  n: number;
  /** `alert`: rojo de A (piden actuar); `unknown`: gris; `signal`: azul. */
  tone: "alert" | "unknown" | "signal";
}

export const DISCARD_LABEL: Record<DiscardReason, string> = {
  alerted: "Piden actuar (A, B o C)",
  rejected: "Retiradas por su autor",
  not_eligible_baseline: "De la carga inicial, sin nada nuevo",
  not_eligible_old: "Antiguas y sin señal nueva",
  no_product: "Sin producto o versión concretos",
  not_exposed: "Producto no expuesto o poco usado",
  no_impact: "No permiten tomar el control",
  no_exploit_evidence: "Sin evidencia suficiente",
  other: "Otro motivo",
};

export interface FTabs {
  motivo: Bar[] | null;
  fab: { bars: Bar[]; of: number } | null;
  tipo: Bar[] | null;
}

export function fTabs(d: Day): FTabs {
  const motivo: Bar[] | null = d.discards
    ? DISCARD_REASONS.filter((r) => r !== "alerted" && d.discards![r] > 0)
        .map((r): Bar => ({ label: DISCARD_LABEL[r], n: d.discards![r], tone: "unknown" }))
        .sort((a, b) => b.n - a.n)
        .concat([{ label: DISCARD_LABEL.alerted, n: d.discards.alerted, tone: "alert" }])
    : null;
  const vendors = new Map<string, number>();
  for (const c of d.listed) if (typeof c.vendor === "string" && c.vendor) vendors.set(c.vendor, (vendors.get(c.vendor) ?? 0) + 1);
  let fab: FTabs["fab"] = null;
  if (vendors.size) {
    const sorted = [...vendors.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const top: Bar[] = sorted.slice(0, 4).map(([label, n]) => ({ label, n, tone: "signal" }));
    const rest = sorted.slice(4);
    const restN = rest.reduce((s, [, n]) => s + n, 0) + (d.listed.length - [...vendors.values()].reduce((s, n) => s + n, 0));
    if (restN) top.push({ label: rest.length ? `Otros ${rest.length} fabricantes y sin fabricante` : "Sin fabricante publicado", n: restN, tone: "unknown" });
    fab = { bars: top, of: d.listed.length };
  }
  const tipo = d.devices
    ? FLOW_DEVICE_TYPES.filter((t) => d.devices![t] > 0)
        .map((t) => ({ label: DEVICE_KIND_LABEL[t], n: d.devices![t], tone: (t === "unknown" ? "unknown" : "signal") as Bar["tone"] }))
        .sort((a, b) => (a.tone === "unknown" ? 1 : 0) - (b.tone === "unknown" ? 1 : 0) || b.n - a.n)
    : null;
  return { motivo, fab, tipo };
}

/** Pestañas de la demo, para lo que el documento no trae (rotuladas «simulado»). */
export const SIMULATED_TABS: { motivo: Bar[]; fab: { bars: Bar[]; of: number }; tipo: Bar[] } = {
  motivo: [
    { label: DISCARD_LABEL.no_product, n: 458, tone: "unknown" },
    { label: DISCARD_LABEL.not_eligible_old, n: 310, tone: "unknown" },
    { label: DISCARD_LABEL.no_impact, n: 300, tone: "unknown" },
    { label: DISCARD_LABEL.no_exploit_evidence, n: 106, tone: "unknown" },
    { label: DISCARD_LABEL.alerted, n: 6, tone: "alert" },
  ],
  fab: {
    of: 1180,
    bars: [
      { label: "fabricante 1", n: 214, tone: "signal" },
      { label: "fabricante 2", n: 187, tone: "signal" },
      { label: "fabricante 3", n: 142, tone: "signal" },
      { label: "fabricante 4", n: 96, tone: "signal" },
      { label: "Otros 412 fabricantes", n: 541, tone: "unknown" },
    ],
  },
  tipo: [
    { label: DEVICE_KIND_LABEL.server, n: 388, tone: "signal" },
    { label: DEVICE_KIND_LABEL.cloud, n: 251, tone: "signal" },
    { label: DEVICE_KIND_LABEL.endpoint, n: 203, tone: "signal" },
    { label: DEVICE_KIND_LABEL.firewall_vpn, n: 142, tone: "signal" },
    { label: DEVICE_KIND_LABEL.router, n: 118, tone: "signal" },
    { label: DEVICE_KIND_LABEL.database, n: 78, tone: "signal" },
  ],
};

/** Posiciones de los cuadros encendidos (las alertas) en la rejilla de F: repartidas, fijas por semilla. */
export function litCells(total: number, alerts: readonly AlertLevel[]): Map<number, AlertLevel> {
  const out = new Map<number, AlertLevel>();
  if (!total) return out;
  let s = 97;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  alerts.forEach((lv, j) => {
    let i = Math.min(total - 1, Math.floor(((j + 0.2 + rnd() * 0.6) * total) / alerts.length));
    while (out.has(i)) i = (i + 1) % total;
    out.set(i, lv);
  });
  return out;
}

// -- H ------------------------------------------------------------------------------------------------

export interface OpenRow {
  id: string;
  level: AlertLevel;
  name: string;
  /** Días desde hoy (negativo: pasado). */
  pub: number;
  /** Fecha del aviso que trae el arreglo; `unknown`: hay arreglo pero sin fecha; `null`: sin arreglo. */
  fix: number | "unknown" | null;
  /** Plazo de CISA KEV, en días desde hoy. */
  due: number | null;
}

const DAY_MS = 86_400_000;
const days = (iso: string, now: number) => Math.round((Date.parse(iso) - now) / DAY_MS);
const isDate = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

export function openRows(alerts: readonly DayAlert[], recs: Map<string, VulnRecord | "error"> | null, now: number): { rows: OpenRow[]; withFixDate: number; withRecord: number } {
  const rows: OpenRow[] = [];
  let withFixDate = 0;
  let withRecord = 0;
  for (const a of [...alerts].sort((x, y) => RANK[x.level] - RANK[y.level])) {
    const rec = recs?.get(a.id);
    const r = rec && rec !== "error" ? rec : null;
    const pubIso = r?.published ?? a.publishedAt;
    if (!isDate(pubIso)) continue;
    if (r) withRecord++;
    const s = r?.database_specific.vuln_sentinel.signals;
    let fix: OpenRow["fix"] = null;
    if (s?.fix.available) {
      if (isDate(s.fix.first_fixed_at)) {
        fix = days(s.fix.first_fixed_at, now);
        withFixDate++;
      } else fix = "unknown";
    } else if (!r) fix = "unknown";
    // El plazo de KEV es un día: se cuentan días de calendario (UTC) desde hoy, no horas.
    const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
    const due = s?.kev.cisa && typeof s.kev.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.kev.due_date) ? days(`${s.kev.due_date}T00:00:00Z`, today) : null;
    rows.push({ id: a.id, level: a.level, name: alertName(a, 40), pub: Math.min(0, days(pubIso, now)), fix: typeof fix === "number" ? Math.min(0, fix) : fix, due });
  }
  return { rows, withFixDate, withRecord };
}

/** Las seis de la demo (nombres genéricos), para cuando no hay de dónde sacarlas. */
export const SIMULATED_OPEN: OpenRow[] = [
  { id: "s1", level: "A", name: "Pasarela VPN", pub: -6, fix: -4, due: 2 },
  { id: "s2", level: "A", name: "Servidor de correo", pub: -3, fix: null, due: 18 },
  { id: "s3", level: "B", name: "Router de oficina", pub: -9, fix: -2, due: null },
  { id: "s4", level: "B", name: "Base de datos", pub: -14, fix: -12, due: null },
  { id: "s5", level: "C", name: "Agente de gestión", pub: -5, fix: -5, due: null },
  { id: "s6", level: "C", name: "Almacenamiento en la nube", pub: -2, fix: -1, due: null },
];

// -- L ------------------------------------------------------------------------------------------------

export interface TreeVendor {
  name: string;
  n: number;
  level: AlertLevel | null;
  /** Producto de la alerta del bloque (lo que dice el detalle). */
  alert: string | null;
  /** ID de esa alerta, para abrir su ficha desde el bloque (VS-FRONT-IA-2, punto 9). `null` si es simulada. */
  alertId?: string | null;
}
export interface TreeType {
  type: FlowDeviceType;
  label: string;
  vendors: TreeVendor[];
}

/** Tipos × fabricantes de las CVE listadas: tres fabricantes por tipo y «Otros». */
export function blockTree(d: Day): { tree: TreeType[]; of: number } | null {
  const by = new Map<FlowDeviceType, Map<string, number>>();
  let of = 0;
  for (const c of d.listed) {
    const t = c.device_type;
    if (!t || !(FLOW_DEVICE_TYPES as readonly string[]).includes(t)) continue;
    of++;
    const m = by.get(t) ?? new Map<string, number>();
    const v = typeof c.vendor === "string" && c.vendor ? c.vendor : "";
    m.set(v, (m.get(v) ?? 0) + 1);
    by.set(t, m);
  }
  if (!of) return null;
  const alertOf = (t: FlowDeviceType, v: string) =>
    d.alerts.filter((a) => a.device === t && (a.vendor ?? "") === v).sort((x, y) => RANK[x.level] - RANK[y.level])[0] ?? null;
  const tree = [...by.entries()]
    .map(([type, m]) => {
      const sorted = [...m.entries()].filter(([v]) => v).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      // Los fabricantes con alerta van siempre en el bloque, aunque tengan pocos avisos.
      const keep = sorted.filter(([v]) => alertOf(type, v)).concat(sorted.filter(([v]) => !alertOf(type, v))).slice(0, 3);
      const restN = [...m.values()].reduce((s, n) => s + n, 0) - keep.reduce((s, [, n]) => s + n, 0);
      const vendors: TreeVendor[] = keep.map(([name, n]) => {
        const a = alertOf(type, name);
        return { name, n, level: a?.level ?? null, alert: a ? alertName(a, 40) : null, alertId: a?.id ?? null };
      });
      if (restN > 0) {
        const a = alertOf(type, "");
        vendors.push({ name: "Otros", n: restN, level: a?.level ?? null, alert: a ? alertName(a, 40) : null, alertId: a?.id ?? null });
      }
      return { type, label: DEVICE_KIND_LABEL[type], vendors: vendors.sort((x, y) => y.n - x.n) };
    })
    .sort((a, b) => b.vendors.reduce((s, v) => s + v.n, 0) - a.vendors.reduce((s, v) => s + v.n, 0));
  return { tree, of };
}

/** El mapa de la demo (fabricantes genéricos), para cuando no hay tipo ni fabricante. */
export const SIMULATED_TREE: TreeType[] = (
  [
    ["server", [["Otros", 160], ["fabricante 1", 96], ["fabricante 3", 74, "A", "servidor de correo"], ["fabricante 2", 58]]],
    ["cloud", [["Otros", 110], ["fabricante 1", 62], ["fabricante 3", 48, "C", "almacenamiento"], ["fabricante 2", 31]]],
    ["endpoint", [["Otros", 86], ["fabricante 2", 57, "C", "agente de gestión"], ["fabricante 1", 38], ["fabricante 3", 22]]],
    ["firewall_vpn", [["fabricante 1", 51, "A", "pasarela vpn"], ["Otros", 46], ["fabricante 2", 33], ["fabricante 3", 12]]],
    ["router", [["fabricante 2", 41, "B", "router de oficina"], ["Otros", 39], ["fabricante 1", 29], ["fabricante 3", 9]]],
    ["database", [["fabricante 1", 27, "B", "base de datos"], ["Otros", 26], ["fabricante 2", 14], ["fabricante 3", 11]]],
  ] as [FlowDeviceType, [string, number, AlertLevel?, string?][]][]
).map(([type, vs]) => ({
  type,
  label: DEVICE_KIND_LABEL[type],
  vendors: vs.map(([name, n, level, alert]) => ({ name, n, level: level ?? null, alert: alert ?? null })),
}));
