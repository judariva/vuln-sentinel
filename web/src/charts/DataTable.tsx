import type { ReactNode } from "react";

/**
 * «Ver los datos»: la tabla que acompaña a cada gráfico vivo (brief VS-FRONT-5, corrección 5). El
 * lienzo es decorativo (`aria-hidden`); el dato está aquí, en HTML, para el teclado y los lectores
 * de pantalla. Lo «simulado» se dice en la propia celda.
 */
export function DataTable({ caption, head, rows, testId }: { caption: string; head: string[]; rows: ReactNode[][]; testId?: string }) {
  return (
    <details className="text-sm" data-testid={testId}>
      <summary className="cursor-pointer text-muted-foreground">Ver los datos</summary>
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
        </table>
      </div>
    </details>
  );
}
