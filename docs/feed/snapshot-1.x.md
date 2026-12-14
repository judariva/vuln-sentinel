# Contrato del snapshot índice 1.x (VS-SNAPSHOT-2)

Para quien consume el feed por cambios y se ha quedado atrás más de la retención (30 días). Cubre
`/v1/feed/all/snapshot/{AAAA-MM-DD}.zip`, su `.jws` y el `manifest.json` que va dentro.

Decisión: enmienda de [ADR-0019](../architecture/adr/0019-feed-completo-y-feed-de-alertas.md) §5.
Esquema: [`schema/snapshot-index-1.0.0.json`](../../schema/snapshot-index-1.0.0.json).

## Qué es

El snapshot del día D es un zip con **un solo fichero**, `manifest.json`: los registros del feed
`all` publicados al cierre de D (la medianoche UTC siguiente), con cualquier nivel, también
`none`, y **sin los registros**. El zip completo,
con los registros, sigue previsto con J-9.

«Publicados al cierre» es lo que dejaron las ejecuciones de publicación que **empezaron** antes de
la medianoche. `modified` crece 1 µs por registro dentro de una ejecución, así que una que empieza
justo antes puede dar a sus últimos registros un `modified` unos microsegundos posterior a
`closed_at`. Esos registros van en el índice, y `cursor` puede ser posterior a `closed_at`.

| Campo | Tipo | Qué lleva |
|---|---|---|
| `schema_version` | `"1.0.0"` | versión de este manifiesto |
| `kind` | `"snapshot_index"` | |
| `feed` | `"all"` | |
| `day` | `AAAA-MM-DD` | día UTC del snapshot |
| `closed_at` | marca de tiempo UTC | cierre del día: la medianoche siguiente |
| `cursor` | cursor o `null` | `(modified, id)` del registro más reciente del índice; `null` si está vacío |
| `count` | entero | número de registros |
| `records[]` | lista, ordenada por `id` | `id`, `modified`, `level` (`A`, `B`, `C`, `none`) y `sha256` de cada registro |

`sha256` es el hash de los bytes del registro al cierre: el `ETag` de `/v1/vulns/{id}.json`
mientras el registro no cambie.

## Cómo te pones al día

1. Un cursor más antiguo que la retención recibe `410`; su campo `snapshot` enlaza el último
   snapshot que existe y no ha caducado.
2. Baja el zip y su `.jws`. Verifica la firma sobre los **bytes del zip** con el JWKS
   (`/.well-known/vuln-sentinel/keys.json`), como el resto del feed (ADR-0008).
3. Para cada `records[]` que no tengas o cuyo `sha256` no coincida con el tuyo, pide
   `/v1/vulns/{id}.json` (o `If-None-Match` con tu `sha256` entre comillas, como el `ETag`).
4. Sigue el índice de cambios con `since` = `cursor`. Lo que cambió después del cierre llega ahí,
   con su `sha256`.
5. Si `cursor` es `null`, o si `since=cursor` vuelve a dar `410` (nada publicado en 30 días), pide
   el índice **sin** `since`: empieza en el horizonte de la retención, que es anterior al cierre de
   cualquier snapshot que exista, y no hay cambios entre `cursor` y el cierre.

Coste para el cliente: una petición por registro que le falte o haya cambiado. Los registros llevan
`ETag`; con `If-None-Match`, los que no cambiaron dan `304`.

## Reglas

