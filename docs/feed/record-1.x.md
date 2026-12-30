# Registro OSV extendido 1.x: marca disputada y tipo de equipo

El registro `/v1/vulns/{id}.json` conserva el esquema OSV `1.9.2`. La extensión
`database_specific.vuln_sentinel` pasa a la versión menor `1.2.0` de la cabecera `X-VS-Schema` (la
de 1.1.0 llevaba `disputed`). Su esquema es [`feed-1.2.0.json`](../../schema/feed-1.2.0.json); los
anteriores [`feed-1.1.0.json`](../../schema/feed-1.1.0.json) y
[`feed-1.0.0.json`](../../schema/feed-1.0.0.json) quedan disponibles para datos ya publicados, que no
se reescriben.

## `disputed` (1.1.0)

El campo opcional `disputed: true` significa que el CNA etiquetó la CVE como disputada. Su
ausencia equivale a «sin esa etiqueta conocida», no a una validación de la CVE. Es informativo:
el nivel y sus reglas no cambian. El portal muestra «Disputada por el CNA» y «Disputed by CNA»
en la ficha y en «En vivo» cuando dispone del registro firmado.

El cambio es aditivo. Un lector 1.x que ignora campos desconocidos sigue leyendo todos los
campos anteriores. La prueba de contrato valida el registro nuevo con el esquema 1.1.0 y su
proyección sin `disputed` con el esquema 1.0.0.

## `device_type`: de ocho a doce tipos (1.2.0)

`database_specific.vuln_sentinel.device_type` (opcional; lo lleva todo registro que publique
`job-publish` desde este cambio) pasa de ocho a doce valores. Es la misma taxonomía cerrada del
documento del día: ver
[`today-flow-1.x.md`](today-flow-1.x.md#130-tipo-de-equipo-de-doce-tipos-6).

| Versión | `device_type` admite |
|---|---|
| 1.1.0 | `firewall_vpn`, `router`, `server`, `database`, `endpoint`, `mobile`, `cloud`, `unknown` |
| 1.2.0 | los ocho y `web_app`, `library`, `iot_ot`, `os` (delante de `unknown`) |

- **Aditivo y menor.** Solo se amplía la enumeración. Nada se quita, se renombra ni se vuelve
  obligatorio; el campo sigue siendo opcional y su ausencia sigue significando «no está».
- `device_type` es informativo y **no entra en el nivel**, igual que en 1.1.0.
- **Un lector 1.1.0 sigue leyendo un 1.2.0** si ignora campos desconocidos, con una excepción: si
  valida `device_type` contra la enumeración de ocho, un registro con `os` puede no pasar. Trate
  cada valor que no conozca como `unknown`; no descarte el registro.
- Los registros publicados antes **conservan la versión de su cabecera**, su `device_type` de ocho
  y sus bytes: publish solo republica lo que se toca. El relleno por cambio de formato
  (`RECORD_FORMAT` y la huella de `config/device-types.yaml`, en
  [`alerts-latest-1.x.md`](alerts-latest-1.x.md)) es lo que hace que las CVE con nivel vuelvan a
  publicarse una vez con la taxonomía nueva.

| Regla | Prueba |
|---|---|
| `disputed` (1.1.0) | El registro nuevo valida con el esquema 1.1.0 y su proyección sin `disputed` con el 1.0.0 | `tests/test_feed.py` (`test_record_content`, `test_records_validate_own_schema`) |
| `device_type` de doce (1.2.0) | Solo se amplía la enumeración: los ocho valores de 1.1.0 siguen valiendo y los nuevos, también; el campo sigue siendo opcional | `tests/test_schema_feed12.py`, `tests/test_schema_latest12.py` |
