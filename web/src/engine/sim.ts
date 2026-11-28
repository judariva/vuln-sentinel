/**
 * sim/ (ADR-0028): función pura `(modelo, t) → dónde está cada CVE`. `t` son minutos desde el inicio
 * de la ventana. No lee el DOM, ni la red, ni el reloj. Los tiempos salen del documento del día; el
 * recorrido entre dos hechos se anima a velocidad fija (`V`) y nunca adelanta a un hecho.
 */
import type { Track } from "@/engine/adapter";
import { along, AT_AGENT, AT_RULES, H, PATHS, poly, QUEUE_AT, SRC_Y, V, type P2, type P3, type Poly } from "@/engine/scene";
import type { FlowLevel } from "@/engine/contract";

export type Phase = "in" | "queue" | "agent" | "post" | "wait" | "out" | "feed";

/** Horario visual de un CVE: cuándo llega a cada sitio en la repetición. */
export interface Plan {
  track: Track;
  pl: Poly;
  sAgent: number;
  /** Cuándo se ve decidido por las reglas (llega al nodo de reglas, no antes del hecho). */
  tRules: number;
  arrive: number;
  start: number;
  end: number;
  atSign: number;
  pub: number | null;
  gone: number | null;
}

const OUT = poly(PATHS.out);
const OUT_SPEED = V * 2.2;

export function plan(tracks: Track[]): Plan[] {
  return tracks.map((c) => {
    const sy = SRC_Y[c.srcIndex] ?? SRC_Y[0];
    const pl = poly(c.agent ? PATHS.agent(sy) : PATHS.direct(sy));
    const sAgent = pl.L[AT_AGENT];
    const tRules = Math.max(c.tRules, c.tObs + pl.L[AT_RULES] / V);
    let arrive = Infinity, start = Infinity, end = Infinity, atSign: number;
    if (c.agent && c.tStart !== null && c.tEnd !== null) {
      arrive = c.tObs + sAgent / V;
      start = Math.max(arrive, c.tStart);
      end = Math.max(start + 0.5, c.tEnd);
      atSign = end + (pl.len - sAgent) / V;
    } else {
      atSign = c.tObs + pl.len / V;
    }
    const pub = c.tPub === null ? null : Math.max(c.tPub, atSign);
    const gone = pub === null ? null : pub + OUT.len / OUT_SPEED + 0.8;
    return { track: c, pl, sAgent, tRules, arrive, start, end, atSign, pub, gone };
  });
}

export function phaseAt(p: Plan, t: number): Phase | null {
  if (t < p.track.tObs) return null;
  if (p.pub !== null && t >= p.pub) return p.gone !== null && t > p.gone ? "feed" : "out";
  if (p.track.agent) {
    if (t < p.arrive) return "in";
    if (t < p.start) return "queue";
    if (t < p.end) return "agent";
    if (t < p.atSign) return "post";
    return "wait";
  }
  return t < p.atSign ? "in" : "wait";
}

export interface Packet {
  p: P3;
  ph: Phase;
  /** Nivel visible en ese momento (null antes de las reglas). */
  lv: FlowLevel | null;
}

const tmp: P2 = [0, 0];
/** Posición de un CVE en `t`, o null si no está en la escena. */
export function packetAt(p: Plan, t: number): Packet | null {
  const ph = phaseAt(p, t);
  if (!ph || ph === "feed") return null;
  const c = p.track;
  if (ph === "out") {
    along(OUT, (t - (p.pub ?? t)) * OUT_SPEED, tmp);
    return { p: [tmp[0], tmp[1], 0.7], ph, lv: c.final };
  }
  if (ph === "queue") return { p: [QUEUE_AT[0], QUEUE_AT[1], 0.7], ph, lv: c.rulesLevel };
  if (ph === "agent") return { p: [14, 0, 3 * H + 0.9], ph, lv: c.rulesLevel };
  if (ph === "wait") return { p: [28, 0, 3 * H + 0.9], ph, lv: c.final };
  const s = ph === "post" ? p.sAgent + (t - p.end) * V : (t - c.tObs) * V;
  along(p.pl, s, tmp);
  return { p: [tmp[0], tmp[1], 0.7], ph, lv: ph === "post" ? c.final : t >= p.tRules ? c.rulesLevel : null };
}

/** Recuento por fase en `t`: lo usan las tarjetas y el test (conteos de la escena = del modelo). */
export function census(plans: Plan[], t: number): Record<Phase, number> {
  const n: Record<Phase, number> = { in: 0, queue: 0, agent: 0, post: 0, wait: 0, out: 0, feed: 0 };
  for (const p of plans) {
    const ph = phaseAt(p, t);
    if (ph) n[ph]++;
  }
  return n;
}
