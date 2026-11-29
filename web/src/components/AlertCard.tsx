import { Link } from "react-router";
import { DeviceThumb } from "@/components/DeviceThumb";
import { DEVICE_KIND_LABEL, LEVEL_TEXT, alertName, type DayAlert } from "@/lib/day";
import { PATHS } from "@/routes";

/**
 * Tarjeta de una alerta, la de «Lo que importa hoy» de la demo: nivel y qué pasa, miniatura del
 * equipo, producto, una frase y la ficha corta (arregla, mientras tanto, referencia). La usan la
 * portada y Hoy.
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

export function AlertCard({ alert, detail, simulated }: { alert: DayAlert; detail: AlertDetailFields | "unknown" | null; simulated?: boolean }) {
  const lv = alert.level;
  const dev = alert.device ?? "unknown";
  const known = detail && detail !== "unknown" ? detail : null;
  return (
    <article className="vs-alert" data-testid={`alert-card-${lv}`} data-alert={alert.id}>
      <div className="flex items-center gap-2.5">
        <span className={`vs-lv-${lv.toLowerCase()} grid size-6 flex-none place-items-center rounded-[5px] font-mono text-xs font-semibold`}>{lv}</span>
        <span className="text-[12.5px] text-muted-foreground">
          {LEVEL_TEXT[lv]} · {alert.device ? DEVICE_KIND_LABEL[alert.device] : "tipo de equipo desconocido"}
        </span>
      </div>
      <DeviceThumb type={dev} level={alert.device && alert.device !== "unknown" ? lv : "U"} className="vs-thumb" />
      <h3>{alertName(alert, 60)}</h3>
      <p>{known?.summary ?? (simulated ? "Alerta simulada: la API aún no publica el documento del día." : "Resumen en la ficha de la alerta.")}</p>
      <dl className="vs-fix">
        <dt>Arregla</dt>
        <dd>{known ? (known.fix ?? "Sin versión corregida") : "desconocido"}</dd>
        <dt>Mientras</dt>
        <dd>{known ? (known.meanwhile ?? "—") : "desconocido"}</dd>
        <dt>Ref.</dt>
        <dd>
          {simulated ? (
            "—"
          ) : (
            <Link className="underline underline-offset-4" to={`${PATHS.detail}/${alert.id}`}>
              {alert.id}
            </Link>
          )}
        </dd>
      </dl>
    </article>
  );
}
