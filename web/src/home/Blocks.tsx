import { useEffect, useRef, type ReactNode } from "react";
import { fmtNum, t } from "@/i18n";
import { prefersReducedMotion } from "@/lib/capabilities";
import type { AlertLevel, FunnelStep } from "@/lib/day";
import { cn } from "@/lib/utils";
import { useReveal } from "./useReveal";

/**
 * Bloques HTML de Inicio (UI-VS-P2): el embudo, único gráfico, y las cifras del día. Todo es texto
 * real (lo leen los lectores de pantalla); lo que es solo dibujo va con `aria-hidden`.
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
          {s.n === null ? <b className="font-normal text-muted-foreground">{t("home.noData")}</b> : <b data-value={s.n}>{fmt(s.n)}</b>}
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

/** Contador que sube (1,1 s, como la demo) cuando el bloque entra; quieto con movimiento reducido. */
function CountUp({ to, go }: { to: number; go: boolean }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !go || prefersReducedMotion() || typeof requestAnimationFrame === "undefined") return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / 1100));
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
  /** Un número sube con el contador; un texto («Sin datos», «al menos 3») sale tal cual. */
  value: number | string;
  note: string;
  level?: AlertLevel;
}

/** Cifras del día. Sin líneas de 30 días: Inicio no mezcla `flow.json` con `metrics/daily.json` (I6). */
export function Kpis({ items }: { items: Kpi[] }) {
  const { ref, shown } = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("mt-[22px] grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5", shown && "vs-in")} data-testid="kpis">
      {items.map((k) => (
        <div key={k.label} className="vs-kpi">
          <small>{k.label}</small>
          <b>
            {k.level ? <span className={`vs-sq vs-lv-${k.level.toLowerCase()}`}>{k.level}</span> : null}
            {typeof k.value === "number" ? <CountUp to={k.value} go={shown} /> : k.value}
          </b>
          <em>{k.note}</em>
        </div>
      ))}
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
