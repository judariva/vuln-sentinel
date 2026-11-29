import type { VulnRecord } from "@/api/types";
import { DEVICE_LABEL, deviceFromReasons, type DeviceType } from "@/devices/models";

/**
 * Datos de H (cuánto llevan abiertas) y L (mapa de bloques) en Hoy (VS-FRONT-4, tramo 3). Salen
 * del registro firmado de cada alerta del día (`/v1/vulns/{id}.json`). Lo que el registro no trae
 * (fecha del arreglo, plazo de KEV) no se pinta: se dice que falta.
 */

type Lv = "A" | "B" | "C";

export interface OpenItem {
  id: string;
  level: Lv;
  /** Días desde la publicación hasta el momento del documento de la API (`generated_at`). */
  ageDays: number;
  /** Días desde que entró en CISA KEV, si está. */
  kevDays: number | null;
  fix: boolean;
  fixVersions: string[];
}

const DAY_MS = 86_400_000;

/** `now` es la hora de la API (`generated_at`), no el reloj del navegador. */
export function openItems(alerts: { id: string; level: Lv }[], recs: Map<string, VulnRecord | "error">, now: number): OpenItem[] {
  const out: OpenItem[] = [];
  for (const a of alerts) {
    const rec = recs.get(a.id);
    if (!rec || rec === "error") continue;
    const published = Date.parse(rec.published);
    if (Number.isNaN(published)) continue;
    const sig = rec.database_specific.vuln_sentinel.signals;
    const kev = sig.kev.cisa && sig.kev.date_added ? Date.parse(sig.kev.date_added) : NaN;
    out.push({
      id: a.id,
      level: a.level,
      ageDays: Math.max(0, (now - published) / DAY_MS),
      kevDays: Number.isNaN(kev) ? null : Math.max(0, (now - kev) / DAY_MS),
      fix: sig.fix.available,
      fixVersions: sig.fix.versions,
    });
  }
  return out.sort((x, y) => y.ageDays - x.ageDays || x.id.localeCompare(y.id));
}

/** Escala logarítmica de días (1 día → 0; `max` → 1): una CVE de hace años y una de hoy, en la misma fila. */
export function logDays(days: number, max: number): number {
  return Math.log10(1 + days) / Math.log10(1 + Math.max(1, max));
}

// -- mapa de bloques ----------------------------------------------------------------------------------

export interface Block {
  key: string;
  label: string;
  value: number;
  /** El nivel más urgente del bloque (A > B > C): relleno con la letra. */
  level: Lv;
  ids: string[];
}

const RANK: Record<Lv, number> = { A: 0, B: 1, C: 2 };
export const UNKNOWN_VENDOR = "Fabricante no publicado";

export interface Classified {
  id: string;
  level: Lv;
  device: DeviceType;
  vendor: string;
}

export function classify(alerts: { id: string; level: Lv }[], recs: Map<string, VulnRecord | "error">): Classified[] {
  return alerts.flatMap((a) => {
    const rec = recs.get(a.id);
    if (!rec || rec === "error") return [];
    const vendor = rec.affected?.find((x) => x.database_specific?.vendor)?.database_specific?.vendor ?? UNKNOWN_VENDOR;
    return [{ id: a.id, level: a.level, device: deviceFromReasons(rec.database_specific.vuln_sentinel.level_reason).type, vendor }];
  });
}

function group(items: Classified[], keyOf: (c: Classified) => string, labelOf: (k: string) => string): Block[] {
  const m = new Map<string, Block>();
  for (const c of items) {
    const k = keyOf(c);
    const b = m.get(k) ?? { key: k, label: labelOf(k), value: 0, level: c.level, ids: [] };
    b.value += 1;
    b.ids.push(c.id);
    if (RANK[c.level] < RANK[b.level]) b.level = c.level;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.value - a.value || RANK[a.level] - RANK[b.level] || a.label.localeCompare(b.label));
}

/** Primer nivel: por tipo de equipo. */
export function blocksByType(items: Classified[]): Block[] {
  return group(items, (c) => c.device, (k) => DEVICE_LABEL[k as DeviceType]);
}

/** Zoom: los fabricantes de un tipo de equipo. */
export function blocksByVendor(items: Classified[], type: string): Block[] {
  return group(
    items.filter((c) => c.device === type),
    (c) => c.vendor,
    (k) => k,
  );
}

// -- treemap «squarified» (Bruls, Huizing y van Wijk, 2000) ----------------------------------------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], side: number): number {
  const s = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
}

/** Rectángulos de cada valor (en el mismo orden), llenando `box` sin solaparse. */
export function squarify(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0 || values.length === 0) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const area = values.map((v) => (v / total) * box.w * box.h);
  const out: Rect[] = new Array(values.length);
  let { x, y, w, h } = box;
  let i = 0;
  while (i < area.length) {
    const side = Math.min(w, h);
    const row = [area[i]];
    let j = i + 1;
    while (j < area.length && worst([...row, area[j]], side) <= worst(row, side)) row.push(area[j++]);
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const rw = s / h;
      let yy = y;
      row.forEach((a, k) => {
        out[i + k] = { x, y: yy, w: rw, h: a / rw };
        yy += a / rw;
      });
      x += rw;
      w -= rw;
    } else {
      const rh = s / w;
      let xx = x;
      row.forEach((a, k) => {
        out[i + k] = { x: xx, y, w: a / rh, h: rh };
        xx += a / rh;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}
