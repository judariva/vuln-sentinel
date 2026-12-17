import type { Affected, LevelLabel, VulnRecord } from "@/api/types";
import { FLOW_DEVICE_TYPES, type FlowDeviceType } from "@/engine/contract";
import { fmtDay, labels, t, tk } from "@/i18n";
import "@/i18n/alerts";
import "@/i18n/shared";
import { DEVICE_KIND_LABEL, LEVEL_ACTION } from "@/lib/day";

/**
 * Lo que la ficha dice arriba (VS-FRONT-IA-1, cambios 4 y 8): qué hacer, para cuándo, de qué equipo
 * y fabricante es, y cómo ha ido cambiando su nivel. Todo sale del registro firmado; lo que no trae
 * se dice como no publicado, nunca como «no hace falta».
 */

/** Plazo que propone el nivel: vive en `lib/day` (lo usa la portada, en el JS inicial). */
export { LEVEL_ACTION };

export function productName(a: Affected | undefined): string | null {
  if (!a) return null;
  if (a.package) return a.package.name;
  const ds = a.database_specific ?? {};
  return [ds.vendor, ds.product].filter(Boolean).join(" ") || null;
}

/**
 * `2026-12-15` → `15-12-2026` en español y `2026-12-15` en inglés (formato de fecha del catálogo).
 * Vive en `@/i18n` (`fmtDay`); el nombre se conserva para quien ya lo usaba.
 */
export const dayEs = fmtDay;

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
  const product = productName(rec.affected?.[0]) ?? t("alert.do.theProduct");
  const first = sig.fix.first_fixed_version ?? null;
  const versions = sig.fix.available ? sig.fix.versions.filter(Boolean) : [];
  let text: string;
  if (versions.length > 1) {
    text = t("alert.do.updateMany", { product, versions: versions.join(", ") });
  } else if (versions.length === 1 || (sig.fix.available && first)) {
    text = t("alert.do.update", { product, version: versions[0] ?? first ?? "" });
  } else {
    text = t("alert.do.noFix");
  }
  const due = sig.kev.cisa && sig.kev.due_date ? sig.kev.due_date : null;
  return {
    text,
    action,
    kevDue: due ? t("alert.do.kevDue", { date: fmtDay(due) }) : null,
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
  // Mismo origen que la lista (`docs/feed/alerts-latest-1.x.md`): `database_specific.vuln_sentinel.vendor`,
  // el fabricante canónico del registro. No se cae al del primer producto: la lista no lo hace.
  const vendor = (rec.database_specific.vuln_sentinel as { vendor?: string | null }).vendor || null;
  return { device: DEVICE_KIND_LABEL[type ?? "unknown"], vendor: vendor ?? t("alert.noData"), type, vendorRaw: vendor };
}

/** Motivo del nivel en una frase (A4): cada código de `level_reason` pasa a su texto; el que no se conoce sale tal cual. */
const REASON_KEYS: Record<string, string> = {
  "A.kev_cisa": "alert.reason.kev",
  "A.vendor_exploited": "alert.reason.vendor",
  "A.ssvc_exploitation:active": "alert.reason.ssvc",
  "A.ai_cited_official_exploited": "alert.reason.official",
  "C.rce_unauth": "alert.reason.unauth",
  "B.exploit:E1": "alert.reason.e1",
  "B.exploit:E2": "alert.reason.e2",
  "B.exploit:E3": "alert.reason.e3",
  "B.exploit:E4": "alert.reason.e4",
  "B.exploit:E5": "alert.reason.e5",
};

function reasonPhrase(code: string): string {
  const fixed = REASON_KEYS[code];
  if (fixed) return tk(fixed);
  const m = /^[BC]\.(exposed_product|impact):(.+)$/.exec(code);
  if (m?.[1] === "exposed_product") return tk("alert.reason.exposed", { category: m[2] });
  if (m?.[1] === "impact") return tk("alert.reason.impact", { impact: IMPACT_TEXT[m[2]] ?? m[2] });
  return code;
}

/** `impact_class` de la API → texto del glosario. */
export const IMPACT_TEXT: Record<string, string> = labels({
  rce: "alert.impact.rce",
  auth_bypass: "alert.impact.auth_bypass",
  arbitrary_rw: "alert.impact.arbitrary_rw",
});

/** La frase entera («Por qué tiene este nivel: …»), o `null` si el registro no trae motivos. */
export function levelReasonSentence(reasons: string[]): string | null {
  const phrases = reasons.filter(Boolean).map(reasonPhrase);
  return phrases.length ? t("alert.reasons.lead", { reasons: phrases.join("; ") }) : null;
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
