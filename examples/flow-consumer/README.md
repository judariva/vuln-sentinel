# Consumir el documento del día por tipo de equipo

Guía corta para quien consume `/v1/today/flow.json` y quiere saber **de qué tipo de equipo** es cada
CVE revisada. El contrato completo, con todos los campos, está en
[`docs/feed/today-flow-1.x.md`](../../docs/feed/today-flow-1.x.md); aquí solo lo de la taxonomía y un
ejemplo que se puede ejecutar.

`consumer.py` lee un `flow.json` ya descargado y lo resume por tipo. No necesita nada fuera de la
biblioteca estándar.

```sh
python examples/flow-consumer/consumer.py examples/flow-consumer/flow-1.3.0.json
```

## La taxonomía: doce tipos

Cerrada y en este orden (es el de `device_type_counts` y el de `vs.feed.devices.DEVICE_TYPES`). Los
cuatro últimos son nuevos desde el **1.3.0** y van **delante de `unknown`**.

| Tipo | Qué es | Ejemplos |
|---|---|---|
| `firewall_vpn` | cortafuegos, VPN, balanceadores y pasarelas de acceso remoto | FortiGate, BIG-IP, pfSense, ASA |
| `router` | routers, switches y puntos de acceso | Cisco IOS XE, Aruba, FortiSwitch |
| `server` | software de servidor e infraestructura que **no** es una aplicación web | Windows Server, Tomcat, nginx, Exchange, vCenter, NAS, copias de seguridad, gestión de equipos |
| `database` | gestores de bases de datos | MySQL, PostgreSQL, MongoDB, Oracle DB |
| `endpoint` | Windows de puesto, macOS, navegadores y programas de escritorio | Chrome, Firefox, Word, Photoshop, VS Code |
| `mobile` | Android, iOS, chips de móvil y aplicaciones de móvil | Android, iOS, Exynos |
| `cloud` | servicio gestionado por el proveedor y plataformas de contenedores | Kubernetes, Rancher, OpenStack |
| `web_app` | aplicación web que se instala uno mismo, CMS, y sus plugins, temas y extensiones | WordPress, Drupal, Joomla, Jenkins, plugins de WP |
| `library` | bibliotecas, frameworks, entornos de ejecución y herramientas de desarrollo | OpenSSL, lodash, una dependencia de PyPI, .NET, la JDK, acciones de CI |
| `iot_ot` | cámaras, grabadores, impresoras, teléfonos IP, domótica, equipos y programas industriales, sistemas embebidos | cámaras IP, DVR/NVR, impresoras de red, PLC |
| `os` | núcleos y distribuciones que van en cualquier equipo | Linux, RHEL, Debian, Ubuntu, FreeBSD |
| `unknown` | lo que la tabla no sitúa. **Se cuenta, no se oculta** | |

Cómo se decide, en una línea: por el **producto**, no por una palabra suelta. Categoría del producto
expuesto, par fabricante/producto exacto, CPE o purl o `target_sw`, familia del fabricante, una
palabra entera del nombre y, al final, el fabricante. Una palabra genérica (`web`, `mail`, `server`,
`switch`, `office`) nunca gana a una regla más concreta. El motivo de la clasificación no se publica.

**`device_type` no cambia el nivel.** Solo expone: el nivel sale de las reglas de siempre.

## Cada versión, lo que trae

`schema_version` decide qué se puede esperar del documento. Ninguna versión quita ni renombra nada:

| Versión | `device_type` | `device_type_counts` | Un lector de 1.1.0/1.2.0 |
|---|---|---|---|
| `1.0.0` | no existe | no existe | — |
| `1.1.0` | 8 tipos | las 8 claves | igual |
| `1.2.0` | 8 tipos | las 8 claves | igual |
| `1.3.0` | **12 tipos** | **las 12 claves** | valida: los cuatro nuevos y las cuatro claves nuevas, ignorados |

- En **1.3.0** `device_type_counts` lleva siempre los doce y ninguna otra clave; un documento
  1.3.0 al que le falte una no es válido.
- En **1.2.0 y anteriores** las claves son exactamente las ocho de entonces. `web_app`, `library`,
  `iot_ot` y `os` **no existen** en ellos: valen 0 porque ese documento no los distinguía, no
  porque no hubiera.
- Un documento antiguo ya firmado sigue validando con su esquema, que no se ha tocado.
- Un lector que ignora lo que no conoce (como el portal) lee un 1.3.0 sin cambiar una línea. Uno
  que cuenta claves a mano y espera ocho, no: por eso se mira `schema_version` antes.
