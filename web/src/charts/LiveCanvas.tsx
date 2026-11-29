import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useLiveCanvas, type Draw, type LiveCanvasOptions } from "./useLiveCanvas";

export interface Hover {
  /** Contenido del detalle (texto de React: nunca HTML del feed). */
  content: ReactNode;
}

/**
 * Lienzo de un gráfico vivo. Decorativo (`aria-hidden`): el dato va en el HTML del `ChartFrame`.
 * `hover` decide qué detalle se ve bajo el puntero (ESTILO §3: «tiene detalle al pasar el ratón»).
 */
export function LiveCanvas({
  draw,
  className,
  options,
  hover,
  testId,
}: {
  draw: Draw;
  className?: string;
  options?: LiveCanvasOptions;
  hover?: (x: number, y: number, w: number, h: number) => Hover | null;
  testId?: string;
}) {
  const { ref, failed } = useLiveCanvas(draw, options);
  const [tip, setTip] = useState<{ x: number; y: number; hover: Hover } | null>(null);
  return (
    <div className={cn("relative w-full", className)} data-testid={testId} data-failed={failed ? "true" : undefined}>
      <canvas
        ref={ref}
        aria-hidden="true"
        className="absolute inset-0 size-full"
        onPointerMove={
          hover
            ? (e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const x = e.clientX - box.left;
                const y = e.clientY - box.top;
                const got = hover(x, y, box.width, box.height);
                setTip(got ? { x, y, hover: got } : null);
              }
            : undefined
        }
        onPointerLeave={hover ? () => setTip(null) : undefined}
      />
      {tip ? (
        <div
          aria-hidden="true"
          data-testid="chart-tooltip"
          className="pointer-events-none absolute z-10 max-w-64 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
          style={{ left: Math.max(0, tip.x + 12), top: Math.max(0, tip.y + 12) }}
        >
          {tip.hover.content}
        </div>
      ) : null}
      {failed ? (
        <p role="status" className="absolute inset-x-2 bottom-2 rounded-md border border-dashed border-destructive bg-card px-2 py-1 text-xs">
          <span aria-hidden="true">! </span>Este gráfico se ha parado por un error. Los datos de abajo siguen siendo válidos.
        </p>
      ) : null}
    </div>
  );
}
