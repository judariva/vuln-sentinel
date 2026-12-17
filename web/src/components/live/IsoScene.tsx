import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import { whenIdle } from "@/lib/capabilities";
import type { Model, StationState } from "@/engine/adapter";
import { STATE_TEXT, STATIONS, STATION_KEYS, type StationKey } from "@/engine/catalog";
import type { ControlState } from "@/engine/contract";
import { isSourceOk } from "@/engine/contract";
import {
  FEED, FETCH, FLOOR, GATE_CITES, GATE_MAX, H, PATHS, pr, pts, RULES, SANDBOX, SRC_Y, STATION_BOX, UNTRUSTED,
  type P2, type P3,
} from "@/engine/scene";
import { packetAt, type Plan } from "@/engine/sim";
// `t` es el tiempo de la escena en este fichero: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/live";
import "@/i18n/shared";

/**
 * render/ (ADR-0028): proyección isométrica de `engine/scene.ts`. La capa estática es SVG de React
 * (estaciones enfocables con teclado, rótulos como texto). La capa dinámica es un conjunto FIJO de
 * elementos SVG que `draw(t)` mueve por fotograma sin crear nodos ni objetos nuevos.
 * Desviación del ADR-0028: la capa dinámica es SVG y no canvas 2D (con ≤ 60 paquetes, un conjunto
 * fijo de nodos rinde igual y no hay que alinear dos sistemas de coordenadas).
 * Ningún dato del documento se interpreta como HTML: todo es texto de React (CTL-018).
 */

const v = (name: string) => `var(--${name})`;
export const stateColor = (st: ControlState) => v(`state-${st}`);
const levelFill = (lv: string | null) => (lv === null ? v("icon") : v(lv === "none" ? "level-none" : `level-${lv.toLowerCase()}`));
export const GLYPH: Record<ControlState, string> = {
  active: "M3 7.2l2.6 2.6L11 4.4",
  blocked: "M7 1.6a5.4 5.4 0 1 0 0 10.8a5.4 5.4 0 1 0 0-10.8M3.2 3.2l7.6 7.6",
  degraded: "M7 1.6L12.6 11.8H1.4ZM7 5.4v3.2M7 10.1v.1",
  planned: "M7 1.6a5.4 5.4 0 1 0 0 10.8a5.4 5.4 0 1 0 0-10.8",
};
const DASH: Record<ControlState, string | undefined> = { active: undefined, blocked: undefined, degraded: "7 3 1.5 3", planned: "5 4" };
const ICON: Record<StationKey, string> = {
  agent: "M6 4H4v16h2M18 4h2v16h-2M9 12h6M12 9v6",
  sign: "M12 3l7 3v5c0 4.5-3 8-7 10c-4-2-7-5.5-7-10V6zM9 12l2 2l4-4",
  src: "M5 6h14M5 12h14M5 18h14",
  watch: "M2 12s4-6 10-6s10 6 10 6s-4 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
};

function Poly4({ A, ...rest }: { A: P3[] } & React.SVGProps<SVGPolygonElement>) {
  return <polygon points={pts(A)} strokeLinejoin="round" {...rest} />;
}

