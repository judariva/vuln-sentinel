import { useRef } from "react";
import { Simulated } from "@/components/Simulated";
// `t` es el tiempo del lienzo: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/trends";
import type { Bump } from "@/lib/trendCharts";
import { mono, sans } from "./canvasFont";
import { cssVars } from "./cssVars";
import { ease, STAGE_WIDE } from "./fx";
import { LiveCanvas, type Hover } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * Q · Ranking de fabricantes (demo aprobada, ADR-0037), portado tal cual: líneas «bump» con el
 * puesto de cada fabricante por semana (8 semanas), curvas entre semanas, círculos huecos en cada
 * puesto, nombre a la izquierda y «N.º nombre» a la derecha. Se dibuja en 2,2 s y después se destaca
 * uno cada 2,2 s; con el ratón se sigue la línea que hay debajo.
 *
 * Diferencia con la demo, a propósito: el rojo es solo del nivel A (ESTILO §3), así que las líneas
 * usan la rampa de la señal, el verde de «al día» y dos grises; el nombre va siempre al lado.
 */

const W8 = 8;
const LL = 110;

export function BumpQ({ data }: { data: Bump }) {
  const focus = useRef(-1);
  const n = data.vendors.length;

  const geo = (w: number, h: number) => {
    const R = w - (w < 640 ? 70 : 110);
    const L = w < 640 ? 70 : LL;
    const T = 44;
    const B = h - 40;
    return { L, R, T, B, sx: (R - L) / (W8 - 1), sy: (B - T) / Math.max(1, n - 1) };
  };

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const [c1, c5] = cssVars(["--chart-1", "--chart-5"]);
    const VC = [pal.signal, c1, pal.ok, pal.lineStrong, c5, pal.muted];
    const { L, R, T, B, sx, sy } = geo(w, h);
    const X = (i: number) => L + i * sx;
    const Y = (p: number) => T + p * sy;
    const gp = still ? 1 : ease(t / 2.2);
    const auto = still ? -1 : Math.floor(t / 2.2) % n;
    const foc = focus.current >= 0 ? focus.current : gp >= 1 ? auto : -1;
    ctx.font = mono(11);
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = pal.muted;
    for (let i = 0; i < W8; i++) {
      ctx.strokeStyle = pal.hair;
      ctx.beginPath();
      ctx.moveTo(X(i), T - 16);
      ctx.lineTo(X(i), B + 10);
      ctx.stroke();
      ctx.fillText(i === W8 - 1 ? (w < 640 ? tr("trends.bump.thisShort") : tr("trends.bump.this")) : tr("trends.bump.wk", { n: String(W8 - 1 - i) }), X(i), B + 24);
    }
    ctx.fillText(tr("trends.bump.axis"), (L + R) / 2, 16);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, L + (R - L) * gp + 8, h);
    ctx.clip();
    data.vendors.forEach((_, vi) => {
      const on = foc === -1 || foc === vi;
      ctx.strokeStyle = VC[vi % VC.length];
      ctx.globalAlpha = on ? 1 : 0.16;
      ctx.lineWidth = on && foc === vi ? 3 : 2;
      ctx.beginPath();
      for (let i = 0; i < W8; i++) {
        const x = X(i);
        const y = Y(data.rank[i][vi]);
        if (!i) ctx.moveTo(x, y);
        else {
          const xm = (X(i - 1) + x) / 2;
          ctx.bezierCurveTo(xm, Y(data.rank[i - 1][vi]), xm, y, x, y);
        }
      }
      ctx.stroke();
      for (let i = 0; i < W8; i++) {
        ctx.fillStyle = pal.surface;
        ctx.beginPath();
        ctx.arc(X(i), Y(data.rank[i][vi]), 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = VC[vi % VC.length];
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
    ctx.restore();
    ctx.font = sans(w < 640 ? 11 : 12);
    data.vendors.forEach((vn, vi) => {
      const on = foc === -1 || foc === vi;
      ctx.globalAlpha = on ? 1 : 0.3;
      ctx.fillStyle = VC[vi % VC.length];
      ctx.textAlign = "right";
      ctx.fillText(short(vn, w), L - 16, Y(data.rank[0][vi]));
      if (gp >= 1) {
        ctx.textAlign = "left";
        ctx.fillText(`${tr("trends.bump.rank", { n: String(data.rank[W8 - 1][vi] + 1) })} ${short(vn, w)}`, R + 16, Y(data.rank[W8 - 1][vi]));
      }
      ctx.globalAlpha = 1;
    });
  };

  const hover = (x: number, y: number, w: number, h: number): Hover | null => {
    const { L, T, sx, sy } = geo(w, h);
    const wk = Math.max(0, Math.min(W8 - 1, Math.round((x - L) / sx)));
    const pos = Math.round((y - T) / sy);
    focus.current = data.vendors.findIndex((_, vi) => data.rank[wk][vi] === pos);
    if (focus.current < 0) return null;
    const vi = focus.current;
    return {
      content: (
        <>
          <b>{data.vendors[vi]}</b> · {wk === W8 - 1 ? tr("trends.bump.this") : tr("trends.bump.week", { n: String(W8 - 1 - wk) })}
          <br />
          {tr("trends.bump.rank", { n: String(data.rank[wk][vi] + 1) })} · {tr("trends.waves.alerts", { n: String(Math.round(data.score[vi][wk])) })}
          {data.simulated ? ` ${tr("trends.simulatedParen")}` : ""}
        </>
      ),
    };
  };

  return (
    <div className={STAGE_WIDE} onPointerLeave={() => (focus.current = -1)}>
      <LiveCanvas testId="ranking-q" className="absolute inset-0" draw={draw} hover={hover} options={{ duration: 2.2 }} />
      {data.simulated ? (
        <span className="absolute top-2 left-3">
          <Simulated className="relative" missing={tr("trends.bump.missing")}>{tr("trends.bump.demo")}</Simulated>
        </span>
      ) : null}
    </div>
  );
}

function short(name: string, w: number) {
  const max = w < 640 ? 9 : 16;
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}
