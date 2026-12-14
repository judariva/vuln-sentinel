---
adr: "0029"
titulo: Documento público y firmado del día (/v1/today/flow.json) para la escena de Hoy
estado: propuesto
fecha: 2026-11-28
afecta: [CMP-001, CMP-002, CMP-005, CMP-008, THR-011, THR-012, THR-021, CTL-001, CTL-002, CTL-003, CTL-004, CTL-011, CTL-012, CTL-014, CTL-016, CTL-022, CTL-023, CTL-028]
sustituye: null
---

## Contexto

La escena de Hoy (ADR-0028) tiene que enseñar el camino real de cada CVE del día y el estado de cada
control **a partir de datos**, nunca de un guion. Lo que la API pública sirve hoy no basta:

| Dato | ¿Lo sirve la API hoy? | Dónde |
|---|---|---|
| Salud de cada fuente (`status`, `since`) | Sí | Cabeza del índice `changes` (sin firma en Azure, ADR-0026) |
| Nivel, motivos e historial de cada CVE | Sí, de una en una | `/v1/vulns/{id}.json` |
| Respuesta de cada regla (elegible, expuesto, impacto, regla de exploit) | No | `rule_evaluation` |
| Si investigó el agente, con qué resultado y qué bloquearon sus controles | Solo `ai.used` | `ai_call` |
| Bajadas bloqueadas y coste del día | Agregados de días cerrados | `/v1/metrics/daily.json` |
| Estado del vigilante externo | No | Corre fuera de Azure (PLAN §11) y no escribe en el producto |

Pedir cada registro para reconstruir el día son cientos de peticiones y sigue sin dar las reglas ni
el agente. Hace falta un documento del día.

## Decisión

`job-publish` genera, guarda y **firma** (ADR-0026 (a): la API no tiene la clave) un documento
público por día, `/v1/today/flow.json`, y la API lo sirve tal cual con su `.jws`. Se regenera en cada
ejecución de publish. Se guarda con su cuerpo en `feed_signature`, como `alerts/latest.json`, porque
depende del reloj de publish.

**Retención:** el día en curso y el anterior (`/v1/today/flow.json` y
`/v1/days/{AAAA-MM-DD}/flow.json`). Los días cerrados ya tienen el resumen diario.

### Contenido (borrador del contrato)

```json
{
  "schema_version": "1.0.0",
  "kind": "today-flow",
  "day": "2026-11-28",
  "generated_at": "…",
  "complete": true,
  "counts": { "ingested": 0, "eligible": 0, "candidates": 0, "A": 0, "B": 0, "C": 0, "none": 0 },
  "sources": [ { "name": "…", "status": "OK|UNKNOWN", "since": "…", "runs": 0, "unknown_windows": [["…","…"]] } ],
  "cves": [ {
    "id": "VS-CVE-…",
    "source": "…",
    "source_published_at": "…", "observed_at": "…",
    "rules": { "eligible": true, "exposed": true, "impact_class": "…", "exploit_rule": "…", "level": "B",
               "reason": ["…"], "rules_version": "…", "evaluated_at": "…" },
    "agent": null,
    "level_final": "B", "decided_by": "rules|ai",
    "published_at": "…", "sha256": "…"
  } ],
  "in_progress": [ { "id": "VS-CVE-…", "phase": "queue|agent", "since": "…", "steps_so_far": 0 } ],
  "publish_runs": [ { "at": "…", "documents": 0 } ],
  "agent_day": { "investigations": 0, "cost_usd": 0.0, "cap_usd": 1.5, "blocked_downgrades": 0 },
  "controls": [ { "id": "CTL-012", "state": "active|blocked|degraded|planned", "events": 0, "evidence": "…" } ]
}
```

`agent`, cuando investigó, es un **resumen público** sacado de `ai_call` y de su `dossier`:

