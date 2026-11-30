import { Link, useLocation } from "react-router";
import { DeviceThumb } from "@/components/DeviceThumb";
import { LEVEL_ACTION } from "@/lib/alertDo";
import { DEVICE_KIND_LABEL, alertName, type DayAlert } from "@/lib/day";
import { PATHS } from "@/routes";

/**
 * Tarjeta de una alerta, la de «Lo que importa hoy» de la demo: nivel y qué pasa, miniatura del
 * equipo, producto, una frase y la ficha corta (arregla, mientras tanto, referencia). La usan Inicio
 * y Hoy.
 *
 * Toda la tarjeta enlaza a la ficha (VS-FRONT-IA-1, cambio 3): el enlace es el título, y su `::after`
 * cubre la tarjeta. El nivel es otro enlace, por encima, a «Cómo funciona#niveles» (cambio 7). Sin
 * enlaces anidados. La ficha recibe de dónde se viene, para su «Volver».
 *
 * `fix` y `meanwhile` salen del registro firmado (`/v1/vulns/{id}.json`): si no se pudo leer, dicen
 * «desconocido», nunca un guion que parezca «no hace falta».
 */

export interface AlertDetailFields {
  /** Versiones que lo arreglan, ya unidas («1.4.2, 1.5.3»), o `null` si no hay arreglo. */
  fix: string | null;
  meanwhile: string | null;
  summary: string | null;
}

/** Estado que la ficha lee para su enlace «Volver»: la ruta de origen, con su búsqueda. */
export interface FromState {
  from: string;
}

export function useFrom(): FromState {
  const { pathname, search } = useLocation();
  return { from: `${pathname}${search}` };
}

export function AlertCard({ alert, detail, simulated }: { alert: DayAlert; detail: AlertDetailFields | "unknown" | null; simulated?: boolean }) {
  const lv = alert.level;
  const dev = alert.device ?? "unknown";
  const known = detail && detail !== "unknown" ? detail : null;
  const from = useFrom();
  const name = alertName(alert, 60);
  return (
    <article className="vs-alert relative" data-testid={`alert-card-${lv}`} data-alert={alert.id}>
      <div className="flex items-center gap-2.5">
        <Link
          to={`${PATHS.howto}#niveles`}
          className={`vs-lv-${lv.toLowerCase()} relative z-10 grid size-6 flex-none place-items-center rounded-[5px] font-mono text-xs font-semibold`}
        >
          {lv}
          <span className="sr-only">: qué significa el nivel {lv}</span>
        </Link>
        <span className="text-[12.5px] text-muted-foreground">
          {LEVEL_ACTION[lv]} ·{" "}
          {alert.device && !simulated ? (
            // El tipo filtra Hoy por ese tipo (VS-FRONT-IA-2, punto 9). Por encima del `::after` del título.
            <Link to={`${PATHS.today}?tipo=${encodeURIComponent(alert.device)}`} className="relative z-10 underline-offset-4 hover:text-foreground hover:underline">
              {DEVICE_KIND_LABEL[alert.device]}
              <span className="sr-only"> (Ver las alertas de hoy de este tipo de equipo)</span>
            </Link>
          ) : alert.device ? (
            DEVICE_KIND_LABEL[alert.device]
          ) : (
            "tipo de equipo desconocido"
          )}
        </span>
      </div>
      <DeviceThumb type={dev} level={alert.device && alert.device !== "unknown" ? lv : "U"} className="vs-thumb" />
      <h3>
        {simulated ? (
          name
        ) : (
          <Link
            to={`${PATHS.detail}/${encodeURIComponent(alert.id)}`}
            state={from}
            className="underline-offset-4 after:absolute after:inset-0 after:rounded-[12px] hover:underline focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring"
          >
            {name}
            <span className="sr-only">: ficha de {alert.id}</span>
          </Link>
        )}
      </h3>
      <p>{known?.summary ?? (simulated ? "Alerta simulada: la API aún no publica el documento del día." : "Resumen en la ficha de la alerta.")}</p>
      <dl className="vs-fix">
        <dt>Arregla</dt>
        <dd>{known ? (known.fix ?? "Sin versión corregida") : "desconocido"}</dd>
        <dt>Mientras</dt>
        <dd>{known ? (known.meanwhile ?? "—") : "desconocido"}</dd>
        <dt>Ref.</dt>
        <dd>{simulated ? "—" : alert.id}</dd>
      </dl>
    </article>
  );
}
