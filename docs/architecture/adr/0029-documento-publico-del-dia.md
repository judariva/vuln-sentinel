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
