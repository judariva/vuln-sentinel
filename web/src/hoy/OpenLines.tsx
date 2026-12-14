import { LiveCanvas } from "@/charts/LiveCanvas";
import type { Frame } from "@/charts/useLiveCanvas";
import { ease, glowDot, withAlpha } from "@/charts/fx";
import { levelFill } from "@/charts/palette";
// `t` es el tiempo de la animación en este fichero: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/today";
import type { OpenRow } from "./data";

/**
 * H «cuánto llevan abiertas» (galería aprobada), portado de la demo: cada alerta es una línea de
 * tiempo desde que se publicó hasta hoy. Discontinua mientras no hay arreglo; gruesa y con brillo
 * desde que lo hay (tiempo disponible sin aplicar); el plazo de KEV en las de nivel A; «hoy» en azul.
 *
 * Correcciones del brief: cada punto lleva su letra de nivel en el rótulo (nunca solo color) y lo
 * desconocido va en gris discontinuo, nunca vacío: hay versión corregida, pero la ficha no da la
 * fecha (`unknown`), o no hay ficha y no se sabe si la hay (`norecord`).
 */

const MONO = '11px "Geist Mono Variable", "Geist Mono", monospace';
const SANS = '13px "Geist Variable", "Geist", sans-serif';

/** Eje en días: el de la demo (−16 … +20) o más ancho si las fechas reales lo piden; marcas cada `step`. */
export function openAxis(rows: readonly OpenRow[]): { d0: number; d1: number; step: number } {
  const minPub = Math.min(-16, ...rows.map((r) => r.pub));
  const maxDue = Math.max(20, ...rows.map((r) => (r.due ?? 0) + 2));
  const span = maxDue - minPub;
  const step = span <= 36 ? 4 : Math.ceil(span / 9 / 4) * 4;
  const d0 = Math.floor(minPub / step) * step;
  const d1 = Math.ceil(maxDue / step) * step;
  return { d0, d1, step };
}

export function OpenLines({ rows }: { rows: OpenRow[] }) {
  const { d0, d1, step } = openAxis(rows);
  const height = Math.max(320, 88 + rows.length * 50);
  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const dark = document.documentElement.classList.contains("dark");
    const L = Math.min(250, w * 0.32);
    const R = w - 40;
    const X = (d: number) => L + ((d - d0) / (d1 - d0)) * (R - L);
    const top = 52;
    const rh = (h - top - 36) / Math.max(1, rows.length);
    const nowX = X(0);
    const gp = still ? 1 : ease(t / 1.8);
    ctx.font = MONO;
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.hair;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "center";
    for (let d = d0; d <= d1; d += step) {
      ctx.beginPath();
      ctx.moveTo(X(d), top - 14);
      ctx.lineTo(X(d), h - 30);
      ctx.stroke();
      if (d) ctx.fillText(d < 0 ? tr("today.open.ago", { d: String(-d) }) : tr("today.open.in", { d: String(d) }), X(d), h - 16);
    }
    ctx.strokeStyle = pal.signal;
    ctx.beginPath();
    ctx.moveTo(nowX, top - 20);
    ctx.lineTo(nowX, h - 30);
    ctx.stroke();
    ctx.fillStyle = pal.signal;
    ctx.fillText(tr("today.open.today"), nowX, h - 16);
    rows.forEach((o, i) => {
      const y = top + i * rh + rh / 2;
      const c = levelFill(pal, o.level);
      const x0 = X(o.pub);
      const xe = x0 + (nowX - x0) * gp;
      const xf = typeof o.fix === "number" ? X(o.fix) : null;
      ctx.textAlign = "left";
      ctx.fillStyle = pal.fg;
      ctx.font = SANS;
      const name = o.name.length > 30 && L < 200 ? `${o.name.slice(0, 29)}…` : o.name;
      ctx.fillText(name, 12, y - 8);
      ctx.font = MONO;
      ctx.fillStyle = pal.muted;
      const tail =
        o.fix === null ? tr("today.open.tail.noFix") : o.fix === "unknown" ? tr("today.open.tail.unknown") : o.fix === "norecord" ? tr("today.open.tail.noRecord") : o.fix === "loading" ? tr("today.open.tail.loading") : "";
      ctx.fillText(`${tr("today.open.row", { level: o.level, d: String(-o.pub) })}${tail}`, 12, y + 9);
      ctx.lineCap = "round";
      ctx.strokeStyle = pal.hair;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(nowX, y);
      ctx.stroke();
      if (o.fix === "unknown" || o.fix === "norecord" || o.fix === "loading") {
        // Desconocido: gris y discontinuo hasta donde haya llegado la entrada.
        ctx.strokeStyle = pal.unknown;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(xe, y);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const xm = xf === null ? xe : Math.min(xe, xf);
        ctx.strokeStyle = c;
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(xm, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        if (xf !== null && xe > xf) {
          // Degradado de la demo (`c + '44'` → `c`): de tenue a pleno.
          const g = ctx.createLinearGradient(xf, 0, Math.max(xe, xf + 1), 0);
          g.addColorStop(0, withAlpha(c, 0.27));
          g.addColorStop(1, c);
          ctx.strokeStyle = g;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.moveTo(xf, y);
          ctx.lineTo(xe, y);
          ctx.stroke();
        }
      }
      ctx.lineCap = "butt";
      ctx.fillStyle = pal.fg;
      ctx.beginPath();
      ctx.arc(x0, y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (xf !== null && xe >= xf) {
        ctx.save();
        ctx.translate(xf, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = pal.fg;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
      }
      if (o.due != null && gp >= 1) {
        const xd = X(o.due);
        ctx.strokeStyle = c;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(nowX, y);
        ctx.lineTo(xd, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(xd, y - 9);
        ctx.lineTo(xd, y + 9);
        ctx.stroke();
        ctx.fillStyle = dark ? c : pal.fg;
        ctx.textAlign = "center";
        ctx.fillText(o.due < 0 ? tr("today.open.due.past", { d: String(-o.due) }) : tr("today.open.due", { d: String(o.due) }), xd, y - 17);
      }
      if (gp >= 1 && !still) {
        const p = (t * 0.9 + i * 0.17) % 1;
        ctx.strokeStyle = c;
        ctx.globalAlpha = 1 - p;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(xe, y, 5 + p * 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      glowDot(ctx, xe, y, 4, c, 10);
    });
    ctx.textAlign = "left";
    ctx.fillStyle = pal.muted;
    ctx.font = MONO;
    ctx.fillText(tr("today.open.legend"), 12, 18);
  };
  return (
    <div className="vs-stage" style={{ height }} data-testid="open-age">
      <LiveCanvas draw={draw} options={{ duration: 2 }} className="absolute inset-0 h-full" />
    </div>
  );
}
