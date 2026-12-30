# Contrato del documento del día 1.x y de los datos nuevos para el portal (VS-API-2)

Para quien pinta el portal (VS-FRONT-5). Cubre lo que añade la versión **1.1.0** de
`/v1/today/flow.json` (y `/v1/days/{AAAA-MM-DD}/flow.json`), los campos nuevos del registro OSV
(`/v1/vulns/{id}.json`) y las métricas nuevas de `/v1/metrics/daily.json`.

Reglas de todo lo de aquí:

- **Cambio compatible.** Solo se añaden campos. Nada se quita ni se renombra. Un documento 1.1.0 sin
  los campos nuevos es exactamente un 1.0.0 (lo prueba
  `tests/test_today_flow.py::test_web_fixture_is_the_generated_document_seen_as_1_0` contra el
  fixture 1.0.0 del portal).
- **En 1.1.0 los campos nuevos son obligatorios** (`required` del esquema 1.1.0): todo documento
  1.1.0 los lleva. Un documento con `schema_version: "1.1.0"` sin ellos no es válido. Lo que
  garantiza la compatibilidad es que **un lector de 1.0.0 sigue validando un documento 1.1.0**:
  los obligatorios de 1.0.0 siguen ahí con el mismo tipo, y lo nuevo se ignora
  (`test_1_0_readers_still_validate_1_1_documents` y
  `test_1_1_required_is_1_0_required_plus_the_new_fields`). Las propiedades opcionales son las del
  registro OSV, no las de `flow`.
- **Firmado y determinista.** Lo genera y firma `job-publish` (ADR-0026, ADR-0029); la API lo sirve
  tal cual con su `.jws`. Mismos datos, mismos bytes.
- **Solo exposición.** Ningún campo cambia ni contradice el nivel: se derivan de lo que ya
  decidieron las reglas (`vs.rules`) o de un dato guardado.
- **Lista blanca.** Cada cadena es de una enumeración cerrada o tiene patrón. Nunca URL, host,
  texto del error, texto del modelo ni de terceros.
- **`null` es «no hay dato».** Nunca un 0 ni una cadena vacía por defecto.

Esquemas: [`schema/today-flow-1.3.0.json`](../../schema/today-flow-1.3.0.json) (el
[`1.2.0`](../../schema/today-flow-1.2.0.json), el [`1.1.0`](../../schema/today-flow-1.1.0.json) y el
[`1.0.0`](../../schema/today-flow-1.0.0.json) se quedan como estaban) y
[`schema/feed-1.0.0.json`](../../schema/feed-1.0.0.json) (propiedades opcionales nuevas). Decisión:
enmiendas 1.1.0, 1.2.0 y 1.3.0 de
[ADR-0029](../architecture/adr/0029-documento-publico-del-dia.md).

## Versión

`schema_version` del documento pasa a `"1.1.0"`, desde VS-DATA-3B a `"1.2.0"` y, con la taxonomía
de doce tipos, a `"1.3.0"` (abajo). El portal en `main` acepta cualquier `1.x` y no mira campos que
no conoce (`web/src/engine/contract.ts`), así que el documento nuevo no le rompe. La cabecera
`X-VS-Schema` es la del registro del feed (`1.2.0` desde la taxonomía de doce tipos).

### 1.2.0: `cves[].withdrawn` (D3-4)

Esquema [`schema/today-flow-1.2.0.json`](../../schema/today-flow-1.2.0.json) = 1.1.0 más un campo
obligatorio en cada CVE. El `1.1.0` se queda.

| Campo | Tipo | De dónde sale | Para |
|---|---|---|---|
| `withdrawn` | booleano | `vulnerability.withdrawn_at` guardado (`CveOfDay.withdrawn`): la CVE está retirada (REJECTED en el CVE Program) | restar las retiradas con nivel de las cifras de alertas con novedad hoy |

- **No cambian `counts` ni `discard_reason`.** Una retirada conserva su `level_final` hasta que una
  persona lo baje, así que cuenta en `counts.A`/`B`/`C` y su `discard_reason` es `alerted` (el
  esquema obliga a `alerted` cuando hay nivel). Una retirada sin nivel es `rejected`, como en 1.1.0.
