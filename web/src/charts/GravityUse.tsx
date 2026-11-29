import { useMemo } from "react";
import type { HomeAlert } from "@/lib/home";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * I · Gravedad frente a uso real. Eje x: nota base CVSS 3.x (calculada desde el vector del registro).
 * Eje y: EPSS (probabilidad estimada de explotación en 30 días). Cada punto es una alerta del día,
 * relleno de su nivel con la letra. Cuenta que una nota alta no significa ataque: el nivel sale de
 * hechos (KEV, exploit), no de la nota. Entrada animada una vez; con movimiento reducido, quieto.
 */

const PAD = { l: 34, r: 12, t: 12, b: 28 };

function scale(w: number, h: number) {
  const pw = w - PAD.l - PAD.r;
  const ph = h - PAD.t - PAD.b;
  return { x: (cvss: number) => PAD.l + (cvss / 10) * pw, y: (epss: number) => PAD.t + (1 - epss) * ph, pw, ph };
}

export function plotted(alerts: HomeAlert[]): (HomeAlert & { cvss: number; epss: number })[] {
  return alerts.filter((a): a is HomeAlert & { cvss: number; epss: number } => a.cvss !== null && a.epss !== null);
}

export function GravityUse({ alerts }: { alerts: HomeAlert[] }) {
  const pts = useMemo(() => plotted(alerts), [alerts]);

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const s = scale(w, h);
    ctx.lineWidth = 1;
    ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
    // Rejilla y ejes.
    ctx.strokeStyle = pal.border;
    for (let c = 0; c <= 10; c += 2) {
      ctx.beginPath();
      ctx.moveTo(s.x(c), PAD.t);
      ctx.lineTo(s.x(c), PAD.t + s.ph);
      ctx.stroke();
    }
    for (const e of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, s.y(e));
      ctx.lineTo(PAD.l + s.pw, s.y(e));
      ctx.stroke();
    }
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "center";
    for (let c = 0; c <= 10; c += 2) ctx.fillText(String(c), s.x(c), h - PAD.b + 14);
    ctx.fillText("CVSS (gravedad)", PAD.l + s.pw / 2, h - 2);
    ctx.textAlign = "right";
    for (const e of [0, 0.5, 1]) ctx.fillText(e.toLocaleString("es-ES"), PAD.l - 4, s.y(e) + 3);
    // Zona «nota alta, poco uso»: línea de guía discontinua en CVSS 7.
    ctx.strokeStyle = pal.signal;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(s.x(7), PAD.t);
    ctx.lineTo(s.x(7), PAD.t + s.ph);
    ctx.stroke();
    ctx.setLineDash([]);
    // Puntos.
    ctx.textAlign = "center";
    pts.forEach((a, i) => {
      const p = still ? 1 : Math.min(1, Math.max(0, (t - i * 0.12) / 0.5));
      if (p <= 0) return;
      const r = 6 * p;
      ctx.fillStyle = levelFill(pal, a.level);
      ctx.beginPath();
      ctx.arc(s.x(a.cvss), s.y(a.epss), r, 0, Math.PI * 2);
      ctx.fill();
      if (p === 1) {
        ctx.fillStyle = pal.levelFg;
        ctx.font = "600 8px ui-sans-serif, system-ui, sans-serif";
        ctx.fillText(a.level, s.x(a.cvss), s.y(a.epss) + 3);
      }
    });
  };

  const hover = (x: number, y: number, w: number, h: number) => {
    const s = scale(w, h);
    let best: (typeof pts)[number] | null = null;
    let d = 14 * 14;
    for (const a of pts) {
      const dd = (s.x(a.cvss) - x) ** 2 + (s.y(a.epss) - y) ** 2;
      if (dd < d) {
        d = dd;
        best = a;
      }
    }
    if (!best) return null;
    return {
      content: (
        <p className="font-mono">
          {best.id} · {best.level}
          <br />
          CVSS {best.cvss.toLocaleString("es-ES")} · EPSS {best.epss.toLocaleString("es-ES", { maximumFractionDigits: 3 })}
        </p>
      ),
    };
  };

  return <LiveCanvas testId="gravity-use" className="h-64" draw={draw} hover={hover} options={{ duration: pts.length * 0.12 + 0.6 }} />;
}
