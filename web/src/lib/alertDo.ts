import type { Affected, LevelLabel, VulnRecord } from "@/api/types";
import { FLOW_DEVICE_TYPES, type FlowDeviceType } from "@/engine/contract";
import { DEVICE_KIND_LABEL } from "@/lib/day";

/**
 * Lo que la ficha dice arriba (VS-FRONT-IA-1, cambios 4 y 8): qué hacer, para cuándo, de qué equipo
 * y fabricante es, y cómo ha ido cambiando su nivel. Todo sale del registro firmado; lo que no trae
 * se dice como no publicado, nunca como «no hace falta».
 */

/** Plazo que propone el nivel (`level.*.action` del catálogo de textos). */
export const LEVEL_ACTION: Record<"A" | "B" | "C", string> = {
  A: "Actúa hoy",
  B: "Actúa esta semana",
  C: "Planifica la actualización",
};

export function productName(a: Affected | undefined): string | null {
  if (!a) return null;
  if (a.package) return a.package.name;
  const ds = a.database_specific ?? {};
  return [ds.vendor, ds.product].filter(Boolean).join(" ") || null;
}

/** `2026-12-15` → `15-12-2026` (formato de fecha del catálogo en español). */
export function dayEs(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : day;
}

export interface AlertDo {
  /** Frase principal: actualiza a tal versión, o no hay versión corregida. */
  text: string;
  /** Plazo del nivel; `null` si la CVE no tiene alerta. */
  action: string | null;
  /** Fecha límite de KEV, ya en frase; `null` si no la hay. */
  kevDue: string | null;
  /** Medida temporal del registro, si la trae. */
  meanwhile: string | null;
  hasFix: boolean;
}

export function alertDo(rec: VulnRecord): AlertDo {
  const ext = rec.database_specific.vuln_sentinel;
  const sig = ext.signals;
  const lv = ext.level;
  const action = lv === "A" || lv === "B" || lv === "C" ? LEVEL_ACTION[lv] : null;
  const product = productName(rec.affected?.[0]) ?? "el producto";
  const first = sig.fix.first_fixed_version ?? null;
  const versions = sig.fix.available ? sig.fix.versions.filter(Boolean) : [];
  let text: string;
  if (versions.length > 1) {
    text = `Actualiza ${product} a una versión corregida: ${versions.join(", ")}, o posterior en su rama.`;
  } else if (versions.length === 1 || (sig.fix.available && first)) {
    text = `Actualiza ${product} a ${versions[0] ?? first} o posterior.`;
  } else {
    text = "Sin versión corregida publicada. Sigue el aviso del fabricante.";
  }
  const due = sig.kev.cisa && sig.kev.due_date ? sig.kev.due_date : null;
  return {
    text,
    action,
    kevDue: due ? `Fecha límite de KEV: ${dayEs(due)} (CISA, agencias federales civiles de EE. UU.).` : null,
    meanwhile: sig.mitigation?.[0]?.text ?? null,
    hasFix: versions.length > 0 || (sig.fix.available && !!first),
  };
}

/**
 * Tipo de equipo y fabricante, como se leen en la ficha. `type` y `vendorRaw` son los valores para
 * filtrar Alertas (VS-FRONT-IA-2, punto 12); `null` si el registro no los trae.
 */
export function deviceAndVendor(rec: VulnRecord): { device: string; vendor: string; type: FlowDeviceType | null; vendorRaw: string | null } {
  const dt = rec.database_specific.vuln_sentinel.device_type;
  const type = (FLOW_DEVICE_TYPES as readonly string[]).includes(dt ?? "") ? (dt as FlowDeviceType) : null;
  const vendor = rec.affected?.map((a) => a.database_specific?.vendor).find(Boolean) ?? null;
  return { device: DEVICE_KIND_LABEL[type ?? "unknown"], vendor: vendor ?? "no publicado", type, vendorRaw: vendor };
}

/** Tira de historia del nivel: `C → B → A`, de la más antigua a la actual, sin repetir seguidas. */
export function levelStrip(rec: VulnRecord): { level: LevelLabel; at: string | null }[] {
  const ext = rec.database_specific.vuln_sentinel;
  const hist = [...ext.level_history].sort((a, b) => a.at.localeCompare(b.at));
  const out: { level: LevelLabel; at: string | null }[] = [];
  const push = (level: LevelLabel, at: string | null) => {
    if (out.at(-1)?.level !== level) out.push({ level, at });
  };
  if (hist.length && hist[0].from !== "none") push(hist[0].from, null);
  for (const h of hist) push(h.level, h.at);
  if (!out.length || out.at(-1)!.level !== ext.level) push(ext.level, null);
  return out;
}