/** Caja de tres caras con sombra arrojada; `planned` la deja en gris discontinuo y sin relleno. */
function Box({ at, w, d, h, stroke, planned, screen, leds }: { at: P2; w: number; d: number; h: number; stroke?: string; planned?: boolean; screen?: string; leds?: string }) {
  const [cx, cy] = at, x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
  const s = stroke ?? v("edge");
  const line = planned ? { strokeDasharray: "5 4", fill: "none" } : {};
  const out: ReactNode[] = [];
  if (!planned) {
    const dx = h * 0.32, dy = -h * 0.1;
    out.push(<Poly4 key="sh" A={[[x0, y1, 0], [x1 + dx, y1 + dy, 0], [x1 + dx, y0 + dy, 0], [x1, y0, 0]]} fill={v("shadow")} />);
  }
  out.push(<Poly4 key="f" A={[[x0, y1, 0], [x1, y1, 0], [x1, y1, h], [x0, y1, h]]} fill={v("face-mid")} stroke={s} strokeWidth={1} {...line} />);
  out.push(<Poly4 key="r" A={[[x1, y0, 0], [x1, y1, 0], [x1, y1, h], [x1, y0, h]]} fill={v("face-dark")} stroke={s} strokeWidth={1} {...line} />);
  out.push(<Poly4 key="t" A={[[x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]]} fill={v("face-top")} stroke={s} strokeWidth={1} {...line} />);
  if (screen) {
    const a = x0 + w * 0.14, b = x1 - w * 0.14, z0 = h * 0.42, z1 = h * 0.86;
    out.push(<Poly4 key="sc" A={[[a, y1, z0], [b, y1, z0], [b, y1, z1], [a, y1, z1]]} fill={v("screen")} stroke={v("edge")} strokeWidth={0.8} />);
    for (let k = 0; k < 3; k++) {
      const zz = z0 + (z1 - z0) * (0.3 + k * 0.22);
      out.push(<polyline key={`l${k}`} points={pts([[a + w * 0.1, y1, zz], [a + w * (0.28 + 0.1 * ((k * 7) % 3)), y1, zz]])} stroke={v("screen-line")} strokeWidth={1.2} opacity={0.7} />);
    }
    const q = pr(b - w * 0.12, y1, (z0 + z1) / 2);
    out.push(<circle key="led" cx={q[0]} cy={q[1]} r={4.4} fill={screen} />);
  }
  if (leds) {
    for (let r = 0; r < 4; r++) for (let k = 0; k < 2; k++) {
      const q = pr(x0 + w * (0.3 + k * 0.4), y1, h * (0.25 + r * 0.18));
      out.push(<circle key={`d${r}${k}`} cx={q[0]} cy={q[1]} r={1.7} fill={leds} />);
    }
  }
  return <>{out}</>;
}

function Pipe({ P, color, width = 7, dash }: { P: P2[]; color?: string; width?: number; dash?: string }) {
  const A: P3[] = P.map((p) => [p[0], p[1], 0.7]);
  return (
    <>
      <polyline points={pts(A)} fill="none" stroke={color ?? v("pipe")} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />
      {color ? null : <polyline points={pts(A)} fill="none" stroke={v("pipe-hi")} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" transform="translate(0,-1.6)" />}
    </>
  );
}

function Station({ k, s, selected, onOpen }: { k: StationKey; s: StationState; selected: boolean; onOpen: (k: StationKey) => void }) {
  const b = STATION_BOX[k], info = STATIONS[k], planned = s.st === "planned", hh = b.h * H, col = stateColor(s.st);
  const [x0, x1, y0, y1] = [b.at[0] - b.w / 2 - 0.6, b.at[0] + b.w / 2 + 0.6, b.at[1] - b.d / 2 - 0.6, b.at[1] + b.d / 2 + 0.6];
  const c = pr(b.at[0], b.at[1], hh);
  const top = pr(b.at[0] - b.w / 2, b.at[1] - b.d / 2, hh), lx = top[0] - 10, ly = top[1] - (planned && k === "watch" ? 44 : 66);
  const words = info.threat.split(" "), half = Math.ceil(words.length / 2);
  const compact = k === "watch";
  const threat1 = tr("live.scene.stops", { x: words.slice(0, half).join(" ").toLowerCase() }), threat2 = words.slice(half).join(" ");
  const pill = `${STATE_TEXT[s.st]}${s.n ? ` ${s.n}` : ""}`;
  // El nombre accesible es el texto visible (WCAG 2.5.3: sin aria-label que lo contradiga); la
  // evidencia va como descripción.
  const descId = `station-desc-${k}`;
  return (
    <g
      className="station cursor-pointer outline-none"
      role="button"
      tabIndex={0}
      aria-describedby={descId}
      aria-pressed={selected}
      data-station={k}
      data-state={s.st}
      onClick={() => onOpen(k)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(k);
        }
      }}
    >
      <desc id={descId}>{s.ev}</desc>
      <Poly4 className="focusring" A={[[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]]} fill="none" stroke={selected ? v("ring") : "transparent"} strokeWidth={3} />
      <Poly4 A={[[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]]} fill="none" stroke={col} strokeWidth={2.2} strokeDasharray={DASH[s.st]} />
      <Box at={b.at} w={b.w} d={b.d} h={hh} planned={planned} stroke={planned ? col : undefined} screen={planned ? undefined : col} />
      <path d={ICON[k]} transform={`translate(${c[0] - 12},${c[1] - 12})`} fill="none" stroke={planned ? col : v("icon")} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
      <line x1={top[0] + 4} y1={top[1] - 4} x2={lx + 10} y2={ly + (compact ? 30 : 52)} stroke={v("muted-foreground")} strokeWidth={1} />
      <text x={lx} y={ly} fontSize={15} fontWeight={650} fill={v("foreground")}>{info.line}</text>
      {compact ? null : (
        <>
          <text x={lx} y={ly + 16} fontSize={12.5} fill={v("muted-foreground")}>{threat1}</text>
          <text x={lx} y={ly + 30} fontSize={12.5} fill={v("muted-foreground")}>{threat2}</text>
        </>
      )}
      <g transform={`translate(${lx},${ly + (compact ? 9 : 38)})`}>
        <rect x={0} y={0} width={100} height={21} rx={10.5} fill={v("card")} stroke={col} strokeWidth={1.5} strokeDasharray={DASH[s.st] ? "4 3" : undefined} />
        <path d={GLYPH[s.st]} transform="translate(6,3.5)" fill="none" stroke={col} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
        <text x={24} y={15} fontSize={12.5} fontWeight={650} fill={col}>{pill}</text>
        <text x={108} y={15} fontSize={12} fill={v("muted-foreground")} fontFamily="var(--font-mono)">{info.ctl[0]}</text>
      </g>
    </g>
  );
}

