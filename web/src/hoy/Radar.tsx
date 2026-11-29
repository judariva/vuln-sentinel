import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Simulated } from "@/components/Simulated";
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

const fmt = (n: number) => n.toLocaleString("es-ES");
const pct = (n: number, of: number) => `${((n / Math.max(1, of)) * 100).toFixed(1).replace(".", ",")} %`;

export function Radar({ total, alerted, levels, tabs, simulated }: { total: number; alerted: number; levels: AlertLevel[]; tabs: RadarTab[]; simulated: boolean }) {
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
          Avisos que piden actuar hoy
        </h2>
        <div className="vs-ratio" data-testid="radar-ratio" data-n={alerted} data-m={total}>
          <b>{fmt(alerted)}</b>
          <span>de {fmt(total)}</span>
        </div>
        <p className="vs-sub">
          Cada cuadro es {k > 1 ? `un grupo de ${fmt(k)} avisos revisados` : "un aviso revisado"} hoy. En color, {alerted === 1 ? "el que pide" : `los ${fmt(alerted)} que piden`} actuar.
        </p>
        <div className="vs-dots" aria-hidden="true" data-cols={cols} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: cols > 30 ? 2 : 3 }}>
          {Array.from({ length: dots }, (_, i) => {
            const lv = lit.get(i);
            // Entrada como en la demo (barrido por columnas), escalada al número de columnas.
            const d = ((i % cols) * 12 * DEMO_COLS) / cols + Math.floor(i / cols) * 6;
            return lv ? (
              <i key={i} className={cn("vs-l", `vs-lv-${lv.toLowerCase()}`)} style={{ ["--d" as string]: d }} />
            ) : (
              <i key={i} style={{ ["--d" as string]: d }} />
            );
          })}
        </div>
        {simulated ? <Simulated missing="el documento del día">cifras de un día normal</Simulated> : null}
      </div>
      <div className="vs-rpanel">
        <div className="vs-tabs" role="tablist" aria-label="Detalle">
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
              <div key={b.label} className="vs-bar">
                <span>{b.label}</span>
                <b>
                  {pct(b.n, cur.of)} <span className="sr-only">({fmt(b.n)} avisos)</span>
                </b>
                <div className="vs-t" aria-hidden="true">
                  <span className={`vs-tone-${b.tone}`} style={{ width: grown ? `${Math.max(0.6, (b.n / Math.max(1, cur.of)) * 100)}%` : 0 }} />
                </div>
              </div>
            ))}
            {cur.note ? <p className="vs-sub">{cur.note}</p> : null}
            {cur.simulated ? (
              <p className="vs-sub" data-testid="radar-simulated">
                <span className="rounded border border-dashed border-muted-foreground px-1.5 font-mono text-[11px]">simulado</span> falta en la API:{" "}
                {cur.simulated}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
