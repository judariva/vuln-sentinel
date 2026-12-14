---
adr: "0038"
titulo: Nivel de la carga inicial, CVE de KEV en En vivo y marca disputada
estado: aceptado
fecha: 2026-12-05
afecta: [CMP-003, CTL-007, THR-007, THR-015]
sustituye: null
---

## Contexto

El EVAL separó tres dudas sobre la publicación. La carga inicial calcula peligro aunque no
despierte alertas. KEV puede aportar una CVE antes de que llegue cvelistV5. El CNA puede marcar una
CVE como disputada sin que cambien las señales de explotación.

## Decisión de Juan, 2026-12-05

1. El feed `all` publica el nivel calculado incluso en la carga inicial. Esa carga no crea alertas
   ni entradas en el historial de alertas. Se preserva ADR-0012 y se cumple ADR-0019: el registro
   completo refleja el peligro conocido.
2. Una CVE que llega solo por KEV aparece en «En vivo», «Hoy» y el detalle. Hasta recibir el
   registro CVE, se usa una fila mínima con los datos públicos del catálogo. La fecha de esa fila
   es la entrada en KEV; cvelistV5 la reemplaza cuando llega. Así se evita depender del orden de
   las dos fuentes.
3. La etiqueta `disputed` del CNA se publica como campo aditivo y se muestra en la ficha. Las
   reglas de §5 conservan el nivel calculado. El contrato del registro OSV extendido sube de
   `1.0.0` a `1.1.0`; el campo es opcional para lectores anteriores.

## Consecuencias

- El feed `all` puede tener un registro de nivel A sin que exista alerta. El feed `alerts` y
  `alerts/latest.json` se construyen a partir de cambios de alerta, no del nivel de `all`.
- «Hoy» (`today/flow.json`) no cambia de contrato: su `level_final` sigue siendo el nivel de la
  alerta, y `alerted` sigue siendo «level_final ≠ none». El nivel calculado sin alerta solo va al
  feed `all`. Si no, el front contaría como alertas CVE que nunca alertaron.
- Cuando el registro de cvelistV5 sustituye a una fila mínima de KEV de la carga inicial, la CVE
  no pasa a ser «reciente»: no alerta (regla (a) de §5.1). Una señal nueva sí puede alertar por la
  regla (b).
- «En vivo» puede mostrar una CVE cuyo único dato de origen sea KEV. No se inventan el CVSS ni la
  fecha original de publicación de la CVE.
- La marca disputada es informativa. No baja el nivel, no excluye la CVE y no cambia §5.

## Evidencia

Escenarios Q-1 y Q-2 del EVAL, pruebas de contrato y de interfaz para Q-3. La captura pública de
`noise-disputed-cve-2019-9193-postgresql` sigue pendiente; no se atribuye un nivel concreto a esa
CVE hasta congelar la fuente.
