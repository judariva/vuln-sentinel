import type { DayAlerts } from "@/lib/trends";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * E · Ondas de 30 días. Áreas apiladas por nivel (A abajo), RELLENAS con el color del nivel y su
 * letra al final, nunca líneas finas de color. Los días sin dato cortan el área y se marcan con un
 * trazo discontinuo en la base: no son cero. Se dibuja de izquierda a derecha al entrar.
 */

const PAD = { l: 30, r: 26, t: 10, b: 22 };

export function Waves({ points }: { points: { day: string; v: DayAlerts | null }[] }) {
  const max = Math.max(1, ...points.map((p) => (p.v ? p.v.A + p.v.B + p.v.C : 0)));
  const n = points.length;

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const pw = w - PAD.l - PAD.r;
    const ph = h - PAD.t - PAD.b;
    const X = (i: number) => PAD.l + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
    const Y = (v: number) => PAD.t + ph - (v / max) * ph;
    const reveal = still ? 1 : Math.min(1, t / 1.2);
    ctx.lineWidth = 1;
    ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
    // Rejilla horizontal y eje.
    ctx.strokeStyle = pal.border;
    for (const f of [0, 0.5, 1]) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, Y(max * f));
      ctx.lineTo(PAD.l + pw, Y(max * f));
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.textAlign = "right";
      ctx.fillText(String(Math.round(max * f)), PAD.l - 4, Y(max * f) + 3);
    }
    ctx.textAlign = "center";
    [0, Math.floor((n - 1) / 2), n - 1].forEach((i) => {
      if (points[i]) ctx.fillText(points[i].day.slice(5), X(i), h - 6);
    });
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, PAD.l + pw * reveal + 1, h);
    ctx.clip();
    // Tramos continuos con dato; cada nivel apilado sobre los anteriores.
    const runs: number[][] = [];
    points.forEach((p, i) => {
      if (!p.v) return;
      const last = runs.at(-1);
      if (last && last.at(-1) === i - 1) last.push(i);
      else runs.push([i]);
    });
    const levels = ["A", "B", "C"] as const;
    for (const run of runs) {
      levels.forEach((lv, k) => {
        const below = (i: number) => levels.slice(0, k).reduce((s, l) => s + points[i].v![l], 0);
        const above = (i: number) => below(i) + points[i].v![lv];
        ctx.fillStyle = levelFill(pal, lv);
        ctx.beginPath();
        if (run.length === 1) {
          const i = run[0];
          ctx.rect(X(i) - 2, Y(above(i)), 4, Y(below(i)) - Y(above(i)));
        } else {
          run.forEach((i, j) => (j === 0 ? ctx.moveTo(X(i), Y(above(i))) : ctx.lineTo(X(i), Y(above(i)))));
          [...run].reverse().forEach((i) => ctx.lineTo(X(i), Y(below(i))));
          ctx.closePath();
        }
        ctx.fill();
      });
    }
    // Días sin dato: discontinuo en la base.
    ctx.strokeStyle = pal.planned;
    ctx.setLineDash([2, 3]);
    points.forEach((p, i) => {
      if (p.v) return;
      ctx.beginPath();
      ctx.moveTo(X(i) - pw / Math.max(1, n - 1) / 2, Y(0) - 1);
      ctx.lineTo(X(i) + pw / Math.max(1, n - 1) / 2, Y(0) - 1);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.restore();
    // Letras de cada nivel a la derecha, sobre su relleno (solo si el último día tiene dato).
    const last = points[n - 1]?.v;
    if (last && reveal === 1) {
      let base = 0;
      for (const lv of levels) {
        const v = last[lv];
        if (v > 0) {
          const y = Y(base + v / 2);
          ctx.fillStyle = levelFill(pal, lv);
          ctx.fillRect(PAD.l + pw + 6, y - 7, 14, 14);
          ctx.fillStyle = pal.levelFg;
          ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
          ctx.fillText(lv, PAD.l + pw + 13, y + 4);
        }
        base += v;
      }
    }
  };

  const hover = (x: number, _y: number, w: number) => {
    const pw = w - PAD.l - PAD.r;
    const i = Math.round(((x - PAD.l) / pw) * (n - 1));
    const p = points[i];
    if (!p) return null;
    return {
      content: (
        <p className="font-mono">
          {p.day} · {p.v ? `A ${p.v.A} · B ${p.v.B} · C ${p.v.C}` : "sin dato"}
        </p>
      ),
    };
  };

  return <LiveCanvas testId="waves" className="h-52" draw={draw} hover={hover} options={{ duration: 1.2 }} />;
}
