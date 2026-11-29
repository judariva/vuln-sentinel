import { logDays, type OpenItem } from "@/lib/hoy";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * H · Cuánto llevan abiertas. Una fila por alerta: la barra va desde su publicación hasta hoy (escala
 * logarítmica de días, para que quepan la de hoy y la de hace años), con una marca donde entró en
 * CISA KEV y, a la derecha, si hay versión que lo arregla. Nivel: ficha rellena con la letra.
 */

export const MAX_ROWS = 12;
const TICKS: [number, string][] = [
  [0, "hoy"],
  [7, "1 sem"],
  [30, "1 mes"],
  [365, "1 año"],
  [1825, "5 años"],
];

function layout(w: number) {
  const narrow = w < 520;
  const labelW = narrow ? 0 : 150;
  const fixW = narrow ? 64 : 96;
  return { narrow, labelW, fixW, rowH: ROW_H, x0: labelW + 18, x1: w - fixW };
}

const ROW_H = 32;

export function openAgeHeight(rows: number): number {
  return Math.min(rows, MAX_ROWS) * ROW_H + 34;
}

export function OpenAge({ items }: { items: OpenItem[] }) {
  const rows = items.slice(0, MAX_ROWS);
  const max = Math.max(1825, ...rows.map((r) => r.ageDays));

  const draw = ({ ctx, w, t, still, pal }: Frame) => {
    const L = layout(w);
    const xAt = (daysAgo: number) => L.x1 - logDays(daysAgo, max) * (L.x1 - L.x0);
    ctx.lineWidth = 1;
    ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
    // Eje: marcas de tiempo.
    const axisY = rows.length * L.rowH + 8;
    ctx.textAlign = "center";
    for (const [d, label] of TICKS) {
      const x = xAt(d);
      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, axisY);
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.fillText(label, x, axisY + 14);
    }
    rows.forEach((r, i) => {
      const p = still ? 1 : Math.min(1, Math.max(0, (t - i * 0.08) / 0.7));
      const yMid = i * L.rowH + (L.narrow ? 22 : L.rowH / 2);
      // En móvil el identificador va encima de la barra; en escritorio, a la izquierda.
      // Identificador.
      ctx.textAlign = "left";
      ctx.fillStyle = pal.fg;
      ctx.font = "11px ui-monospace, monospace";
      if (L.narrow) ctx.fillText(r.id, L.x0 - 18, yMid - 10);
      else ctx.fillText(r.id, 0, yMid + 4);
      // Ficha del nivel.
      ctx.fillStyle = levelFill(pal, r.level);
      ctx.fillRect(L.x0 - 16, yMid - 6, 12, 12);
      ctx.fillStyle = pal.levelFg;
      ctx.font = "600 9px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(r.level, L.x0 - 10, yMid + 3);
      // Barra: de la publicación a hoy, creciendo desde hoy hacia atrás.
      const from = xAt(r.ageDays);
      const start = L.x1 - (L.x1 - from) * p;
      ctx.fillStyle = pal.muted;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(start, yMid - 3, L.x1 - start, 6);
      ctx.globalAlpha = 1;
      // Marca de KEV: rombo con trazo de texto (no es un nivel).
      if (r.kevDays !== null && p === 1) {
        const k = xAt(r.kevDays);
        ctx.strokeStyle = pal.fg;
        ctx.beginPath();
        ctx.moveTo(k, yMid - 6);
        ctx.lineTo(k + 5, yMid);
        ctx.lineTo(k, yMid + 6);
        ctx.lineTo(k - 5, yMid);
        ctx.closePath();
        ctx.stroke();
      }
      // Arreglo: texto, nunca solo color.
      ctx.textAlign = "left";
      ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = r.fix ? pal.fg : pal.muted;
      ctx.fillText(r.fix ? "✓ arreglo" : "sin arreglo", L.x1 + 8, yMid + 3);
    });
  };

  const hover = (x: number, y: number, w: number) => {
    const L = layout(w);
    const r = rows[Math.floor(y / L.rowH)];
    if (!r || x > w) return null;
    return {
      content: (
        <p>
          <span className="font-mono">{r.id}</span> · {r.level}
          <br />
          Publicada hace {Math.round(r.ageDays).toLocaleString("es-ES")} días
          {r.kevDays !== null ? ` · en KEV desde hace ${Math.round(r.kevDays).toLocaleString("es-ES")}` : " · no está en KEV"}
          <br />
          {r.fix ? `Arreglo: ${r.fixVersions.join(", ") || "sí"}` : "Sin versión que lo arregle"}
        </p>
      ),
    };
  };

  return (
    <div style={{ height: openAgeHeight(rows.length) }}>
      <LiveCanvas testId="open-age" className="h-full" draw={draw} hover={hover} options={{ duration: rows.length * 0.08 + 0.8 }} />
    </div>
  );
}
