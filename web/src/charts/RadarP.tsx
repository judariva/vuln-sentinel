import { Simulated } from "@/components/Simulated";
// `t` es el tiempo del lienzo: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/trends";
import { RADAR_AXES, type Radar } from "@/lib/trendCharts";
import { sans } from "./canvasFont";
import { withAlpha } from "./cssVars";
import { ease, STAGE_WIDE } from "./fx";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * P · Radar por tipo de equipo (demo aprobada, ADR-0037), portado tal cual: siete ejes, cuatro
 * anillos poligonales, un barrido cónico azul que recorre los ejes y enciende su rótulo, y tres
 * polígonos que respiran: avisos revisados (gris), alertas de los últimos 30 días (señal, con
 * puntos) y las de los 30 anteriores (discontinuo). Crecen desde el centro en 1,6 s.
 *
 * Datos: las alertas por tipo salen de `alerts.by_device_type`; los avisos revisados por tipo, de
 * `ingested.by_device_type`. Si la API no los trae, van «simulado» y lo dicen.
 */

const TAU = Math.PI * 2;

export function RadarP({ data }: { data: Radar }) {
  const n = RADAR_AXES.length;
  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const cx = w / 2;
    const cy = h / 2 + 14;
    const R = Math.min(w, h) * (w < 640 ? 0.3 : 0.36);
    const ang = (i: number) => -Math.PI / 2 + (i / n) * TAU;
    const gp = still ? 1 : ease(t / 1.6);
    const sw = still ? -9 : (t * 0.45) % TAU;
    ctx.strokeStyle = pal.hair;
    ctx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = ang(i);
        const r = (R * k) / 4;
        if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
    }
    if (!still && ctx.createConicGradient) {
      const g = ctx.createConicGradient(sw - Math.PI / 2 - 0.7, cx, cy);
      const clear = withAlpha(pal.signal, 0);
      g.addColorStop(0, clear);
      g.addColorStop(0.111, pal.signal);
      g.addColorStop(0.1111, clear);
      g.addColorStop(1, clear);
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.font = sans(w < 640 ? 10.5 : 12);
    ctx.textBaseline = "middle";
    RADAR_AXES.forEach((ax, i) => {
      const a = ang(i);
      const lit = !still && Math.abs(((sw - (a + Math.PI / 2) + 9 * Math.PI) % TAU) - Math.PI) > Math.PI - 0.5;
      ctx.strokeStyle = pal.hair;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
      ctx.fillStyle = lit ? pal.fg : pal.muted;
      ctx.textAlign = Math.cos(a) > 0.2 ? "left" : Math.cos(a) < -0.2 ? "right" : "center";
      ctx.fillText(ax.label, cx + Math.cos(a) * (R + 14), cy + Math.sin(a) * (R + 14));
    });
    const poly = (vals: number[], stroke: string, alpha: number, fillAlpha: number, dash?: number[]) => {
      ctx.beginPath();
      vals.forEach((v, i) => {
        const a = ang(i);
        const r = R * v * gp * (1 + (still ? 0 : Math.sin(t * 1.4 + i) * 0.015));
        if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      });
      ctx.closePath();
      if (fillAlpha) {
        ctx.globalAlpha = fillAlpha;
        ctx.fillStyle = stroke;
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
      ctx.setLineDash(dash ?? []);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    poly(data.reviewed, pal.lineStrong, 0.6, 0.06);
    poly(data.prev30, pal.muted, 1, 0, [4, 4]);
    poly(data.last30, pal.signal, 1, 0.16);
    data.last30.forEach((v, i) => {
      const a = ang(i);
      const r = R * v * gp;
      ctx.save();
      ctx.fillStyle = pal.signal;
      ctx.shadowColor = pal.signal;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3, 0, TAU);
      ctx.fill();
      ctx.restore();
    });
  };

  return (
    <div className={STAGE_WIDE}>
      <LiveCanvas testId="radar-p" className="absolute inset-0" draw={draw} options={{ duration: 1.6 }} />
      <div className="vs-ov" aria-hidden="true">
        <span className="vs-lb whitespace-normal" style={{ left: 12, top: 10, right: 12 }}>
          <b className="text-[var(--line-strong)]">▬</b> {data.simulatedReviewed ? tr("trends.radar.reviewed") : tr("trends.radar.reviewed.real")} · <b className="text-[var(--signal)]">▬</b> {tr("trends.radar.last30")} ·{" "}
          <b className="text-muted-foreground">┄</b> {tr("trends.radar.prev30")}
        </span>
      </div>
      {data.simulatedAlerts ? <Simulated missing={tr("trends.radar.missing")}>{tr("trends.radar.demo")}</Simulated> : null}
    </div>
  );
}
