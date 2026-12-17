# Métricas diarias: lo que cuenta cada cifra

Las consultas están en [`queries.sql`](queries.sql); el cálculo, en `src/vs/metrics/daily.py`
(`job-daily`). Aquí, las definiciones que la web enseña tal cual en Transparencia y Tendencias.

## V7 · En CISA KEV sin alerta A o B previa: `misses.count` y `misses.eligible`

La web enseña «X de N» (altas en CISA KEV del periodo).

| Métrica | Dimensión | Valor | Consulta | Qué cuenta |
|---|---|---|---|---|
| `misses.count` | — | recuento del día | `misses` | X: altas de KEV del día sin ninguna alerta B o A anterior |
| `misses.eligible` | — | recuento del día | `misses_eligible` | N: la misma población que `misses.count` sin la condición de alerta previa |

- **Población.** Señales `kev_cisa` con `observed_at` en el día UTC, sin las de carga inicial
  (`NOT baseline`), de CVE con algún producto afectado **con categoría** (`affected_product.category
  IS NOT NULL`). No es la lista de productos expuestos: el texto de la web dice «productos con
  categoría».
- **Se escribe siempre**, también con valor 0 (un día sin altas de KEV es un cero, no un hueco).
  Sin `misses.eligible` en el periodo, la web no inventa N: enseña solo X y dice que el total no
  está publicado.
- **Fecha de comparación.** `observed_at` de la señal, no la fecha de alta de CISA: incluye el
  retraso de ingesta (un ciclo de sondeo como máximo).
- X ≤ N en cada día; si se sumara un periodo, se suman los dos por separado.

## Cifras del embudo y evaluaciones

`funnel.ingested`, `funnel.eligible`, `funnel.candidate` y `funnel.alerted` (por nivel) son
evaluaciones de un día. Una CVE puede contar en varios días, así que la suma de un periodo no
son CVE distintas. La web las rotula «evaluaciones».

## Tiempo de detección: `detection.p50_minutes` y `detection.p95_minutes`

Por nivel y día. La consulta `detection_time_by_level` calcula también `n` (casos de ese
percentil), pero el cálculo diario **no lo publica todavía**. La web no lo enseña como tamaño de
muestra: su última columna cuenta `funnel.alerted` del mismo día y nivel, y lo dice.
