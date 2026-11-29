import type { Heartbeat as HeartbeatData } from "@/lib/pulse";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * J · Latido de las fuentes. Una fila por fuente a lo largo del día UTC:
 * - trazo continuo mientras está en OK;
 * - trazo cortado en magenta con «!» en sus ventanas en UNKNOWN (fail-closed: nunca «sin novedades»);
 * - punteado gris antes de lo que sabe la vía (la cabeza del índice solo dice desde cuándo).
 * Las fuentes en OK laten en «ahora»; una caída no late. El estado va además en texto.
 */

const ROW = 30;
const LABEL = 96;
const STATUS = 92;

export function heartbeatHeight(n: number): number {
  return Math.max(1, n) * ROW + 26;
}

export function Heartbeat({ data }: { data: HeartbeatData }) {
  const draw = ({ ctx, w, t, still, pal }: Frame) => {
    const x0 = LABEL;
    const x1 = w - STATUS;
    const X = (min: number) => x0 + (Math.max(0, Math.min(1440, min)) / 1440) * (x1 - x0);
    const now = X(data.nowMin);
    ctx.lineWidth = 1;
    ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const hr of [0, 6, 12, 18, 24]) {
      ctx.fillStyle = pal.muted;
      ctx.fillText(`${hr} h`, X(hr * 60), data.beats.length * ROW + 18);
    }
    data.beats.forEach((b, i) => {
      const y = i * ROW + ROW / 2;
      ctx.textAlign = "left";
      ctx.fillStyle = pal.fg;
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText(b.name.length > 13 ? `${b.name.slice(0, 12)}…` : b.name, 0, y + 4);
      // Antes de lo que se sabe: punteado gris.
      const known = Math.max(0, b.sinceMin);
      if (known > 0 && data.beats.length) {
        ctx.strokeStyle = pal.planned;
        ctx.setLineDash([1, 3]);
        ctx.beginPath();
        ctx.moveTo(X(0), y);
        ctx.lineTo(X(known), y);
        ctx.stroke();
      }
      // Lo sabido: continuo en OK; cortado y magenta en las ventanas UNKNOWN.
      ctx.setLineDash([]);
      ctx.strokeStyle = pal.fg;
      ctx.beginPath();
      ctx.moveTo(X(known), y);
      ctx.lineTo(now, y);
      ctx.stroke();
      for (const [a, z] of b.unknown) {
        const xa = X(a);
        const xz = z === null ? now : X(z);
        ctx.clearRect(xa, y - 2, Math.max(1, xz - xa), 4);
        ctx.strokeStyle = pal.degraded;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xa, y);
        ctx.lineTo(xz, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.degraded;
        ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("!", (xa + xz) / 2, y - 5);
      }
      // Latido en «ahora» (solo las fuentes en OK).
      if (b.ok) {
        const k = still ? 0 : ((t + i * 0.37) % 1.4) / 1.4;
        ctx.strokeStyle = pal.signal;
        ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        ctx.arc(now, y, 3 + k * 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.signal;
        ctx.beginPath();
        ctx.arc(now, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // Estado en texto, con glifo (nunca solo color).
      ctx.textAlign = "left";
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = b.ok ? pal.fg : pal.degraded;
      ctx.fillText(b.ok ? "✓ OK" : `! ${b.status.toUpperCase()}`, x1 + 12, y + 4);
    });
  };

  const hover = (_x: number, y: number) => {
    const b = data.beats[Math.floor(y / ROW)];
    if (!b) return null;
    return {
      content: (
        <p>
          <span className="font-mono">{b.name}</span> · {b.ok ? "OK" : b.status.toUpperCase()}
          {b.runs !== null ? ` · ${b.runs} lecturas hoy` : ""}
          {b.unknown.length ? ` · ${b.unknown.length} ventana(s) en UNKNOWN` : ""}
        </p>
      ),
    };
  };

  return (
    <div style={{ height: heartbeatHeight(data.beats.length) }}>
      <LiveCanvas testId="heartbeat" className="h-full" draw={draw} hover={hover} options={{ duration: 0.5 }} />
    </div>
  );
}