- **Quien pinta resta.** El portal quita de A, B y C las CVE con `withdrawn: true` y nivel
  (`web/src/lib/today.ts`, `withdrawnOfFlow`, la única puerta: pulso, listas y gráficos usan la
  misma) y las cuenta como retiradas. Lo decide `schema_version`: con un documento 1.1.0 no resta
  nada y las cifras quedan como en 1.1.0. Con 1.2.0 compara cada nivel con su `counts`: si la lista
  trae **todas** las CVE de ese nivel, la resta es exacta. Si no (las con nivel van primero, así que
  solo pasa con más de 2 000 o con el tope de bytes), resta las retiradas que ve y pinta A, B, C y
  las alertas con novedad hoy como «como mucho n», con un aviso: las que faltan en la lista pueden
  estar retiradas (VS-DATA-3C). Nunca resta más que `counts` de un nivel ni inventa cuáles están
  retiradas. Un documento 1.2.0 con alguna CVE sin `withdrawn` booleano no es válido: el portal lo
  trata como sin documento.
- **`complete`.** También es `false` si `cves` supera `MAX_CVES_BYTES` (3 000 000 bytes canónicos,
  `src/vs/feed/today.py`), no solo con más de 2 000 CVE. La descripción del esquema 1.2.0 lo dice.
- **Compatibilidad.** Un lector de 1.0.0 o de 1.1.0 que ignora lo que no conoce (campos nuevos y
  `schema_version`, como el portal) valida un documento 1.2.0. Con el esquema estricto no: su
  `const` de versión y sus objetos cerrados lo rechazan
  (`tests/test_today_flow.py::test_older_readers_still_validate_1_2_documents`), y 1.2.0 solo añade
  `withdrawn` (`test_1_2_only_adds_withdrawn_to_1_1`). El portal sigue leyendo documentos 1.1.0
  (el de ayer, el día del despliegue).

### 1.3.0: tipo de equipo de doce tipos (§6)

Esquema [`schema/today-flow-1.3.0.json`](../../schema/today-flow-1.3.0.json) = 1.2.0 con
**una sola diferencia**: la enumeración de `cves[].device_type` y las claves de
`device_type_counts` pasan de ocho a **doce**. Nada más cambia: `withdrawn`, `discard_reason`,
`counts` y todo lo demás se quedan como en 1.2.0. Los esquemas 1.0.0, 1.1.0 y 1.2.0 no se tocan, y
los documentos ya firmados con ellos siguen validando.

La taxonomía es cerrada y tiene este orden (el de `vs.feed.devices.DEVICE_TYPES`):

| | Tipo | Qué es |
|---|---|---|
| 1 | `firewall_vpn` | cortafuegos, VPN, balanceadores y pasarelas de acceso remoto |
| 2 | `router` | routers, switches y puntos de acceso |
| 3 | `server` | software de servidor e infraestructura que **no** es una aplicación web: Windows Server, Tomcat, nginx, Exchange, vCenter, NAS, copias, gestión de equipos |
| 4 | `database` | gestores de bases de datos |
| 5 | `endpoint` | Windows de puesto, macOS, navegadores y programas de escritorio |
| 6 | `mobile` | Android, iOS, chips de móvil y aplicaciones de móvil |
| 7 | `cloud` | servicio gestionado por el proveedor y plataformas de contenedores |
| 8 | `web_app` | **nuevo.** Aplicación web que se instala uno mismo, CMS, y sus plugins, temas y extensiones |
| 9 | `library` | **nuevo.** Bibliotecas, frameworks, entornos de ejecución y herramientas de desarrollo |
| 10 | `iot_ot` | **nuevo.** Cámaras, grabadores, impresoras, teléfonos IP, domótica, equipos y programas industriales, sistemas embebidos |
| 11 | `os` | **nuevo.** Núcleos y distribuciones que van en cualquier equipo (Linux, RHEL, Debian, FreeBSD) |
| 12 | `unknown` | lo que la tabla no sitúa. **Se cuenta, no se oculta** |

Los cuatro nuevos van **delante de `unknown`**, y `unknown` sigue siendo el último.

- **`device_type_counts` son las doce claves, todas.** En un 1.3.0 con `required` de las doce y
  `additionalProperties: false`: un documento 1.3.0 al que le falte una no es válido, y una clave
  que no sea de los doce tampoco. La suma sigue siendo `counts.ingested` de todas las CVE del día
  (aunque `cves[]` vaya recortado). Antes este número se confundía con «servidores»: ahora lo que
  era un plugin de WordPress cuenta en `web_app`, una dependencia de PyPI en `library` y un Linux
  en `os`, y `server` queda para el software de servidor de verdad.
