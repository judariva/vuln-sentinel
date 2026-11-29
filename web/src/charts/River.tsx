import { useMemo } from "react";
import type { RiverData } from "@/lib/home";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * A · Río de avisos. Cada CVE del documento del día es un punto que sale de su fuente, pasa por la
 * limpieza (¿elegible?) y la clasificación (nivel final) y acaba en A, B, C o «sin nivel». El día se
 * repite comprimido en `LOOP` segundos, en el orden en que se observó cada CVE; el texto lo dice.
 * Los que no siguen caen con su motivo: no elegible en la limpieza, sin nivel en la clasificación.
 */

export const LOOP = 14;
const TRAVEL = 3.2;
const STAGES = ["Fuentes", "Limpieza", "Clasificación", "Nivel"] as const;

interface Geo {
  xs: number[];
  srcY: Map<string, number>;
  endY: Record<"A" | "B" | "C", number>;
  floor: number;
}

function geo(w: number, h: number, sources: string[]): Geo {
  const xs = [0.1, 0.4, 0.66, 0.9].map((f) => f * w);
  const srcY = new Map(sources.map((s, i) => [s, h * (0.2 + (0.55 * (i + 0.5)) / Math.max(1, sources.length))]));
  return { xs, srcY, endY: { A: h * 0.22, B: h * 0.4, C: h * 0.58 }, floor: h - 14 };
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * Math.min(1, Math.max(0, p));

/** Posición de un punto en su recorrido, `p` ∈ [0, 1]. */
function at(g: Geo, item: RiverData["items"][number], p: number): [number, number, boolean] {
  const y0 = g.srcY.get(item.source) ?? g.floor / 2;
  if (p < 0.4) return [lerp(g.xs[0], g.xs[1], p / 0.4), y0, false];
  if (!item.eligible) return [g.xs[1], lerp(y0, g.floor, (p - 0.4) / 0.6), false];
  const mid = (y0 + g.floor * 0.45) / 2;
  if (p < 0.7) return [lerp(g.xs[1], g.xs[2], (p - 0.4) / 0.3), lerp(y0, mid, (p - 0.4) / 0.3), false];
  if (item.level === "none") return [g.xs[2], lerp(mid, g.floor, (p - 0.7) / 0.3), true];
  return [lerp(g.xs[2], g.xs[3], (p - 0.7) / 0.3), lerp(mid, g.endY[item.level], (p - 0.7) / 0.3), true];
}

export function River({ data }: { data: RiverData }) {
  const sources = useMemo(() => data.bySource.map((s) => s.name), [data]);
  const starts = useMemo(() => {
    const t0 = data.items[0]?.at ?? 0;
    const t1 = data.items.at(-1)?.at ?? t0;
    const span = Math.max(1, t1 - t0);
    return data.items.map((it) => ((it.at - t0) / span) * (LOOP - TRAVEL));
  }, [data]);

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const g = geo(w, h, sources);
    ctx.lineWidth = 1;
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    // Estructura: etapas, fuentes y destinos.
    g.xs.forEach((x, i) => {
      ctx.strokeStyle = pal.border;
      ctx.setLineDash(i === 0 || i === 3 ? [] : [3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 22);
      ctx.lineTo(x, g.floor);
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.fillText(STAGES[i], x, 14);
    });
    ctx.setLineDash([]);
    for (const s of data.bySource) {
      const y = g.srcY.get(s.name)!;
      // Una fuente que no está en OK se dibuja cortada (DESCONOCIDO nunca es «sin novedades»).
      ctx.strokeStyle = s.ok ? pal.fg : pal.degraded;
      ctx.setLineDash(s.ok ? [] : [2, 3]);
      ctx.strokeRect(g.xs[0] - 5, y - 5, 10, 10);
      ctx.setLineDash([]);
    }
    for (const lv of ["A", "B", "C"] as const) {
      const y = g.endY[lv];
      ctx.fillStyle = levelFill(pal, lv);
      ctx.fillRect(g.xs[3] - 8, y - 8, 16, 16);
      ctx.fillStyle = pal.levelFg;
      ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(lv, g.xs[3], y + 4);
    }
    ctx.fillStyle = pal.muted;
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("descartadas, con su motivo", (g.xs[1] + g.xs[2]) / 2, g.floor + 10);
    if (still) {
      // Fotograma quieto y completo: cada CVE donde acabó (dispersión fija por su posición).
      data.items.forEach((it, i) => {
        const [x, y, classified] = at(g, it, 1);
        const alert = classified && it.level !== "none";
        ctx.fillStyle = alert ? levelFill(pal, it.level) : pal.levelNone;
        ctx.beginPath();
        ctx.arc(x - (alert ? 16 : 0) + ((i * 37) % 21) - 10, y - (alert ? 0 : 4) + ((i * 13) % 9) - 4, alert ? 4 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
      return;
    }
    // Los puntos: el día comprimido en LOOP segundos, en bucle.
    const now = t % LOOP;
    data.items.forEach((it, i) => {
      const p = (now - starts[i]) / TRAVEL;
      if (p <= 0 || p >= 1.05) return;
      const [x, y, classified] = at(g, it, p);
      const alert = classified && it.level !== "none";
      ctx.fillStyle = alert ? levelFill(pal, it.level) : classified || !it.eligible ? pal.levelNone : pal.signal;
      ctx.globalAlpha = p > 1 ? Math.max(0, 1 - (p - 1) * 20) : 1;
      ctx.beginPath();
      ctx.arc(x, y, alert ? 4 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  };

  const hover = (x: number, _y: number, w: number) => {
    const xs = [0.1, 0.4, 0.66, 0.9].map((f) => f * w);
    const i = xs.reduce((best, v, k) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? k : best), 0);
    const s = data.stages;
    const text = [
      `${data.listed} CVE del documento, por fuente`,
      `${s.ingested} entran; ${s.ingested - s.eligible} no son elegibles`,
      `${s.eligible} elegibles; ${s.candidates} candidatas a B o C`,
      `A ${s.A} · B ${s.B} · C ${s.C} · sin nivel ${s.none}`,
    ][i];
    return { content: <p><span className="font-medium">{STAGES[i]}</span> · {text}</p> };
  };

  return <LiveCanvas testId="river" className="h-64" draw={draw} hover={hover} options={{ duration: LOOP }} />;
}
