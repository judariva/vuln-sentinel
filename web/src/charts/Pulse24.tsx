import type { Pulse } from "@/lib/pulse";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * B · Pulso de las últimas 24 horas (del día UTC). Una barra por hora con los avisos que cambiaron;
 * encima, una ficha por alerta (relleno del nivel). Las horas que aún no han llegado van en
 * discontinuo: no son «cero», son futuro. El día se dibuja hora a hora al entrar en pantalla.
 */

const PAD = { l: 8, r: 8, t: 10, b: 22 };
const STEP = 0.05;

function geo(w: number, h: number) {
  const bw = (w - PAD.l - PAD.r) / 24;
  return { bw, base: h - PAD.b, top: PAD.t + 40 };
}

export function Pulse24({ data }: { data: Pulse }) {
  const max = Math.max(1, ...data.hours.map((x) => x.n));

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const g = geo(w, h);
    const barMax = g.base - g.top;
    ctx.lineWidth = 1;
    ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(PAD.l, g.base + 0.5);
    ctx.lineTo(w - PAD.r, g.base + 0.5);
    ctx.stroke();
    for (const hr of [0, 6, 12, 18, 24]) {
      ctx.fillStyle = pal.muted;
      ctx.fillText(`${hr} h`, Math.min(w - PAD.r - 10, Math.max(PAD.l + 10, PAD.l + hr * g.bw)), h - 6);
    }
    data.hours.forEach((hour, i) => {
      const x = PAD.l + i * g.bw;
      if (i > data.nowHour) {
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = pal.border;
        ctx.strokeRect(x + 2.5, g.base - 8.5, g.bw - 5, 8);
        ctx.setLineDash([]);
        return;
      }
      const p = still ? 1 : Math.min(1, Math.max(0, (t - i * STEP) / 0.4));
      const bh = (hour.n / max) * barMax * p;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = pal.muted;
      ctx.fillRect(x + 2, g.base - bh, g.bw - 4, bh);
      ctx.globalAlpha = 1;
      // Fichas de alerta sobre la barra, de abajo arriba.
      const r = Math.max(2.5, Math.min(5, g.bw / 2 - 2));
      hour.alerts.slice(0, 6).forEach((a, k) => {
        if (p < 1) return;
        ctx.fillStyle = levelFill(pal, a.level);
        ctx.beginPath();
        ctx.arc(x + g.bw / 2, g.base - bh - r - 2 - k * (2 * r + 2), r, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    // «Ahora»: la hora del documento, con un latido.
    if (data.nowHour < 24) {
      const x = PAD.l + (data.nowHour + 0.5) * g.bw;
      ctx.strokeStyle = pal.signal;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, PAD.t);
      ctx.lineTo(x, g.base);
      ctx.stroke();
      ctx.setLineDash([]);
      const k = still ? 0 : (t % 1.6) / 1.6;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath();
      ctx.arc(x, PAD.t + 4, 3 + k * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.signal;
      ctx.beginPath();
      ctx.arc(x, PAD.t + 4, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const hover = (x: number, _y: number, w: number) => {
    const g = geo(w, 0);
    const i = Math.floor((x - PAD.l) / g.bw);
    const hour = data.hours[i];
    if (!hour) return null;
    const hh = String(i).padStart(2, "0");
    return {
      content: (
        <p>
          {hh}:00–{hh}:59 UTC ·{" "}
          {i > data.nowHour ? "aún no ha llegado" : `${hour.n} ${hour.n === 1 ? "aviso" : "avisos"}`}
          {hour.alerts.length ? (
            <>
              <br />
              <span className="font-mono">{hour.alerts.map((a) => `${a.level} ${a.id}`).join(", ")}</span>
            </>
          ) : null}
        </p>
      ),
    };
  };

  return <LiveCanvas testId="pulse-24" className="h-52" draw={draw} hover={hover} options={{ duration: 24 * STEP + 0.5 }} />;
}
