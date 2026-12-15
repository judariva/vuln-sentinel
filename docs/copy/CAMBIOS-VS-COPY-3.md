# Cambios de catálogo · VS-COPY-3

Se añadieron las cadenas de la fase 2 a los catálogos de [español](04-catalogo-pantallas.md) e [inglés](en/04-screens.en.md). Las claves retiradas quedan solo como historial y no deben usarse en la interfaz.

## Claves añadidas

89 claves nuevas:

- `nav.alerts`
- `alerts.title`
- `alerts.lead`
- `alerts.search.label`
- `alerts.search.button`
- `alerts.filter.level`
- `alerts.filter.type`
- `alerts.filter.vendor`
- `alerts.filter.all`
- `alerts.col.alert`
- `alerts.col.level`
- `alerts.col.type`
- `alerts.col.product`
- `alerts.col.cvss`
- `alerts.col.kevDue`
- `alerts.col.first`
- `alerts.col.last`
- `alerts.count.one`
- `alerts.count.other`
- `alerts.count.filtered`
- `alerts.clear`
- `alerts.empty`
- `alerts.empty.filtered`
- `alerts.withdrawn`
- `alerts.kev.none`
- `alerts.kev.note`
- `alerts.cvss.note`
- `alerts.filter.ignored`
- `alerts.legacy`
- `notFound.search`
- `alert.notFound.search`
- `alert.device.link.type`
- `alert.device.link.vendor`
- `today.filter.level`
- `today.filter.type`
- `today.filter.clearType`
- `today.filter.count`
- `today.filter.empty`
- `card.type.link`
- `blocks.hint.filter`
- `blocks.hint.open`
- `today.changes.sinceYesterday.title`
- `today.changes.sinceYesterday.lead`
- `today.changes.sinceYesterday.new`
- `today.changes.sinceYesterday.raised`
- `today.changes.sinceYesterday.kev`
- `today.changes.sinceYesterday.count.one`
- `today.changes.sinceYesterday.count.other`
- `today.changes.sinceYesterday.empty`
- `today.changes.sinceYesterday.error`
- `today.changes.sinceYesterday.kevUnknown.one`
- `today.changes.sinceYesterday.kevUnknown.other`
- `today.changes.sinceYesterday.source`
- `header.sources`
- `header.sources.label`
- `header.sources.link`
- `sources.banner`
- `sources.lead`
- `sources.summary.complete`
- `sources.summary.partial`
- `sources.summary.noData`
- `sources.col.source`
- `sources.col.state`
- `sources.col.since`
- `sources.col.lastOk`
- `sources.col.runs`
- `sources.failingSince`
- `sources.state.complete`
- `sources.state.partial`
- `sources.state.noData`
- `trends.summary`
- `trends.period.title`
- `trends.flowMoved`
- `trends.toAlerts.vendor`
- `trends.toAlerts.type`
- `transparency.title`
- `transparency.kevMissed.title`
- `transparency.kevMissed.desc`
- `transparency.kevConsistency.title`
- `transparency.kevConsistency.ok`
- `transparency.kevConsistency.mismatch`
- `transparency.kevConsistency.unknown`
- `transparency.pending`
- `transparency.daysWithCases`
- `transparency.cost.title`
- `transparency.signature.title`
- `signature.valid`
- `signature.invalid`
- `signature.unchecked`

## Antes y después de las redacciones modificadas

«Antes» reproduce el texto facilitado de la web. `N` y `M` pasan a marcadores para permitir el formato por idioma. Las filas que no cambian no se repiten.

