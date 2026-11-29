---
adr: "0031"
titulo: Ficha de remediación para las A, sin tocar el nivel
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-020, CMP-022, CMP-040, SRC-013, SRC-017, CTL-002, CTL-022, CTL-027, CTL-034, CTL-035, THR-002, THR-003, THR-024]
sustituye: null
---

## Contexto

H1: las A más urgentes llegan sin versión que corrige ni mitigación. El agente no interviene en A
(PLAN §7) y el registro OSV solo lleva `signals.fix` cuando una fuente trae el rango
(`src/vs/feed/osv.py`). En una A, lo que necesita quien la recibe es justo eso: qué versión
corrige, qué hacer mientras tanto y cómo comprobar si está expuesto.

El contrato del feed ya prevé `range_source: agent` (con cita) y `signals.mitigation`
(PLAN §3), y el expediente ya tiene afirmaciones `fix` y `affected_range`
(`src/vs/agent/dossier.py`).

## Decisión

1. **La ficha de remediación es un artefacto del registro OSV**, en
   `database_specific.vuln_sentinel.remediation`: versiones que corrigen por rama, mitigaciones,
   referencia de detección (por ejemplo, la plantilla de nuclei, ADR-0036) y, por cada dato, su
   `source` (`csaf`, `osv`, `ghsa`, `cna` o `agent`) y su cita.
2. **Primero flujo, luego agente.** Se rellena en este orden y se para en cuanto está completa:
   1. datos deterministas: CSAF 2.0 del fabricante (`remediations`, `product_status`; SRC-017),
      rangos de OSV y GHSA, y referencias `vendor-advisory` del CNA;
   2. solo si falta la versión que corrige o la mitigación: el rol remediación (CMP-040, ADR-0030)
      lee los avisos oficiales de esa CVE con el alcance de CTL-027.
3. **No toca el nivel** (CTL-034). El esquema `submit_remediation` no tiene campo de nivel y el rol
   no tiene camino de código hacia `alert` ni `alert_level_history`.
4. **Cada dato del agente lleva cita verificada** de un aviso oficial de esa CVE (CTL-002, CTL-022,
   CTL-027). Una versión fuera de los rangos afectados, o que contradice un dato determinista, da
   `needs_human` (CTL-035). Sin dato, la ficha dice «sin corrección publicada» y lo fecha.
5. **Para B y C**, la ficha sale de las afirmaciones `fix` y `affected_range` ya verificadas del
   investigador; el rol remediación solo entra si quedan huecos y hay presupuesto.

## Alternativas descartadas

- **Dejar el agente fuera de las A, como hoy.** Es lo seguro para el nivel, pero deja sin respuesta
  la pregunta que más importa en una A.
- **Que el investigador trabaje también las A.** Su esquema puede proponer nivel. En una A no hay
  nada que subir y sí mucho que inventar: un objetivo distinto pide un esquema distinto.
- **Copiar el texto de mitigación del aviso.** Choca con `facts_only` (ADR-0020) en los fabricantes
  sin licencia. La ficha guarda el hecho corto y el enlace, no el texto.
- **Solo fuentes deterministas.** Muchos fabricantes no publican CSAF; la ficha quedaría vacía en
  los casos que más se necesitan.

## Consecuencias

- Riesgo principal: una versión que no corrige (THR-024). Lo cubren CTL-035, el `needs_human` y que
  cada dato diga de dónde sale.
- Cambio de contrato **compatible** (campo nuevo dentro de `vuln_sentinel`): sube la versión menor
  del esquema (1.1.0), no la mayor (ADR-0007; PLAN §3).
- Métrica de salida: porcentaje de A con versión que corrige o mitigación citada en menos de 24 h,
  o con «sin corrección publicada» explícito. Objetivo de la fase en `docs/roadmap-producto.md`.
- Coste: ≤ 0,40 USD/día de sub-tope (ADR-0030).

## Evidencia

- `src/vs/agent/dossier.py` (`CLAIM_KINDS`: `fix`, `affected_range`) y `src/vs/feed/osv.py`
  (`sig["fix"]`), leídos el 2026-11-29.
- CSAF 2.0, OASIS Standard del 18-11-2022, https://docs.oasis-open.org/csaf/csaf/v2.0/os/csaf-v2.0-os.md
  (consultado el 2026-11-29): grupos de `product_status` (`known_affected`, `fixed`,
  `known_not_affected`, `under_investigation`, entre otros) y perfil `csaf_vex`.
