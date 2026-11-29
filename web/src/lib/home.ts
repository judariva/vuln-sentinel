import type { VulnRecord } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { deviceFromReasons, type DeviceType } from "@/devices/models";
import { baseScoreOf } from "@/lib/cvss";
import type { FunnelData } from "@/lib/funnel";
import type { TodayAlert } from "@/lib/today";

/**
 * Datos de la portada (VS-FRONT-4, tramo 2). Todo sale de la API y cada cifra dice su vía: el feed
 * de cambios y el documento del día cuentan cosas distintas (el primero incluye las CVE antiguas
 * que vuelven a publicarse por enriquecimiento, p. ej. el EPSS diario; el segundo, solo las que
 * tienen un hecho nuevo hoy de una fuente que no es solo de enriquecimiento). Nunca se mezclan.
 */

/** Como mucho se leen tantos registros (una petición por CVE): las alertas más urgentes primero. */
export const MAX_RECORDS = 24;

export interface HomeAlert {
  id: string;
  level: "A" | "B" | "C";
  lastChange: string;
  /** Tipo de equipo: solo de la categoría que publican las reglas; si no, «sin clasificar». */
  device: DeviceType;
  category: string | null;
  vendor: string | null;
  product: string | null;
  /** Nota base CVSS 3.x calculada desde el vector del registro. */
  cvss: number | null;
  epss: number | null;
  /** `ok`: con su registro; `error`: el registro no se pudo leer; `skipped`: fuera del tope. */
  record: "ok" | "error" | "skipped";
}

const RANK = { A: 0, B: 1, C: 2 } as const;

/** Alertas del día, por urgencia (A → C) y, dentro de cada nivel, la más reciente primero. */
export function rankAlerts(byLevel: Record<"A" | "B" | "C", TodayAlert[]>): (TodayAlert & { level: "A" | "B" | "C" })[] {
  return (["A", "B", "C"] as const)
    .flatMap((lv) => byLevel[lv].map((a) => ({ ...a, level: lv })))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || b.lastChange.localeCompare(a.lastChange) || a.id.localeCompare(b.id));
}

export function homeAlert(a: TodayAlert & { level: "A" | "B" | "C" }, rec: VulnRecord | "error" | undefined): HomeAlert {
  if (!rec || rec === "error") {
    return { id: a.id, level: a.level, lastChange: a.lastChange, device: "generic", category: null, vendor: null, product: null, cvss: null, epss: null, record: rec ? "error" : "skipped" };
  }
  const vs = rec.database_specific.vuln_sentinel;
  const { type, category } = deviceFromReasons(vs.level_reason);
  const named = rec.affected?.find((x) => x.database_specific?.vendor || x.database_specific?.product)?.database_specific;
  const epss = vs.signals.epss?.score;
  return {
    id: a.id,
    level: a.level,
    lastChange: a.lastChange,
    device: type,
    category,
    vendor: named?.vendor ?? null,
    product: named?.product ?? null,
    cvss: baseScoreOf(rec.severity),
    epss: typeof epss === "number" && Number.isFinite(epss) && epss >= 0 && epss <= 1 ? epss : null,
    record: "ok",
  };
}

// -- «N de M» ---------------------------------------------------------------------------------------

export interface NofM {
  /** Qué vía de la API da las cifras. */
  via: "flow" | "feed";
  source: string;
  n: number;
  m: number;
  byLevel: { A: number; B: number; C: number };
  /** Falso si la vía no se leyó entera: M es un mínimo. */
  complete: boolean;
  day: string;
}

/** Del documento del día: avisos con un hecho nuevo hoy (`counts.ingested`) y cuántos acaban en alerta. */
export function nOfMFromFlow(doc: TodayFlow): NofM {
  const c = doc.counts;
  return {
    via: "flow",
    source: "/v1/today/flow.json",
    n: c.A + c.B + c.C,
    m: c.ingested,
    byLevel: { A: c.A, B: c.B, C: c.C },
    complete: doc.complete,
    day: doc.day,
  };
}

/** Del feed completo: CVE distintas con algún cambio hoy (incluye reenriquecimientos) y cuántas son alerta. */
export function nOfMFromFeed(f: FunnelData): NofM {
  return {
    via: "feed",
    source: "/v1/feed/all/changes",
    n: f.counts.A + f.counts.B + f.counts.C,
    m: f.total,
    byLevel: { A: f.counts.A, B: f.counts.B, C: f.counts.C },
    complete: f.complete,
    day: f.day,
  };
}

// -- río: de la fuente al nivel ----------------------------------------------------------------------

export interface RiverData {
  day: string;
  stages: { ingested: number; eligible: number; candidates: number; A: number; B: number; C: number; none: number };
  /** CVE que trae el documento, por fuente. Puede ser menos que `ingested` si se recortó. */
  bySource: { name: string; n: number; ok: boolean }[];
  /** Cada CVE listada, en orden de observación: es lo que recorre el río. */
  items: { id: string; source: string; eligible: boolean; level: "A" | "B" | "C" | "none"; at: number }[];
  listed: number;
  complete: boolean;
}

export function riverFromFlow(doc: TodayFlow): RiverData {
  const health = new Map(doc.sources.map((s) => [s.name, s.status.toLowerCase() === "ok"]));
  const count = new Map<string, number>();
  for (const c of doc.cves) count.set(c.source, (count.get(c.source) ?? 0) + 1);
  const names = [...new Set([...doc.sources.map((s) => s.name), ...count.keys()])];
  const items = [...doc.cves]
    .sort((a, b) => a.observed_at.localeCompare(b.observed_at) || a.id.localeCompare(b.id))
    .map((c) => ({ id: c.id, source: c.source, eligible: c.rules.eligible, level: c.level_final, at: Date.parse(c.observed_at) }));
  return {
    day: doc.day,
    stages: { ...doc.counts },
    bySource: names.map((name) => ({ name, n: count.get(name) ?? 0, ok: health.get(name) ?? false })),
    items,
    listed: doc.cves.length,
    complete: doc.complete,
  };
}
