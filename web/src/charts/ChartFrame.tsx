import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "@/i18n";
import "@/i18n/shared";
import { cn } from "@/lib/utils";

/**
 * Recuadro común de cada gráfico (ESTILO §3):
 * - título y una frase que dice qué datos usa;
 * - la vía de la API de la que sale (`source`): ningún gráfico mezcla vías (addendum VS-FRONT-4b);
 * - «ejemplo» si los datos son de ejemplo y «previsto» si el dato aún no existe en la API;
 * - su propio límite de errores: si el gráfico falla al pintar, lo dice en su recuadro y los demás
 *   siguen.
 */

/**
 * `simulated` (VS-FRONT-5): la API aún no da el dato y el gráfico sale con el comportamiento de la
 * demo aprobada, rotulado «simulado». Sustituye a `planned` en las piezas nuevas: nunca vacío.
 */
export type ChartStatus = "real" | "example" | "planned" | "simulated";

interface Props {
  id: string;
  title: string;
  /** Qué datos usa, en lenguaje llano: una frase entera del catálogo de textos (pie del gráfico). */
  data: string;
  /** Ruta de la API (o del fichero de ejemplo) de la que salen las cifras. */
  source: string;
  status?: ChartStatus;
  /** Con `status = "planned"`: qué falta en la API para poder pintarlo. */
  missing?: string;
  heading?: "h2" | "h3";
  className?: string;
  /**
   * Esperando los datos (VS-FRONT-6): el recuadro ya ocupa su sitio, con su título, pero aún no dice
   * si el dato es real, de ejemplo o simulado (`data-status="loading"`).
   */
  busy?: boolean;
  children?: ReactNode;
}

export function ChartFrame({ id, title, data, source, status = "real", missing, heading = "h2", className, busy = false, children }: Props) {
  const H = heading;
  return (
    <figure
      aria-labelledby={`${id}-titulo`}
      aria-busy={busy || undefined}
      data-chart={id}
      data-status={busy ? "loading" : status}
      className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground", className)}
    >
      <figcaption className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <H id={`${id}-titulo`} className="text-sm font-medium">
            {title}
          </H>
          {status === "example" ? <Tag testId="chart-example-tag">{t("data.example.tag")}</Tag> : null}
          {status === "planned" ? <Tag testId="planned-tag">{t("chart.planned.tag")}</Tag> : null}
          {status === "simulated" ? <Tag testId="simulated-frame-tag">{t("data.simulated.tag")}</Tag> : null}
        </div>
        <p className="text-xs text-muted-foreground">{data}</p>
      </figcaption>
      <ChartBoundary>
        {status === "planned" ? (
          <div
            data-testid="chart-planned"
            className="rounded-lg border border-dashed border-state-planned px-3 py-6 text-center text-sm text-muted-foreground"
          >
            <span aria-hidden="true">◌ </span>
            {t("chart.planned", { what: missing ?? t("chart.planned.default") })}
          </div>
        ) : (
          children
        )}
      </ChartBoundary>
      <p className="mt-auto text-xs text-muted-foreground">
        {status === "example" ? t("chart.source.example") : status === "simulated" ? t("chart.source.simulated") : t("chart.source.real")}{" "}
        <code className="font-mono">{source}</code>
        {status === "simulated" && missing ? <> · {t("chart.missing", { what: missing })}</> : null}
      </p>
    </figure>
  );
}

function Tag({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <span data-testid={testId} className="rounded-full border border-dashed border-muted-foreground px-2 text-xs text-muted-foreground">
      {children}
    </span>
  );
}

/** Límite de errores de UN gráfico: su fallo no tumba la pantalla ni los demás gráficos. */
export class ChartBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Error al pintar un gráfico", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <p role="status" data-testid="chart-error" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
        <span aria-hidden="true">! </span>
        {t("chart.error")}
      </p>
    );
  }
}
