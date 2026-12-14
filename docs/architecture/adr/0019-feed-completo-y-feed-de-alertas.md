---
adr: "0019"
titulo: Feed completo de CVE y feed de alertas
estado: aceptado
fecha: 2026-11-25
afecta: [CMP-002, CMP-003, CMP-005, CMP-011, CMP-016]
sustituye: null
---

## Contexto

El feed solo publicaba alertas activas. Una CVE nueva de un producto fuera de las categorías
expuestas nunca llegaba al consumidor, aunque la tuviera en su inventario (decisión de Juan sobre
P-10).

## Decisión

Dos feeds sobre el mismo modelo:
- **`/v1/feed/all/…`**: todas las CVE nuevas o cambiadas, normalizadas en OSV, con productos y
  rangos y con su nivel (`A`, `B`, `C` o `none`). Se publican a los ~5 min de verlas.
- **`/v1/feed/alerts/…`**: solo A, B y C. Es lo que despierta a alguien.

Las listas `exposed-products` y `trusted-exploit-authors` **solo deciden la urgencia**, no qué entra
en el feed.

### Volumen (medido el 2026-11-25)

- **CVE nuevas al día:** media 587, mediana 521, pico 2.077.
- **CVE modificadas al día:** media 2.140, pico 6.426.

Medido en `deltaLog.json` de cvelistV5, del 26-10 al 25-11-2026
([fuente](https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json)). En 2026
van más de 100.000 CVE a 13-11 ([The Register](https://www.theregister.com/a/5309882)).

Un registro OSV ocupa entre 2,6 y 61,6 KB; la mediana estimada es de ~5 KB (~1,6 KB en gzip). Fuente:
`api.osv.dev/v1/vulns/{id}` para 4 casos reales.

| Formato | Día medio | Día pico | 30 días |
|---|---|---|---|
| Índice de cambios (~150 B por entrada) | ~0,4 MB | ~1,3 MB | ~12 MB |
| Registros completos | ~13 MB | ~45 MB | ~400 MB |

### Diseño

1. **`changes` lleva solo el índice**: `id`, `modified`, `level`, `type` y `sha256`. Cada registro se
   sirve en `/v1/vulns/{id}.json` con un ETag igual a su hash.
2. **Cursor opaco** (`since=<modified>,<id>`), con orden estable y un límite de 1.000 entradas por
   página (máximo 5.000).
3. **Páginas selladas por hora** (`/v1/feed/all/changes/2026-11-25T15.json`), inmutables y con
   `Cache-Control: public, max-age=31536000, immutable`. Solo la página en curso («head») lleva un
   TTL de 60 s.
4. **Retención de `changes`: 30 días.** Un cursor más antiguo recibe un `410` con el enlace al
   snapshot.
5. **Snapshot diario completo** (zip por ecosistema, como el `all.zip` de OSV) en **Cloudflare R2**
   (CMP-016). R2 no cobra la salida de datos y su plan gratuito incluye 10 GB. Las páginas selladas
   también se escriben en R2. La API solo sirve la página «head» y los registros individuales.
   *Hasta J-9, un snapshot «índice»: ver la enmienda VS-SNAPSHOT-2 al final.*
6. Cada documento lleva su firma JWS detached, como en ADR-0008. En el snapshot se firma el
   manifiesto con los hashes, no cada fichero. *En el snapshot índice se firman los bytes del zip
   (enmienda VS-SNAPSHOT-2).*

## Alternativas descartadas

- Meter los registros completos en `changes`: hasta 45 MB al día y páginas que no se pueden cachear.
- Publicar solo las alertas: el consumidor pierde CVE de su inventario (el problema de partida).

## Consecuencias

- La base de datos guarda todas las CVE, no solo las candidatas. Con unos 220.000 registros al año,
  32 GB sobran durante años.
- El job de publicación escribe en R2. Necesita un token de R2 limitado al bucket, guardado en Key
  Vault (G-15).
- Nueva métrica: CVE en el feed completo frente a CVE alertadas.
- Nueva prueba: una CVE de un producto que no está en ninguna lista aparece en `all` con
  `level: none` antes de 10 minutos.

## Evidencia

Medidas del 2026-11-25 citadas arriba. Tamaño máximo de objeto en la caché de Cloudflare: SIN
VERIFICAR (con páginas de ~150 KB no debería importar).

## Enmienda: `alerts/latest.json` 1.1.0, CVE retiradas y V10 (2026-11-30, VS-API-4)

**Contexto.** La página Alertas del portal (decisión 3 del mapa de páginas) filtra por tipo de
equipo y fabricante, y la ficha enseña el plazo de KEV y la historia del nivel. `latest.json`
1.0.0 solo da `id`, `modified`, `level` y `sha256`: el portal tendría que pedir cada registro.
Además, una CVE en A que pasa a REJECTED seguía en `latest.json` sin ninguna marca (VS-REV-1), y
Transparencia pide la coherencia de A con KEV (V10).

**Decisión.**

1. `latest.json` pasa a `schema_version` `1.1.0`, esquema nuevo `schema/alerts-latest-1.1.0.json`;
   el `1.0.0` de `schema/feed-1.0.0.json` queda como estaba. Cada entrada **añade** `vendor`,
   `product`, `device_type`, `cvss_score`, `kev_due_date`, `first_alerted_at`, `level_changed_at`,
   `withdrawn` y `withdrawn_at`, obligatorios en 1.1.0 y con `null` si no hay dato. Nada se quita
   ni se renombra. La cabecera `X-VS-Schema` sigue siendo la del feed (`1.0.0`).
2. Cada campo nuevo sale **solo del registro firmado** de la CVE. Así la entrada es la misma
   cuando el registro se acaba de publicar y cuando el job lo carga de la base de datos. Por eso
   el registro gana `database_specific.vuln_sentinel.vendor` y `product`, opcionales: el respaldo
   de KEV (VS-DATA-1) no queda en ningún otro campo del registro.
3. **CVE retirada:** opción (b) de VS-DATA-1. El nivel no se toca; la entrada lleva
   `withdrawn: true` y `withdrawn_at`. La bajada sigue siendo un acto humano registrado
   (`manual_set_level`). Pendiente de confirmación de Juan antes de fusionar.
4. **V10** en `metric_daily`, con nombres `kev_coherence.*` (contrato en
   `docs/feed/alerts-latest-1.x.md`): A del día en KEV, altas de KEV del día que no salieron A
   (con la lista) y la ventaja en días de nuestra primera A sobre la fecha de alta en KEV, con su
   mediana y el número de casos.

**Alternativas descartadas.**

- *Versión 2.0.0:* rompe a los clientes 1.0.0 sin necesidad; solo se añade.
- *Calcular `vendor` en `latest.json` desde `affected[]`:* las CVE antiguas en A llegan con
  `affected` en `n/a` y saldrían sin fabricante justo las que más importan.
- *Guardar los campos aparte del registro:* dos fuentes de verdad; tras `restore` podrían no
  cuadrar con el registro que firma la misma ejecución.
- *Bajar la CVE retirada a `none` de forma automática (opción a) o sacarla de `latest.json`
  (opción c):* la primera rompe que solo una persona baja un nivel; la segunda esconde el cambio al
  cliente.

**Consecuencias.**

- La primera vez que se vuelve a publicar una CVE con fabricante o producto, su registro cambia
  (entra `vendor`/`product`) y sale como `updated` en `all`. Las no tocadas siguen sin esos campos
  hasta su siguiente cambio; su entrada de `latest.json` lleva `null` mientras tanto.
- Los clientes deben aceptar `1.x` e ignorar campos desconocidos. El esquema 1.0.0 estricto
  (versión fija, objetos cerrados) no valida un 1.1.0; un lector tolerante sí
  (`tests/test_alerts_latest.py`).

## Enmienda: índice de cambios 1.1.0 con `types[]` y casos de V6 (2026-11-30, VS-API-5)

**Contexto.** Cada entrada del índice llevaba un solo tipo, el de más prioridad. Una CVE que entra
en KEV y sube a A salía solo como `level_up`: para saber si había entrado en KEV, el portal leía
la ficha de cada CVE de la ventana. Y V6 (`kev_lead.p50_minutes`) no decía cuántos casos tenía.

**Decisión.**

1. Las páginas del índice pasan a `schema_version` `1.1.0`, esquema nuevo
   `schema/changes-1.1.0.json`. Cada entrada **añade** `types[]`: todos los tipos del cambio, en
   orden de prioridad, con `type` el primero. `type` no cambia. Contrato:
   `docs/feed/changes-1.x.md`.
2. **Migración aditiva `0005`** (VS-API-5B): columna `feed_change.types`, `text[]` nullable, sin
   relleno. `type` sigue llevando un solo valor, el de más prioridad; `types`, la lista completa.
   Las filas anteriores quedan en NULL, se leen como `[type]` y salen sin `types`: no se sabe qué
   otros tipos tuvieron.
3. **Las horas ya selladas no cambian.** Una hora cerrada solo con entradas anteriores sigue en
   1.0.0, con sus bytes y su firma. La cabeza va siempre en 1.1.0.
4. **V6** publica `kev_lead.n`, el número de casos del día, siempre (también 0), como
   `kev_coherence.lead_days_n`.

**Alternativas descartadas.**

- *Tipos separados por comas en `type`, sin migración* (primera versión de VS-API-5): mete un
  dato compuesto en una columna de texto, obliga a desplegar la API y los jobs a la vez y deja la
  vuelta atrás con un `UPDATE` a mano. Con la columna nueva, una API anterior sigue leyendo `type`.
- *Rehacer `types` de las entradas antiguas desde el registro (`changes[]`):* cambiaría los bytes
  de horas ya selladas y firmadas, que la caché sirve como inmutables.
- *Una entrada `kev_added` aparte:* serían dos entradas del mismo cambio, y el índice exige
  `(modified, id)` único. Además resuelve solo un caso.

**Consecuencias.**

- Durante la retención (30 días) conviven entradas con y sin `types`. El cliente usa `types` si
  está y, si no, `type`.
- `changes.by_type` sigue contando cada entrada por su tipo principal (`type`), sin cambios.
- El despliegue necesita la migración `0005` antes que la API y los jobs nuevos. No hace falta
  desplegarlos a la vez: una API anterior ignora la columna.

## Enmienda: §5, snapshot «índice» mientras no haya almacenamiento (2026-12-14, VS-SNAPSHOT-2)

**Contexto.** El `410` de un cursor fuera de la retención enlaza
`/v1/feed/all/snapshot/{fecha}.zip`, y nada lo generaba ni lo servía. El zip completo de §5 necesita
almacenamiento nuevo: R2 está bloqueado (P-18) y su rediseño es J-9. Hasta entonces, un cliente con
más de 30 días de retraso no tenía cómo resincronizar.

**Decisión** (Juan, 2026-12-14, opción 4 de VS-SNAPSHOT-1).

1. El snapshot del día D es un zip con un solo fichero, `manifest.json`: `id`, `modified`, `level`
   y `sha256` de cada registro publicado en el feed `all` al cierre de D, **sin los registros**. Esquema
   `schema/snapshot-index-1.0.0.json`; contrato `docs/feed/snapshot-1.x.md`.
2. **Cómo resincroniza un cliente atrasado:** baja el índice, pide cada `/v1/vulns/{id}.json` que
   le falte o haya cambiado y repite el índice de cambios desde el `cursor` del manifiesto.
3. Lo genera `job-publish` en su primera ejecución tras la medianoche UTC, con `feed_record` antes
   de publicar nada. Zip determinista; la firma (JWS detached, §6 y ADR-0008) va aparte, en
   `.zip.jws`. La API no la genera ni la firma (ADR-0026): sirve lo que guardó publish.
   *VS-SNAPSHOT-3:* el índice de D lleva todo lo publicado por las ejecuciones que **empezaron**
   antes del cierre, aunque su `modified` lo pase en microsegundos. La primera ejecución de publish
   (sin registros) genera ya el de ayer, vacío.
4. Se guarda en `feed_signature` con su cuerpo, sin migración ni infra nueva. La API lo lee bajo
   demanda, fuera de lo que `DbFeed` carga en memoria, y guarda solo el último leído. Retención:
   7 días tras el cierre. *VS-SNAPSHOT-3:* la API aplica la caducidad por su cuenta; no depende de
   que publish corra y lo borre.
5. El `410` enlaza el último snapshot que existe y no ha caducado, no siempre el de ayer.
6. **El zip completo por ecosistema (§5 original) sigue previsto con J-9**, en R2 o Blob. Este
   índice no lo sustituye: le quita la urgencia.

**Alternativas descartadas.** Las opciones 1 y 2 de VS-SNAPSHOT-1 (R2 o Blob) exigen infra nueva y
el gate de plataforma: quedan para J-9. La 3 (zip completo en una tabla de PostgreSQL) mete cientos
de MB por día en la BD y en sus copias. La 5 (quitar el enlace) es un cambio incompatible del error
y deja sin salida al cliente atrasado.

**Consecuencias.**

- El cliente atrasado hace una petición a `/v1/vulns` por registro que le falte o haya cambiado.
- Tamaño medido: ~56 B por registro en el zip; 16,7 MB con 300.000 registros. Con 7 días,
  `feed_signature` crece unos 117 MB.
- Un día en que el job no corrió no tiene snapshot: el índice de un día pasado no se puede
  reconstruir, porque `feed_record` solo guarda el último registro.
- En un despliegue sobre un feed que ya publica, hasta la primera medianoche no hay ningún
  snapshot y el `410` enlaza el de ayer, que da `404`: el cierre de ayer ya no se puede
  reconstruir si hoy se publicó algo. Lo mismo pasa con publish parado más de 7 días: todos los
  snapshots han caducado.
