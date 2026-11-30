import { Simulated } from "@/components/Simulated";
// `t` es el tiempo del lienzo: el texto va con `tr`.
import { fmtDate, t as tr } from "@/i18n";
import "@/i18n/trends";
import type { Waves30 } from "@/lib/trendCharts";
import { mono } from "./canvasFont";
import { withAlpha } from "./cssVars";
import { ease, STAGE_WIDE } from "./fx";
import { LiveCanvas, type Hover } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * E · Ondas de 30 días (demo aprobada, ADR-0037), portado tal cual: las alertas de cada nivel como
 * capas suaves (curvas de Bézier entre días) apiladas C → B → A, con relleno translúcido que se
 * apaga hacia abajo y trazo de 1,6 px; se dibujan de izquierda a derecha en 1,8 s y luego una luz
 * recorre la serie. «Hoy» en discontinuo con un pulso.
 *
 * Un día sin dato no es cero: lleva una marca discontinua en la base (y «sin dato» en el detalle).
 */

const PL = 40;
const PR = 24;
const PT = 24;
const PB = 34;
const LAYERS = [
  ["C", (d: { A: number; B: number; C: number }) => d.C],
  ["B", (d: { A: number; B: number; C: number }) => d.C + d.B],
  ["A", (d: { A: number; B: number; C: number }) => d.C + d.B + d.A],
] as const;

