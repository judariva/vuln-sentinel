---
adr: "0030"
titulo: Un rol por agente acotado, sobre un solo arnés
estado: aceptado
fecha: 2026-11-29
afecta: [CMP-004, CMP-009, CMP-031, CMP-032, CMP-040, CMP-042, CTL-001, CTL-003, CTL-006, CTL-033, THR-001, THR-006]
sustituye: null
---

## Contexto

D13 dice «un solo agente de IA, el investigador, para los candidatos sin explotación confirmada».
El investigador existe (CMP-031), está blindado (CTL-001 a CTL-006, CTL-022, CTL-027, CTL-028) y no
está conectado: `src/vs/jobs/investigate.py` sale con 3 (`investigate_not_connected`) y el modelo
real espera a G-6.

La validación del 2026-11-29 dejó cinco huecos (H1–H5, en `reference-architecture.md`). Dos de
ellos piden trabajo de modelo que el investigador no hace:

- H1: las A no pasan por ningún agente y llegan sin versión que corrige ni mitigación.
- H2: nadie comprueba el motor determinista ni lo que se resume de él. El documento del día dio
  `rules.level = none` en todas las CVE de dos días sin que nada fallara. La causa no era el motor
  sino el resumen del día, que tomaba la última evaluación (corregido en VS-RULES-1 con
  `day_evaluation`); el hueco sigue: nada lo habría detectado.

Resolverlo con un agente más general rompería D14: más herramientas, más contexto y un objetivo
difuso. Resolverlo con más agentes independientes duplicaría los controles.

## Decisión

1. **D13 se reformula: «un rol por agente acotado, sobre un solo arnés»**. El arnés de CMP-031
   (bucle, topes, delimitación de datos, verificador de citas, esquema, trazas) es común. Cada rol
   declara en `config/agent.yaml` su objetivo, sus herramientas, su esquema de salida, sus topes y
   su conjunto de evaluación (CTL-033).
2. **Tres roles en la v1, ninguno más:**

   | Rol | Para | Herramientas | Salida | Qué puede cambiar |
   |---|---|---|---|---|
   | investigador (CMP-031) | B y C | `fetch_url`, `submit_dossier` | expediente | subir el nivel según CTL-022 y CTL-028; nada más |
   | remediación (CMP-040) | A, y los huecos de B | `fetch_url`, `submit_remediation` | ficha (ADR-0031) | solo la ficha; **nunca el nivel** (CTL-034) |
   | auditor (CMP-042) | discrepancias de CMP-041 | `read_rows` (SELECT acotado) y `submit_diagnosis` | diagnóstico | nada: va a la cola de Juan (CTL-037) |

3. **Lo que no es agente se queda como flujo**: redacción social (una llamada con esquema,
   ADR-0017), borradores accionables (plantillas, ADR-0033), ficha cuando las fuentes ya la traen
   (ADR-0031) y auditoría determinista (ADR-0032).
4. **Presupuesto común**: el tope de CTL-006 (1,5 USD/día) se mantiene y se reparte en sub-topes por
   rol. Orden de prioridad cuando no alcanza: remediación de A, investigador de B, investigador de
   C, auditor. Lo que no cabe queda en `needs_human`.
5. **Fuera**: el chat (D15) y cualquier agente con escritura en sistemas de terceros o del cliente.

## Alternativas descartadas

- **Mantener D13 al pie de la letra.** Deja H1 y H2 sin cubrir o los mete en el investigador, que
  pasaría a leer avisos de A con el mismo esquema que puede subir niveles. Mezcla objetivos y
  controles.
- **Un agente general con todas las herramientas.** Más superficie de inyección (THR-001), más
  coste (THR-006) y evaluación imposible de acotar.
- **Un orquestador con subagentes.** No hay tarea que lo pida: cada rol trabaja un caso cerrado.
  Añade un bucle de coordinación que hay que evaluar y pagar.
- **Arneses separados por rol.** Duplica los controles y abre la puerta a que uno se quede atrás.

## Consecuencias

- Aceptado por Juan el 2026-11-29, con el orden del roadmap (P0 antes de conectar el
  investigador). D13 queda reformulado en `CLAUDE.md`, en `docs/journey/00-origen-y-decisiones.md`
  y en PLAN §7.
- Cada rol nuevo exige su conjunto de evaluación en CI antes de arrancar (CTL-033). Sin evaluación,
  el rol no se carga.
- Coste estimado con los precios de `config/agent.yaml` (Sonnet 5.5, 2/10 USD por MTok, × 1,1) y
  ~40.000 tokens de entrada y 4.000 de salida por caso: ~0,13 USD por caso.

  | Rol | Casos/día (estimado) | USD/día | Sub-tope propuesto |
  |---|---|---|---|
  | investigador | ≤ 7 | ≤ 0,92 | 0,95 |
  | remediación | ≤ 3 (A sin ficha determinista) | ≤ 0,40 | 0,40 |
  | auditor | ≤ 1 (con contexto de ~20.000 tokens) | ≤ 0,07 | 0,15 |
  | **Total** | | | **1,50** |

  La cifra de casos es una estimación. Se mide en la F2 en vivo con `ai_call` y se revisa.
- Métricas: `ai_call` por rol (kind), `needs_human` por rol y motivo, coste por rol y día.

## Evidencia

- `src/vs/jobs/investigate.py` (2026-11-29): «el agente con modelo real se conecta en la F1b».
- `config/agent.yaml`: topes, precios y URL de precios citada (comprobada allí el 2026-11-26).
- Anthropic, «Building effective agents», https://www.anthropic.com/engineering/building-effective-agents
  (consultado el 2026-11-29): «Workflows are systems where LLMs and tools are orchestrated through
  predefined code paths» y «we recommend finding the simplest solution possible, and only
  increasing complexity when needed».