- **Qué cambia de tipo.** Las reglas son las de §1–§3 del encargo, con la misma tabla
  `config/device-types.yaml`. Los productos que antes salían `server` por ser una aplicación web
  instalable, o `unknown` por ser una biblioteca o el núcleo de Linux, cambian de tipo. El detalle
  y la medición están en `ALCANCE.md` y en la medición del encargo (`MEDIDA.md`, punto 7).
- **Se decide por el producto, no por una palabra suelta.** Categoría del producto expuesto, par
  exacto, CPE o purl o `target_sw`, familia del fabricante, palabra entera del producto y, al
  final, fabricante. Una palabra genérica (`web`, `mail`, `server`, `switch`, `office`) nunca gana a
  una regla más concreta. El motivo de la clasificación (`classify_rule`) **no se publica**.
- **`device_type` no cambia el nivel.** Sigue sin entrar en las reglas ni en el nivel: solo expone.
- **Compatibilidad.** Un lector de 1.0.0, 1.1.0 o 1.2.0 que ignora lo que no conoce (campos,
  `schema_version` y claves nuevas, como el portal) valida un documento 1.3.0. Con el esquema
  estricto no: su `const` de versión y los objetos cerrados lo rechazan. Un lector que cuenta las
  claves de `device_type_counts` a mano y espera ocho **sí** se rompe: tiene que mirar
  `schema_version` o, mejor, tratar cada clave que no conoce como 0. Un documento 1.2.0 o anterior
  no lleva los cuatro tipos nuevos: se dan por 0 porque esa versión no los distinguía, no porque no
  hubiera.
- **Los demás documentos del feed.** El registro OSV estrena la misma enumeración con la cabecera
  `X-VS-Schema` del registro en `1.2.0` (ver [`record-1.x.md`](record-1.x.md)), `alerts/latest.json`
  pasa a su `1.2.0` (ver [`alerts-latest-1.x.md`](alerts-latest-1.x.md)) y el índice de cambios
  **no** cambia: no lleva tipo de equipo y sigue en `1.1.0` (las horas selladas antes, en `1.0.0`;
  ver [`changes-1.x.md`](changes-1.x.md)).

Ejemplo completo y ejecutable, con la suma y el resultado esperado:
[`examples/flow-consumer/`](../../examples/flow-consumer/). Pruebas del esquema:
`tests/test_schema_flow13.py`.

## `/v1/today/flow.json` 1.1.0: campos nuevos

### En la raíz

| Campo | Tipo | Valores | De dónde sale | Para |
|---|---|---|---|---|
| `discard_counts` | objeto de recuentos | una clave por cada `discard_reason` (abajo), todas presentes | `cves[].discard_reason` de **todas** las CVE del día, aunque `cves` vaya recortado (`complete: false`). La suma es `counts.ingested`. | D |
| `device_type_counts` | objeto de recuentos | una clave por cada `device_type` (abajo), todas presentes: **ocho** en 1.1.0 y 1.2.0, **doce** desde 1.3.0 | `cves[].device_type` de todas las CVE del día. La suma es `counts.ingested`. `unknown` se cuenta, no se oculta. | plano de equipos, P |
| `source_runs` | lista (≤ 1 000) | objetos `source_run` (abajo), por `started_at` | cada fila de `source_run` que empezó en el día; si hay más de 1 000, las últimas | J |

### En cada `cves[]`

| Campo | Tipo | Valores | De dónde sale | Para |
|---|---|---|---|---|
| `discard_reason` | enumeración | `alerted`, `rejected`, `not_eligible_baseline`, `not_eligible_old`, `no_product`, `not_exposed`, `no_impact`, `no_exploit_evidence`, `other` | evaluación de reglas del día (`day_evaluation`) y nivel publicado. Ver la tabla de motivos. | D, A, O, F |
| `cvss_version` | enumeración o `null` | `2.0`, `3.0`, `3.1`, `4.0` | prefijo del vector guardado en `vulnerability.cvss_vector` | I |
| `cvss_score` | número 0–10, un decimal, o `null` | | puntuación **base** calculada desde ese vector (`vs.feed.cvss`). `null` si no hay vector o no se puede leer. | I |
| `epss` | número 0–1 o `null` | | `epss` de la última señal EPSS guardada de la CVE (por `score_date`) | I |
| `epss_date` | `AAAA-MM-DD` o `null` | | `score_date` de esa señal. `epss` y `epss_date` van los dos o ninguno. | I |
| `vendor` | cadena normalizada o `null` | patrón `^[a-z0-9][a-z0-9 ._+&/,()'-]{0,63}$` | `vulnerability.vendor` o, si falta, el del primer `affected_product` que lo tenga | L, G, Q |
| `product` | cadena normalizada o `null` | el mismo patrón | igual que `vendor` | L, G, Q |
| `device_type` | enumeración | `firewall_vpn`, `router`, `server`, `database`, `endpoint`, `mobile`, `cloud`, `unknown` | `vs.feed.devices` con `config/device-types.yaml` (ver abajo) | plano de equipos, L, P, tarjetas |

