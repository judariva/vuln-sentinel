import { Simulated } from "@/components/Simulated";
// `t` es el tiempo del lienzo: el texto va con `tr`.
import { fmtDate, fmtNum, t as tr } from "@/i18n";
import "@/i18n/trends";
import type { Year } from "@/lib/trendCharts";
import { mono } from "./canvasFont";
import { cssVars } from "./cssVars";
import { ease, YEAR_HEIGHT } from "./fx";
import { LiveCanvas, type Hover } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * N · Un año de alertas (demo aprobada, ADR-0037), portado tal cual: un cuadro por día (lunes
 * arriba), rampa azul de 6 pasos, punto rojo en los días con alguna de nivel A, meses arriba, días
 * de la semana a la izquierda, leyenda «Menos → Más», el total del año y «hoy» que late. Los cuadros
 * aparecen en diagonal al entrar.
 *
 * Un día sin dato no es cero: cuadro vacío con borde discontinuo.
 */

const RAMP = ["--ramp-0", "--ramp-1", "--ramp-2", "--ramp-3", "--ramp-4", "--ramp-5"] as const;
const L = 44;
const T = 40;

const fmt = (n: number) => fmtNum(n);

export function YearN({ data }: { data: Year }) {
  const weeks = Math.ceil(data.days.length / 7);
  const max = Math.max(1, ...data.days.map((d) => d.v ?? 0));
  // La demo divide por 1,6 con días de 0 a ~8 alertas; con otro volumen, la misma rampa sobre el máximo.
  const level = (v: number) => Math.min(5, Math.round(max <= 8 ? v / 1.6 : (v / max) * 5));
  const total = data.days.reduce((n, d) => n + (d.v ?? 0), 0);
  const withA = data.days.filter((d) => d.A).length;

  const layout = (w: number, h: number) => {
    const cs = Math.max(6, Math.min((w - L - 20) / weeks, (h - T - 50) / 7)) - 2.5;
    const step = cs + 2.5;
    const gx = L + (w - L - 20 - weeks * step) / 2;
    return { cs, step, gx };
  };
  const cell = (i: number) => ({ col: Math.floor(i / 7), row: (new Date(`${data.days[i].day}T00:00:00Z`).getUTCDay() + 6) % 7 });

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const ramp = cssVars(RAMP);
    const { cs, step, gx } = layout(w, h);
    // Meses y días de la semana abreviados, en una clave cada uno (separados por comas).
    const MES = tr("trends.year.months").split(",");
    ctx.font = mono(11);
    ctx.fillStyle = pal.muted;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    tr("trends.year.weekdays").split(",").forEach((txt, i) => txt && ctx.fillText(txt, gx - 8, T + i * step + cs / 2));
    ctx.textAlign = "left";
    let lastM = -1;
    let freeX = -Infinity;
    data.days.forEach((d, i) => {
      const { col, row } = cell(i);
      const x = gx + col * step;
      const y = T + row * step;
      const m = Number(d.day.slice(5, 7)) - 1;
      if (row === 0 && m !== lastM) {
        lastM = m;
        // Un mes que empieza pegado al anterior («febmar») no se rotula: no cabe.
        if (x >= freeX) {
          ctx.fillStyle = pal.muted;
          ctx.fillText(MES[m], x, T - 14);
          freeX = x + ctx.measureText(MES[m]).width + 6;
        }
      }
      const k = still ? 1 : ease((t - col * 0.025 - row * 0.03) / 0.5);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      const sz = cs * (0.6 + 0.4 * k);
      const o = (cs - sz) / 2;
      if (d.v === null) {
        ctx.strokeStyle = pal.unknown;
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(x + o + 0.5, y + o + 0.5, sz - 1, sz - 1);
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = ramp[level(d.v)];
        ctx.fillRect(x + o, y + o, sz, sz);
      }
      if (d.A) {
        ctx.fillStyle = pal.levelA;
        ctx.beginPath();
        ctx.arc(x + cs / 2, y + cs / 2, Math.max(1.6, cs * 0.2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
    // Hoy (el último día) late.
    const li = data.days.length - 1;
    const { col, row } = cell(li);
    const tx = gx + col * step;
    const ty = T + row * step;
    const p = still ? 0 : (t * 0.8) % 1;
    ctx.strokeStyle = pal.fg;
    ctx.globalAlpha = 1 - p;
    ctx.strokeRect(tx - 2 - p * 6, ty - 2 - p * 6, cs + 4 + p * 12, cs + 4 + p * 12);
    ctx.globalAlpha = 1;
    // Leyenda.
    const ly = T + 7 * step + 18;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "left";
    ctx.fillText(tr("trends.year.less"), gx, ly);
    ramp.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(gx + 48 + i * (cs + 3), ly - cs / 2, cs, cs);
    });
    ctx.fillStyle = pal.muted;
    ctx.fillText(tr("trends.year.more"), gx + 54 + 6 * (cs + 3), ly);
    ctx.fillStyle = pal.levelA;
    ctx.beginPath();
    ctx.arc(gx + 110 + 6 * (cs + 3), ly, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.muted;
    ctx.fillText(tr("trends.year.withA.legend"), gx + 118 + 6 * (cs + 3), ly);
    if (w >= 640) {
      ctx.textAlign = "right";
      ctx.fillText(tr("trends.year.total", { n: fmt(total), a: String(withA) }), w - 20, ly);
    }
  };

  const hover = (x: number, y: number, w: number, h: number): Hover | null => {
    const { cs, step, gx } = layout(w, h);
    const col = Math.floor((x - gx) / step);
    const row = Math.floor((y - T) / step);
    if (col < 0 || row < 0 || row > 6 || x - gx - col * step > cs || y - T - row * step > cs) return null;
    const i = data.days.findIndex((_, j) => cell(j).col === col && cell(j).row === row);
    if (i < 0) return null;
    const d = data.days[i];
    const name = fmtDate(new Date(`${d.day}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    return {
      content: (
        <>
          <b>{name}</b>
          <br />
          {d.v === null ? tr("trends.noData") : tr("trends.waves.alerts", { n: String(d.v) })}
          {d.A ? <span className="vs-dot-a"> · {tr("trends.year.ofA", { n: String(d.A) })}</span> : null}
        </>
      ),
    };
  };

  return (
    <div className="vs-stage w-full" style={{ height: YEAR_HEIGHT }}>
      <LiveCanvas testId="year-grid" className="absolute inset-0" draw={draw} hover={hover} options={{ duration: 2.4 }} />
      {data.simulated ? (
        <span className="absolute top-2 left-3">
          <Simulated example className="relative" missing={tr("trends.waves.missing")}>{tr("trends.year.demoTag")}</Simulated>
        </span>
      ) : null}
    </div>
  );
}
