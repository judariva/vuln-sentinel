# Registro OSV extendido 1.x: marca disputada

El registro `/v1/vulns/{id}.json` conserva el esquema OSV `1.9.2`. La extensión
`database_specific.vuln_sentinel` pasa a la versión menor `1.1.0` de la cabecera
`X-VS-Schema`. Su esquema es [`feed-1.1.0.json`](../../schema/feed-1.1.0.json); el anterior
[`feed-1.0.0.json`](../../schema/feed-1.0.0.json) queda disponible para datos ya publicados.

El campo opcional `disputed: true` significa que el CNA etiquetó la CVE como disputada. Su
ausencia equivale a «sin esa etiqueta conocida», no a una validación de la CVE. Es informativo:
el nivel y sus reglas no cambian. El portal muestra «Disputada por el CNA» y «Disputed by CNA»
en la ficha y en «En vivo» cuando dispone del registro firmado.

El cambio es aditivo. Un lector 1.x que ignora campos desconocidos sigue leyendo todos los
campos anteriores. La prueba de contrato valida el registro nuevo con el esquema 1.1.0 y su
proyección sin `disputed` con el esquema 1.0.0.
