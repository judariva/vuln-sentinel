import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * Rótulo «simulado» (D-1.5 de VS-FRONT-5, ESTILO §3.4). Cuando la API todavía no da un dato, el
 * gráfico NO sale vacío ni como «previsto»: sale con el comportamiento y la densidad de la demo
 * aprobada, y lo dice con este rótulo, el mismo de la galería («simulado · …»), abajo a la
 * izquierda de la escena.
 *
 * Con `example`, el rótulo dice «ejemplo»: la pieza entera son datos inventados de la demo
 * (glosario: «ejemplo»), no una serie que la web rellena junto a datos reales («simulado»).
 *
 * Es texto HTML (lo leen los lectores de pantalla y axe). `missing` dice qué falta en la API.
 */
export function Simulated({ children, missing, className, example = false }: { children?: ReactNode; missing?: string; className?: string; example?: boolean }) {
  return (
    <span data-testid={example ? "example-demo-tag" : "simulated-tag"} className={cn("vs-lb", className)} style={className ? undefined : { left: 12, bottom: 10 }}>
      {example ? t("data.example.tag") : t("data.simulated.tag")}
      {children ? <> · {children}</> : null}
      {missing ? <span className="sr-only">{t("data.missing", { what: missing })}</span> : null}
    </span>
  );
}
