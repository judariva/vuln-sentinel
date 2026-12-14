/**
 * «Lo que importa hoy» (ADR-0028): las 5 CVE con nivel, por nivel (A, B, C) y luego la más reciente,
 * con su estado en la tubería, la solución y por qué tienen ese nivel. Funciones puras.
 */
import type { VulnRecord } from "@/api/types";
import type { Model, Outcome } from "@/engine/adapter";
import { phaseAt, type Plan } from "@/engine/sim";
// `t` es el instante de la repetición en este fichero: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/live";
import type { TodayFlow } from "@/engine/contract";
import { isWithdrawnIn, withdrawnOfFlow, type TodaySummary } from "@/lib/today";
import { ALERT_LEVELS, type Level } from "@/theme/tokens";

export const TOPN = 5;
const RANK: Record<string, number> = { A: 0, B: 1, C: 2 };

export interface TopItem {
  id: string;
  level: Exclude<Level, "none">;
  /** Momento que ordena «la más reciente» (ISO). `null` si la CVE del documento no trae `observed_at`. */
  at: string | null;
  reason: string[];
  outcome: Outcome | null;
}

/**
 * Con documento del día: sus CVE. Sin él: las alertas del día del feed firmado. Todas, ordenadas;
 * `visibleTop` recorta a las que ya han pasado por las reglas en el instante de la repetición.
 */
export function topItems(model: Model, summary: TodaySummary | null, flow?: TodayFlow): TopItem[] {
  let items: TopItem[];
  if (model.flow === "ok" && flow) {
    // Una retirada (1.2.0) conserva su nivel, pero no es «lo que importa hoy». La decide la misma
    // puerta que los totales (`withdrawnOfFlow`), para que la lista cuadre con ellos.
    const w = withdrawnOfFlow(flow);
    items = flow.cves
      .filter((c) => c.level_final !== "none" && !isWithdrawnIn(w, c.id))
      .map((c) => ({ id: c.id, level: c.level_final as TopItem["level"], at: c.observed_at, reason: c.rules.level === "none" ? [INHERITED] : c.rules.reason, outcome: model.tracks.find((t) => t.id === c.id)?.outcome ?? null }));
  } else if (summary) {
    items = ALERT_LEVELS.flatMap((lv) => summary.byLevel[lv].map((a) => ({ id: a.id, level: lv, at: a.lastChange, reason: [], outcome: null })));
  } else {
    items = [];
  }
  return items.sort((a, b) => RANK[a.level] - RANK[b.level] || (b.at ?? "").localeCompare(a.at ?? "") || a.id.localeCompare(b.id));
}

/** Las `TOPN` primeras que ya tienen nivel en `t` (las de antes de la ventana, siempre). */
export function visibleTop(items: TopItem[], planById: Map<string, Plan>, t: number): TopItem[] {
  return items.filter((x) => {
    const p = planById.get(x.id);
    return !p || p.tRules <= t;
  }).slice(0, TOPN);
}

const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : "—");
const clockAt = (model: Model, min: number) => hhmm(new Date(model.windowStart + min * 60_000).toISOString());

export type Tone = "signal" | "muted" | "active";

/** Estado en la tubería en el instante `t` de la repetición; sin recorrido, lo que dice el feed. */
export function liveText(model: Model, plan: Plan | undefined, t: number, item: TopItem): [string, Tone] {
  if (!plan) return [tr("live.top.inFeed", { at: hhmm(item.at) }), "active"];
  const ph = phaseAt(plan, t);
  if (ph === null) return [tr("live.top.notYet"), "muted"];
  if (ph === "in") return [tr("live.top.rules"), "signal"];
  if (ph === "queue") return [tr("live.top.queue"), "signal"];
  if (ph === "agent") return [tr("live.top.agent", { steps: String(plan.track.agent?.steps ?? "?"), max: String(plan.track.agent?.max_steps ?? 12) }), "signal"];
  if (ph === "post" || ph === "wait") return [plan.pub !== null ? tr("live.top.decided", { at: clockAt(model, plan.pub) }) : tr("live.top.decided.pending"), "muted"];
  return [tr("live.top.signed", { at: clockAt(model, plan.pub ?? t) }), "active"];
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
  if (outcome === "sube") return tr("live.why.raised");
  if (outcome === "bloqueada") return tr("live.why.blocked", { level });
  if (outcome === "humano") return tr("live.why.human");
  const has = (p: string) => reason.some((x) => x.startsWith(p));
  if (has(INHERITED)) return tr("live.why.inherited", { level });
  if (level === "A") return has("A.kev") ? tr("live.why.A.kev") : tr("live.why.A");
  if (level === "B") return tr("live.why.B");
  return tr("live.why.C");
}
