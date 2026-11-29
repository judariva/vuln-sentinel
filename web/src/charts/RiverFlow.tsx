import { useMemo, useRef } from "react";
import type { Fate } from "@/lib/day";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";
import { glowDot, seeded } from "./fx";
import { levelFill } from "./palette";

/**
 * A · Río de avisos (galería aprobada), portado del código de la demo: cada punto es un aviso que
 * sale de su fuente; la mayoría se desvía hacia abajo en la limpieza o en la clasificación y los
 * pocos que llegan al final se separan en A, B y C, con brillo.
 *
 * Datos reales (D-6): los destinos salen de `discard_counts` del documento del día (o de `counts`
 * en un 1.0.0), y TODO el día se comprime en `LOOP` segundos: a 1.180 avisos, unos 74 por segundo,
 * como el ritmo de la demo. Por encima de `MAX_RATE` cada punto vale por varios avisos. Las cifras
 * de los rótulos son las del día: al acabar cada vuelta, cuadran con el documento.
 */

export const LOOP = 16;
const MAX_RATE = 110;
const DECK_MAX = 2400;
const FATES: Fate[] = ["d1", "d2", "A", "B", "C"];

type Pt = { x: number; y: number };
interface Particle {
  segs: Pt[][];
  seg: number;
  t: number;
  sp: number;
  off: number;
  fate: Fate;
}

export interface RiverInput {
  /** Nombres de las fuentes (como mucho cuatro filas) y su peso. */
  sources: { name: string; weight: number }[];
  fates: Record<Fate, number>;
}

