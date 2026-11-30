import { useRef, useState, type MouseEvent } from "react";
import { LiveCanvas } from "@/charts/LiveCanvas";
import type { Frame } from "@/charts/useLiveCanvas";
import { ease, withAlpha } from "@/charts/fx";
import { levelFill } from "@/charts/palette";
import { squarify, type Rect } from "@/lib/hoy";
import type { FlowDeviceType } from "@/engine/contract";
// `t` es el tiempo de la animación en este fichero: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/today";
import type { TreeType, TreeVendor } from "./data";

/**
 * L «mapa de bloques» (galería aprobada), portado de la demo: los avisos del día por tipo de equipo
 * y fabricante (el tamaño es la cantidad); los bloques con alerta laten en su color con brillo y
 * llevan su letra. Pulsar un tipo lo amplía con sus fabricantes y el producto de la alerta.
 *
 * Teclado y lectores: la misma acción con los botones de debajo del lienzo, y el detalle de cada
 * bloque en la tabla «Ver los datos».
 */

const MONO = '11px "Geist Mono Variable", "Geist Mono", monospace';
const sans = (px: number) => `${px}px "Geist Variable", "Geist", sans-serif`;

interface Cell {
  ti: number;
  type: TreeType;
  v: TreeVendor;
  pct: number;
  base: Rect;
  zoom: Rect;
  d: number;
}

const lerpR = (a: Rect, b: Rect, k: number): Rect => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });

/**
 * Con `onSelect` el tipo ampliado lo manda la página (VS-FRONT-IA-2, punto 9): sale de `?tipo=` y
 * pulsar un tipo lo escribe en la URL, que filtra también las tarjetas de Hoy. Con `onOpenAlert`, un
 * bloque con alerta del tipo ampliado abre su ficha.
 */
