# Roadmap de producto · vuln-sentinel

Estado: **propuesta** (2026-11-29), de la sesión VS-ARCH-1. Complementa `PLAN.md` §15, no lo
sustituye: las fases F0–F5 siguen siendo las de construcción. Este documento ordena lo que falta
para que vuln-sentinel sea un producto completo. Decide Juan.

Referencias: `docs/architecture/reference-architecture.md` y ADR 0030–0036 (propuestos).

## Qué falta para cerrar el producto

| Área | Hoy (2026-11-29) | Falta |
|---|---|---|
| Corrección del motor | el resumen del día dio `none` en todas las CVE de dos días sin que saltara nada (corregido en VS-RULES-1); B = C = 0 sigue sin explicar | medirlo con datos reales y vigilarlo con el auditor (ADR-0032) |
| Evaluación | 18 casos sintéticos con modelo simulado (`eval/cases/`) | escenarios reales como contrato (VS-EVAL-1); una pasada con el modelo real (G-6) |
| Agentes | investigador blindado, no conectado | conectarlo; roles remediación y auditor (ADR-0030) |
| Contratos de datos | `schema/feed-1.0.0.json`, `schema/today-flow-1.0.0.json`, cabecera `X-VS-Schema` | política de versiones escrita y comprobada; esquema de la ficha (1.1.0); esquema del documento de auditoría; registro de cambios del contrato |
| Versiones del feed | PLAN §3: un cambio incompatible sube la mayor y la anterior se sirve 90 días | un test que compare el esquema con el de la última versión publicada y obligue a subir la versión que toque |
| SLO | no hay ninguno escrito | los de la tabla de abajo, medidos desde la BD (D11) |
| Observabilidad | latido y vigilante externo (vida) | estado del auditor (corrección) en el latido y en el documento del día; coste por rol |
| Documentación de usuario | `examples/verify/`, `docs/feed/keys.md` | guía del consumidor (leer, verificar, cruzar), guía del kit, guía del servidor MCP, glosario de niveles y motivos |
| Despliegue para otras organizaciones | módulo Terraform (CMP-038), `compose.yaml`, instancias de ADR-0022 | guía de instancia `third_party`, con su clave de firma propia, sus fuentes y su marca (ADR-0016) |
| Lado del cliente | nada | kit, borradores, MCP y exportadores (ADR-0033, ADR-0034, ADR-0036) |

## SLO propuestos

Se calculan con consultas sobre la BD del producto (`docs/metrics/queries.sql`), no con telemetría.

| SLO | Objetivo | Medida |
|---|---|---|
| Frescura del feed | índice «head» con `modified` < 30 min el 99 % del tiempo, por mes | latido de publish y vigilante externo |
| Detección de A | A publicada ≤ 30 min tras el `observed_at` de la señal KEV, p95 | `alert_level_history` frente a `signal` |
| Corrección del motor | 0 discrepancias sin explicar más de 24 h | `audit_finding` |
| Ficha de A | ≥ 80 % de las A con versión que corrige o mitigación citada, o «sin corrección publicada» explícito, en ≤ 24 h | registro OSV y `ai_call` |
| Fuentes | ninguna fuente en UNKNOWN más de 2 h sin explicar | `source_run` |
| Coste de IA | ≤ 1,5 USD/día, siempre | `ai_call.cost_usd` |

## Fases

Cada fase tiene criterios de salida comprobables: un test, una consulta o un fichero.

### P0 · Motor fiable

Corregir el motor (VS-RULES-1) y poner el auditor determinista (ADR-0032).

Sale cuando:
- el test de la causa raíz de VS-RULES-1 está en verde en `main`;
- `tests/test_auditor.py` detecta todos los mutantes conocidos del motor y el caso del 2026-11-28
  reconstruido;
- 7 días seguidos en vivo con KEV ⇒ A en el 100 % de los casos y 0 discrepancias sin explicar.

### P1 · Evaluación como contrato

Escenarios reales (VS-EVAL-1) y una pasada con el modelo real (G-6).

Sale cuando:
- hay ≥ 30 escenarios reales validados contra su esquema y la matriz de cobertura está generada y
  comprobada por test;
- una pasada con el modelo real cumple los umbrales de PLAN §7: 0 bajadas, 0 citas inventadas
  aceptadas y 100 % en inyección;
- está decidido Sonnet o Haiku (P-2) con esa pasada.

### P2 · Investigador conectado

`investigate` deja de salir con 3 (ADR-0030, rol investigador).

Sale cuando:
- 7 días en vivo con el tope diario respetado todos los días (`ai_call`);
- 0 `blocked_downgrade` aceptados y 0 citas sin verificar en el feed;
- el expediente se ve en el detalle del portal y en el documento del día.

### P3 · Ficha de remediación

ADR-0031 y rol remediación.

Sale cuando:
- esquema del feed 1.1.0 con la ficha, publicado y con el test de compatibilidad;
- conector CSAF (SRC-017) para al menos tres fabricantes con licencia comprobada (ADR-0020);
- el SLO «Ficha de A» se cumple durante 14 días;
- la evaluación del rol (fix inventado, fix de otra rama, mitigación sin cita, CSAF presente) está
  en verde.

### P4 · Contrato y v1.0.0

Lo que ya preveía `STATE.md`, con el contrato cerrado.

Sale cuando:
- la política de versiones del feed está escrita y la comprueba un test;
- los SLO de este documento tienen su consulta en `docs/metrics/queries.sql` y su test;
- la guía del consumidor existe y un lector externo verifica un documento siguiéndola;
- 7 días estables y etiqueta **v1.0.0**.

### P5 · Lado del cliente

Kit, borradores y servidor MCP (ADR-0033, ADR-0034).

Sale cuando:
- con el entorno ficticio de `examples/`, el kit da las coincidencias, el VEX y los borradores
  esperados;
- el test de transporte del kit y del servidor MCP demuestra que solo hacen GET al host del feed
  (CTL-039);
- el servidor MCP pasa sus tests de CTL-038 (firma rota y huella distinta dan error) y la
  inspección con la especificación fijada (2026-07-28);
- el paquete sale con procedencia firmada.

### P6 · Ecosistema

ADR-0036: señal de nuclei-templates, Vulnrichment de respaldo y exportadores.

Sale cuando:
- nuclei-templates entra con su carga inicial (0 alertas) y la señal aparece en la ficha;
- hay un informe de 60 días con cuántas plantillas llegaron antes que KEV;
- el exportador a Dependency-Track (VEX CycloneDX) pasa con un fichero de ejemplo; DefectDojo,
  MISP y OpenCTI, cuando se hayan leído sus formatos.

### P7 · Laboratorio (condicional)

ADR-0035. **Solo si los datos lo justifican.**

Entra cuando:
- P2 y P3 están cerradas;
- hay 30 días de datos sobre C atascados sin E5 y sobre la existencia de imágenes oficiales;
- Juan hace la revisión legal y hay una revisión externa del aislamiento.

Si entra, sale cuando las pruebas de CTL-041 pasan (sin red, también DNS y metadatos; tiempo
agotado → destruida) y un ADR aceptado cambia CTL-005.

## Fuera del roadmap

- Chat sobre el feed (D15).
- Cualquier agente con escritura en sistemas del cliente.
- Escanear o ejecutar nada contra sistemas de terceros.
