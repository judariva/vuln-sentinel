# Contrato de `alerts/latest.json` 1.x y de la métrica V10 (VS-API-4)

Para quien consume el feed de alertas y para el portal (página Alertas, ficha y Transparencia).
Cubre la versión **1.2.0** de `/v1/feed/alerts/latest.json` (y su `.jws`), que solo amplía la
taxonomía de `device_type` a doce tipos (enmienda de la de §6 en
[`today-flow-1.x.md`](today-flow-1.x.md#130-tipo-de-equipo-de-doce-tipos-6)), además de los dos
campos del registro OSV y las métricas `kev_coherence.*` de `/v1/metrics/daily.json`.

Decisión: enmienda de [ADR-0019](../architecture/adr/0019-feed-completo-y-feed-de-alertas.md).
Esquemas: [`schema/alerts-latest-1.2.0.json`](../../schema/alerts-latest-1.2.0.json), el
[`1.1.0`](../../schema/alerts-latest-1.1.0.json) (sin tocar) y, para 1.0.0 y el registro,
[`schema/feed-1.0.0.json`](../../schema/feed-1.0.0.json).

## Reglas

| Regla | Qué significa | Prueba |
|---|---|---|
| Cambio compatible | Solo se añaden campos. Nada se quita ni se renombra. | `test_1_1_only_adds_fields_to_1_0` |
| Obligatorios en 1.1.0 | Todo documento 1.1.0 lleva los campos nuevos; `null` es «no hay dato», nunca 0 ni cadena vacía. | esquema 1.1.0 (`required`) |
| Un cliente 1.0.0 sigue leyendo | Si acepta `schema_version` `1.x` e ignora campos desconocidos, valida un 1.1.0 tal cual. | `test_1_0_client_still_validates_1_1_documents` |
| El 1.0.0 estricto no basta | El esquema 1.0.0 fija la versión y cierra los objetos: un 1.1.0 no lo valida. Por eso la regla de arriba. | `test_strict_1_0_rejects_1_1_as_expected` |
| Del registro firmado | Cada campo sale del registro de la CVE (`/v1/vulns/{id}.json`); nada se calcula aparte. Mismo documento tras recargar de la BD. | `test_entries_are_the_same_after_restore` |
| Solo exposición | Ningún campo cambia el nivel. El nivel sale de las reglas (`vs.rules`). | — |
| Firma igual | `job-publish` firma los bytes exactos (JWS detached, ADR-0008); la API sirve el documento y su `.jws` tal cual. | `test_new_document_is_signed_over_its_exact_bytes` |

## Versión

| | 1.0.0 | 1.1.0 | 1.2.0 |
|---|---|---|---|
| `schema_version` del documento | `"1.0.0"` | `"1.1.0"` | `"1.2.0"` |
| Cabecera `X-VS-Schema` | `1.0.0` | `1.1.0` (registro extendido; ADR-0038) | `1.2.0` |
| Campos por entrada | 4 | 13 | 13 (los mismos) |
| Valores de `device_type` | — | 8 | **12** |

### 1.2.0: `device_type` de ocho a doce tipos

Cambio de versión menor compatible y **aditivo**: solo se amplía la enumeración de `device_type`. Ni
un campo nuevo ni uno obligatorio más; `null` sigue siendo «no hay dato».

| Versión | `device_type` admite |
|---|---|
| 1.1.0 | `firewall_vpn`, `router`, `server`, `database`, `endpoint`, `mobile`, `cloud`, `unknown` |
| 1.2.0 | los ocho y `web_app`, `library`, `iot_ot`, `os` |

- El valor sale del registro (`database_specific.vuln_sentinel.device_type`); la taxonomía, con su
  semántica y el orden (`unknown` al final), está en
  [`today-flow-1.x.md`](today-flow-1.x.md#130-tipo-de-equipo-de-doce-tipos-6). El motivo de la
  clasificación no se publica.
- **Sigue sin entrar en el nivel.** Es informativo, como en 1.1.0.
- **Un cliente 1.1.0 sigue leyendo un 1.2.0** si valida `device_type` con su enumeración de ocho:
  no puede, porque un 1.2.0 puede traer `os` donde él espera uno de los suyos. Es el único cambio
  de versión menor de este documento que un lector estricto nota. Filtre con una lista propia o
  trate cada valor que no conozca como `unknown`; no rechace la entrada. Los valores viejos no
  cambian de nombre.
- Las entradas publicadas antes de este cambio **conservan el suyo** (uno de los ocho) hasta que su
  CVE vuelva a cambiar: publish solo republica lo tocado. Un `latest.json` 1.2.0 puede mezclar los
  dos conjuntos de valores, y eso es correcto. Pruebas del esquema:
  `tests/test_schema_latest12.py`.

## Campos nuevos de cada `alerts[]`

| Campo | Tipo | Valores | De dónde sale (registro) | Para |
|---|---|---|---|---|
| `vendor` | cadena o `null` | patrón `^[a-z0-9][a-z0-9 ._+&/,()'-]{0,63}$` | `database_specific.vuln_sentinel.vendor` | filtro por fabricante |
| `product` | cadena o `null` | el mismo patrón | `database_specific.vuln_sentinel.product` | ficha, buscador |
| `device_type` | enumeración o `null` | 1.1.0: `firewall_vpn`, `router`, `server`, `database`, `endpoint`, `mobile`, `cloud`, `unknown`. 1.2.0: también `web_app`, `library`, `iot_ot`, `os` | `database_specific.vuln_sentinel.device_type` (`config/device-types.yaml`) | filtro por tipo |
| `cvss_score` | número 0–10 o `null` | un decimal | puntuación **base** del vector de `severity[0]` (`vs.feed.cvss`) | columna informativa |
| `kev_due_date` | `AAAA-MM-DD` o `null` | | `signals.kev.due_date` (dueDate de CISA) | plazo en la ficha |
| `first_alerted_at` | marca de tiempo o `null` | UTC, `Z` | primera entrada de `level_history` con nivel A, B o C | historia del nivel |
| `level_changed_at` | marca de tiempo o `null` | UTC, `Z` | última entrada de `level_history` al nivel actual | orden «lo último» |
| `withdrawn` | booleano | | `true` si el registro lleva `withdrawn` | aviso de retirada |
| `withdrawn_at` | marca de tiempo o `null` | UTC, `Z`; `null` si y solo si `withdrawn` es `false` | `withdrawn` del registro | aviso de retirada |

### Registro OSV: dos campos opcionales

| Campo | Regla |
|---|---|
| `database_specific.vuln_sentinel.vendor` | Primer nombre normalizable (`vs.feed.devices.normalize_name`): el de la CVE, el del primer producto que lo tenga o, como respaldo, el de KEV (`vendorProject`). Ausente si no hay. |
| `database_specific.vuln_sentinel.product` | La misma regla con el producto. |

Es la misma cadena que usa el documento del día (`vs.store._day_product`).

**Relleno (VS-RULES-2).** El job `publish` solo republica lo que se toca, así que una A antigua sin
hechos nuevos se quedaba con el registro anterior a VS-API-4 (`vendor`/`product` en `null`, como
CVE-2016-5195 el 30-11). Ahora `job_state` guarda la versión del formato del registro
(`RECORD_FORMAT`) y una huella de `config/device-types.yaml`. Si cambia cualquiera de las dos, la
primera ejecución republica **una vez** todas las CVE con nivel. Las que cambian dejan una entrada
`updated` en `all` y en `alerts` (sin cambio de nivel); las que no, ninguna.

### CVE retiradas

Opción (b) de VS-DATA-1 (decisión 2): una CVE con nivel que pasa a REJECTED **conserva el nivel**
y sigue en `latest.json` con `withdrawn: true` y `withdrawn_at`. Solo una persona la baja, con
`manual_set_level`, y la bajada queda en `level_history`. El cambio también entra en el índice de
alertas con tipo `withdrawn`.

## Ejemplo

Generado con el montaje sintético de `tests/test_feed.py` (CVE y fabricante ficticios). Una A
retirada:

```json
{
  "cvss_score": 9.8,
  "device_type": "server",
  "first_alerted_at": "2099-03-01T13:05:00Z",
  "id": "VS-CVE-2099-1013",
  "kev_due_date": "2099-03-22",
  "level": "A",
  "level_changed_at": "2099-03-01T13:05:00Z",
  "modified": "2099-03-01T15:05:00Z",
  "product": "exampled",
  "sha256": "acc6e74d5cac6c7b295b944ff50f74d4f3ddcca869659f68d6c5c2916e844fbf",
  "vendor": "examplesoft",
  "withdrawn": true,
  "withdrawn_at": "2099-03-01T15:05:00Z"
}
```

## Métrica V10: coherencia de A con KEV

En `/v1/metrics/daily.json`, una fila por día, métrica y dimensión. La calcula `job-daily`
(`vs.metrics.daily.kev_coherence`) con las consultas `kev_coherence_a` y `kev_coherence_kev` de
`docs/metrics/queries.sql`.

| Métrica | Dimensión | Valor | Definición |
|---|---|---|---|
| `kev_coherence.a_total` | — | recuento | A del día: la misma evaluación que `funnel.alerted:A` |
| `kev_coherence.a_in_kev` | — | recuento | de esas A, las que tienen señal `kev_cisa` antes del final del día |
| `kev_coherence.kev_total` | — | recuento | altas de KEV del día: primera señal `kev_cisa` observada ese día, sin ninguna de carga inicial |
| `kev_coherence.kev_not_a` | — | recuento | de esas altas, las que al final del día no han tenido nunca A |
| `kev_coherence.kev_not_a_cve` | CVE | 1 | la lista de las anteriores, una fila por CVE |
| `kev_coherence.lead_days` | CVE | días | por cada alta del día con A: `dateAdded` de KEV menos el día UTC de nuestra primera A. Positivo = la A llegó antes |
| `kev_coherence.lead_days_p50` | — | días | mediana de `lead_days` del día; no sale si no hay casos |
| `kev_coherence.lead_days_n` | — | recuento | número de casos de `lead_days` |

Reglas:

- Los recuentos salen siempre, también a 0: el número de casos se ve siempre.
- Para un periodo, la mediana se calcula con las filas `lead_days` de todos sus días, no con las
  medianas diarias.
- Sin `dateAdded` legible, la CVE cuenta en `kev_total` pero no en `lead_days`.
- KEV solo da la fecha (sin hora): la precisión de `lead_days` es de un día.
- Diferencia con `kev_lead.p50_minutes`: esa mide la primera B o C frente a la hora en que vimos
  la señal de KEV; V10 mide la primera **A** frente a la fecha de alta del catálogo. Sus casos
  salen en `kev_lead.n` ([`changes-1.x.md`](changes-1.x.md#métrica-v6-número-de-casos)).

Ejemplo: `/v1/metrics/daily.json?metric=kev_coherence.a_in_kev&metric=kev_coherence.a_total&from=…&to=…`.