| Campo | De dónde | Control que demuestra |
|---|---|---|
| `steps`, `max_steps` | `dossier.steps`, configuración | CTL-006 |
| `fetched` por tipo (código, aviso, registro), solo el número | `dossier.fetched` | CTL-004, CTL-005 |
| `blocked_urls`, `denied_tools` (números) | `dossier` | CTL-004, CTL-003 |
| `claims_accepted`, `claims_rejected` | `dossier.claims`, `rejected_claims` | CTL-002 |
| `proposed`, `final`, `blocked_downgrade` | `ai_call` | CTL-001 |
| `blocked_impact_inflation`, `e5` (resultado, sin el código) | `dossier` | CTL-022, CTL-028 |
| `status` (`ok`, `rejected`, `needs_human`), `reason` y `duration_s` | `ai_call`, `dossier`, trazas | CTL-006, CTL-022 |
| `started_at`, `finished_at` | `ai_call.at` y trazas | — |
| `trace`: una entrada por paso con `tool` (`fetch_url` o `submit_dossier`), `doc_kind` (`record`, `advisory`, `code`, `other`) y `result` (`ok`, `blocked`, `unavailable`) | `dossier.fetched`, `blocked_urls`, `denied_tools`; el tipo lo calcula publish por el host (registro CVE, aviso del CNA, repositorio de código) | CTL-003, CTL-004 |
| `citations_rejected_by_reason`: número por motivo (`not_found`, `too_short`, `domain`, `unavailable`, `lines`, `other_cve`) | `rejected_claims[]._failed` | CTL-002 |

La traza nunca lleva la URL, el host ni el texto: solo el tipo de documento y el resultado.

**Requisito en el agente:** hoy `tool_log` guarda `fetched`, `blocked_urls` y `denied_tools` en
listas separadas, y un paso del bucle puede hacer varias llamadas. Para una traza en orden hace
falta un registro único de llamadas (paso, herramienta, resultado), sin cambiar lo que el agente
puede hacer. Hasta entonces, la traza sale como recuento por tipo, sin orden, y el portal no
inventa el orden.

### Lo que está en curso

Para que la escena enseñe el estado vivo («en cola del agente», «investigando, paso n»), cada
ejecución de publish añade `in_progress`: las candidatas en cola o en investigación en ese momento,
con `id`, `phase` (`queue` o `agent`), `since` y, si investiga, `steps_so_far`. Sin texto del
modelo. El portal lo enseña tal cual llega, con el retraso de una publicación, y lo rotula.

### La solución de cada CVE

«Qué hacer» (versión que corrige o mitigación) **no va en este documento**: el portal la lee del
registro firmado de cada CVE (`/v1/vulns/{id}.json`: `signals.fix.versions`, `affected` y
`signals.mitigation`), solo para las 5 que enseña. Una sola fuente de verdad para esos datos.

**Fuera del documento, siempre:** prompts, texto del modelo, el `dossier` entero, citas, URL
consultadas, texto de terceros, `trace_id` y modelo. El detalle sigue solo en Administración.
Ningún dato `restricted` (CTL-011): el publicador público no los recibe.

### `controls`: el estado lo decide el servidor con datos, y sin dato no hay «activo»

- `active` solo con un evento del día que lo demuestre (una ejecución de fuente con `OK`, una
  investigación con citas verificadas, un documento firmado y guardado).
- `blocked` con el número de bloqueos del día (bajadas, URL, herramientas, inflación de impacto).
- `degraded` si el control falló o si falta el dato que debería existir.
- `planned` si la configuración de la instancia lo declara no desplegado. Hoy es el caso del
  vigilante externo (CTL-023): no escribe en el producto, por diseño, y su estado no está en ningún
  dato del producto.
- Las propiedades estáticas (CTL-016 solo GET, el origen sin IP pública de ADR-0004) **no van en
  `controls`**: no tienen estado de ejecución. El portal las enseña con su prueba de CI.

### Tamaño y forma

- Como mucho 2 000 CVE por documento. Si hay más, `complete: false` y `counts` sigue siendo el total
  real; el portal dice «al menos» (CTL-025).
- Esquema en `schema/` (`today-flow-1.0.0.json`) y test de contrato en los dos lados (Python y web).

### En el portal

- El portal comprueba la forma; si no cuadra, toda la escena es «desconocido» (ADR-0028).
- **Firma comprobada en el navegador** con WebCrypto (ES256) contra `keys.json`, y la estación de
  firma lo dice. Se rotula lo que demuestra y lo que no: demuestra que el documento lo firmó
  publish y no se alteró después; no protege frente a un origen comprometido que sirva otra clave.
  Para eso está la huella fijada fuera del origen (CTL-030) y `verify.py`.

