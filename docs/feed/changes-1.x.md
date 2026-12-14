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
| `kid` = huella (hecho operativo, VS-BRAND-1) | Las horas nuevas se firman con `kid` = huella RFC 7638 de la clave. Las ya selladas conservan su `kid` anterior (`example-2026-01`), sus bytes y su firma; el JWKS publica la misma clave con los dos `kid`. Misma clave, misma huella: ver [`keys.md`](keys.md). | `test_sealed_hours_keep_their_kid_and_bytes` |

## Versión

| | 1.0.0 | 1.1.0 |
|---|---|---|
| `schema_version` de la cabeza | `"1.0.0"` | `"1.1.0"` siempre |
| `schema_version` de una hora sellada | `"1.0.0"` | `"1.1.0"` si alguna entrada lleva `types`; si no, `"1.0.0"` |
| Cabecera `X-VS-Schema` | `1.0.0` | `1.1.0` (registro extendido; ADR-0038) |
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

Migración aditiva `0005` (VS-API-5B):

| Columna de `feed_change` | Tipo | Qué lleva |
|---|---|---|
| `type` | `text` | un solo valor, el de más prioridad, como en 1.0.0 |
| `types` | `text[]`, nullable | la lista completa, con `type` el primero; NULL en las filas anteriores a `0005` |

- `types` NULL se lee como `[type]`. En el JSON la entrada sale **sin** `types`, como se firmó.
  Así las horas ya selladas conservan sus bytes y su firma.
- Una API anterior a `0005` no lee `types` y sigue con `type`: se puede desplegar la API y los jobs
  por separado, y volver atrás sin tocar datos.
- `changes.by_type` cuenta cada entrada por `type`, como antes.
- Despliegue: la migración `0005` va antes que la API y los jobs nuevos.

| Prueba | Qué comprueba |
|---|---|
| `test_types_round_trip_through_the_columns` | `type` + `types` ida y vuelta; NULL sale sin `types` |
| `test_type_column_is_what_a_1_0_api_reads` | `type` es siempre un solo tipo válido de 1.0.0 |
| `test_legacy_rows_restore_to_the_same_1_0_bytes` | filas con `types` NULL dan las mismas horas 1.0.0 |
| `test_migration_0005_adds_types_without_touching_old_rows` | la migración es aditiva y reversible (PostgreSQL) |
| `test_migration_matches_model` | migración y modelo no divergen (PostgreSQL) |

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

## Cursor fuera de la retención: `410` y snapshot índice (VS-SNAPSHOT-2)

Un `since` más antiguo que la retención (30 días) da `410` con `error` = `gone` y `snapshot`: el
enlace a `/v1/feed/all/snapshot/{AAAA-MM-DD}.zip`, el **último snapshot que existe** (sin ninguno,
el de ayer). Es un zip con el índice firmado de los registros publicados al cierre de ese día, sin
los registros. Para ponerte al día: bajas el índice, pides cada `/v1/vulns/{id}.json` que te falte
o haya cambiado y sigues este índice de cambios con `since` = `cursor` del manifiesto.

Contrato completo y pruebas: [`snapshot-1.x.md`](snapshot-1.x.md).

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
