import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * N · Un año de alertas. Una celda por día (columnas = semanas). Intensidad de la señal según el
 * número de alertas A + B + C; un día con cero alertas es una celda clara, y un día SIN dato, un
 * hueco con borde punteado. Las celdas aparecen semana a semana al entrar.
 */

export interface Cell {
  day: string;
  total: number | null;
  col: number;
  row: number;
}

const LEFT = 18;

function size(w: number, cols: number) {
  return Math.max(3, Math.min(14, Math.floor((w - LEFT) / cols) - 1));
}

export function YearGrid({ cells }: { cells: Cell[] }) {
  const cols = Math.max(1, ...cells.map((c) => c.col + 1));
  const max = Math.max(1, ...cells.map((c) => c.total ?? 0));

  const draw = ({ ctx, w, t, still, pal }: Frame) => {
    const s = size(w, cols);
    ctx.font = "9px ui-sans-serif, system-ui, sans-serif";
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "left";
    ["L", "", "X", "", "V", "", "D"].forEach((d, r) => d && ctx.fillText(d, 0, r * (s + 1) + s - 1));
    for (const c of cells) {
      const p = still ? 1 : Math.min(1, Math.max(0, (t - c.col * 0.015) / 0.3));
      if (p <= 0) continue;
      const x = LEFT + c.col * (s + 1);
      const y = c.row * (s + 1);
      ctx.globalAlpha = p;
      if (c.total === null) {
        ctx.strokeStyle = pal.border;
        ctx.setLineDash([1, 2]);
        ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = pal.border;
        ctx.fillRect(x, y, s, s);
        if (c.total > 0) {
          ctx.fillStyle = pal.signal;
          ctx.globalAlpha = p * (0.25 + 0.75 * (c.total / max));
          ctx.fillRect(x, y, s, s);
        }
      }
      ctx.globalAlpha = 1;
    }
  };

  const hover = (x: number, y: number, w: number) => {
    const s = size(w, cols);
    const col = Math.floor((x - LEFT) / (s + 1));
    const row = Math.floor(y / (s + 1));
    const c = cells.find((k) => k.col === col && k.row === row);
    if (!c) return null;
    return { content: <p className="font-mono">{c.day} · {c.total === null ? "sin dato" : `${c.total} alertas`}</p> };
  };

  return <LiveCanvas testId="year-grid" className="h-24" draw={draw} hover={hover} options={{ duration: cols * 0.015 + 0.4 }} />;
}