## Alternativas descartadas

- **Reconstruir el día en el navegador** con `changes` y un registro por CVE: cientos de peticiones
  y sin reglas ni agente.
- **Servir el `dossier`** recortado: contiene texto de terceros y URL; el riesgo de filtrar algo
  (inyecciones incluidas, THR-001) no compensa. Solo números y códigos.
- **Que lo calcule la API al vuelo:** la API no tiene la clave (ADR-0026) y el documento no se
  podría firmar.
- **WebSocket o SSE en vivo:** conexiones abiertas al origen; el portal consulta cada pocos minutos
  un documento cacheable en el borde.

## Consecuencias

- Cambio en publish, en la API y en el contrato público: es otra tarea, con su PR y su aprobación.
- Coste: una consulta más por ejecución de publish sobre tablas que ya existen; sin coste de nube
  apreciable.
- El coste del agente del día pasa a ser público, agregado (transparencia de costes). Pendiente de
  confirmar por Juan.
- Pendiente de decidir: cómo publica su estado el vigilante externo sin depender de Azure (por
  ejemplo, un documento firmado propio en otro sitio). Hasta entonces sale `planned`.

## Evidencia

- Campos existentes: `src/vs/rules/engine.py` (`Evaluation.to_row`), `src/vs/model/schema.py`
  (`AiCall`), `src/vs/agent/investigator.py` (`dossier`), `src/vs/feed/publish.py` (cabeza con
  `sources`), leídos el 2026-11-28.
- Vigilante externo sin URL de feed: sale «saltado» (CTL-023).

## Enmienda 1.1.0 (2026-11-29, VS-API-2)

**Contexto.** Los gráficos aprobados del portal (D, G, H, I, J, L, P, Q y el plano de equipos)
necesitan datos que el documento 1.0.0 no da: por qué se descartó cada CVE, su CVSS y EPSS, el
fabricante y el tipo de equipo, y las lecturas de cada fuente con su hora y volumen.

**Decisión.** Versión menor y compatible del documento: `schema_version` `1.1.0`, esquema nuevo
`schema/today-flow-1.1.0.json` y el `1.0.0` sin tocar. Solo se **añaden** campos:

- Raíz: `discard_counts`, `device_type_counts` y `source_runs[]` (≤ 1 000).
- Cada CVE: `discard_reason`, `cvss_version`, `cvss_score`, `epss`, `epss_date`, `vendor`,
  `product` y `device_type`.

Mismas reglas que 1.0.0: lista blanca (cada cadena con enumeración o patrón), firmado por
`job-publish` y servido tal cual. Cada campo nuevo se **deriva** de la evaluación del día o de un
dato guardado y ninguno cambia ni contradice el nivel: `discard_reason` es `alerted` si y solo si
`level_final` no es `none` (lo exige el esquema). El texto de error de una lectura no sale nunca:
solo `error_class`, de una lista cerrada. `device_type` sale de la categoría de
`exposed-products.yaml` y de una tabla nueva, `config/device-types.yaml`; lo que no casa es
`unknown` y se cuenta.

Fuera del documento del día, con la misma regla de solo añadir:

- Registro OSV (`schema/feed-1.0.0.json`, propiedades opcionales como en T11):
  `database_specific.vuln_sentinel.device_type`, `signals.kev.due_date` y
  `signals.fix.first_fixed_version`/`first_fixed_at` (solo si la fuente da la fecha).
- `metric_daily`: `alerts.by_vendor` y `alerts.by_device_type`, desglose de las mismas CVE que
  `funnel.alerted`.

Contrato para el portal: `docs/feed/today-flow-1.x.md`.

**Alternativas descartadas.**

- *Versión 2.0.0 o renombrar campos:* rompe al portal en `main` sin necesidad; nada de lo pedido
  exige quitar nada.
- *Calcular el CVSS en el navegador:* dos implementaciones que pueden divergir; se publica la
  puntuación y el front tiene el fichero de vectores para su test cruzado.
