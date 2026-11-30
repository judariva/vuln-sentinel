import { Link } from "react-router";
import { useFrom } from "@/components/AlertCard";
import { useApi } from "@/hooks/useApi";
import { loadChangesSince, type ChangeItem } from "@/lib/changesSince";
import { utc } from "@/lib/format";
import { PATHS } from "@/routes";

/**
 * «Cambios desde ayer» (VS-FRONT-IA-2, punto 13): qué ha pasado en el feed de alertas en las últimas
 * 24 horas. Cada grupo dice su número de casos; vacío es «ninguna», y un fallo es «no lo sabemos».
 */

const REFRESH_MS = 5 * 60_000;

function Group({ title, items, testId, note }: { title: string; items: ChangeItem[]; testId: string; note?: string }) {
  const from = useFrom();
  return (
    <div data-testid={testId} className="space-y-2">
      <h3 className="text-sm font-semibold">
        {title} · <span className="font-mono">{items.length}</span> {items.length === 1 ? "caso" : "casos"}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguna.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.slice(0, 8).map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <span className={`vs-lv-${c.level.toLowerCase()} grid size-5 flex-none place-items-center rounded-[4px] font-mono text-[11px] font-semibold`} aria-hidden="true">
                {c.level}
              </span>
              <Link className="font-mono underline-offset-4 hover:underline" to={`${PATHS.detail}/${encodeURIComponent(c.id)}`} state={from}>
                {c.id}
                <span className="sr-only">, nivel {c.level}</span>
              </Link>
            </li>
          ))}
          {items.length > 8 ? (
            <li className="text-muted-foreground">
              Y {items.length - 8} más, en{" "}
              <Link className="underline underline-offset-4" to={PATHS.alerts}>
                Alertas
              </Link>
              .
            </li>
          ) : null}
        </ul>
      )}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

export function ChangesSinceBlock() {
  const state = useApi("changes-since", loadChangesSince, REFRESH_MS);
  return (
    <section aria-labelledby="hoy-cambios" className="vs-section" data-testid="changes-since">
      <p className="vs-eyebrow">Desde ayer</p>
      <h2 id="hoy-cambios" className="vs-h2">
        Cambios desde ayer
      </h2>
      {state.status === "loading" ? (
        <p role="status" className="text-sm text-muted-foreground">
          Leyendo los cambios de las últimas 24 horas…
        </p>
      ) : state.status === "error" ? (
        <p role="status" className="text-sm" data-testid="changes-since-error">
          <span aria-hidden="true">! </span>No se pudieron leer los cambios desde ayer: no sabemos qué ha cambiado. No significa que no haya cambios.{" "}
          <button type="button" className="underline underline-offset-4" onClick={state.retry}>
            Reintentar
          </button>
        </p>
      ) : (
        <>
          <p className="vs-lead">
            Del {utc(state.data.since)} al {utc(state.data.until)}, según el feed de alertas.
            {state.data.complete ? "" : " La ventana tiene más cambios de los que se leen de una vez: las listas pueden ir cortas."}
          </p>
          {state.data.fresh.length + state.data.up.length + state.data.kev.length === 0 && state.data.kevUnknown === 0 ? (
            <p className="mt-4 text-sm" data-testid="changes-since-empty">
              Ningún cambio desde ayer.
            </p>
          ) : (
            <div className="mt-4 grid gap-6 sm:grid-cols-3">
              <Group title="Nuevas" items={state.data.fresh} testId="changes-new" />
              <Group title="Suben de nivel" items={state.data.up} testId="changes-up" />
              <Group
                title="Entran en KEV"
                items={state.data.kev}
                testId="changes-kev"
                note={
                  !state.data.kevUnknown
                    ? undefined
                    : state.data.kevUnknown === 1
                      ? "No se pudo leer 1 ficha: no sabemos si entró en KEV."
                      : `No se pudieron leer ${state.data.kevUnknown.toLocaleString("es-ES")} fichas: no sabemos si entraron en KEV.`
                }
              />
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Fuente: /v1/feed/alerts/changes?since= y la ficha firmada de cada CVE (fecha en que se observó en KEV). Una alerta nueva que además sube cuenta como
            nueva.
          </p>
        </>
      )}
    </section>
  );
}