export function BlockTree({
  tree,
  selected,
  onSelect,
  onOpenAlert,
}: {
  tree: TreeType[];
  selected?: FlowDeviceType | null;
  onSelect?: (type: FlowDeviceType | null) => void;
  onOpenAlert?: (id: string) => void;
}) {
  const [own, setOwn] = useState<number | null>(null);
  const controlled = onSelect !== undefined;
  const picked = controlled ? tree.findIndex((t) => t.type === selected) : -1;
  const view = controlled ? (picked >= 0 ? picked : null) : own;
  const setView = (i: number | null) => (controlled ? onSelect(i === null ? null : tree[i].type) : setOwn(i));
  const st = useRef({
    z: 0,
    vt: -1,
    w: 0,
    h: 0,
    tree: null as TreeType[] | null,
    cells: [] as Cell[],
    types: [] as { base: Rect; full: Rect; tot: number }[],
    drawn: [] as { c: Cell; r: Rect }[],
    hov: null as Cell | null,
  });

  const layout = (w: number, h: number) => {
    const s = st.current;
    if (s.w === w && s.h === h && s.tree === tree && s.cells.length) return;
    s.tree = tree;
    s.w = w;
    s.h = h;
    const pad = 10;
    const G = 4;
    const tots = tree.map((t) => t.vendors.reduce((a, v) => a + v.n, 0));
    const types = squarify(tots, { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 });
    s.types = types.map((r, i) => ({ base: r, full: { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 }, tot: tots[i] }));
    s.cells = [];
    tree.forEach((t, ti) => {
      const r = types[ti];
      const vals = t.vendors.map((v) => v.n);
      const inner = squarify(vals, { x: r.x + G, y: r.y + 24, w: Math.max(0, r.w - G * 2), h: Math.max(0, r.h - 24 - G) });
      const zoom = squarify(vals, { x: pad + G, y: pad + 44, w: w - pad * 2 - G * 2, h: h - pad * 2 - 44 - G });
      t.vendors.forEach((v, ki) => s.cells.push({ ti, type: t, v, pct: v.n / Math.max(1, tots[ti]), base: inner[ki], zoom: zoom[ki], d: ti * 0.12 + ki * 0.06 }));
    });
  };

  const draw = ({ ctx, w, h, t, dt, still, pal }: Frame) => {
    layout(w, h);
    const s = st.current;
    // `view` es el del último pintado de React: el motor siempre llama al `draw` más reciente.
    if (view !== null) s.vt = view;
    s.z += ((view !== null ? 1 : 0) - s.z) * Math.min(1, dt * 5);
    if (still || dt === 0) s.z = view !== null ? 1 : 0;
    const ez = ease(s.z);
    const vt = s.vt;
    s.drawn = [];
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    tree.forEach((tt, ti) => {
      const focus = ti === vt;
      const a = focus ? 1 : 1 - ez;
      if (a <= 0.02) return;
      const T = s.types[ti];
      const r = focus ? lerpR(T.base, T.full, ez) : T.base;
      ctx.globalAlpha = a;
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      const big = focus && ez > 0.5;
      const tx = r.x + (big ? 150 : 8);
      ctx.fillStyle = pal.fg;
      ctx.font = sans(big ? 16 : 12);
      // Sin sitio para título y cifra, solo el título (recortado si hace falta); la cifra va en el
      // detalle al pasar el ratón y en la tabla (D-10).
      let title = tt.label;
      while (title.length > 3 && ctx.measureText(title).width > r.w - (tx - r.x) - 8) title = `${title.slice(0, -2)}…`;
      const titleW = ctx.measureText(title).width;
      ctx.fillText(title, tx, r.y + (big ? 12 : 6));
      ctx.font = MONO;
      const count = tr("today.blocks.count", { n: T.tot });
      if (tx + titleW + 12 + ctx.measureText(count).width <= r.x + r.w - 8) {
        ctx.fillStyle = pal.muted;
        ctx.textAlign = "right";
        ctx.fillText(count, r.x + r.w - 8, r.y + 7);
        ctx.textAlign = "left";
      }
      ctx.globalAlpha = 1;
    });
    for (const c of s.cells) {
      const focus = c.ti === vt;
      const a = focus ? 1 : 1 - ez;
      if (a <= 0.02) continue;
      const k = still ? 1 : ease((t - c.d) / 0.9);
      if (k <= 0) continue;
      const R = focus ? lerpR(c.base, c.zoom, ez) : c.base;
      const cw = Math.max(0, (R.w - 4) * k);
      const ch = Math.max(0, (R.h - 4) * k);
      const x = R.x + 2 + (R.w - 4 - cw) / 2;
      const y = R.y + 2 + (R.h - 4 - ch) / 2;
      const hov = s.hov === c;
      const big = focus && ez > 0.6;
      s.drawn.push({ c, r: { x, y, w: cw, h: ch } });
      ctx.globalAlpha = a;
      if (c.v.level) {
        const col = levelFill(pal, c.v.level);
        const p = still ? 0.5 : (Math.sin(t * 2.6 + c.d * 9) + 1) / 2;
        ctx.save();
        ctx.fillStyle = withAlpha(col, hov ? 0.33 : 0.16);
        ctx.shadowColor = col;
        ctx.shadowBlur = 6 + p * 16;
        ctx.fillRect(x, y, cw, ch);
        ctx.restore();
        ctx.globalAlpha = a;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      } else {
        ctx.fillStyle = withAlpha(pal.fg, hov ? 0.1 : 0.035);
        ctx.fillRect(x, y, cw, ch);
        ctx.strokeStyle = pal.hair;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      }
      if (k > 0.95 && cw > 64 && ch > 34) {
        const dark = document.documentElement.classList.contains("dark");
        const tone = c.v.level && dark ? levelFill(pal, c.v.level) : pal.fg;
        ctx.fillStyle = tone;
        ctx.font = sans(big ? 15 : 12);
        ctx.fillText((c.v.level ? `${c.v.level} · ` : "") + c.v.name, x + (big ? 12 : 7), y + (big ? 12 : 6));
        ctx.fillStyle = pal.muted;
        ctx.font = MONO;
        ctx.fillText(big ? tr("today.blocks.cell", { n: String(c.v.n), pct: Math.round(c.pct * 100) }) : String(c.v.n), x + (big ? 12 : 7), y + (big ? 34 : 22));
        if (big && c.v.alert && ch > 70) {
          ctx.fillStyle = tone;
          ctx.fillText(tr("today.blocks.alert", { level: c.v.level ?? "", alert: c.v.alert }), x + 12, y + 52);
        }
      }
      ctx.globalAlpha = 1;
    }
  };

  const hover = (x: number, y: number) => {
    const s = st.current;
    const hit = s.drawn.find(({ r }) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    s.hov = hit?.c ?? null;
    if (!hit) return null;
    const c = hit.c;
    return {
      content: (
        <>
          <b>
            {c.type.label} · {c.v.name}
          </b>
          <br />
          {tr("today.blocks.tip", { n: String(c.v.n), pct: Math.round(c.pct * 100), of: String(st.current.types[c.ti]?.tot ?? "?") })}
          {c.v.alert ? (
            <>
              <br />
              {tr("today.blocks.alert", { level: c.v.level ?? "", alert: c.v.alert })}
            </>
          ) : null}
        </>
      ),
    };
  };

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    if (view !== null) {
      const hit = st.current.drawn.find(({ c, r }) => c.ti === view && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      if (hit?.c.v.alertId && onOpenAlert) onOpenAlert(hit.c.v.alertId);
      return;
    }
    const ti = st.current.types.findIndex((t) => x >= t.base.x && x <= t.base.x + t.base.w && y >= t.base.y && y <= t.base.y + t.base.h);
    if (ti >= 0) setView(ti);
  };

  return (
    <div>
      <div className="vs-stage cursor-pointer" style={{ aspectRatio: "16 / 7", minHeight: 320, width: "100%" }} data-testid="block-map" onClick={onClick}>
        <LiveCanvas draw={draw} options={{ duration: 1.6 }} hover={hover} className="absolute inset-0 h-full" />
        {view !== null ? (
          <button type="button" className="vs-lback" onClick={(e) => (e.stopPropagation(), setView(null))}>
            {tr("today.blocks.back")}
          </button>
        ) : null}
      </div>
      {/* El pie va fuera de la rejilla: dentro se montaba sobre los bloques pequeños (D-10). */}
      <p className="mt-2 font-mono text-[11.5px] text-muted-foreground" aria-hidden="true">
        {view !== null
          ? `${tr("today.blocks.hint.back")}${onOpenAlert ? ` ${tr("blocks.hint.open")}` : ""}`
          : onSelect
            ? tr("blocks.hint.filter")
            : tr("today.blocks.hint.zoom")}
      </p>
      <div className="mt-1 flex flex-wrap gap-1.5" data-testid="block-map-list" aria-label={tr("today.blocks.list")} role="group">
        {tree.map((t, i) => (
          <button key={t.type} type="button" className="vs-btn px-2 py-0.5 text-xs" aria-pressed={view === i} onClick={() => setView(view === i ? null : i)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