- El registro OSV (`/v1/vulns/{id}.json`) lleva la misma taxonomía en
  `database_specific.vuln_sentinel.device_type`, con la versión de cabecera `X-VS-Schema` del
  registro (1.2.0 desde este cambio). Un registro publicado antes no lo tiene hasta que su CVE
  cambie.
- `alerts/latest.json` pasa a 1.2.0 por lo mismo: `device_type` admite los doce valores. Las
  entradas publicadas antes siguen con uno de los ocho. El índice de cambios (`changes`) **no**
  cambia: no lleva tipo de equipo, sigue en 1.1.0 (las horas selladas antes, en 1.0.0).

## Ejemplo comprobable

[`flow-1.3.0.json`](flow-1.3.0.json) es un documento 1.3.0 de ejemplo (día `2099-03-01`, CVE
ficticias) que valida con `schema/today-flow-1.3.0.json`. Tiene diez CVE revisadas y seis alertas:

```json
"counts": { "ingested": 10, "A": 3, "B": 2, "C": 1, "none": 4, "eligible": 9, "candidates": 6 },
"discard_counts": { "alerted": 6, "no_product": 1, "no_exploit_evidence": 1,
                    "not_eligible_baseline": 1, "not_eligible_old": 1, "rejected": 0, … },
"device_type_counts": { "firewall_vpn": 1, "router": 1, "server": 1, "database": 0,
                        "endpoint": 1, "mobile": 1, "cloud": 0, "web_app": 1,
                        "library": 1, "iot_ot": 1, "os": 1, "unknown": 1 }
```

La suma y el resultado esperado:

| Comprobación | Cuenta |
|---|---|
| `device_type_counts` suma | 1+1+1+0+1+1+0+1+1+1+1+1 = **10** = `counts.ingested` |
| `discard_counts` suma | **10** = `counts.ingested` |
| `counts.A+B+C+none` | 3+2+1+4 = **10** = `counts.ingested` |
| `discard_counts.alerted` | **6** = 3+2+1 |

Y lo que pinta `consumer.py` (salida literal, examinada en
`tests/test_examples_flow13.py::test_example_runs_and_sums`):

```text
Documento del día 1.3.0: 10 CVE revisadas, 6 alertas.

Revisadas por tipo:
  firewall_vpn       1  10,0 %
  router             1  10,0 %
  server             1  10,0 %
  database           0   0,0 %
  endpoint           1  10,0 %
  mobile             1  10,0 %
  cloud              0   0,0 %
  web_app            1  10,0 %
  library            1  10,0 %
  iot_ot             1  10,0 %
  os                 1  10,0 %
  unknown            1  10,0 %
  total             10

Alertas (A/B/C) por tipo, de las CVE que trae la lista:
  firewall_vpn A=0 B=1 C=0
  server       A=1 B=0 C=0
  web_app      A=1 B=0 C=0
  library      A=1 B=0 C=0
  iot_ot       A=0 B=1 C=0
  os           A=0 B=0 C=1
```

`--json` da el mismo resumen como objeto: `schema_version`, `ingested`, `device_type_counts`,
`alerted`, `alerts_by_device_type` y `alerts_complete`.

## Tres trampas al sumar

1. **El total de alertas es `discard_counts.alerted`, no `len(cves)`.** La lista va ordenada por
   nivel y se recorta (más de 2 000 CVE o más de 3 000 000 bytes canónicos: `complete: false`). El
   recuento por tipo siempre es del día entero; el desglose de alertas por tipo, solo de lo que se
   ve.
2. **El tipo que falta vale 0, y una clave de fuera no se pinta.** Un 1.3.0 que trae una clave que
   no es de los doce está roto; un 1.2.0 que trae `os` también.
3. **No mezcles `flow.json` con `/v1/metrics/daily.json`.** `flow.device_type_counts` cuenta las CVE
   revisadas del día según `flow.counts.ingested`; la métrica `ingested.by_device_type` cuenta lo
   mismo pero con el día entero cerrado. El histórico, de la métrica; el día en curso, del
   documento, y el de `flow.json` se corta en la hora de publicación.

## Referencias

- Contrato completo: [`docs/feed/today-flow-1.x.md`](../../docs/feed/today-flow-1.x.md).
- Esquemas: [`schema/today-flow-1.3.0.json`](../../schema/today-flow-1.3.0.json); el `1.2.0`, el
  `1.1.0` y el `1.0.0` se quedan como estaban.
- Registro y alertas: [`record-1.x.md`](../../docs/feed/record-1.x.md),
  [`alerts-latest-1.x.md`](../../docs/feed/alerts-latest-1.x.md) y
  [`changes-1.x.md`](../../docs/feed/changes-1.x.md).
- Verificar la firma antes de usar el documento: [`examples/verify/`](../verify/).