| Clave | Antes | Después (es) |
|---|---|---|
| `alerts.lead` | Todo lo que está en alerta ahora, de la más urgente a la menos. Busca una CVE o filtra por nivel, tipo de equipo y fabricante. | Alertas activas, de A a C. Busca una CVE o filtra por nivel, tipo de equipo y fabricante. |
| `alerts.count.one` | N alertas activas. | {n} alerta activa. |
| `alerts.count.other` | N alertas activas. | {n} alertas activas. |
| `alerts.count.filtered` | N de M alertas con estos filtros. | Coincidencias con estos filtros: {n} de {total}. |
| `alerts.kev.none` | sin fecha | Sin fecha |
| `alerts.cvss.note` | El CVSS solo se enseña: el nivel no depende de él. | La nota CVSS se muestra, pero no decide el nivel. |
| `alerts.filter.ignored` | No se ha entendido el filtro {x} de la dirección: no se aplica. | No se entiende el filtro {x} de la dirección. No se aplica. |
| `alert.device.link.type` | ver todas las alertas de este tipo | Ver todas las alertas de este tipo de equipo |
| `alert.device.link.vendor` | ver todas las alertas de este fabricante | Ver todas las alertas de este fabricante |
| `today.filter.count` | N de M alertas listadas con estos filtros. | Alertas listadas con estos filtros: {n} de {total}. |
| `card.type.link` | ver las alertas de hoy de este tipo | Ver las alertas de hoy de este tipo de equipo |
| `blocks.hint.filter` | Pulsa un tipo de equipo para ampliarlo y filtrar las alertas. | Pulsa un tipo de equipo para ver el detalle y filtrar las alertas. |
| `today.changes.sinceYesterday.lead` | Del {desde} al {hasta}, en el feed de alertas. | Del {desde} al {hasta}, según el feed de alertas. |
| `today.changes.sinceYesterday.count.one` | N casos | {n} caso |
| `today.changes.sinceYesterday.count.other` | N casos | {n} casos |
| `today.changes.sinceYesterday.kevUnknown.one` | De N no se pudo leer la ficha: no sabemos si entraron en KEV. | No se pudo leer {n} ficha: no sabemos si entró en KEV. |
| `today.changes.sinceYesterday.kevUnknown.other` | De N no se pudo leer la ficha: no sabemos si entraron en KEV. | No se pudieron leer {n} fichas: no sabemos si entraron en KEV. |
| `header.sources` | Fuentes N/N | Fuentes {n}/{total} |
| `sources.banner` | Una fuente sin datos: {fuente} desde el {fecha}. Lo de hoy puede estar incompleto. Ver el estado de las fuentes | {fuente} no da datos desde el {fecha}. Los datos de hoy pueden estar incompletos. Ver el estado de las fuentes. |
| `sources.failingSince` | falla desde {fecha} | Sin datos desde {fecha} |
| `transparency.daysWithCases` | Días con algún caso… | Días con algún caso: {n}. |
| `signature.valid` | Firma de {qué} comprobada en tu navegador sobre los mismos datos que ves (clave {kid})… | Firma de {qué} válida. Se ha comprobado en tu navegador con los datos que ves (clave {kid}). |
| `signature.invalid` | La firma de {qué} no cuadra con lo que ves: no te fíes de esta copia. | La firma de {qué} no es válida para los datos que ves. No te fíes de esta copia. |
| `signature.unchecked` | Firma de {qué} sin comprobar… | Firma de {qué} sin comprobar. No sabemos si esta copia coincide con la publicada. |

### Cambio de una clave existente

| Clave | Antes | Después (es) |
|---|---|---|
| `metrics.kevLead.empty` | Todavía ningún caso: ninguna B o C ha entrado después en KEV. | Todavía ningún caso: ninguna B o C ha entrado después en KEV en el periodo. |

## Claves retiradas

- `today.changes.title`
- `today.changes.caption`
- `today.changes.col.time`
- `today.changes.col.alert`
- `today.changes.col.change`
- `today.changes.col.level`
- `today.changes.empty`
- `sources.col.*`

La antigua tabla `today.changes.*` no representa «Cambios desde ayer»: el bloque nuevo usa `today.changes.sinceYesterday.*`. El antiguo `sources.col.*` incluía «Umbral» y «Error»; la nueva tabla usa claves individuales y no muestra esas columnas.

## Dudas para Juan

1. Faltan las cadenas literales completas de 19 claves que el encargo solo resume: `alerts.kev.note`, `alerts.legacy`, `today.changes.sinceYesterday.empty`, `today.changes.sinceYesterday.error`, `today.changes.sinceYesterday.source`, `header.sources.label`, `header.sources.link`, `sources.lead`, `sources.summary.complete`, `sources.summary.partial`, `sources.summary.noData`, `trends.summary`, `trends.toAlerts.vendor`, `trends.toAlerts.type`, `transparency.title`, `transparency.kevMissed.desc`, `transparency.kevConsistency.ok`, `transparency.kevConsistency.mismatch`, `transparency.kevConsistency.unknown`. Los textos propuestos describen la función, pero conviene contrastarlos con la web antes de aplicarlos.
2. ¿`transparency.daysWithCases` (V6) cuenta días con al menos una alerta B o C que más tarde entra en CISA KEV? La etiqueta propuesta conserva «días con algún caso» y `{n}`; falta confirmar la base exacta del recuento.
3. ¿El estado `header.sources` cuenta solo fuentes que responden por completo o también las parciales? La etiqueta accesible dice «con datos» y el numerador `{n}` debe corresponder a lo que cuenta la web.
4. ¿Qué campos faltan exactamente en el feed 1.0.0 para `alerts.legacy`? Con ese dato puede hacerse un aviso específico.
5. ¿Qué documentos puede nombrar `{qué}` en `signature.*` y de dónde sale `{kid}`? Hay que asegurar que el nombre insertado sea legible en ambos idiomas.
