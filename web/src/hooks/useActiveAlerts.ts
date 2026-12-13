import { getAlertsLatest } from "@/api/client";
import { useApi } from "@/hooks/useApi";
import { isActive } from "@/lib/feedAlerts";

/**
 * Alertas vigentes en `latest.json` (A, B o C y sin retirar), para cuando hoy no hay ninguna alerta
 * del día. Las del día (documento del día o cambios de hoy) no cuentan las vigentes de días
 * anteriores: «Ninguna alerta» solo es verdad si no queda ninguna vigente (I5 / H9).
 *
 * `undefined` mientras se lee (o si no hace falta); `"error"` si no se pudo leer: entonces no se sabe.
 */
export type Active = number | "error" | undefined;

export function useActiveAlerts(enabled: boolean, key: string, refreshMs?: number): Active {
  const res = useApi(enabled ? `active:${key}` : `active:${key}:none`, (signal) => (enabled ? getAlertsLatest(signal).then((l) => l.alerts.filter(isActive).length) : Promise.resolve(null)), refreshMs);
  if (!enabled) return undefined;
  if (res.status === "error") return "error";
  return res.status === "ok" && res.data !== null ? res.data : undefined;
}
