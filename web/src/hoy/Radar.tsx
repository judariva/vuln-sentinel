import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { LiveCanvas } from "@/charts/LiveCanvas";
import type { Frame } from "@/charts/useLiveCanvas";
import { Simulated } from "@/components/Simulated";
import { fmtNum, t } from "@/i18n";
import "@/i18n/today";
import { afterLoadIdle } from "@/lib/capabilities";
import type { AlertLevel } from "@/lib/day";
import { cn } from "@/lib/utils";
import { litCells, type Bar } from "./data";

/**
 * F «estilo Radar» (galería aprobada), portado de su HTML y CSS: una cifra grande que se entiende
 * sola («6 de 1.180»), una rejilla con TODOS los avisos del día (los que piden actuar, encendidos y
 * latiendo, con su letra para no depender del color) y barras con pestañas para el detalle.
 *
 * La cifra y la rejilla salen de `counts.ingested` y `discard_counts.alerted` (D-6). Cada pestaña
 * dice si es real o simulada.
 */

/** La rejilla de la demo: 1.180 avisos en 59 columnas (unas 20 filas). */
const DEMO_COLS = 59;
const DEMO_ROWS = 20;
const MAX_DOTS = DEMO_COLS * 40;

/**
 * Columnas para que la rejilla ocupe el mismo alto que en la demo con cualquier volumen (D-10):
 * cuadros cuadrados, ancho fijo, filas/columnas ≈ 20/59. Con 70 avisos, unas 15 columnas de cuadros
 * grandes; con 1.180, las 59 de la demo.
 */
export function gridCols(n: number): number {
  if (n <= 1) return 1;
  return Math.max(1, Math.min(DEMO_COLS * 2, Math.round(Math.sqrt((n * DEMO_COLS) / DEMO_ROWS))));
}

export interface RadarTab {
  key: string;
  label: string;
  bars: Bar[];
  /** Base del porcentaje (el total del día o, para fabricantes, las listadas). */
  of: number;
  simulated: string | null;
  note?: string;
}

/** Retraso de entrada de un cuadro, en ms: barrido por columnas como en la demo, escalado a `cols`. */
export function dotDelay(col: number, row: number, cols: number): number {
  return (col * 12 * DEMO_COLS) / cols + row * 6;
}

/** Lo que dura la aparición de cada cuadro (`vs-pop`, 0,4 s). */
const POP_MS = 400;
/** `ease` de CSS (cubic-bezier(0.25, 0.1, 0.25, 1)), resuelto por bisección: la misma curva que `vs-pop`. */
function cssEase(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bz = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2;
    if (bz(mid, 0.25, 0.25) < x) lo = mid;
    else hi = mid;
  }
  return bz((lo + hi) / 2, 0.1, 1);
}

/**
 * La rejilla de F (VS-PERF-HOY). Antes, un `<i>` animado por aviso: con 1.180 avisos, 1.180 nodos
 * con su animación, y el estilo y el layout se comían la carga en móvil (Lighthouse Hoy 81). Ahora
 * los cuadros apagados van en un solo canvas, con la misma entrada (barrido por columnas, 0,4 s cada
 * uno) y sin bucle al terminar. Los encendidos siguen en el DOM, sobre su celda de la rejilla, con
 * el latido en CSS (compositor). Una fila de huecos invisibles da a la rejilla su alto: una por fila.
 */
function Dots({ dots, cols, lit }: { dots: number; cols: number; lit: Map<number, AlertLevel> }) {
  const rows = Math.max(1, Math.ceil(dots / cols));
  const gap = cols > 30 ? 2 : 3;
  const duration = (dotDelay(cols - 1, rows - 1, cols) + POP_MS) / 1000;
  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    const cw = (w - (cols - 1) * gap) / cols;
    const ch = (h - (rows - 1) * gap) / rows;
    if (cw <= 0 || ch <= 0) return;
    const ms = t * 1000;
    const round = typeof ctx.roundRect === "function";
    ctx.fillStyle = pal.line;
    for (let i = 0; i < dots; i++) {
      if (lit.has(i)) continue;
      const c = i % cols;
      const r = Math.floor(i / cols);
      const a = still ? 1 : cssEase((ms - dotDelay(c, r, cols)) / POP_MS);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      const x = c * (cw + gap);
      const y = r * (ch + gap);
      if (round) {
        ctx.beginPath();
        ctx.roundRect(x, y, cw, ch, 1);
        ctx.fill();
      } else ctx.fillRect(x, y, cw, ch);
    }
    ctx.globalAlpha = 1;
  };
  // Los encendidos aparecen a la vez que el barrido del canvas, que arranca con la página cargada.
  const [go, setGo] = useState(false);
  useEffect(() => afterLoadIdle(() => setGo(true)), []);
  return (
    <div
      className="vs-dots"
      aria-hidden="true"
      data-cols={cols}
      data-dots={dots}
      data-go={go ? "" : undefined}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap }}
    >
      <LiveCanvas draw={draw} options={{ duration, finite: true }} className="absolute inset-0 h-full" />
      {Array.from({ length: rows }, (_, r) => (
        <i key={`r${r}`} className="vs-row" style={{ gridRow: r + 1, gridColumn: 1 }} />
      ))}
      {[...lit].map(([i, lv]) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        return <i key={i} className={cn("vs-l", `vs-lv-${lv.toLowerCase()}`)} style={{ gridRow: r + 1, gridColumn: c + 1, ["--d" as string]: dotDelay(c, r, cols) }} />;
      })}
    </div>
  );
}