| Regla | Qué significa | Prueba |
|---|---|---|
| Del 410 a algo que existe | El enlace lleva al último snapshot que existe y no ha caducado; sin ninguno, al de ayer (`404`). Sin ninguno solo pasa antes del primer cierre que publish pudo congelar (el primer día de un despliegue sobre un feed que ya publica) o con publish parado más de 7 días. | `test_the_410_link_leads_to_a_signed_index_of_what_vulns_serves`, `test_the_410_points_to_the_last_snapshot_that_exists`, `test_without_any_snapshot_the_410_keeps_yesterday`, `test_the_first_publish_leaves_a_snapshot_for_the_410` |
| Coincide con `/v1/vulns` | Cada `sha256` del índice es el hash de lo que sirve `/v1/vulns/{id}.json`. | `test_the_410_link_leads_to_a_signed_index_of_what_vulns_serves` |
| Índice + cambios = estado actual | Con un snapshot que exista, más el feed de cambios desde su `cursor`, el cliente queda igual que `/v1/vulns`, también con cambios después del cierre. | `test_replaying_from_the_cursor_gives_only_what_changed_after_the_close`, `test_snapshot_index_through_the_database` (PostgreSQL) |
| Lo publicado al cierre | Entra todo lo que publicaron las ejecuciones que empezaron antes de `closed_at`, también lo que cae unos µs después. | `test_a_run_started_before_midnight_is_whole_in_the_index`, `test_the_manifest_is_what_was_frozen` |
| Caducidad | A los 7 días del cierre, `404` en origen y fuera del enlace del `410`, aunque publish no haya corrido para borrarlo. Una caché intermedia puede seguir sirviéndolo (es `immutable`): son los mismos bytes firmados del cierre de ese día. | `test_an_expired_snapshot_is_neither_served_nor_linked`, `test_snapshot_index_through_the_database` |
| Determinista | Mismo contenido, mismos bytes: orden por `id`, JSON canónico, fecha del zip fija al día, atributos fijos. | `test_two_generations_give_the_same_bytes`, `test_the_zip_has_only_the_manifest_with_fixed_metadata` |
| Firma fuera del zip | ES256 no es determinista: la firma va en `.zip.jws` y el zip no cambia. | `test_the_410_link_leads_to_a_signed_index_of_what_vulns_serves` |
| Sin firma, no se sirve | Un snapshot guardado sin firma da `404`. | `test_a_snapshot_without_its_signature_is_not_served` |
| Inmutable | `200` con `ETag` = SHA-256 del zip y `Cache-Control: public, max-age=31536000, immutable`; `304` con `If-None-Match`. | `test_etag_gives_304` |
| Errores | Día sin snapshot, `404`; fecha mal formada, `400`. Los dos con `no-store`. | `test_missing_or_malformed_day` |

## Cómo se genera y se guarda

| Qué | Cómo |
|---|---|
| Cuándo | En la **primera ejecución de `job-publish` tras la medianoche UTC** (si la anterior empezó antes de esa medianoche), o en cualquiera mientras nada se haya publicado desde el cierre. La primera ejecución de todas genera el de ayer, vacío. Nunca rehace uno que existe. No hay job nuevo. |
| Qué congela | `feed_record` entero **antes** de publicar nada en esa ejecución: `id`, `modified`, `level` y `sha256`, sin el cuerpo. |
| Firma | La del job (ADR-0026: la API no tiene clave), en la misma transacción que el feed. |
| Dónde | Una fila en `feed_signature` con su cuerpo (`path` = la ruta del zip). Sin migración: la tabla ya tiene `body` y `expires_at`. |
| Retención | 7 días tras el cierre (`expires_at`). La API deja de servirlo y de enlazarlo en ese momento; el paso de publicación borra la fila. |
| Lectura en la API | Bajo demanda. No entra en lo que `DbFeed` carga en memoria; de los snapshots solo carga qué días existen. Cada réplica guarda en memoria **el último** que leyó, con su `ETag` de la fila, y lee de uno en uno. |
| Publicación parada | Si el job no corre unos días, la primera ejecución genera solo el snapshot de ayer, con lo publicado (que no cambió). Los días intermedios no tienen snapshot: no se pueden reconstruir. |

Por qué 7 días: el `410` enlaza el último que existe, así que basta uno; los otros seis cubren un
publicador parado unos días sin que el enlace deje de llevar a algo.

## Tamaño

Medido el 2026-12-14 con `build_manifest` + `pack` (registros sintéticos: ids, fechas y hashes
aleatorios, el 3 % con nivel).

| Registros | `manifest.json` | zip | Por registro | Tiempo de generación |
|---|---|---|---|---|
| 3 (montaje de `tests/test_feed.py`) | 652 B | 452 B | — | — |
| 100.000 | 15,9 MB | 5,6 MB | 56 B | 7,7 s |
| 300.000 | 47,9 MB | 16,7 MB | 56 B | 18,1 s |

Con 7 días guardados y 300.000 registros, `feed_signature` crece unos 117 MB. El `sha256` es
aleatorio y no se comprime: es más de la mitad del zip.