- *Publicar el texto del error de la fuente:* puede llevar URL internas; la clase basta para J.
- *Adivinar el tipo de equipo por texto libre o por IA:* no es determinista ni se puede probar; la
  tabla es explícita, va por PR y lo que no casa se cuenta.

**Consecuencias.**

- Sin migraciones: todo sale de columnas que ya existen.
- Un registro OSV publicado antes no lleva los campos nuevos hasta que su CVE vuelva a cambiar:
  el portal los trata como opcionales.
- `first_fixed_at` es la **fecha del aviso que trae el arreglo** (publicación del aviso de GHSA u
  OSV, o última actualización del CNA en cvelistV5), no la de cuando se añadió el arreglo ni la de
  lanzamiento del fabricante, que ninguna fuente da. Puede ser anterior a la disponibilidad real.
  Pendiente de confirmar por Juan que basta para H.
- Ampliar `config/device-types.yaml` es una decisión de Juan, con el porcentaje de `unknown`
  medido (37,5 % con los datos de los tests al cerrar la enmienda).

**Evidencia.** `tests/test_today_flow.py` (proyección exacta a 1.0.0 contra el fixture del portal y
«1.1.0 solo añade»), `tests/test_cvss.py`, `tests/test_devices.py`, `tests/test_osv_dates.py`,
`tests/test_alert_breakdown.py` y el e2e con PostgreSQL de `tests/test_jobs.py`.

## Enmienda 1.2.0 (2026-12-14, VS-DATA-3B, decisión D3-4 de Juan)

**Contexto.** Una CVE retirada (REJECTED) conserva su nivel hasta que una persona lo baje. En el
documento 1.1.0 cuenta en `counts.A`/`B`/`C` y es `alerted`, y el portal no tiene cómo saber que
está retirada: con documento, la pintaba como alerta con novedad hoy. Sin documento ya la restaba,
con `latest.json`.

**Decisión.** `schema_version` `1.2.0`, esquema `schema/today-flow-1.2.0.json` = 1.1.0 más
`cves[].withdrawn` (booleano, obligatorio). El `1.1.0` se queda. `counts` y `discard_reason` **no
cambian**: el esquema sigue obligando a `alerted` cuando hay nivel, y cambiarlo rompería la regla
`alerted` ⇔ nivel que ya comprueban el portal y `prodcheck`. El portal resta las retiradas con
nivel usando el campo; con un documento 1.1.0 (lo decide `schema_version`) no resta nada y no
inventa. Con la lista recortada antes de llegar a todas las CVE de un nivel, resta las retiradas
que ve y pinta las cifras de alertas como cota («como mucho n»), nunca como exactas (VS-DATA-3C).
Un 1.2.0 con alguna CVE sin `withdrawn` booleano no es válido para el portal. De paso, la
descripción de `complete` dice también el tope de bytes (`MAX_CVES_BYTES`).

**Alternativas descartadas.**

- *Contar las retiradas fuera de `counts` o con `discard_reason: rejected` aunque tengan nivel:*
  cambia el significado de cifras ya publicadas y la regla `alerted` ⇔ nivel.
- *Que el portal cruce el documento con `latest.json`:* dos documentos de momentos distintos; una
  petición más y un fallo más en cada pantalla con documento.

**Consecuencias.**

- Sin migraciones: `withdrawn` sale de `vulnerability.withdrawn_at`, que ya se guarda.
- `prodcheck` acepta 1.1.0 y 1.2.0 (el cron diario corre contra producción también entre la fusión
  y el despliegue) y en 1.2.0 exige `withdrawn` booleano.
- El documento del día anterior al despliegue sigue en 1.1.0 (`/v1/days/{día}` lo sirve tal cual).

**Evidencia.** `tests/test_today_flow.py` (`test_1_2_only_adds_withdrawn_to_1_1`,
`test_older_readers_still_validate_1_2_documents`,
`test_withdrawn_is_emitted_and_keeps_level_counts_and_reason`), `tests/test_prodcheck.py`,
`tests/test_portal_fixture.py::test_withdrawn_flow_marks_the_rejected_cve_and_keeps_its_level`, el
e2e con PostgreSQL de `tests/test_jobs.py` y el e2e de datos del portal (`web/e2e/datos.spec.ts`).
