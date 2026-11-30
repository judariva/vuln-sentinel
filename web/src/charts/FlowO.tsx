import { useRef } from "react";
import { Simulated } from "@/components/Simulated";
// `t` es el tiempo del lienzo en este fichero: el texto va con `tr`.
import { fmtNum, t as tr } from "@/i18n";
import "@/i18n/live";
import type { FlowGraph, FlowNode } from "@/lib/trendCharts";
import { mono, sans } from "./canvasFont";
import { ease, STAGE_WIDE } from "./fx";
import { LiveCanvas, type Hover } from "./LiveCanvas";
import type { Palette } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * O · Flujo de fuentes a niveles (demo aprobada, ADR-0037). La demo usa el sankey de ECharts; aquí
 * es canvas propio (decisión 9 de Juan, sin ECharts) con su aspecto: nodos de 8 px y 16 px de
 * hueco, hilos curvos (curvatura 0,5) con el color del destino al 38 %, rótulo a la derecha de cada
 * nodo con su cifra en gris, entrada en 1,8 s, y cada 2,6 s se ilumina el camino de un nodo
 * (fuentes, «pasan la limpieza» y niveles) y se apaga el resto. Lo que llega a A, B o C es un hilo
 * finísimo: es justo lo que hay que contar.
 */

const NW = 8;
const GAP = 16;
const LEFT = 16;
const TOP = 24;
const BOTTOM = 24;

interface Placed extends FlowNode {
  x: number;
  y: number;
  h: number;
  value: number;
}
interface Band {
  from: Placed;
  to: Placed;
  value: number;
  sy: number;
  ty: number;
  th: number;
}

/**
 * Hueco a la derecha de la última columna, para su rótulo y su cifra. En móvil, 128 px: con 120,
 * «B · Exploit público» y «C · Toma de control» con cifra de dos dígitos se salían unos 4 px a
 * 390 px de ancho (VS-COPY-WEB-2).
 */
export function rightGutter(w: number): number {
  return w < 640 ? 128 : 170;
}

function layout(g: FlowGraph, w: number, h: number) {
  const right = rightGutter(w);
  const tot = new Map<string, { i: number; o: number }>();
  for (const l of g.links) {
    const a = tot.get(l.from) ?? { i: 0, o: 0 };
    a.o += l.value;
    tot.set(l.from, a);
    const b = tot.get(l.to) ?? { i: 0, o: 0 };
    b.i += l.value;
    tot.set(l.to, b);
  }
  const val = (id: string) => Math.max(tot.get(id)?.i ?? 0, tot.get(id)?.o ?? 0);
  const cols = [0, 1, 2].map((c) => g.nodes.filter((n) => n.col === c && val(n.id) > 0));
  const H = h - TOP - BOTTOM;
  const k = Math.min(...cols.filter((c) => c.length).map((c) => (H - GAP * (c.length - 1)) / c.reduce((s, n) => s + val(n.id), 0)));
  const colX = (c: number) => LEFT + (c * (w - LEFT - right - NW)) / 2;
  const placed = new Map<string, Placed>();
  cols.forEach((c, ci) => {
    const hs = c.map((n) => Math.max(1, val(n.id) * k));
    const used = hs.reduce((s, x) => s + x, 0) + GAP * (c.length - 1);
    let y = TOP + (H - used) / 2;
    c.forEach((n, i) => {
      placed.set(n.id, { ...n, x: colX(ci), y, h: hs[i], value: val(n.id) });
      y += hs[i] + GAP;
    });
  });
  // Relajación como la del sankey de ECharts (`layoutIterations`): cada nodo se acerca a la altura
  // media, ponderada, de los nodos con los que se une; luego se resuelven los solapes con su hueco.
  const mid = (n: Placed) => n.y + n.h / 2;
  const resolve = (col: Placed[]) => {
    col.sort((a, b) => a.y - b.y);
    let y = TOP;
    for (const n of col) {
      n.y = Math.max(n.y, y);
      y = n.y + n.h + GAP;
    }
    let bottom = TOP + H;
    for (let i = col.length - 1; i >= 0; i--) {
      const n = col[i];
      if (n.y + n.h > bottom) n.y = bottom - n.h;
      bottom = n.y - GAP;
    }
  };
  const byCol = [0, 1, 2].map((c) => [...placed.values()].filter((n) => n.col === c));
  for (let it = 0, alpha = 1; it < 32; it++, alpha *= 0.99) {
    for (const [cols2, dir] of [[[1, 2], "in"], [[1, 0], "out"]] as const) {
      for (const ci of cols2) {
        for (const n of byCol[ci]) {
          let s = 0;
          let wsum = 0;
          for (const l of g.links) {
            const other = dir === "in" ? (l.to === n.id ? placed.get(l.from) : null) : l.from === n.id ? placed.get(l.to) : null;
            if (!other) continue;
            s += mid(other) * l.value;
            wsum += l.value;
          }
          if (wsum) n.y += (s / wsum - mid(n)) * alpha;
        }
        resolve(byCol[ci]);
      }
    }
  }
  const out = new Map<string, number>();
  const inn = new Map<string, number>();
  const bands: Band[] = [];
  const sorted = [...g.links].filter((l) => placed.has(l.from) && placed.has(l.to)).sort((a, b) => placed.get(a.from)!.y - placed.get(b.from)!.y || placed.get(a.to)!.y - placed.get(b.to)!.y);
  for (const l of sorted) {
    const from = placed.get(l.from)!;
    const to = placed.get(l.to)!;
    const th = Math.max(0.8, l.value * k);
    const sy = from.y + (out.get(from.id) ?? 0);
    const ty = to.y + (inn.get(to.id) ?? 0);
    out.set(from.id, (out.get(from.id) ?? 0) + l.value * k);
    inn.set(to.id, (inn.get(to.id) ?? 0) + l.value * k);
    bands.push({ from, to, value: l.value, sy, ty, th });
  }
  return { nodes: [...placed.values()], bands };
}

