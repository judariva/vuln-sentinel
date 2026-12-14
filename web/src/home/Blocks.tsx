import { useEffect, useRef, type ReactNode } from "react";
import { DeviceThumb } from "@/components/DeviceThumb";
import { fmtDate, fmtNum, t } from "@/i18n";
import { prefersReducedMotion } from "@/lib/capabilities";
import { FLOW_DEVICE_TYPES } from "@/engine/contract";
import { DEVICE_KIND_LABEL, alertsByDevice, type AlertLevel, type Day, type FunnelStep } from "@/lib/day";
import { cn } from "@/lib/utils";
import { useReveal } from "./useReveal";

/**
 * Bloques HTML de la portada (VS-FRONT-5, tramo 2), con el marcado y las clases de la demo
 * aprobada (`theme/scene.css`): embudo del problema, KPI con línea de 30 días, alertas por tipo
 * de equipo y estado de las fuentes. Todo es texto real (lo leen los lectores de pantalla); lo que
 * es solo dibujo va con `aria-hidden`.
 */

const fmt = (n: number) => fmtNum(n);

// -- Embudo del problema ---------------------------------------------------------------------------

export function Funnel({ steps }: { steps: FunnelStep[] }) {
  const { ref, shown } = useReveal<HTMLDivElement>();
  const top = Math.max(1, steps[0]?.n ?? 1);
  return (
    <div ref={ref} className={cn("vs-funnel", shown && "vs-in")} data-testid="funnel-steps">
      {steps.map((s) => (
        <div key={s.label} className="vs-frow">
          {/* `null`: la etapa no se sabe (p. ej., sin el feed de alertas). Se dice, nunca 0. */}
          {/* `atMost` (VS-DATA-3D): cota superior, «como mucho n»; un máximo de 0 es 0. */}
          {s.n === null ? (
            <b className="font-normal text-muted-foreground">{t("home.noData")}</b>
          ) : (
            <b data-value={s.n} data-at-most={s.atMost && s.n ? "true" : undefined}>
              {s.atMost && s.n ? t("home.types.atMost", { n: fmt(s.n) }) : fmt(s.n)}
            </b>
          )}
          <small>{s.label}</small>
          <div className="vs-fbar" aria-hidden="true">
            {s.n === null ? null : <span style={{ ["--w" as string]: `${Math.max(1.2, (s.n / top) * 100)}%` }} />}
          </div>
        </div>
      ))}
    </div>
  );
}

// -- KPI -------------------------------------------------------------------------------------------

/** Línea de 30 días (la `spark` de la demo): trazo que se dibuja y área con degradado. */
export function Spark({ values, color, id }: { values: number[]; color: string; id: string }) {
  // Sin ningún día con dato no hay línea (ni una plana, que diría 0).
  if (!values.length) return null;
  const mx = Math.max(...values);
  const mn = Math.min(...values);
  const r = mx - mn || 1;
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)} ${(27 - ((v - mn) / r) * 23).toFixed(1)}`).join(" ");
  return (
    <svg className="vs-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: `var(${color})`, stopOpacity: 0.32 }} />
          <stop offset="1" style={{ stopColor: `var(${color})`, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path className="vs-a" d={`${d} L100 30 L0 30 Z`} fill={`url(#${id})`} />
      <path className="vs-l" d={d} style={{ stroke: `var(${color})` }} vectorEffect="non-scaling-stroke" pathLength={400} />
    </svg>
  );
}

/** Contador que sube (1,1 s, como la demo) cuando el bloque entra; quieto con movimiento reducido. */
function CountUp({ to, go }: { to: number; go: boolean }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !go || prefersReducedMotion() || typeof requestAnimationFrame === "undefined") return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 1100);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = fmt(to);
    };
  }, [to, go]);
  return (
    <span ref={ref} data-value={to}>
      {fmt(to)}
    </span>
  );
}

export interface Kpi {
  label: string;
  value: number | string;
  note: string;
  level?: AlertLevel;
  series: number[];
  color: string;
}

export function Kpis({ items }: { items: Kpi[] }) {
  const { ref, shown } = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("mt-[22px] grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6", shown && "vs-in")} data-testid="kpis">
      {items.map((k, i) => (
        <div key={k.label} className="vs-kpi">
          <small>{k.label}</small>
          <b>
            {k.level ? <span className={`vs-sq vs-lv-${k.level.toLowerCase()}`}>{k.level}</span> : null}
            {typeof k.value === "number" ? <CountUp to={k.value} go={shown} /> : k.value}
          </b>
          <em>{k.note}</em>
          <Spark values={k.series} color={k.color} id={`kpi-sg-${i}`} />
        </div>
      ))}
    </div>
  );
}

// -- Alertas de hoy por tipo de equipo -------------------------------------------------------------

/**
 * `unknown`: sin el feed de alertas no se sabe cuántas hay por tipo; cada fila dice «Sin datos».
 * Con la lista recortada (`complete: false`) y alertas fuera de ella, cada cifra es un mínimo y lo
 * dice; donde no se ve ninguna, no se sabe. Igual sin documento si el feed de alertas quedó a medias
 * (`alertsComplete: false`).
 */