const fmt = (n: number) => fmtNum(n);
const pct = (n: number, of: number) => `${fmtNum((n / Math.max(1, of)) * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })} %`;

/**
 * Porcentaje de una barra con su cota (VS-DATA-3D): «como mucho» o «al menos» delante. Un máximo de 0
 * es 0; un mínimo de 0 no se sabe: «Sin datos».
 */
function barText(b: Bar, of: number): string {
  if (b.bound === "max" && b.n) return t("home.types.atMost", { n: pct(b.n, of) });
  if (b.bound === "min") return b.n ? t("home.types.atLeast", { n: pct(b.n, of) }) : t("home.noData");
  return pct(b.n, of);
}

/** El recuento de la barra para el lector de pantalla, con la misma cota que el porcentaje. */
function barCount(b: Bar): string {
  if (b.bound === "max" && b.n) return t("home.types.atMost", { n: fmt(b.n) });
  if (b.bound === "min") return b.n ? t("home.types.atLeast", { n: fmt(b.n) }) : t("home.noData");
  return fmt(b.n);
}

/** `atMost` (VS-DATA-3C): `alerted` es una cota superior (1.2.0 con la lista recortada). */
export function Radar({ total, alerted, levels, tabs, simulated, atMost }: { total: number; alerted: number; levels: AlertLevel[]; tabs: RadarTab[]; simulated: boolean; atMost?: boolean }) {
  const k = total > MAX_DOTS ? Math.ceil(total / MAX_DOTS) : 1;
  const dots = Math.ceil(total / k);
  const cols = gridCols(dots);
  const lit = useMemo(() => litCells(dots, levels), [dots, levels]);
  const [tab, setTab] = useState(tabs[0]?.key ?? "");
  const cur = tabs.find((t) => t.key === tab) ?? tabs[0];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // Las barras se rellenan al cambiar de pestaña (dos fotogramas, como la demo).
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (typeof requestAnimationFrame === "undefined") return;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setGrown(true));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
      setGrown(false);
    };
  }, [tab]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + tabs.length) % tabs.length;
    setTab(tabs[j].key);
    refs.current[j]?.focus();
  };
  return (
    <div className="vs-stage vs-radar" data-testid="radar">
      <div className="vs-rpanel relative">
        <h2 className="text-sm font-medium" id="f-titulo">
          {t("today.radar.title")}
        </h2>
        <div className="vs-ratio" data-testid="radar-ratio" data-n={alerted} data-m={total} data-at-most={atMost && alerted ? "true" : undefined}>
          <b>{atMost && alerted ? t("home.types.atMost", { n: fmt(alerted) }) : fmt(alerted)}</b>
          <span>{t("today.radar.of", { total })}</span>
        </div>
        <p className="vs-sub">
          {k > 1 ? t("today.radar.cellGroup", { k }) : t("today.radar.cellOne")}{" "}
          {/* VS-DATA-3D: con `atMost`, la cifra es un máximo, también aquí (ni «la que», que afirma una). */}
          {atMost && alerted ? t("today.radar.litAtMost", { n: fmt(alerted) }) : alerted === 1 ? t("today.radar.litOne") : t("today.radar.litOther", { n: alerted })}
        </p>
        <Dots dots={dots} cols={cols} lit={lit} />
        {simulated ? <Simulated missing={t("today.missing.flow")}>{t("today.radar.simulated")}</Simulated> : null}
      </div>
      <div className="vs-rpanel">
        <div className="vs-tabs" role="tablist" aria-label={t("today.radar.tabs")}>
          {tabs.map((t, i) => (
            <button
              key={t.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="tab"
              type="button"
              id={`f-tab-${t.key}`}
              aria-selected={t.key === cur?.key}
              aria-controls="f-panel"
              tabIndex={t.key === cur?.key ? 0 : -1}
              onClick={() => setTab(t.key)}
              onKeyDown={(e) => onKey(e, i)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {cur ? (
          <div className="vs-bars" role="tabpanel" id="f-panel" aria-labelledby={`f-tab-${cur.key}`} data-tab={cur.key} data-status={cur.simulated ? "simulated" : "real"}>
            {cur.bars.map((b) => (
              <div key={b.label} className="vs-bar" data-bound={b.bound}>
                <span>{b.label}</span>
                <b>
                  {barText(b, cur.of)} <span className="sr-only">{t("today.radar.bar", { n: barCount(b) })}</span>
                </b>
                <div className="vs-t" aria-hidden="true">
                  <span className={`vs-tone-${b.tone}`} style={{ width: grown ? `${Math.max(0.6, (b.n / Math.max(1, cur.of)) * 100)}%` : 0 }} />
                </div>
              </div>
            ))}
            {cur.note ? <p className="vs-sub">{cur.note}</p> : null}
            {cur.simulated ? (
              <p className="vs-sub" data-testid="radar-simulated">
                <span className="rounded border border-dashed border-muted-foreground px-1.5 font-mono text-[11px]">{t("data.simulated.tag")}</span>{" "}
                {t("today.radar.missing", { what: cur.simulated })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
