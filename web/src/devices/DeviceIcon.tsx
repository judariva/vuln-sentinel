import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { deviceModel, type DeviceType } from "./models";
import { DEFAULT_VIEW, projectModel, segmentsToPath, type View } from "./project";

/**
 * Objeto de trazo fino (1 px) de un tipo de equipo, en SVG. Decorativo: el tipo y el fabricante van
 * en texto al lado. El trazo es `currentColor`: lo decide quien lo usa con una clase de `tokens.css`
 * (por defecto `text-muted-foreground`). Nunca el color de un nivel: A, B y C son relleno (ADR-0023).
 */
export function DeviceIcon({ type, view = DEFAULT_VIEW, className }: { type: DeviceType; view?: View; className?: string }) {
  const d = useMemo(() => segmentsToPath(projectModel(deviceModel(type), view)), [type, view]);
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      data-device={type}
      className={cn("size-12 shrink-0 text-muted-foreground", className)}
    >
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