const dateEs = (day: string) => fmtDate(new Date(`${day}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short" });

/** Necesita al menos un día: sin ninguno, quien lo usa pinta su estado vacío. */
export function WavesE({ data }: { data: Waves30 }) {
  const vals = data.days.map((d) => d.v ?? { A: 0, B: 0, C: 0 });
  const n = vals.length;
  const max = Math.max(2, ...vals.map((d) => d.A + d.B + d.C)) * 1.15;
  const gridStep = max > 40 ? 10 : max > 16 ? 5 : 2;

  // Con un solo día (la serie real acaba de empezar), su punto va a la derecha, donde va «hoy».
  const geom = (w: number, h: number) => {
    const step = n > 1 ? (w - PL - PR) / (n - 1) : 0;
    return { step, X: (i: number) => (n > 1 ? PL + i * step : w - PR), Y: (v: number) => h - PB - (v / max) * (h - PB - PT) };
  };

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const { X, Y } = geom(w, h);
    const lv = { A: pal.levelA, B: pal.levelB, C: pal.levelC };
    ctx.strokeStyle = pal.hair;
    ctx.fillStyle = pal.muted;
    ctx.lineWidth = 1;
    ctx.font = mono(11);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let g = 0; g <= max; g += gridStep) {
      ctx.beginPath();
      ctx.moveTo(PL, Y(g));
      ctx.lineTo(w - PR, Y(g));
      ctx.stroke();
      ctx.fillText(String(g), PL - 8, Y(g));
    }
    const rev = still ? 1 : ease(t / 1.8);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, PL + (w - PL - PR) * rev + 2, h);
    ctx.clip();
    const curve = (v: number[]) => {
      ctx.moveTo(X(0), Y(v[0]));
      for (let i = 0; i < n - 1; i++) {
        const xm = (X(i) + X(i + 1)) / 2;
        ctx.bezierCurveTo(xm, Y(v[i]), xm, Y(v[i + 1]), X(i + 1), Y(v[i + 1]));
      }
    };
    for (let li = LAYERS.length - 1; li >= 0; li--) {
      const [k, f] = LAYERS[li];
      const top = vals.map(f);
      const bot = li ? vals.map(LAYERS[li - 1][1]) : vals.map(() => 0);
      const g = ctx.createLinearGradient(0, PT, 0, h - PB);
      g.addColorStop(0, withAlpha(lv[k], 0.67));
      g.addColorStop(1, withAlpha(lv[k], 0.03));
      ctx.beginPath();
      curve(top);
      ctx.lineTo(X(n - 1), Y(bot[n - 1]));
      for (let i = n - 1; i > 0; i--) {
        const xm = (X(i) + X(i - 1)) / 2;
        ctx.bezierCurveTo(xm, Y(bot[i]), xm, Y(bot[i - 1]), X(i - 1), Y(bot[i - 1]));
      }
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      curve(top);
      ctx.strokeStyle = lv[k];
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    // Días sin dato: marca discontinua en la base (nunca un cero callado).
    ctx.strokeStyle = pal.unknown;
    ctx.setLineDash([2, 3]);
    data.days.forEach((d, i) => {
      if (d.v) return;
      ctx.beginPath();
      ctx.moveTo(X(i), h - PB);
      ctx.lineTo(X(i), h - PB - 14);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    // Luz que recorre.
    if (!still && rev >= 1) {
      const lx = PL + (((t * 0.12) % 1.3) - 0.15) * (w - PL - PR);
      const lg = ctx.createLinearGradient(lx - 70, 0, lx + 70, 0);
      lg.addColorStop(0, withAlpha(pal.fg, 0));
      lg.addColorStop(0.5, pal.fg);
      lg.addColorStop(1, withAlpha(pal.fg, 0));
      ctx.globalCompositeOperation = document.documentElement.classList.contains("dark") ? "lighter" : "source-over";
      ctx.globalAlpha = 0.09;
      ctx.fillStyle = lg;
      ctx.fillRect(lx - 70, PT, 140, h - PB - PT);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
    // Hoy.
    const last = vals[n - 1];
    const tx = X(n - 1);
    const ty = Y(last.A + last.B + last.C);
    const pulse = still ? 0 : (t * 0.9) % 1;
    ctx.strokeStyle = pal.fg;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(tx, PT);
    ctx.lineTo(tx, h - PB);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (rev >= 1) {
      ctx.strokeStyle = last.A ? pal.levelA : pal.signal;
      ctx.globalAlpha = 1 - pulse;
      ctx.beginPath();
      ctx.arc(tx, ty, 4 + pulse * 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.fg;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const hover = (x: number, _y: number, w: number): Hover | null => {
    const step = (w - PL - PR) / Math.max(1, n - 1);
    const i = n > 1 ? Math.round((x - PL) / step) : 0;
    if (i < 0 || i >= n) return null;
    const d = data.days[i];
    const name = i === n - 1 ? tr("trends.waves.lastDay") : dateEs(d.day);
    return {
      content: d.v ? (
        <>
          <b>{name}</b> · {tr("trends.waves.alerts", { n: String(d.v.A + d.v.B + d.v.C) })}
          <br />
          <span className="vs-dot-a">A {d.v.A}</span> · <span className="vs-dot-b">B {d.v.B}</span> · <span className="vs-dot-c">C {d.v.C}</span>
        </>
      ) : (
        <>
          <b>{name}</b> · {tr("trends.noData")}
        </>
      ),
    };
  };

  return (
    <div className={STAGE_WIDE}>
      <LiveCanvas testId="waves" className="absolute inset-0" draw={draw} hover={hover} options={{ duration: 1.8 }} />
      <div className="vs-ov" aria-hidden="true">
        <span className="vs-lb" style={{ left: 52, bottom: 10 }}>
          {n >= 30 ? tr("trends.waves.ago30") : tr("trends.waves.since", { date: dateEs(data.days[0].day) })}
        </span>
        <span className="vs-lb" style={{ right: 24, bottom: 10 }}>
          {data.simulated ? tr("trends.waves.today") : tr("trends.waves.lastMetrics")}
        </span>
      </div>
      {data.simulated ? (
        <span className="absolute top-2 left-3">
          <Simulated example className="relative" missing={tr("trends.waves.missing")}>{tr("trends.waves.demo")}</Simulated>
        </span>
      ) : null}
    </div>
  );
}
