import type { SankeyData } from "@/lib/trends";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * O · Flujo de las fuentes a los niveles (Sankey en canvas propio, sin ECharts). Tres columnas:
 * fuentes → limpieza (elegibles / descartadas) → nivel final de las elegibles. El grosor de cada
 * banda es el número de CVE. Las bandas hacia A, B y C van rellenas del color de su nivel; las
 * demás, neutras. Por las bandas corren puntos de señal: el flujo de hoy, no decoración.
 */

const NODE_W = 10;
const GAP = 8;
const LABEL_W = 96;

interface Node {
  id: string;
  label: string;
  value: number;
  x: number;
  y: number;
  h: number;
  fill?: string;
}

function layout(d: SankeyData, w: number, h: number) {
  const cols = [
    d.sources.map((s) => ({ id: `s:${s.name}`, label: s.name, value: s.value })),
    d.middle.map((m) => ({ id: `m:${m.key}`, label: m.key === "eligible" ? "elegibles" : "descartadas", value: m.value })),
    d.levels.map((l) => ({ id: `l:${l.key}`, label: l.key === "none" ? "sin nivel" : l.key, value: l.value })),
  ];
  const xs = [LABEL_W, (w - NODE_W) / 2, w - LABEL_W - NODE_W];
  const total = Math.max(1, d.total);
  const nodes = new Map<string, Node>();
  cols.forEach((col, k) => {
    const items = col.filter((c) => c.value > 0);
    const scale = (h - GAP * Math.max(0, items.length - 1)) / total;
    let y = 0;
    for (const c of items) {
      const nh = Math.max(2, c.value * scale);
      nodes.set(c.id, { ...c, x: xs[k], y, h: nh });
      y += nh + GAP;
    }
  });
  const scale = (h - GAP * 4) / total;
  // Bandas: offset de salida y de llegada dentro de cada nodo.
  const outOff = new Map<string, number>();
  const inOff = new Map<string, number>();
  // Orden de las bandas = orden de sus nodos (origen y, dentro, destino): así no se cruzan sin motivo.
  const order = new Map([...nodes.keys()].map((k, i) => [k, i]));
  const bands = d.links
    .filter((l) => nodes.has(l.from) && nodes.has(l.to))
    .sort((a, b) => order.get(a.from)! - order.get(b.from)! || order.get(a.to)! - order.get(b.to)!)
    .map((l) => {
      const a = nodes.get(l.from)!;
      const b = nodes.get(l.to)!;
      const bw = Math.max(1, l.value * Math.min(scale, a.h / Math.max(1, l.value), b.h / Math.max(1, l.value)));
      const ya = a.y + (outOff.get(l.from) ?? 0);
      const yb = b.y + (inOff.get(l.to) ?? 0);
      outOff.set(l.from, (outOff.get(l.from) ?? 0) + bw);
      inOff.set(l.to, (inOff.get(l.to) ?? 0) + bw);
      return { ...l, x0: a.x + NODE_W, y0: ya, x1: b.x, y1: yb, bw };
    });
  return { nodes: [...nodes.values()], bands };
}

export function Sankey({ data }: { data: SankeyData }) {
  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const L = layout(data, w, h);
    const grow = still ? 1 : Math.min(1, t / 0.8);
    for (const b of L.bands) {
      const lv = b.to.startsWith("l:") ? b.to.slice(2) : null;
      ctx.fillStyle = lv && lv !== "none" ? levelFill(pal, lv) : pal.muted;
      ctx.globalAlpha = (lv && lv !== "none" ? 0.55 : 0.22) * grow;
      const mx = (b.x0 + b.x1) / 2;
      ctx.beginPath();
      ctx.moveTo(b.x0, b.y0);
      ctx.bezierCurveTo(mx, b.y0, mx, b.y1, b.x1, b.y1);
      ctx.lineTo(b.x1, b.y1 + b.bw);
      ctx.bezierCurveTo(mx, b.y1 + b.bw, mx, b.y0 + b.bw, b.x0, b.y0 + b.bw);
      ctx.closePath();
      ctx.fill();
      // Puntos que corren por la banda (uno por cada ~4 CVE, como mucho 12).
      if (!still) {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = pal.signal;
        const k = Math.min(12, Math.ceil(b.value / 4));
        for (let i = 0; i < k; i++) {
          const u = (t * 0.25 + i / k + b.y0 * 0.001) % 1;
          const x = b.x0 + (b.x1 - b.x0) * u;
          const s = u * u * (3 - 2 * u);
          const y = b.y0 + (b.y1 - b.y0) * s + b.bw / 2;
          ctx.beginPath();
          ctx.arc(x, y, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    for (const n of L.nodes) {
      const lv = n.id.startsWith("l:") ? n.id.slice(2) : null;
      ctx.fillStyle = lv && lv !== "none" ? levelFill(pal, lv) : pal.fg;
      ctx.fillRect(n.x, n.y, NODE_W, n.h);
    }
    // Rótulos al final y sobre un fondo del color de la tarjeta: legibles aunque pasen bandas debajo.
    for (const n of L.nodes) {
      const text = `${n.label} ${n.value}`;
      const tw = ctx.measureText(text).width;
      const left = n.id.startsWith("s:");
      const mid = n.id.startsWith("m:");
      const tx = left ? n.x - 6 - tw : mid ? n.x + NODE_W + 4 : n.x + NODE_W + 6;
      const ty = mid ? n.y + 12 : n.y + n.h / 2 + 4;
      ctx.fillStyle = pal.card;
      ctx.fillRect(tx - 3, ty - 10, tw + 6, 14);
      ctx.fillStyle = pal.fg;
      ctx.textAlign = "left";
      ctx.fillText(text, tx, ty);
    }
  };

  const hover = (x: number, y: number, w: number, h: number) => {
    const L = layout(data, w, h);
    const n = L.nodes.find((k) => x >= k.x - 8 && x <= k.x + NODE_W + 8 && y >= k.y && y <= k.y + k.h);
    if (!n) return null;
    return { content: <p>{n.label}: {n.value} CVE</p> };
  };

  return <LiveCanvas testId="sankey" className="h-64" draw={draw} hover={hover} options={{ duration: 0.8 }} />;
}
