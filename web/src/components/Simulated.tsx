import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Rótulo «simulado» (D-1.5 de VS-FRONT-5, ESTILO §3.4). Cuando la API todavía no da un dato, el
 * gráfico NO sale vacío ni como «previsto»: sale con el comportamiento y la densidad de la demo
 * aprobada, y lo dice con este rótulo, el mismo de la galería («simulado · …»), abajo a la
 * izquierda de la escena.
 *
 * Es texto HTML (lo leen los lectores de pantalla y axe). `missing` dice qué falta en la API.
 */
export function Simulated({ children, missing, className }: { children?: ReactNode; missing?: string; className?: string }) {
  return (
    <span data-testid="simulated-tag" className={cn("vs-lb", className)} style={className ? undefined : { left: 12, bottom: 10 }}>
      simulado{children ? <> · {children}</> : null}
      {missing ? <span className="sr-only"> (la API todavía no publica {missing})</span> : null}
    </span>
  );
}