function color(p: Palette, n: FlowNode) {
  return n.tone === "source" ? p.lineStrong : n.tone === "pass" ? p.signal : n.tone === "drop" ? p.unknown : n.tone === "A" ? p.levelA : n.tone === "B" ? p.levelB : p.levelC;
}

const fmt = (n: number) => fmtNum(n);

export function FlowO({ data }: { data: FlowGraph }) {
  const hoverId = useRef<string | null>(null);
  const seq = data.nodes.filter((n) => n.tone === "source" || n.tone === "pass" || n.tone === "A" || n.tone === "B" || n.tone === "C").map((n) => n.id);

  const cache = useRef<{ g: FlowGraph; w: number; h: number; out: ReturnType<typeof layout> } | null>(null);
  const laid = (w: number, h: number) => {
    const c = cache.current;
    if (c && c.g === data && c.w === w && c.h === h) return c.out;
    const out = layout(data, w, h);
    cache.current = { g: data, w, h, out };
    return out;
  };

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const { nodes, bands } = laid(w, h);
    const rev = still ? 1 : ease(t / 1.8);
    const auto = still || rev < 1 || !seq.length ? null : seq[Math.floor((t - 1.8) / 2.6) % seq.length];
    const foc = hoverId.current ?? auto;
    const adj = (b: Band) => !foc || b.from.id === foc || b.to.id === foc;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, LEFT + (w - LEFT) * rev, h);
    ctx.clip();
    // El camino iluminado se pinta el último, encima del resto (como el foco de ECharts).
    for (const b of [...bands].sort((p, q) => Number(adj(p) && !!foc) - Number(adj(q) && !!foc))) {
      const x0 = b.from.x + NW;
      const x1 = b.to.x;
      const xm = x0 + (x1 - x0) * 0.5;
      ctx.beginPath();
      ctx.moveTo(x0, b.sy);
      ctx.bezierCurveTo(xm, b.sy, xm, b.ty, x1, b.ty);
      ctx.lineTo(x1, b.ty + b.th);
      ctx.bezierCurveTo(xm, b.ty + b.th, xm, b.sy + b.th, x0, b.sy + b.th);
      ctx.closePath();
      ctx.fillStyle = color(pal, b.to);
      ctx.globalAlpha = foc ? (adj(b) ? 0.6 : 0.06) : 0.38;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const n of nodes) {
      const on = !foc || n.id === foc || bands.some((b) => adj(b) && (b.from.id === n.id || b.to.id === n.id));
      ctx.globalAlpha = on ? 1 : 0.3;
      ctx.fillStyle = color(pal, n);
      ctx.fillRect(n.x, n.y, NW, n.h);
      ctx.font = sans(w < 640 ? 11 : 12);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = pal.fg;
      const label = n.label;
      ctx.fillText(label, n.x + NW + 5, n.y + n.h / 2);
      const lw = ctx.measureText(label).width;
      ctx.font = mono(11);
      ctx.fillStyle = pal.muted;
      ctx.fillText(fmt(n.value), n.x + NW + 5 + lw + 8, n.y + n.h / 2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  };

  const hover = (x: number, y: number, w: number, h: number): Hover | null => {
    const { nodes } = laid(w, h);
    const n = nodes.find((m) => x >= m.x - 4 && x <= m.x + NW + 140 && y >= m.y - 6 && y <= m.y + m.h + 6);
    hoverId.current = n?.id ?? null;
    if (!n) return null;
    return {
      content: (
        <>
          <b>{n.label}</b>
          <br />
          {tr("live.flow.tip", { n: fmt(n.value) })}
          {data.via === "simulated" ? ` ${tr("live.flow.tip.example")}` : ""}
        </>
      ),
    };
  };

  return (
    <div className={STAGE_WIDE} onPointerLeave={() => (hoverId.current = null)}>
      <LiveCanvas testId="sankey" className="absolute inset-0" draw={draw} hover={hover} options={{ duration: 1.8 }} />
      {data.via === "simulated" ? (
        <Simulated example missing={tr("live.flow.missing.short")}>{tr("live.flow.demo")}</Simulated>
      ) : data.partial ? (
        <span className="vs-lb" style={{ left: 12, bottom: 10 }}>
          {tr("live.flow.partial")}
        </span>
      ) : null}
    </div>
  );
}