#### Motivos de descarte (`discard_reason`)

Se comprueban en este orden (el de PLAN §5 y `assess`); gana el primero:

| Valor | Cuándo |
|---|---|
| `alerted` | `level_final` es A, B o C. **Si y solo si**: el esquema lo exige (`if/then`). |
| `rejected` | la CVE está retirada (REJECTED en el CVE Program). |
| `not_eligible_baseline` | §5.1: la evaluación del día no es elegible y la CVE se vio en la carga inicial (ADR-0012). |
| `not_eligible_old` | §5.1: no es elegible, no es de la carga inicial: publicada hace más de N días y sin señal nueva que suba el nivel. |
| `no_product` | §5.2: elegible, pero la CVE no dice ningún producto (ni fabricante/producto, ni CPE, ni purl). |
| `not_exposed` | §5.2: elegible, su producto no está en la lista de expuestos de uso masivo. |
| `no_impact` | §5.2 y ADR-0013: producto expuesto, impacto `other` (p. ej. solo DoS). |
| `no_exploit_evidence` | §5.2/§5.3: expuesto e impacto mínimo, sin exploit público funcional y no es RCE sin autenticación. |
| `other` | las reglas dieron nivel pero el publicado es `none`. No debería darse: se cuenta, no se inventa un motivo. |

#### Cómo leer `rules` cuando la evaluación del día no es elegible (VS-RULES-2)

`rules` es la evaluación del día que cuenta en el embudo (`day_evaluation`), no el nivel que
tendrían las reglas. Si esa evaluación no es elegible, `rules.level` es `none` **por definición**
(§9), aunque la CVE siga en A. Es el caso de una A antigua a la que llega un dato nuevo que no
cambia su nivel (un PoC, el EPSS, una actualización de cvelistV5):

```json
"rules": { "eligible": false, "exposed": false, "impact_class": "rce", "level": "none", "reason": [], … },
"level_final": "A", "decided_by": "rules", "discard_reason": "alerted"
```

Es coherente: `level_final` es el publicado, que no baja solo, y `decided_by` dice quién lo fijó.
El portal lo pinta como «heredado» (`web/src/lib/live.ts`). `exposed: false` tampoco contradice la
A: la regla A no exige producto expuesto (PLAN §5.2). Desde la migración 0004 la base de datos
guarda además `rule_evaluation.computed_level`, lo que dan las reglas con todo lo visto; no se
publica en 1.1.0. El barrido de A cuya última evaluación es `none` está en
`scripts/audit_inherited_levels.py`.

#### Normalización de `vendor` y `product`

Minúsculas, sin acentos (NFKD), los caracteres fuera de `a-z 0-9 espacio . _ + & / , ( ) ' -` pasan
a espacio, sin espacios repetidos ni al principio. Los marcadores vacíos de CVE 5 (`n/a`,
`unknown`, `unspecified`, `-`…) y los nombres de más de 64 caracteres son `null`.

Ejemplos: `"  Palo   Alto  Networks "` → `"palo alto networks"`; `"F5, Inc."` → `"f5, inc."`;
`"Électricité"` → `"electricite"`; `"n/a"` → `null`.

#### `device_type`

Desde 1.3.0, doce tipos (la tabla de arriba). Se decide **por el producto**, no por una palabra
suelta, y gana la primera fase que casa:

1. Si el producto está en `config/exposed-products.yaml` (la misma lista que usan las reglas), su
   categoría manda: `vpn`, `firewall`, `load-balancer` y `remote-access` →
   `firewall_vpn`; `identity`, `file-transfer`, `mail`, `web-proxy`, `cicd` e `hypervisor` → `server`.