const StaticLayer = memo(function StaticLayer({ model, selected, onOpen, follow }: { model: Model; selected: StationKey | null; onOpen: (k: StationKey) => void; follow: string | null }) {
  const [fx0, fy0, fx1, fy1] = FLOOR, t = 0.9;
  const grid: ReactNode[] = [];
  for (let x = fx0 + 3; x < fx1; x += 3) grid.push(<polyline key={`gx${x}`} points={pts([[x, fy0, 0], [x, fy1, 0]])} stroke={v("grid")} strokeWidth={1} />);
  for (let y = fy0 + 3; y < fy1; y += 3) grid.push(<polyline key={`gy${y}`} points={pts([[fx0, y, 0], [fx1, y, 0]])} stroke={v("grid")} strokeWidth={1} />);
  // `txt` en varias líneas cuando una sola no cabe entre tuberías (cada línea, 14 unidades más abajo).
  const zone = (r: readonly number[], txt: string | string[], at: P3) => {
    const [x0, y0, x1, y1] = r, q = pr(...at), lines = typeof txt === "string" ? [txt] : txt;
    return (
      <g key={lines.join(" ")}>
        <Poly4 A={[[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]]} fill="none" stroke={v("muted-foreground")} strokeWidth={1} strokeDasharray="2 4" />
        <text x={q[0]} y={q[1]} fontSize={12.5} fill={v("muted-foreground")} textAnchor="middle">
          {lines.length === 1
            ? lines[0]
            : lines.map((l, i) => (
                <tspan key={l} x={q[0]} y={q[1] + i * 14}>
                  {i < lines.length - 1 ? `${l} ` : l}
                </tspan>
              ))}
        </text>
      </g>
    );
  };
  const names = model.sources.map((s) => s.name);
  const rules = pr(RULES[0], RULES[1], 0.7), r = 10;
  const feedQ = pr(FEED.at[0] + 2, FEED.at[1] + 1.5, 0);
  const fetchR = pr(FETCH[0], FETCH[1], 1.3 * H);
  const track = follow ? model.tracks.find((c) => c.id === follow) : undefined;
  const hl = track ? [...(track.agent ? PATHS.agent(SRC_Y[track.srcIndex]) : PATHS.direct(SRC_Y[track.srcIndex])), ...PATHS.out] : null;
  return (
    <g>
      <g>
        <Poly4 A={[[fx0, fy1, 0], [fx1, fy1, 0], [fx1, fy1, -t], [fx0, fy1, -t]]} fill={v("floor-side")} />
        <Poly4 A={[[fx1, fy0, 0], [fx1, fy1, 0], [fx1, fy1, -t], [fx1, fy0, -t]]} fill={v("floor-side")} />
        <Poly4 A={[[fx0, fy0, 0], [fx1, fy0, 0], [fx1, fy1, 0], [fx0, fy1, 0]]} fill={v("floor")} stroke={v("border")} strokeWidth={1} />
        {grid}
        {zone(UNTRUSTED, tr("live.scene.untrusted"), [-11, 8.6, 0])}
        {/* En dos líneas, en el hueco entre la tubería y la esquina de la zona: en una sola, la
            tubería de abajo la cruzaba (no hay franja recta entre ella y el borde del suelo). */}
        {zone(SANDBOX, [tr("live.scene.sandbox.1"), tr("live.scene.sandbox.2")], [8.6, 2.3, 0])}
        {SRC_Y.map((sy) => <Pipe key={sy} P={[[-12, sy], [-5, sy], [-5, 0]]} />)}
        <Pipe P={[[-5, 0], [0, 0], [7, 0], [14, 0], [21, 0], [28, 0], [37, 0]]} />
        <Pipe P={[[7, 0], [7, 6.5], [21, 6.5], [21, 0]]} />
        <Pipe P={[[37, -8], [37, -1.5]]} width={1.5} color={stateColor(model.stations.watch.st)} dash="4 4" />
        {model.sources.slice(0, 4).map((s, i) =>
          !isSourceOk(s.status) ? <Pipe key={`cut${i}`} P={[[-12, SRC_Y[i]], [-5, SRC_Y[i]]]} width={3} color={stateColor("degraded")} dash="5 5" /> : null,
        )}
        {hl ? <polyline points={pts(hl.map((p) => [p[0], p[1], 0.7]))} fill="none" stroke={v("signal")} strokeWidth={3.5} strokeLinejoin="round" opacity={0.9} /> : null}
      </g>
      {SRC_Y.map((sy, i) => {
        const name = names[i];
        const bad = name !== undefined && !isSourceOk(model.sources[i].status);
        const q = pr(-13.35, sy, 2.4 * H);
        return (
          <g key={`src${i}`}>
            <Box at={[-12.4, sy]} w={1.9} d={2.3} h={2.4 * H} leds={name === undefined ? v("state-planned") : bad ? stateColor("degraded") : v("state-active")} />
            <text x={q[0] - 8} y={q[1] + 2} fontSize={13} textAnchor="end" fontWeight={600} fill={bad ? stateColor("degraded") : v("foreground")}>
              {name === undefined ? "—" : `${name}${bad ? ` · ${model.sources[i].status.toLowerCase() === "partial" ? tr("source.partial") : tr("source.unknown")}` : ""}`}
            </text>
          </g>
        );
      })}
      <g>
        <polygon points={`${rules[0]},${rules[1] - r} ${rules[0] + r * 1.6},${rules[1]} ${rules[0]},${rules[1] + r} ${rules[0] - r * 1.6},${rules[1]}`} fill={v("face-top")} stroke={v("edge")} strokeWidth={1.4} />
        <text x={rules[0] - 22} y={rules[1] + 4} fontSize={13} textAnchor="end" fontWeight={600} fill={v("foreground")}>{tr("live.scene.rules")}</text>
        <text x={rules[0] - 22} y={rules[1] + 19} fontSize={11.5} textAnchor="end" fill={v("muted-foreground")}>{tr("live.scene.rules.sub")}</text>
      </g>
      <g>
        <Box at={FEED.at} w={FEED.w} d={FEED.d} h={FEED.h * H} />
        <text x={feedQ[0] + 4} y={feedQ[1] + 18} fontSize={13} fontWeight={600} fill={v("foreground")}>Feed</text>
        <text x={feedQ[0] + 4} y={feedQ[1] + 33} fontSize={11.5} fill={v("muted-foreground")}>{tr("live.scene.feed.sub")}</text>
      </g>
      <g>
        <Box at={FETCH} w={2.2} d={1.6} h={1.3 * H} />
        {/* Encima de la caja: a la derecha chocaba con la firma y debajo lo tapaba el agente. */}
        <text x={fetchR[0]} y={fetchR[1] - 26} fontSize={12.5} fontWeight={650} textAnchor="middle" fontFamily="var(--font-mono)" fill={v("foreground")}>fetch_url</text>
        <text x={fetchR[0]} y={fetchR[1] - 12} fontSize={11.5} textAnchor="middle" fill={v("muted-foreground")}>{tr("live.scene.fetch")}</text>
      </g>
      {([["ver", GATE_CITES, tr("live.scene.cites"), "CTL-002"], ["max", GATE_MAX, tr("live.scene.max"), "CTL-001"]] as const).map(([k, at, t1, t2]) => {
        const q = pr(at[0], at[1] + 1.3, 0), dy = k === "max" ? 26 : 0;
        return (
          <g key={k}>
            <Box at={at} w={1.2} d={2.6} h={1.1 * H} />
            <text x={q[0] - 4} y={q[1] + 18 + dy} fontSize={12} fontWeight={650} textAnchor="middle" fill={v("foreground")}>{t1}</text>
            <text x={q[0] - 4} y={q[1] + 31 + dy} fontSize={11} textAnchor="middle" fontFamily="var(--font-mono)" fill={v("muted-foreground")}>{t2}</text>
          </g>
        );
      })}
      {/* Con el agente apagado («previsto») no se dibuja su estación: la escena no enseña un componente que no existe (V1). */}
      {STATION_KEYS.filter((k) => k !== "agent" || model.stations.agent.st !== "planned").map((k) => <Station key={k} k={k} s={model.stations[k]} selected={selected === k} onOpen={onOpen} />)}
    </g>
  );
});

