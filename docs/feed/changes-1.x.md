# Contrato del índice de cambios 1.x y de los casos de V6 (VS-API-5)

Para quien consume el feed por cambios y para el portal (bloque «Cambios desde ayer» de Hoy y
Transparencia). Cubre la versión **1.1.0** de `/v1/feed/{all|alerts}/changes` (cabeza, con cursor),
de `/v1/feed/{all|alerts}/changes/{AAAA-MM-DDTHH}.json` (horas selladas) y de sus `.jws`, y la
métrica `kev_lead.n` de `/v1/metrics/daily.json`.

Decisión: enmienda de [ADR-0019](../architecture/adr/0019-feed-completo-y-feed-de-alertas.md).
Esquemas: [`schema/changes-1.1.0.json`](../../schema/changes-1.1.0.json) y, para 1.0.0,
[`schema/feed-1.0.0.json`](../../schema/feed-1.0.0.json) (`$defs/changes_page`).

## Reglas

| Regla | Qué significa | Prueba |
|---|---|---|
| Cambio compatible | Solo se añade `types[]` a cada entrada. Nada se quita ni se renombra; `type` sigue siendo el tipo de más prioridad. | `test_1_1_only_adds_types_to_1_0` |
| Un cliente 1.0.0 sigue leyendo | Si acepta `schema_version` `1.x` e ignora campos desconocidos, valida un 1.1.0 tal cual. | `test_1_0_client_still_validates_1_1_pages` |
| El 1.0.0 estricto no basta | El esquema 1.0.0 fija la versión y cierra los objetos: un 1.1.0 no lo valida. | `test_strict_1_0_rejects_1_1_as_expected` |
| `types[0]` es `type` | Sin repetidos y en el orden de prioridad de los tipos. | `test_entry_rejects_inconsistent_types` |
| Del registro firmado | `types` son los `changes[]` del registro con ese `modified`. | `test_types_match_the_record_changes` |
| Horas ya selladas, intactas | Una hora cerrada solo con entradas anteriores a 1.1.0 sigue en `1.0.0`, sin `types` y con los mismos bytes y firma. | `test_sealed_hours_before_1_1_keep_their_bytes`, `test_change_types_through_the_database` |
| Firma igual | `job-publish` firma los bytes exactos de cada hora sellada (JWS detached, ADR-0008); la API los sirve tal cual. | `test_sealed_page_with_types_is_signed_over_its_exact_bytes` |

## Versión

| | 1.0.0 | 1.1.0 |
|---|---|---|
| `schema_version` de la cabeza | `"1.0.0"` | `"1.1.0"` siempre |
| `schema_version` de una hora sellada | `"1.0.0"` | `"1.1.0"` si alguna entrada lleva `types`; si no, `"1.0.0"` |
| Cabecera `X-VS-Schema` | `1.0.0` | `1.0.0` (la del feed; no cambia) |
| Campos por entrada | 5 | 5 + `types` |

## `types[]`

| Campo | Tipo | Valores | Cuándo falta |
|---|---|---|---|
| `types` | lista de cadenas, al menos una, sin repetir | los de `type`, en este orden: `new`, `withdrawn`, `level_up`, `kev_added`, `poc_added`, `fix_released`, `range_completed`, `epss_jump`, `updated` | en las entradas publicadas antes de 1.1.0: de esas solo se sabe `type` |

Cómo leerlo:

- Con `types`, la lista es completa: si no trae `kev_added`, ese cambio no fue una entrada en KEV.
- Sin `types`, usa `type` y no supongas nada más: puede haber tenido otros tipos.
- Durante la retención (30 días) conviven entradas con y sin `types` en la cabeza.

### Cómo se guarda

Sin migración. `feed_change.type` es texto y guarda los tipos separados por comas, el principal
primero (`level_up,kev_added`). `job_state` de `publish` guarda `types_since`, el `now` de la
primera ejecución con 1.1.0. Las filas con `modified` anterior salen sin `types`; la API lee el
mismo `types_since`, así que sirve los mismos bytes que firmó el job. `changes.by_type` cuenta cada
entrada por su tipo principal (`split_part(type, ',', 1)`), como antes.

## Ejemplo

Generado con el montaje sintético de `tests/test_feed.py` (CVE ficticia). La CVE entra en KEV y
sube de B a A en el mismo cambio:

```json
{
  "id": "VS-CVE-2099-1001",
  "level": "A",
  "modified": "2099-03-01T16:05:00Z",
  "sha256": "db9dc6b6eab6e48a797158e3d8b94d7c318942c44244253543343335c3a33a44",
  "type": "level_up",
  "types": ["level_up", "kev_added"]
}
```

## Métrica V6: número de casos

En `/v1/metrics/daily.json`, una fila por día. La calcula `job-daily` (`vs.metrics.daily.kev_lead`)
con la consulta `lead_over_kev` de `docs/metrics/queries.sql`.

| Métrica | Dimensión | Valor | Definición |
|---|---|---|---|
| `kev_lead.p50_minutes` | — | minutos | mediana del día de la ventaja de la primera B o C sobre la hora en que vimos la señal de KEV; no sale si no hay casos |
| `kev_lead.n` | — | recuento | número de casos del día; sale siempre, también a 0 |

- Para un periodo, el número de casos es la suma de `kev_lead.n`.
- Los días anteriores a VS-API-5 no tienen `kev_lead.n`: de esos solo se sabe si hubo algún caso.
- Diferencia con V10 (`kev_coherence.lead_days`): ver
  [`alerts-latest-1.x.md`](alerts-latest-1.x.md#métrica-v10-coherencia-de-a-con-kev).

Ejemplo: `/v1/metrics/daily.json?metric=kev_lead.n&metric=kev_lead.p50_minutes&from=…&to=…`.