2. Si no, las reglas de [`config/device-types.yaml`](../../config/device-types.yaml), en este orden:
   par fabricante/producto exacto (primero los de este fichero y después los de
   [`config/device-products.yaml`](../../config/device-products.yaml)); prefijo CPE, `purl` o
   `target_sw`; familia de producto del fabricante; colección de la que sale el paquete (p. ej.
   `https://wordpress.org/plugins`); palabra entera del producto; fabricante; patrón del nombre
   (`...cms`, `...-sdk`); y, como último recurso, el tipo de fallo: un XSS o una inyección SQL en
   un producto que nada más sitúa se cuenta como `web_app`.
3. Una palabra **genérica** (`web`, `mail`, `server`, `switch`, `office`, `for`…) nunca gana a una
   regla más concreta.
4. Si nada casa, `unknown`. Sigue siendo honesto: lo que corre en cualquier tipo de equipo o no se
   puede situar no se adivina. Con la tabla ampliada baja, no sube.

En 1.1.0 y 1.2.0 el orden era más corto (categoría, CPE/`target_sw`/par/fabricante/palabra) y solo
había ocho tipos: una aplicación web instalable salía `server` y una biblioteca o el núcleo de
Linux, `unknown`.

Medida con los datos de los tests: 18 de 48 productos (37,5 %) quedan en `unknown`
(`tests/test_devices.py::test_unknown_share_on_test_data_is_at_most_60_percent`). Sobre datos
reales (30-12-2026), con una tabla que no incluía los productos de las dos muestras etiquetadas. Los
patrones de nombre se ajustaron con otro conjunto, pero conociendo ya esas muestras: el acierto es
algo optimista.

| Muestra | `unknown` | Acierto cuando da un tipo |
|---|---|---|
| Un día entero de cvelistV5 (22-12-2026, 3.105 CVE) | 13,6 % | — |
| 130 productos que la tabla no había visto, etiquetados a mano | 48,5 % | 97 % (65 de 67) |
| 240 productos (KEV y recientes), etiquetados a mano | 0 % en KEV, 42,3 % en recientes | 97 % (179 de 185) |

El 0 % de KEV es por construcción: la tabla recorre el catálogo entero. La segunda fila es la que
dice cómo se comporta con un producto nuevo: casi la mitad queda en `unknown` hasta que entra en la
tabla. Las etiquetas a mano de las dos muestras se añadieron a la tabla después de medir, así que
repetir la medición con ellas ya no dice nada.

La tabla no se rellena sola. Para ampliarla se añade el par a `config/device-products.yaml`; no
cambia ningún documento ya firmado.

#### CVSS