export interface IsoSceneHandle {
  draw: (t: number) => void;
}

const POOL = 60;

/** Escena completa. `draw(t)` es la capa dinámica; la llama el reproductor en cada fotograma. */
export const IsoScene = forwardRef<IsoSceneHandle, { model: Model; plans: Plan[]; selected: StationKey | null; follow: string | null; onOpen: (k: StationKey) => void; reduced: boolean }>(
  function IsoScene({ model, plans, selected, follow, onOpen, reduced }, ref) {
    const dots = useRef<(SVGCircleElement | null)[]>([]);
    const glows = useRef<(SVGCircleElement | null)[]>([]);
    const ring = useRef<SVGCircleElement>(null);
    const tag = useRef<SVGTextElement>(null);
    const beam = useRef<SVGLineElement>(null);
    const agentRing = useRef<SVGCircleElement>(null);
    const gate = useRef<{ ver: SVGCircleElement | null; max: SVGCircleElement | null }>({ ver: null, max: null });
    const followRef = useRef(follow);
    useEffect(() => {
      followRef.current = follow;
    }, [follow]);

    // Último valor escrito de cada atributo (VS-FRONT-IA-2, rendimiento de En vivo): solo se escribe
    // lo que cambia. Reescribir todos los atributos y el texto de la etiqueta en cada fotograma
    // invalidaba estilo y maquetación 60 veces por segundo (691 layouts en 10 s).
    const written = useRef(new WeakMap<Element, Record<string, string>>());

    useImperativeHandle(ref, () => ({
      draw(t: number) {
        const seen = written.current;
        const setAttr = (el: Element, k: string, v: string) => {
          let c = seen.get(el);
          if (!c) seen.set(el, (c = {}));
          if (c[k] === v) return;
          c[k] = v;
          el.setAttribute(k, v);
        };
        let n = 0, qn = 0, wn = 0, busy = false;
        let fx = NaN, fy = NaN;
        for (const p of plans) {
          if (n >= POOL) break;
          const s = packetAt(p, t);
          if (!s) continue;
          let x = s.p[0], y = s.p[1];
          if (s.ph === "queue") x -= qn++ * 1.1;
          if (s.ph === "agent") busy = true;
          if (s.ph === "wait") {
            const k = wn++;
            x = 26.8 + (k % 3) * 1.2;
            y = -0.8 + Math.floor(k / 3) * 1.4;
          }
          const q = pr(x, y, s.p[2]);
          const hot = s.lv !== null && s.lv !== "none";
          const d = dots.current[n], g = glows.current[n];
          n++;
          if (!d || !g) continue;
          setAttr(d, "cx", q[0].toFixed(1));
          setAttr(d, "cy", q[1].toFixed(1));
          setAttr(d, "r", hot ? "5.2" : "3.4");
          setAttr(d, "fill", levelFill(s.lv));
          setAttr(d, "stroke", hot ? "var(--floor-side)" : "none");
          setAttr(d, "visibility", "visible");
          setAttr(g, "visibility", hot ? "visible" : "hidden");
          if (hot) {
            setAttr(g, "cx", q[0].toFixed(1));
            setAttr(g, "cy", q[1].toFixed(1));
            setAttr(g, "fill", levelFill(s.lv));
          }
          if (followRef.current === p.track.id) [fx, fy] = q;
        }
        for (let k = n; k < POOL; k++) {
          const d = dots.current[k], g = glows.current[k];
          if (d) setAttr(d, "visibility", "hidden");
          if (g) setAttr(g, "visibility", "hidden");
        }
        const showF = !Number.isNaN(fx);
        if (ring.current) setAttr(ring.current, "visibility", showF ? "visible" : "hidden");
        if (tag.current) setAttr(tag.current, "visibility", showF ? "visible" : "hidden");
        if (showF) {
          if (ring.current) {
            setAttr(ring.current, "cx", String(fx));
            setAttr(ring.current, "cy", String(fy));
          }
          if (tag.current) {
            setAttr(tag.current, "x", String(fx + 14));
            setAttr(tag.current, "y", String(fy - 12));
            // El texto, solo si cambia: cambiarlo obliga a maquetar.
            if (tag.current.textContent !== followRef.current) tag.current.textContent = followRef.current;
          }
        }
        // Haz a fetch_url mientras investiga: sin traza en orden no se pinta qué leyó en cada paso.
        const a = pr(14, 0, 3 * H + 0.9), b = pr(FETCH[0], FETCH[1], 1.3 * H + 0.4);
        if (beam.current) {
          setAttr(beam.current, "visibility", busy ? "visible" : "hidden");
          setAttr(beam.current, "x1", String(a[0]));
          setAttr(beam.current, "y1", String(a[1]));
          setAttr(beam.current, "x2", String(b[0]));
          setAttr(beam.current, "y2", String(b[1]));
          // Oculto, el haz no se mueve: no se reescribe su desplazamiento.
          if (busy) setAttr(beam.current, "stroke-dashoffset", reduced ? "0" : String(-t * 40));
        }
        if (agentRing.current) {
          setAttr(agentRing.current, "visibility", busy ? "visible" : "hidden");
          setAttr(agentRing.current, "cx", String(a[0]));
          setAttr(agentRing.current, "cy", String(a[1]));
          if (busy) setAttr(agentRing.current, "r", String(reduced ? 14 : 13 + Math.sin(t * 6) * 2.5));
        }
        // Compuertas: se encienden cuando un expediente pasa por ellas (al terminar la investigación).
        for (const k of ["ver", "max"] as const) {
          const el = gate.current[k];
          if (!el) continue;
          let col: string | null = null;
          for (const p of plans) {
            const ag = p.track.agent;
            if (!ag || ag.status === "needs_human" || Math.abs(t - (p.end + (k === "ver" ? 0.7 : 0.9))) >= 0.6) continue;
            col = k === "ver" ? stateColor(ag.claims_rejected ? "blocked" : "active") : stateColor(ag.blocked_downgrade ? "blocked" : "active");
          }
          const at = pr(...(k === "ver" ? GATE_CITES : GATE_MAX), 1.1 * H + 0.3);
          setAttr(el, "visibility", col ? "visible" : "hidden");
          setAttr(el, "cx", String(at[0]));
          setAttr(el, "cy", String(at[1]));
          if (col) setAttr(el, "fill", col);
        }
      },
    }), [plans, reduced]);

    // Encuadre: el de la caja que ocupa de verdad lo dibujado (sin márgenes vacíos). Sin `getBBox`
    // (jsdom), el del suelo.
    const fallback = useMemo(() => {
      const c = [pr(FLOOR[0], FLOOR[1]), pr(FLOOR[2], FLOOR[3]), pr(FLOOR[0], FLOOR[3]), pr(FLOOR[2], FLOOR[1])];
      const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      const x0 = Math.min(...xs) - 20, y0 = Math.min(...ys) - 120, x1 = Math.max(...xs) + 20, y1 = Math.max(...ys) + 40;
      return `${x0.toFixed(0)} ${y0.toFixed(0)} ${(x1 - x0).toFixed(0)} ${(y1 - y0).toFixed(0)}`;
    }, []);
    const staticG = useRef<SVGGElement>(null);
    const [viewBox, setViewBox] = useState(fallback);
    // `getBBox` fuerza el cálculo de toda la maquetación del SVG (~170 ms con CPU de móvil): se mide
    // cuando el navegador está libre, no al montar, para no bloquear la carga (Lighthouse En vivo).
    useEffect(
      () =>
        whenIdle(() => {
          const g = staticG.current;
          if (!g || typeof g.getBBox !== "function") return;
          const b = g.getBBox();
          if (b.width > 0) setViewBox(`${(b.x - 8).toFixed(0)} ${(b.y - 8).toFixed(0)} ${(b.width + 16).toFixed(0)} ${(b.height + 16).toFixed(0)}`);
        }, 8000),
      [],
    );

    return (
      <svg viewBox={viewBox} className="block h-auto w-full min-w-[620px]" role="group" aria-label={tr("live.scene.desc")} data-testid="live-scene">
        <g ref={staticG}>
          <StaticLayer model={model} selected={selected} onOpen={onOpen} follow={follow} />
        </g>
        <g pointerEvents="none" aria-hidden="true">
          {Array.from({ length: POOL }, (_, k) => (
            <circle key={`g${k}`} ref={(el) => void (glows.current[k] = el)} r={12} opacity={0.22} visibility="hidden" />
          ))}
          {Array.from({ length: POOL }, (_, k) => (
            <circle key={`d${k}`} ref={(el) => void (dots.current[k] = el)} r={4} strokeWidth={1.2} visibility="hidden" />
          ))}
          <circle ref={ring} r={11} fill="none" stroke={v("signal")} strokeWidth={2.2} visibility="hidden" />
          <text ref={tag} fontSize={12.5} fontWeight={650} fontFamily="var(--font-mono)" fill={v("foreground")} visibility="hidden" />
          <line ref={beam} strokeWidth={2} strokeDasharray="6 5" stroke={v("signal")} visibility="hidden" />
          <circle ref={(el) => void (gate.current.ver = el)} r={16} opacity={0.3} visibility="hidden" />
          <circle ref={(el) => void (gate.current.max = el)} r={16} opacity={0.3} visibility="hidden" />
          <circle ref={agentRing} r={14} fill="none" stroke={v("signal")} strokeWidth={1.6} visibility="hidden" />
        </g>
      </svg>
    );
  },
);
