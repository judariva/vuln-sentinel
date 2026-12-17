# Contrato del resumen diario

`/v1/digest/{fecha}.json` recoge las CVE publicadas o modificadas durante un día UTC cerrado
en el feed completo `all`. Para cada CVE usa su último cambio del día. `entries[].level` y
`counts` representan **niveles al cierre del día**, no alertas. Desde ADR-0038 incluyen el
nivel calculado de la carga inicial aunque no se haya generado ninguna alerta.

Las alertas se consultan en el feed `alerts` y en `alerts/latest.json`. El resumen conserva
el `schema_version` del feed, actualmente `1.1.0`.

## Versión de los agregados

`digest`, `/v1/metrics/cost.json` (`cost`) y `/v1/metrics/daily.json` (`metrics_daily`)
declaran la versión común del feed en `schema_version`. Estos documentos no tienen un esquema
versionado propio en `schema/`; sus campos no cambiaron al pasar de `1.0.0` a `1.1.0`.

Cada mes de `cost.json` incluye `cost_observed` (booleano): `true` si hubo al menos una
medición real de coste durante ese mes, `false` si no hay datos. `cost_eur` se mantiene como
`number` (`0.0` cuando no hay medición).
