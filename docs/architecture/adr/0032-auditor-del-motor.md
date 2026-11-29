---
adr: "0032"
titulo: Auditor del motor, determinista primero y el agente solo en las discrepancias
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-005, CMP-006, CMP-021, CMP-033, CMP-041, CMP-042, CTL-009, CTL-036, CTL-037, THR-009, THR-023, THR-030]
sustituye: null
---

## Contexto

H2. El 2026-11-29 se vio en el documento público del día (ADR-0029) `rules.level = none` en todas
las CVE de dos días, también en CVE con señal KEV y producto expuesto. Ningún control saltó: el
latido decía `ok`, las fuentes estaban sanas y el vigilante externo veía el feed fresco. La causa
resultó estar en el resumen del día, no en las reglas: tomaba la última evaluación, que tras el EPSS
diario no es elegible (corregido en VS-RULES-1 con `day_evaluation`). Este ADR trata de **que un
fallo así, en el motor o en lo que se resume de él, no vuelva a pasar en silencio**.

Los controles actuales prueban que el sistema **está vivo** (CTL-009, CTL-023, CTL-024), no que
**clasifica bien**. Los tests del motor prueban el código, no su comportamiento con los datos reales
de cada día.

## Decisión

1. **Auditor determinista (CMP-041)**, en cada `publish` y en `daily`:
   - una **segunda implementación** de las reglas de PLAN §5, escrita aparte del motor y sin
     importar `src/vs/rules/`, que recalcula el nivel de todas las CVE con señal KEV, SSVC o
     exploit del día y de una muestra fija del resto;
   - **invariantes**: KEV ⇒ A; `result_level` coherente con `alert.level`; `rules_version` igual a la
     desplegada; embudo no degenerado (con más de N elegibles en 48 h, 0 A nuevas, 0 B y 0 C es
     discrepancia, no silencio);
   - escribe solo `audit_finding`; marca el latido como degradado y el estado del control en el
     documento del día (CTL-036).
2. **Nunca cambia un nivel.** El auditor avisa; corregir es un acto humano registrado (PLAN §5.2).
3. **Rol auditor (CMP-042, ADR-0030)** solo para las discrepancias: lee las filas implicadas con
   SELECT acotado y entrega un diagnóstico con citas a ids de fila, verificadas en código, a la cola
   de administración (CTL-037). Sirve para acortar el diagnóstico, no para decidir.
4. Los escenarios reales de la evaluación (VS-EVAL-1) son también los casos del auditor: un
   escenario con nivel esperado es un invariante con datos.

## Alternativas descartadas

- **Solo más tests del motor.** Ya hay tests; el fallo llegó igual. El auditor mira los datos de
  producción de cada día, que es donde se vio.
- **Un agente que revise el motor.** Caro, no determinista y sujeto a sesgo de confirmación
  (THR-030). La comparación de niveles es aritmética: la hace el código.
- **Alertar por umbrales estadísticos sueltos** (por ejemplo, «menos de X B al día»). Útil como
  invariante de embudo, insuficiente solo: un fallo parcial puede dejar cifras plausibles.
- **Reutilizar el código del motor en el auditor.** Un fallo común pasaría los dos. La segunda
  implementación tiene que ser independiente.

## Consecuencias

- El auditor tiene su propio riesgo: divergir del motor por un cambio legítimo de reglas. Cada
  cambio de reglas cambia los dos en el mismo PR, con un test que compara ambos sobre los
  escenarios.
- Coste: CPU en jobs existentes; rol auditor ≤ 0,15 USD/día de sub-tope.
- Métrica: discrepancias por día y tiempo hasta diagnóstico. Prueba de salida: los mutantes
  conocidos del motor (y el caso del 2026-11-28 reconstruido) dan discrepancia.

## Evidencia

- Validación del documento del día, 2026-11-29 (sesión directora): evaluaciones del 28 y 29 de
  noviembre con `rules.level = none` en todas, B = 0 y C = 0.
- `docs/architecture/architecture.yaml`: CTL-009, CTL-023 y CTL-024 cubren THR-009 (vivo), ninguno
  la corrección del nivel.
