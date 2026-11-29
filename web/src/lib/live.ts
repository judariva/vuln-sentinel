/**
 * «Lo que importa hoy» (ADR-0028): las 5 CVE con nivel, por nivel (A, B, C) y luego la más reciente,
 * con su estado en la tubería, la solución y por qué tienen ese nivel. Funciones puras.
 */
import type { VulnRecord } from "@/api/types";
import type { Model, Outcome } from "@/engine/adapter";
import { phaseAt, type Plan } from "@/engine/sim";
import type { TodaySummary } from "@/lib/today";
import { ALERT_LEVELS, type Level } from "@/theme/tokens";

export const TOPN = 5;
const RANK: Record<string, number> = { A: 0, B: 1, C: 2 };

export interface TopItem {
  id: string;
  level: Exclude<Level, "none">;
  /** Momento que ordena «la más reciente» (ISO). */
  at: string;
  reason: string[];
  outcome: Outcome | null;
}

/**
 * Con documento del día: sus CVE. Sin él: las alertas del día del feed firmado. Todas, ordenadas;
 * `visibleTop` recorta a las que ya han pasado por las reglas en el instante de la repetición.
 */
export function topItems(model: Model, summary: TodaySummary | null, flowCves?: { id: string; level_final: string; observed_at: string; rules: { reason: string[]; level?: string } }[]): TopItem[] {
  let items: TopItem[];
  if (model.flow === "ok" && flowCves) {
    items = flowCves
      .filter((c) => c.level_final !== "none")
      .map((c) => ({ id: c.id, level: c.level_final as TopItem["level"], at: c.observed_at, reason: c.rules.level === "none" ? [INHERITED] : c.rules.reason, outcome: model.tracks.find((t) => t.id === c.id)?.outcome ?? null }));
  } else if (summary) {
    items = ALERT_LEVELS.flatMap((lv) => summary.byLevel[lv].map((a) => ({ id: a.id, level: lv, at: a.lastChange, reason: [], outcome: null })));
  } else {
    items = [];
  }
  return items.sort((a, b) => RANK[a.level] - RANK[b.level] || b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

/** Las `TOPN` primeras que ya tienen nivel en `t` (las de antes de la ventana, siempre). */
export function visibleTop(items: TopItem[], planById: Map<string, Plan>, t: number): TopItem[] {
  return items.filter((x) => {
    const p = planById.get(x.id);
    return !p || p.tRules <= t;
  }).slice(0, TOPN);
}

const hhmm = (iso: string) => iso.slice(11, 16);
const clockAt = (model: Model, min: number) => hhmm(new Date(model.windowStart + min * 60_000).toISOString());

export type Tone = "signal" | "muted" | "active";

/** Estado en la tubería en el instante `t` de la repetición; sin recorrido, lo que dice el feed. */
export function liveText(model: Model, plan: Plan | undefined, t: number, item: TopItem): [string, Tone] {
  if (!plan) return [`En el feed de alertas · último cambio ${hhmm(item.at)} UTC`, "active"];
  const ph = phaseAt(plan, t);
  if (ph === null) return ["Aún no ha entrado en esta ventana", "muted"];
  if (ph === "in") return ["Entrando: reglas", "signal"];
  if (ph === "queue") return ["En cola del agente", "signal"];
  if (ph === "agent") return [`El agente investiga · ${plan.track.agent?.steps ?? "?"} pasos de ${plan.track.agent?.max_steps ?? 12} como tope`, "signal"];
  if (ph === "post" || ph === "wait") return [plan.pub !== null ? `Decidida · se firma a las ${clockAt(model, plan.pub)}` : "Decidida · pendiente de firma", "muted"];
  return [`Firmada ${clockAt(model, plan.pub ?? t)} · en el feed`, "active"];
}

export interface Solution {
  product: string | null;
  fix: string | null;
  mitigation: string | null;
}

/** Solución desde el registro firmado de la CVE (ADR-0029): versiones que corrigen o mitigación. */
export function solutionFromRecord(r: VulnRecord): Solution {
  const vs = r.database_specific.vuln_sentinel;
  const a = r.affected?.[0];
  const product = a?.database_specific?.product ?? a?.package?.name ?? null;
  const fix = vs.signals.fix.available && vs.signals.fix.versions.length ? vs.signals.fix.versions.join(", ") : null;
  const mitigation = vs.signals.mitigation?.[0]?.text ?? null;
  return { product, fix, mitigation };
}

/**
 * Marcador de motivo (A2): el nivel final se mantiene de una evaluación anterior y la de hoy no la
 * hace elegible (p. ej. una CVE antigua con un dato nuevo hoy). No se inventa un motivo para hoy.
 */
export const INHERITED = "heredado";

/** Por qué tiene ese nivel, en lenguaje llano, a partir de los códigos de motivo y del agente. */
export function whyText(level: TopItem["level"], reason: string[], outcome: Outcome | null): string {
  if (outcome === "sube") return "Las reglas la daban C (RCE sin autenticación). El agente verificó un exploit funcional en el código del PoC (E5): sube a B.";
  if (outcome === "bloqueada") return `Las reglas la dan ${level}. El agente propuso bajarla; la IA no puede bajar un nivel: max(reglas, IA) = ${level}.`;
  if (outcome === "humano") return "El agente llegó al tope de pasos: pasa a revisión humana y se queda con el nivel de las reglas.";
  const has = (p: string) => reason.some((x) => x.startsWith(p));
  if (has(INHERITED)) return `Mantiene el nivel ${level} de una evaluación anterior: hoy ha llegado un dato nuevo, pero ninguna señal que cambie el nivel.`;
  if (level === "A") return has("A.kev") ? "Explotación activa confirmada (CISA KEV). No necesita al agente." : "Explotación activa confirmada por una fuente oficial.";
  if (level === "B") return "Exploit público funcional con impacto grave (RCE, bypass o lectura/escritura arbitraria) en un producto expuesto a Internet de uso masivo.";
  return "RCE sin autenticación en un producto de uso masivo, todavía sin exploit público.";
}