`vs.feed.cvss` calcula la puntuación base: 2.0 y 3.x con las ecuaciones de la especificación (cada
3.x con su `Roundup`), y 4.0 con el port del calculador de referencia de FIRST
([cvss-v4-calculator](https://github.com/FIRSTdotorg/cvss-v4-calculator), commit `c5b0d409ae9f`,
BSD-2-Clause). El conector de cvelistV5 prefiere el vector 4.0 si el CNA lo da, así que muchas CVE
nuevas salen con `cvss_version: "4.0"`.

**Solo base.** Si el vector trae métricas que no son base, no cuentan: en 3.x las temporales (`E`,
`RL`, `RC`) y las ambientales (`CR/IR/AR`, `M*`); en 4.0 la amenaza (`E`), los requisitos
(`CR/IR/AR`), las modificadas (`M*`) y las suplementarias. En 4.0 es la puntuación **CVSS-B** de
FIRST: esas métricas se tratan como `X` (sin definir). Ejemplo:
`CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N` da 9,3, y con `/E:U` o con
`/MAV:P` sigue dando 9,3. Un valor fuera de su lista sí invalida el vector (`null`).

**Test cruzado del front:** [`tests/fixtures/cvss/vectors.json`](../../tests/fixtures/cvss/vectors.json)
lleva vectores con su puntuación y su procedencia (`fixture`: `baseScore` publicado en un registro
CNA de los fixtures; `spec`: ejemplo de la especificación; `macrovector`: valor de la tabla de
FIRST sin interpolar; `port`: solo lo da el port; `base-only`: lleva métricas que no son base y
puntúa igual que sin ellas). Si el portal calcula la puntuación, tiene que dar
lo mismo con ese fichero. Lo más simple es no calcularla y usar `cvss_score`.

### `source_run`

| Campo | Tipo | Valores |
|---|---|---|
| `source` | nombre de conector | patrón `^[a-z0-9][a-z0-9_-]{0,39}$` |
| `started_at` | marca de tiempo | |
| `finished_at` | marca de tiempo o `null` | `null` si falta o es anterior a `started_at` |
| `status` | enumeración | `ok`, `partial`, `unknown` |
| `items_seen` | entero ≥ 0 | registros leídos |
| `items_new` | entero ≥ 0 | registros nuevos guardados (o anotados con su CVE aún desconocida) |
| `error_class` | enumeración o `null` | `null` si `status` es `ok`; si no, `network`, `http`, `rate_limited`, `stale`, `incomplete`, `parse`, `license`, `source` u `other` |

`error_class` sale del tipo de excepción que guarda `vs.sources.run` y, para `SourceError`, del
principio del mensaje de `vs.sources.http` (`HTTP 503` → `http`; `HTTP 429`/`403` →
`rate_limited`; `timeout` → `network`; JSON o fecha no válidos → `parse`). **El texto del error
nunca sale** (puede llevar URL internas).

### Ejemplo (recortado)

El documento completo de ejemplo, generado por el test, está en
[`tests/fixtures/today-flow/today-flow-1.2.0.json`](../../tests/fixtures/today-flow/today-flow-1.2.0.json)
(1.2.0: el de 1.1.0 más `withdrawn` en cada CVE).

```json
{
  "schema_version": "1.1.0",
  "discard_counts": { "alerted": 2, "rejected": 0, "not_eligible_baseline": 1, "not_eligible_old": 0,
                      "no_product": 0, "not_exposed": 0, "no_impact": 0, "no_exploit_evidence": 0, "other": 0 },
  "device_type_counts": { "firewall_vpn": 1, "router": 1, "server": 1, "database": 0, "endpoint": 0,
                          "mobile": 0, "cloud": 0, "unknown": 0 },
  "source_runs": [
    { "source": "ghsa", "started_at": "2099-01-15T09:00:00Z", "finished_at": "2099-01-15T09:01:00Z",
      "status": "unknown", "items_seen": 0, "items_new": 0, "error_class": "http" }
  ],
  "cves": [
    { "id": "VS-CVE-2099-0101", "level_final": "B", "discard_reason": "alerted",
      "cvss_version": "4.0", "cvss_score": 9.2, "epss": 0.07, "epss_date": "2099-01-14",
      "vendor": "tunnelcorp", "product": "tunnelgate", "device_type": "firewall_vpn" }
  ]
}
```

El mismo documento en 1.3.0 lleva las cuatro claves nuevas en `device_type_counts` (`web_app`,
`library`, `iot_ot`, `os`, todas presentes y delante de `unknown`) y `cves[].device_type` puede ser
cualquiera de los doce. Un ejemplo completo, de un día entero y con la suma comprobada, está en
[`examples/flow-consumer/flow-1.3.0.json`](../../examples/flow-consumer/flow-1.3.0.json).

## Registro OSV (`/v1/vulns/{id}.json`): campos nuevos, opcionales

Van en `database_specific.vuln_sentinel`. Un registro publicado antes de este cambio no los tiene
hasta que su CVE vuelva a cambiar (publish solo republica lo tocado): el portal tiene que tratarlos
como opcionales.

| Campo | Tipo | Cuándo está | De dónde sale | Para |
|---|---|---|---|---|
| `device_type` | enumeración (la de arriba) | siempre en los registros que publica `job-publish` desde este cambio | lo mismo que `cves[].device_type`, con todos los productos de la CVE | plano de equipos, tarjetas |
| `signals.kev.due_date` | `AAAA-MM-DD` | solo si `signals.kev.cisa` es `true` y KEV da un `dueDate` que existe en el calendario (`2099-02-30` se omite, como si faltara) | el `dueDate` del catálogo CISA KEV (conector `cisa_kev`) | H |
| `signals.fix.first_fixed_version` | cadena | junto con `first_fixed_at` | el primer `fixed` del primer registro de producto que lo trajo | H |
| `signals.fix.first_fixed_at` | marca de tiempo | solo si esa fuente da fecha | **fecha del aviso que trae el arreglo**: `source_published_at` de ese registro (ver abajo) | H |

Desde la taxonomía de doce tipos, `device_type` admite los doce valores en los registros nuevos
(versión de cabecera del registro `1.2.0`; ver [`record-1.x.md`](record-1.x.md)). Los registros ya
publicados con ocho siguen con los suyos.

`signals.fix.available` y `signals.fix.versions` no cambian.

**`first_fixed_at` es la fecha del aviso que trae el arreglo**, no la del arreglo. Rotúlalo así en
el gráfico H. Ninguna fuente da cuándo se añadió una versión corregida a un aviso ni cuándo la
lanzó el fabricante:

| Fuente | De dónde sale la fecha | Fecha mejor que se descartó |
|---|---|---|
| GHSA | `published_at` del aviso | `updated_at`: cambia con cualquier edición del aviso, no solo con el arreglo. `first_patched_version` no lleva fecha. |
| OSV | `published` del registro (o `modified` si falta) | `modified`: igual, cualquier edición. Los `events` de los rangos no llevan fecha. |
| cvelistV5 | `dateUpdated` del contenedor del CNA (o `datePublished`) | No hay fecha por versión. |

Consecuencia: si el arreglo se añadió al aviso días después de publicarlo, `first_fixed_at` es
**anterior** a la disponibilidad real del arreglo. No se inventa una fecha mejor.

## `/v1/metrics/daily.json`: métricas nuevas

Filas de `metric_daily` como las demás (`day`, `metric`, `dimension`, `value`), las calcula
`job-daily`:

| Métrica | Dimensión | Valor | Para |
|---|---|---|---|
| `alerts.by_vendor` | `<nivel>:<fabricante normalizado>`, p. ej. `B:fortinet`; `<nivel>:unknown` sin fabricante | CVE alertadas ese día | Q |
| `alerts.by_device_type` | `<nivel>:<device_type>`, p. ej. `A:firewall_vpn` | CVE alertadas ese día | P |

Cuentan **las mismas CVE que `funnel.alerted`** (consulta `alerted_cves` de
`docs/metrics/queries.sql`, la misma evaluación del día): por nivel, la suma de cada desglose es
`funnel.alerted` de ese nivel. El nivel va antes del primer `:`; el fabricante normalizado nunca
lleva `:`.

Se piden como cualquier métrica: `/v1/metrics/daily.json?metric=alerts.by_vendor&from=…&to=…`.

### `ingested.by_device_type` (VS-API-3): la capa de abajo del radar P

| Métrica | Dimensión | Valor | Para |
|---|---|---|---|
| `ingested.by_device_type` | `<device_type>`, p. ej. `server`; también `unknown` | avisos revisados ese día | P |

- Cuenta **las mismas CVE que `flow.counts.ingested`** del documento de ese día: sale de
  `vs.store.load_day` y `vs.feed.today.device_type_counts`, el mismo código que da
  `device_type_counts` en `flow.json`. Su suma es `flow.counts.ingested`, **no** `funnel.ingested`
  (ver «Los números del día» abajo).
- Lleva solo los tipos con algún aviso, como los otros desgloses; un tipo que falta vale 0.
- `unknown` se cuenta, no se oculta. Con los ocho tipos de 1.1.0 fue el 50,6 % de 16 006 CVE reales
  de ~30 días (`scripts/measure_device_types.py`); con los doce, ver la tabla de `device_type`.
- La dimensión no lleva nivel: las alertas por nivel siguen en `alerts.by_device_type`. El radar P
  pinta las dos capas: lo revisado (`ingested.by_device_type`) y lo que alertó
  (`alerts.by_device_type`).
- Se calcula con el día entero (`[00:00, 24:00)` UTC). El `flow.json` de hoy se corta en la hora
  de publicación, así que hasta el cierre del día los dos números pueden diferir en lo llegado
  después; el de ayer cuadra.

## Fixture del portal (`tests/portal_fixture.py`)

- La cabeza del índice (`/v1/feed/{feed}/changes`) lleva `modified` y `sources`, como la publica
  `job-publish`: seis fuentes en `ok` (GHSA cae a media mañana y vuelve).
- Los registros OSV llevan `device_type`, `kev.due_date` cuando aplica y `fix.first_fixed_*`.
- Las métricas sintéticas llevan `alerts.by_vendor` y `alerts.by_device_type`, coherentes con
  `funnel.alerted`.
- **Con `--flow`** sirve `/v1/today/flow.json` y `/v1/days/2099-03-01/flow.json` 1.1.0 firmados,
  generados con el mismo código que producción a partir del motor de reglas en memoria. **Sin
  `--flow` siguen en 404**, porque la prueba de humo del portal en `main` comprueba «En vivo sin
  documento del día». VS-FRONT-5 añade `--flow` al `webServer` de Playwright cuando cambie esa
  prueba.
- Con `--volume N` los productos de las CVE `none` son ficticios y variados (`VPN Gateway`,
  `Edge Router`, `Example Database`…; dos no casan la tabla y salen `unknown`).

## Los números del día: `flow.json` frente al embudo de métricas

Hay dos recuentos del día con nombres parecidos. No cuentan lo mismo y **no tienen por qué
cuadrar**. Ninguno está mal: responden a preguntas distintas.

| Número | Qué cuenta | Fuente |
|---|---|---|
| `flow.counts.ingested` | CVE con **algún hecho nuevo guardado hoy** (sin contar EPSS) que tienen evaluación de reglas hoy. Incluye las de **carga inicial** y las que **llegaron otro día** y hoy reciben un hecho nuevo (un producto, una señal). | `vs.store.load_day` |
| `flow.discard_counts.alerted` | De esas, las que tienen **nivel final guardado** A, B o C (`alert.level`), aunque ese nivel se decidiera ayer. Es lo mismo que `counts.A + counts.B + counts.C`. | `vs.store.load_day`, `vs.feed.today` |
| `funnel.ingested` (métricas) | Vulnerabilidades **observadas por primera vez hoy** (`vulnerability.observed_at`) que **no** son de carga inicial. | `docs/metrics/queries.sql`, `funnel_daily` |
| `funnel.alerted` (métricas) | CVE cuya **evaluación de hoy** (`day_evaluation`) dio A, B o C. Una CVE que sigue en B desde ayer y hoy se evalúa a `none` no suma. | `funnel_daily`, `alerted_cves` |

Por tanto:

- `flow.counts.ingested` − `funnel.ingested` = CVE de carga inicial con hecho hoy + CVE de otros
  días con hecho nuevo hoy (− CVE observadas hoy sin hecho guardado ni evaluación, si las hubiera).
- `flow.discard_counts.alerted` − `funnel.alerted` = CVE que hoy salen con un nivel decidido otro
  día (o subido por la IA o por Juan) y cuya evaluación de reglas de hoy no lo da.

Lo fija `tests/test_db.py::test_flow_and_funnel_differ_by_baseline_and_yesterday_level`: una CVE de
carga inicial, una con nivel B de ayer y una A nueva dan `flow` 3 ingeridas y 2 avisos, y embudo 1
y 1.

**Regla para el front: usa solo `flow.json`** para lo de hoy.

- «CVE revisadas hoy» (total del día) = `counts.ingested`; su desglose, `discard_counts`, que suma lo
  mismo.
- «Alertas con novedad hoy» = `discard_counts.alerted`, y la lista son las `cves[]` con `level_final` distinto
  de `none` (las primeras de la lista, que va ordenada por nivel; si `complete` es `false`, el
  número sigue siendo `discard_counts.alerted`, no la longitud de la lista).
- No mezcles en la misma pantalla un número de `flow.json` con uno de `/v1/metrics/daily.json`.
  El embudo es para las series históricas (gráficos por día), no para el día en curso.

## Lo que el front ya puede consumir

Desde que se fusione este cambio y corra `job-publish`:

- `flow.json`: `discard_counts`, `device_type_counts`, `source_runs[]` y, por CVE,
  `discard_reason`, `cvss_version`, `cvss_score`, `epss`, `epss_date`, `vendor`, `product`,
  `device_type`. Desde el 1.3.0, `device_type_counts` y `device_type` llevan los doce tipos.
- Registro OSV: `device_type`, `signals.kev.due_date`, `signals.fix.first_fixed_version` y
  `signals.fix.first_fixed_at` (opcionales).
- Métricas: `alerts.by_vendor`, `alerts.by_device_type` e `ingested.by_device_type` (desde la
  primera ejecución de `job-daily` tras el despliegue; los días anteriores no las tienen salvo que
  se recalculen con `python -m vs.jobs.daily AAAA-MM-DD`). `ingested.by_device_type` no necesita
  migración: es una fila más de `metric_daily`.
