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
| | % de alertas con `device_type = unknown` por encima de `--unknown-alerts` (20 %) (A1) | aviso |
| | % de lo ingerido con tipo `unknown` por encima de `--unknown-ingested` (60 %) | aviso |
| Firmas | documento del día, `alerts/latest.json`, la hora cerrada y hasta 15 fichas verifican con `keys.json` | fallo |
| | la misma firma sobre el documento con **un byte alterado** no verifica | fallo |
| | cabezas `/v1/feed/*/changes`: si llevan firma, verifica; un 503 `signing_unavailable` es lo esperado en el origen que no firma (ADR-0026) | info |
| Hora cerrada | `/v1/feed/all/changes/<hora anterior>.json` responde 200 (en los 10 primeros minutos de la hora, la de antes) | fallo |
| Métricas | `alerts.by_vendor`, `alerts.by_device_type` e `ingested.by_device_type` en `/v1/metrics/daily.json` | fallo |

Un 200 que no es JSON (la página de login del proveedor de identidad) es un fallo.

## Acceso

Si el origen está detrás de Cloudflare Access, la herramienta envía las cabeceras de un service
token cuando están en el entorno: `VS_ACCESS_CLIENT_ID` y `VS_ACCESS_CLIENT_SECRET` (las dos o
ninguna).

## Ejecución diaria

`.github/workflows/prodcheck.yml` la ejecuta una vez al día. Sale «saltado» mientras
`vars.VS_PRODCHECK_ENABLED` no sea `true`. Necesita los secrets `VS_FEED_BASE_URL`,
`VS_ACCESS_CLIENT_ID` y `VS_ACCESS_CLIENT_SECRET`. Si falla, avisa igual que el vigilante
externo: correo de GitHub y ntfy.

## Pruebas

`tests/test_prodcheck.py`, contra la API del fixture del portal (`tests/portal_fixture.py`, con el
documento del día firmado) en proceso y sin red: el caso bueno, cabezas sin firma, un byte alterado,
un verificador que lo acepta todo, la página de login, una hora sin servir, la métrica que falta, el
nivel heredado, las alertas sin tipo y los errores de configuración.