/** Baraja con los destinos del día en su proporción exacta (o escalada a `DECK_MAX`). */
export function riverDeck(fates: Record<Fate, number>, seed = 7): Fate[] {
  const total = FATES.reduce((s, k) => s + fates[k], 0);
  if (!total) return [];
  const k = total > DECK_MAX ? DECK_MAX / total : 1;
  const deck: Fate[] = [];
  for (const f of FATES) {
    // Lo que pide actuar nunca se redondea a cero: un A del día sale en cada vuelta.
    const n = f === "A" || f === "B" || f === "C" ? Math.max(fates[f] ? 1 : 0, Math.round(fates[f] * k)) : Math.round(fates[f] * k);
    for (let i = 0; i < n; i++) deck.push(f);
  }
  const rnd = seeded(seed);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const fmt = (n: number) => n.toLocaleString("es-ES");

export function RiverFlow({ data, simulated }: { data: RiverInput; simulated: boolean }) {
  const total = FATES.reduce((s, k) => s + data.fates[k], 0);
  const deck = useMemo(() => riverDeck(data.fates), [data.fates]);
  const rows = data.sources.slice(0, 4);
  const ys = rows.length <= 1 ? [0.5] : rows.map((_, i) => 0.2 + (i * 0.6) / (rows.length - 1));
  const st = useRef({
    parts: [] as Particle[],
    acc: 0,
    next: 0,
    loop: 0,
    arrived: { d1: 0, d2: 0, A: 0, B: 0, C: 0 } as Record<Fate, number>,
    flash: { A: 0, B: 0, C: 0 } as Record<string, number>,
    ui: 0,
    w: 0,
    h: 0,
    rnd: seeded(13),
  });
  const ov = useRef<HTMLDivElement | null>(null);
  const deckCount = useMemo(() => {
    const c: Record<Fate, number> = { d1: 0, d2: 0, A: 0, B: 0, C: 0 };
    for (const f of deck) c[f]++;
    return c;
  }, [deck]);
  const rate = Math.min(MAX_RATE, deck.length / LOOP);
  const weights = rows.map((r) => Math.max(0, r.weight));
  const wsum = weights.reduce((a, b) => a + b, 0);

  const draw = (f: Frame) => {
    const { ctx, w, h, dt, still, pal } = f;
    const s = st.current;
    const src = ys.map((y) => ({ x: 0.05 * w, y: y * h }));
    const L = { x: 0.34 * w, y: 0.5 * h };
    const K = { x: 0.62 * w, y: 0.5 * h };
    const end: Record<"A" | "B" | "C", Pt> = { A: { x: 0.95 * w, y: 0.22 * h }, B: { x: 0.95 * w, y: 0.42 * h }, C: { x: 0.95 * w, y: 0.62 * h } };
    const D1 = { x: 0.5 * w, y: 1.15 * h };
    const D2 = { x: 0.78 * w, y: 1.15 * h };
    const seg = (p: Pt, q: Pt, down = false): Pt[] =>
      down ? [p, { x: p.x + (q.x - p.x) * 0.7, y: p.y }, { x: q.x, y: p.y + (q.y - p.y) * 0.35 }, q] : [p, { x: (p.x + q.x) / 2, y: p.y }, { x: (p.x + q.x) / 2, y: q.y }, q];
    const bz = (c: Pt[], t: number) => {
      const u = 1 - t;
      return {
        x: u * u * u * c[0].x + 3 * u * u * t * c[1].x + 3 * u * t * t * c[2].x + t * t * t * c[3].x,
        y: u * u * u * c[0].y + 3 * u * u * t * c[1].y + 3 * u * t * t * c[2].y + t * t * t * c[3].y,
      };
    };
    // Al cambiar de tamaño, los puntos en vuelo se recolocarían mal: se vacía, como `init` en la demo.
    if (s.w !== w || s.h !== h) {
      s.parts = [];
      s.w = w;
      s.h = h;
    }
    if (still) {
      ctx.fillStyle = pal.surface;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = pal.surface;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // guías
    ctx.strokeStyle = pal.fg;
    ctx.globalAlpha = 0.05;
    ctx.lineWidth = 1;
    const guide = (c: Pt[]) => {
      ctx.beginPath();
      ctx.moveTo(c[0].x, c[0].y);
      ctx.bezierCurveTo(c[1].x, c[1].y, c[2].x, c[2].y, c[3].x, c[3].y);
      ctx.stroke();
    };
    src.forEach((p) => guide(seg(p, L)));
    guide(seg(L, K));
    guide(seg(L, D1, true));
    guide(seg(K, D2, true));
    (["A", "B", "C"] as const).forEach((k) => guide(seg(K, end[k])));
    // nodos
    ctx.globalAlpha = 0.35;
    for (const n of [L, K]) {
      ctx.beginPath();
      ctx.moveTo(n.x, n.y - 48);
      ctx.lineTo(n.x, n.y + 48);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const flash = s.flash;
    for (const k of ["A", "B", "C"] as const) {
      const e = end[k];
      const fl = flash[k];
      flash[k] = Math.max(0, fl - dt * 1.5);
      const c = levelFill(pal, k);
      ctx.strokeStyle = c;
      ctx.globalAlpha = 0.5 + fl * 0.5;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 5 + fl * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (still || !deck.length) {
      paintCounts(1);
      return;
    }
    const rnd = s.rnd;
    s.acc += dt * rate;
    s.loop += dt;
    if (s.loop >= LOOP) {
      s.loop -= LOOP;
      s.next = 0;
      s.arrived = { d1: 0, d2: 0, A: 0, B: 0, C: 0 };
    }
    while (s.acc > 1) {
      s.acc--;
      if (s.next >= deck.length) break;
      const fate = deck[s.next++];
      let r = rnd() * wsum;
      let si = 0;
      while (si < weights.length - 1 && r > weights[si]) r -= weights[si++];
      const p0 = src[wsum ? si : Math.floor(rnd() * src.length)];
      const segs = [seg(p0, L)];
      if (fate === "d1") segs.push(seg(L, D1, true));
      else {
        segs.push(seg(L, K));
        segs.push(fate === "d2" ? seg(K, D2, true) : seg(K, end[fate]));
      }
      s.parts.push({ segs, seg: 0, t: 0, sp: 0.55 + rnd() * 0.35, off: (rnd() - 0.5) * 22, fate });
    }
    for (let i = s.parts.length - 1; i >= 0; i--) {
      const p = s.parts[i];
      p.t += dt * p.sp;
      if (p.t >= 1) {
        p.seg++;
        p.t = 0;
        if (p.seg >= p.segs.length) {
          s.arrived[p.fate]++;
          if (p.fate in flash) flash[p.fate] = 1;
          s.parts.splice(i, 1);
          continue;
        }
      }
      const c = p.segs[p.seg];
      const q = bz(c, p.t);
      const y = q.y + p.off * Math.sin(Math.PI * p.t) * (p.seg === 0 ? 1 : 0.6);
      const last = p.seg === p.segs.length - 1;
      if (last && (p.fate === "A" || p.fate === "B" || p.fate === "C")) {
        glowDot(ctx, q.x, y, 2.4, levelFill(pal, p.fate), 8);
      } else if (last) {
        ctx.fillStyle = pal.unknown;
        ctx.globalAlpha = 0.6 * (1 - p.t);
        ctx.fillRect(q.x - 1, y - 1, 2, 2);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = pal.lineStrong;
        ctx.globalAlpha = 0.75;
        ctx.fillRect(q.x - 1, y - 1, 2, 2);
        ctx.globalAlpha = 1;
      }
    }
    s.ui += dt;
    if (s.ui > 0.2) {
      s.ui = 0;
      paintCounts(s.loop / LOOP);
    }
  };

  /** Cifras de los rótulos: lo que ha llegado en esta vuelta, en avisos reales del día. */
  function paintCounts(progress: number) {
    const s = st.current;
    const box = ov.current;
    if (!box) return;
    for (const k of FATES) {
      const el = box.querySelector<HTMLElement>(`[data-cnt="${k}"]`);
      if (!el) continue;
      const v = progress >= 1 || !deckCount[k] ? data.fates[k] : Math.min(data.fates[k], Math.round((s.arrived[k] / deckCount[k]) * data.fates[k]));
      el.textContent = fmt(v);
    }
    const all = box.querySelector<HTMLElement>('[data-cnt="in"]');
    if (all) all.textContent = fmt(progress >= 1 ? total : Math.min(total, Math.round(progress * total)));
  }

  return (
    <div className="vs-stage" style={{ aspectRatio: "16 / 7", minHeight: 320 }} data-testid="river">
      <LiveCanvas draw={draw} options={{ persist: true, duration: 1 }} className="absolute inset-0 h-full" />
      <div ref={ov} className="vs-ov" aria-hidden="true">
        {rows.map((r, i) => (
          <span key={r.name} className="vs-lb" style={{ left: "calc(5% + 8px)", top: `calc(${ys[i] * 100}% - 22px)` }}>
            {r.name}
          </span>
        ))}
        <span className="vs-lb" style={{ left: "34%", top: "calc(50% - 70px)", transform: "translateX(-50%)" }}>
          Limpieza
        </span>
        <span className="vs-lb" style={{ left: "62%", top: "calc(50% - 70px)", transform: "translateX(-50%)" }}>
          Clasificación
        </span>
        {(["A", "B", "C"] as const).map((k, i) => (
          <span key={k} className="vs-lb" style={{ right: "calc(5% + 14px)", top: `calc(${[22, 42, 62][i]}% - 9px)`, textAlign: "right" }}>
            <b className={`vs-dot-${k.toLowerCase()}`}>{k}</b> <span data-cnt={k}>{fmt(data.fates[k])}</span>
          </span>
        ))}
        <span className="vs-lb" style={{ left: "calc(50% - 40px)", bottom: 10 }}>
          descartados en limpieza <b data-cnt="d1">{fmt(data.fates.d1)}</b>
        </span>
        <span className="vs-lb" style={{ left: "calc(78% - 30px)", bottom: 10 }}>
          no llegan a C <b data-cnt="d2">{fmt(data.fates.d2)}</b>
        </span>
        <span className="vs-lb" style={{ left: 12, bottom: 10 }}>
          {simulated ? "simulado · " : ""}
          <b data-cnt="in">{fmt(total)}</b> avisos
        </span>
      </div>
    </div>
  );
}
