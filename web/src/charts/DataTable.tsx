import { useState, type ReactNode } from "react";
import { t } from "@/i18n";

/**
 * «Ver los datos»: la tabla que acompaña a cada gráfico vivo (brief VS-FRONT-5, corrección 5). El
 * lienzo es decorativo (`aria-hidden`); el dato está aquí, en HTML, para el teclado y los lectores
 * de pantalla. Lo «simulado» se dice en la propia celda.
 *
 * Las filas se montan al abrir el desplegable, no al cargar: con varias tablas por pantalla, montarlas
 * todas plegadas alargaba la carga en móvil (Lighthouse En vivo). El `<summary>` y el `<caption>`
 * están siempre, y abrir con teclado o lector las monta igual.
 */
export function DataTable({ caption, head, rows, testId }: { caption: string; head: string[]; rows: ReactNode[][]; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="text-sm" data-testid={testId} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-muted-foreground">{t("chart.showData")}</summary>
      <div className="mt-2 max-w-full overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h} scope="col" className="pr-3 pb-1 font-medium text-muted-foreground">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {open ? (
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className="pr-3 py-0.5">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ) : null}
        </table>
      </div>
    </details>
  );
}