export function TypeBars({ day, unknown }: { day: Day; unknown?: boolean }) {
  const { ref, shown } = useReveal<HTMLDivElement>();
  const by = alertsByDevice(day.alerts);
  // Con «Sin clasificar», como el radar de Tendencias: sin él la suma no da el total del día.
  const rows = FLOW_DEVICE_TYPES.map((t) => ({ t, ...by[t], tot: by[t].A + by[t].B + by[t].C }));
  const max = Math.max(2, ...rows.map((r) => r.tot));
  const cut = (!day.complete && day.alerts.length < day.alerted) || day.alertsComplete === false;
  // Ninguna alerta trae su tipo (documento 1.0.0, o sin registros): van todas a «Sin clasificar» y
  // de los demás tipos no se sabe. `unknown` sí es un dato.
  const untyped = day.alerts.length > 0 && day.alerts.every((a) => a.device === null);
  const count = (n: number) => {
    if (unknown || ((cut || untyped) && !n)) return t("home.noData");
    if (cut) return t("home.types.atLeast", { n: String(n) });
    return n || "—";
  };
  // Con texto en vez de cifra, la última columna se ensancha igual en todas las filas.
  const wide = unknown || cut || untyped;
  return (
    <div ref={ref} className={cn("vs-trows", wide && "vs-wide", shown && "vs-in")} data-testid="type-bars">
      {rows.map((r, i) => {
        const top: AlertLevel | "U" = r.A ? "A" : r.B ? "B" : r.C ? "C" : "U";
        return (
          <div key={r.t} className="vs-trow">
            <DeviceThumb type={r.t} level={top} dim={!r.tot} className="h-9 w-[60px] max-sm:w-12" />
            <span>{DEVICE_KIND_LABEL[r.t]}</span>
            <div className="vs-tbar" aria-hidden="true">
              {(["A", "B", "C"] as const).map((k) =>
                r[k] ? <span key={k} className={`vs-lv-${k.toLowerCase()}`} style={{ ["--w" as string]: `${(r[k] / max) * 100}%`, ["--i" as string]: i }} /> : null,
              )}
            </div>
            <b>{count(r.tot)}</b>
          </div>
        );
      })}
    </div>
  );
}

// -- Estado de las fuentes, 30 días ----------------------------------------------------------------

export type DayState = "ok" | "partial" | "unknown";

/**
 * Una marca por día y fuente, con el ancho de columna de 30 días aunque haya menos: sin dato de días
 * anteriores (decisión 5 de VS-FRONT-IA-1), sale solo hoy, sin rellenar. El último día es hoy.
 */
export function SourcesMonth({ rows, days }: { rows: { name: string; states: DayState[] }[]; days: string[] }) {
  const { ref, shown } = useReveal<HTMLDivElement>();
  const W = 1100;
  const rh = 34;
  const H = rows.length * rh;
  const lx = 250;
  const cw = (W - lx - 60) / 30;
  const last = days.length - 1;
  const label = (st: DayState) => (st === "unknown" ? t("home.month.unknown") : st === "partial" ? t("home.month.partial") : t("home.month.ok"));
  const dayLbl = (d: string) => fmtDate(new Date(`${d}T12:00:00Z`), { day: "numeric", month: "short" });
  return (
    // Se desplaza a lo ancho en móvil: con el teclado también (foco visible).
    <div ref={ref} className={cn("overflow-x-auto", shown && "vs-in")} data-testid="sources-month" tabIndex={0} role="region" aria-label={t("home.month.region")}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={days.length > 1 ? t("home.month.days", { n: String(days.length) }) : t("home.sources.title.today")} style={{ minWidth: 640 }}>
        {rows.map((r, i) => {
          const y = i * rh + 6;
          const unk = r.states.filter((s) => s === "unknown").length;
          const part = r.states.filter((s) => s === "partial").length;
          const nd = Math.max(1, r.states.length);
          const pct = fmtNum(((nd - unk - part * 0.5) / nd) * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
          return (
            <g key={r.name}>
              <text className="vs-svgtext" x={0} y={y + 15} style={{ fill: "var(--fg)" }}>
                {r.name}
              </text>
              {r.states.map((st, d) => {
                const cls = cn("vs-cell", d === last && "vs-today");
                const common = { className: cls, x: lx + d * cw + 1.5, y, width: cw - 3, height: 20, rx: 2 };
                const title = <title>{`${r.name} · ${dayLbl(days[d])}: ${label(st)}`}</title>;
                return st === "unknown" ? (
                  <rect key={d} {...common} style={{ ["--i" as string]: d + i * 6, fill: "none", stroke: "var(--unknown)", strokeDasharray: "3 2" }}>
                    {title}
                  </rect>
                ) : (
                  <rect key={d} {...common} style={{ ["--i" as string]: d + i * 6, fill: st === "partial" ? "var(--degraded)" : "var(--ok)", fillOpacity: st === "partial" ? 0.85 : 0.7 }}>
                    {title}
                  </rect>
                );
              })}
              <text className="vs-svgtext" x={W} y={y + 15} textAnchor="end">
                {pct} %
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// -- Tarjeta con título (la `.card` de la demo) -----------------------------------------------------

export function Card({ title, sub, children, className, tag }: { title: string; sub?: ReactNode; children: ReactNode; className?: string; tag?: ReactNode }) {
  return (
    <div className={cn("vs-card", className)}>
      <h3 className="flex flex-wrap items-center gap-2">
        {title}
        {tag}
      </h3>
      {sub ? <p className="vs-sub">{sub}</p> : null}
      {children}
    </div>
  );
}
