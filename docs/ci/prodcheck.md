# Comprobación de producción (`vs.prodcheck`)

Herramienta de solo lectura que comprueba un origen desplegado. Solo hace GET. Sustituye al guion
que se ejecutaba a mano en el navegador.

```bash
# Contra un origen (URL base por argumento o en VS_FEED_BASE_URL)
uv run python -m vs.prodcheck --base-url https://<origen>

# Solo un flow.json ya descargado, sin red (la frescura no se comprueba)
uv run python -m vs.prodcheck --flow flow.json

# Salida en JSON, para guardarla o procesarla
uv run python -m vs.prodcheck --json
```

Código de salida: `0` si no falla nada (los avisos no cuentan), `1` si falla algo, `2` si falta
configuración. La salida nunca lleva la URL base ni las cabeceras de acceso.

## Qué comprueba

| Bloque | Comprobación | Si no se cumple |
|---|---|---|
| Documento del día | `schema_version` 1.1.0 | fallo |
| | día real (no `2099-*`, salvo `--allow-example-day` para el fixture) | fallo |
| | `generated_at` de menos de 20 min (`--max-age-min`) | fallo |
| | `discard_counts`, `device_type_counts` y A+B+C+none suman `counts.ingested` | fallo |
| | `discard_counts.alerted` = A+B+C | fallo |
| | cada CVE trae `discard_reason`, `cvss_score`, `epss`, `vendor`, `product`, `device_type` | fallo |
| | `alerted` ⇔ nivel A/B/C | fallo |
| | `level_final` nunca por debajo de `rules.level` (la IA nunca baja un nivel) | fallo |
| | `level_final` A/B/C con `rules.level = none`: nivel heredado de una evaluación anterior (A2) | info |
| | % de lo ingerido con tipo `unknown` por encima de `--unknown-ingested` (60 %) | aviso |
| | al menos `--sources-expected` fuentes en `sources` (8; `0` no lo comprueba) | fallo |
| | todas las fuentes en `ok` (una caída sale `unknown`, fail-closed; el latido ya la lleva a Sentinel) | aviso |
| Alertas (`alerts/latest.json`) | `schema_version` 1.1.0, `kind` y `feed` | fallo |
| | cada alerta trae los 13 campos de 1.1.0 | fallo |
| | valores: nivel A/B/C, `device_type` de la enumeración o `null`, `withdrawn_at` nulo si y solo si `withdrawn` es `false`, `cvss_score` nunca 0 | fallo |
| | alertas con `device_type = unknown` por encima de `--max-unknown-alerts` (10) (A1) | aviso |
| | `vendor_null`: alertas con `vendor = null`, si pasa de 0 | aviso; fallo con `--vendor-null fail` |
| Firmas | documento del día, `alerts/latest.json`, la hora cerrada y hasta 15 fichas verifican con `keys.json` | fallo |
| | la misma firma sobre el documento con **un byte alterado** no verifica | fallo |
| | cabezas `/v1/feed/*/changes`: si llevan firma, verifica; un 503 `signing_unavailable` es lo esperado en el origen que no firma (ADR-0026) | info |
| Hora cerrada | `/v1/feed/all/changes/<hora anterior>.json` responde 200 (en los 10 primeros minutos de la hora, la de antes) | fallo |
| Métricas | `alerts.by_vendor`, `alerts.by_device_type` e `ingested.by_device_type` en `/v1/metrics/daily.json` | fallo |
| | V10: los cinco recuentos de `kev_coherence` (`a_total`, `a_in_kev`, `kev_total`, `kev_not_a`, `lead_days_n`) en el último día con métricas | fallo |
| | V10: `a_in_kev ≤ a_total` y `kev_not_a ≤ kev_total` | fallo |
| Portal | `/alertas` responde 200 con el índice de la SPA | fallo |

Un 200 que no es JSON (la página de login del proveedor de identidad) es un fallo. En el portal, un
200 sin el índice de la SPA, también.

### Umbrales

| Umbral | Por defecto | Por qué |
|---|---|---|
| `--max-unknown-alerts` | 10 | El 30-11 había 4 alertas vigentes con tipo `unknown`, por diseño (el núcleo de Linux no tiene un tipo de equipo). Un recuento, no un %: con pocas alertas, un % salta con una sola. Más del doble de lo medido indica que algo ha cambiado en la clasificación; si se rompe `config/device-types.yaml`, salen casi todas. |
| `--vendor-null` | `warn` | Tras el relleno de VS-RULES-2, 0 alertas sin fabricante. Una nueva puede no traerlo de ninguna fuente: se vigila, pero no se para por ello. `fail` si se quiere que sea un fallo. |
| `--sources-expected` | 8 | Fuentes con lectura propia en el documento del día. Si se añade o se quita un conector, se cambia aquí. |
| `--unknown-ingested` | 60 % | Lo medido en 30 días (50,6 %) más margen. |

La comprobación «las alertas nunca tienen tipo `unknown`» del guion del navegador se quitó: en
producción hay alertas `unknown` por diseño.

## Acceso

Si el origen está detrás de Cloudflare Access, la herramienta envía las cabeceras de un service
token cuando están en el entorno: `VS_ACCESS_CLIENT_ID` y `VS_ACCESS_CLIENT_SECRET` (las dos o
ninguna).

## Ejecución diaria

`.github/workflows/prodcheck.yml` la ejecuta una vez al día. Sale «saltado» mientras
`vars.VS_PRODCHECK_ENABLED` no sea `true`. Necesita los secrets `VS_FEED_BASE_URL`,
`VS_ACCESS_CLIENT_ID` y `VS_ACCESS_CLIENT_SECRET`. Si falla, avisa igual que el vigilante
externo: correo de GitHub y ntfy. Umbrales opcionales en variables: `VS_PRODCHECK_MAX_UNKNOWN_ALERTS`
y `VS_PRODCHECK_VENDOR_NULL` (`warn` o `fail`).

## Pruebas

`tests/test_prodcheck.py`, contra la API del fixture del portal (`tests/portal_fixture.py`, con el
documento del día firmado y el portal montado en el mismo origen) en proceso y sin red. Cada
comprobación tiene un caso que pasa y uno que debe fallar o avisar: cabezas sin firma, un byte
alterado, un verificador que lo acepta todo, la página de login, una hora sin servir, la métrica que
falta, V10 incompleta o incoherente, `/alertas` sin servir, fuentes que faltan o caídas, el contrato
1.1.0 de las alertas, el recuento de `unknown`, `vendor_null` en los dos modos, el nivel heredado y
los errores de configuración.
