# Catálogo de textos de las pantallas

Preparado para i18n. **No cambia el código**: la implementación es otra tarea.
Base: los textos de `web/src/` en `feat/front5-vivo-tendencias` (29-11-2026), corregidos contra el
[glosario](glosario.md). La portada está en [01-portada.md](01-portada.md).

**Formato.** Una fila por texto:
- **Clave**: `pantalla.bloque.pieza`. Estable; no se reutiliza.
- **Contexto**: dónde sale y qué lo dispara.
- **es**: texto. `{variable}` = dato que inserta el código.
- **Máx.**: caracteres con espacios. El inglés tiene que caber.
- **Antes**: texto actual, solo si cambia. «=» si se queda igual.

Reglas:
- Una variable nunca se concatena con texto fuera de la clave: la frase entera va en la clave, para
  que el inglés pueda cambiar el orden.
- Plurales con dos claves (`.one`, `.other`) o con formato ICU en la implementación.
- Fechas y números, con el formato del idioma: `1.234` y `29-11-2026` en es; `1,234` y
  `2026-11-29` en en.

---

## Comunes

### Navegación

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `nav.skip` | Enlace oculto para teclado | Saltar al contenido | 30 | = |
| `nav.home` | Menú | Inicio | 14 | — |
| `nav.today` | Menú | Hoy | 14 | = |
| `nav.live` | Menú | En vivo | 14 | = |
| `nav.trends` | Menú | Tendencias | 14 | = |
| `nav.sources` | Menú | Fuentes | 14 | = |
| `nav.metrics` | Menú | Métricas | 14 | = |
| `nav.admin` | Menú; solo con Access | Administración | 18 | = |
| `nav.restricted` | Junto a una entrada restringida | (con acceso restringido) | 26 | (detrás de Access) |
| `nav.theme.light` | Botón de tema | Cambiar a tema claro | 30 | = |
| `nav.theme.dark` | Botón de tema | Cambiar a tema oscuro | 30 | = |

### Niveles

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `level.A.name` | Insignia y títulos | A · Explotada | 20 | — |
| `level.B.name` | Insignia y títulos | B · Exploit público | 22 | — |
| `level.C.name` | Insignia y títulos | C · Toma de control sin exploit | 34 | — |
| `level.none.name` | Insignia | Sin alerta | 14 | Sin nivel |
| `level.A.action` | Tarjeta, línea 1 | Actúa hoy | 20 | — |
| `level.B.action` | Tarjeta, línea 1 | Actúa esta semana | 26 | — |
| `level.C.action` | Tarjeta, línea 1 | Planifica la actualización | 30 | — |
| `level.A.short` | Tarjeta de nivel, texto | Se está usando en ataques. | 60 | — |
| `level.B.short` | Tarjeta de nivel, texto | Hay un exploit publicado. | 60 | — |
| `level.C.short` | Tarjeta de nivel, texto | Sin exploit público conocido, pero daría el control. | 60 | — |
| `level.changes` | Insignia con cambios de nivel | {n} cambios de nivel | 24 | — |

### Motivos de descarte (`discard_reason`)

| Clave | es | Máx. |
|---|---|---|
| `discard.title` | Por qué no alerta | 24 |
| `discard.alerted` | Alerta | 24 |
| `discard.rejected` | Retirada | 24 |
| `discard.not_eligible_baseline` | Carga inicial | 24 |
| `discard.not_eligible_old` | Antigua, sin novedades | 24 |
| `discard.no_product` | Sin producto | 24 |
| `discard.not_exposed` | No expuesto a Internet | 24 |
| `discard.no_impact` | Impacto insuficiente | 24 |
| `discard.no_exploit_evidence` | Sin exploit | 24 |
| `discard.other` | Otro | 24 |

### Tipos de equipo (`device_type`)

| Clave | es | Máx. |
|---|---|---|
| `device.firewall_vpn` | Cortafuegos y VPN | 20 |
| `device.router` | Router | 20 |
| `device.server` | Servidor | 20 |
| `device.database` | Base de datos | 20 |
| `device.endpoint` | Equipo de usuario | 20 |
| `device.mobile` | Móvil | 20 |
| `device.cloud` | Nube | 20 |
| `device.unknown` | Sin clasificar | 20 |

### Estado de las fuentes

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `source.ok` | Estado | Responde | 12 | ok |
| `source.partial` | Estado | Parcial | 12 | partial |
| `source.unknown` | Estado | Sin datos | 12 | UNKNOWN |
| `source.unknown.short` | Etiqueta corta en la escena | SIN DATOS | 9 | UNK |
| `source.late` | Junto a un dato que llegó tarde | (con retraso: la fuente estuvo sin datos) | 50 | (atrasada: la fuente estuvo en UNKNOWN) |

### Datos que no son reales

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `data.example.badge` | Etiqueta en el bloque | Datos de ejemplo | 20 | datos de ejemplo |
| `data.example.on` | Botón | Ver con datos de ejemplo | 30 | = |
| `data.example.off` | Botón | Volver a los datos reales | 30 | = |
| `data.example.shape` | Pie, en modo ejemplo | Datos de ejemplo con la forma de {documento}. | 70 | Datos de ejemplo con la forma de |
| `data.simulated.badge` | Etiqueta en el bloque | Simulado | 14 | — |
| `data.simulated.until` | Pie de una serie simulada | Simulado hasta que la API publique esta serie. | 60 | Simulado hasta que la API publique |
| `data.minimum` | Pie, cuando el feed tenía más páginas | El feed tenía más páginas: la cifra es un mínimo. | 60 | = |
| `data.planned` | Leyenda de la escena | Lo previsto sale en gris discontinuo. | 80 | Lo que no opera hoy o no tiene dato sale en gris discontinuo o como desconocido: nunca activo. |

---

## Estados y errores

Regla: cuando no hay dato, se dice **«no lo sabemos»**, nunca «no hay nada».

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `state.loading` | Cargando | Cargando… | 20 | — |
| `state.loading.scene` | Cargando la escena 3D | Cargando la escena… | 30 | cargando la escena… |
| `state.retry` | Botón | Reintentar | 16 | = |
| `state.reload` | Botón | Recargar la página | 22 | = |
| `state.unknownAlerts` | Debajo de cualquier error | Mientras tanto, no sabemos si hay alertas: no significa que no las haya. | 90 | Mientras tanto, el estado de las alertas es desconocido: no significa que no las haya. |
| `error.network.title` | Sin respuesta de la API | No hay conexión con la API | 40 | = |
| `error.network.body` | | El portal no recibió respuesta. Comprueba tu conexión y vuelve a intentarlo en unos minutos. | 120 | = |
| `error.session.title` | La API devuelve una página de login | Tu sesión ha caducado | 40 | = |
| `error.session.body` | | Recarga la página para volver a entrar. | 120 | La API respondió con una página de inicio de sesión en vez de datos. Recarga la página para volver a entrar. |
| `error.server.title` | 5xx | La API está fallando | 40 | = |
| `error.server.body` | | Error interno de la API. Suele resolverse solo: vuelve a intentarlo en unos minutos. | 120 | La API respondió con un error interno. Suele resolverse solo: vuelve a intentarlo en unos minutos. |
| `error.notFound.body` | 404 de un documento | La API no tiene ese documento. Si llegaste por un enlace, revísalo. | 100 | = |
| `error.shape.title` | El JSON no valida | La API devolvió datos que el portal no entiende | 50 | = |
| `error.shape.body` | | No se muestran a medias. Recarga la página: puede haber una versión nueva del portal. | 120 | La respuesta no tiene la forma esperada, así que no se muestra a medias. Recarga la página: puede haber una versión nueva del portal. |
| `error.rejected.title` | 4xx | La API rechazó la petición | 40 | = |
| `error.rejected.body` | | Vuelve a intentarlo. Si se repite, recarga la página. | 80 | = |
| `error.render.title` | Fallo al pintar | Esta pantalla no se pudo mostrar | 40 | = |
| `error.render.body` | | Recarga la página. Si se repite, vuelve más tarde. | 80 | Algo falló al pintarla. Recarga la página; si se repite, vuelve más tarde. |
| `error.version.title` | Falta un fragmento del build | Hay una versión nueva del portal | 40 | = |
| `error.version.body` | | Recarga la página para usar la nueva. | 80 | Falta una parte de la versión que tienes abierta. Recarga la página para usar la nueva. |
| `error.flow404` | `/v1/today/flow.json` responde 404 | La API todavía no ha publicado el documento del día. | 70 | la API aún no ha publicado el documento del día (/v1/today/flow.json responde 404). |
| `error.flow` | Falla `flow.json` | No se pudo leer el documento del día: lo que depende de él sale como «sin datos», nunca como un día tranquilo. | 120 | No se pudo leer el documento del día: lo que depende de él sale «desconocido», nunca como un día tranquilo. |
| `error.sources` | Falla el estado de fuentes | No se pudo leer el estado de las fuentes: no sabemos si hay novedades. | 90 | No se pudo leer el estado de las fuentes: es desconocido, no «sin novedades». |
| `error.feedAll` | Falla el feed completo | No se pudo leer el feed completo: no sabemos cómo va el día. | 80 | No se pudo leer el feed completo: el pulso del día es desconocido. |
| `error.feedAlerts` | Falla el feed de alertas | No se pudo leer el feed de alertas: no sabemos qué pide actuar hoy. | 80 | No se pudo leer el feed de alertas: no se sabe qué importa hoy. |
| `error.levels` | Falla el reparto por nivel | No se pudieron leer los niveles del día. | 60 | = |
| `access.title` | Pantalla restringida | Acceso restringido | 30 | Detrás de Access |
| `access.body` | | En producción solo se abre con una identidad autorizada. Lo que ves son datos de ejemplo. | 120 | Pantalla restringida: en producción solo se abre con una identidad autorizada por Cloudflare Access. Lo que ves son datos de ejemplo (fixture), no datos reales. |
| `notFound.title` | 404 de página | Página no encontrada | 30 | = |
| `notFound.back` | Botón | Volver a Hoy | 20 | = |

---

## Hoy

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `today.title` | H1 | Hoy | 20 | = |
| `today.lead` | Entradilla | Lo que pide actuar hoy, con qué hacer y para cuándo. | 90 | — |
| `today.kpi.reviewed` | Cifra | CVE revisadas hoy | 24 | CVE con cambios hoy |
| `today.kpi.alerted` | Cifra | Piden actuar (A, B o C) | 24 | Acaban en alerta (A, B o C) |
| `today.kpi.none` | Cifra | Sin alerta (van al resumen diario) | 36 | Sin nivel (solo al resumen diario) |
| `today.kpi.note` | Pie de las cifras | Cuenta toda CVE con algún cambio hoy, también las que solo reciben datos nuevos. | 100 | Cuenta toda CVE con algún cambio hoy, también las que solo se reenriquecen. |
| `today.empty` | Sin alertas | Hoy no hay ninguna vulnerabilidad que pida actuar. Revisadas: {n}. | 80 | Ninguna hoy. |
| `today.funnel.title` | Gráfico | Embudo del día | 30 | = |
| `today.funnel.caption` | Pie | Cada CVE revisada hoy entra arriba. Las que piden actuar caen sobre su tarjeta; el resto sale con su motivo. | 130 | Cada CVE con cambios hoy en el feed completo entra en el embudo; las que acaban en A, B o C caen sobre su tarjeta. |
| `today.byDevice.title` | Gráfico | Dónde cae el trabajo | 30 | = |
| `today.byDevice.caption` | Pie | Alertas del día por tipo de equipo. Al pulsar, por fabricante. | 80 | alertas del día por tipo de equipo y, al pulsar, por fabricante |
| `today.age.title` | Gráfico | Cuánto llevan abiertas | 30 | = |
| `today.age.caption` | Pie | Por alerta: cuándo se publicó, cuándo entró en CISA KEV y si hay versión corregida. | 100 | fecha de publicación, entrada en CISA KEV y si hay versión que lo arregla, de cada alerta del día |
| `today.age.col.published` | Columna | Publicada hace | 18 | = |
| `today.age.col.kev` | Columna | En KEV desde hace | 18 | = |
| `today.age.col.fix` | Columna | Versión corregida | 18 | Arreglo |
| `today.age.log` | Nota del eje | Escala logarítmica de días. | 40 | = |
| `today.changes.title` | Tabla | Cambios del día | 30 | = |
| `today.changes.caption` | Pie | Del feed de alertas, del más reciente al más antiguo. | 70 | = |
| `today.changes.col.time` | Columna | Hora (UTC) | 12 | = |
| `today.changes.col.alert` | Columna | Alerta | 12 | = |
| `today.changes.col.change` | Columna | Cambio | 12 | = |
| `today.changes.col.level` | Columna | Nivel | 12 | = |
| `today.changes.empty` | Sin cambios | Sin cambios hoy. | 30 | = |
| `today.product.missing` | Registro sin producto | Producto no publicado | 30 | = |
| `today.record.missing` | Falla un registro | Registro no disponible: tipo de equipo desconocido. | 60 | ! Registro no disponible: equipo desconocido. |
| `chart.showData` | Botón bajo cada gráfico | Ver los datos | 16 | = |

---

## En vivo

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `live.title` | H1 | Hoy en vivo | 24 | = |
| `live.lead` | Entradilla | Las CVE del día recorren la tubería. Cada estación es un control con su estado real. A la derecha, lo que pide actuar y qué hacer. | 150 | Las CVE del día cruzan la tubería. Cada estación es un control de seguridad, con su estado sacado de los datos. A la derecha, las que más importan y qué hacer con ellas. |
| `live.scene.title` | Título accesible de la escena | Tubería de hoy, control a control | 40 | = |
| `live.scene.desc` | Descripción accesible | Fuentes, reglas, agente acotado, firma, feed y vigilante externo. | 80 | = |
| `live.scene.rules` | Rótulo en la escena | Reglas A · B · C | 20 | = |
| `live.scene.rules.sub` | Rótulo | sin IA | 14 | deterministas, sin IA |
| `live.scene.feed.sub` | Rótulo | lo consultan los clientes | 30 | = |
| `live.scene.untrusted` | Rótulo de zona | Contenido externo, no confiable | 34 | Contenido no confiable · TB-003 |
| `live.scene.sandbox` | Rótulo de zona | Lectura sin ejecución | 34 | Sandbox de solo lectura · TB-003 |
| `live.hint` | Ayuda | Pulsa una CVE para ver su camino y qué hacer, o una estación para ver su control y su prueba. | 110 | Pulsa una CVE para ver su camino y qué hacer, o una estación para ver qué control es y su prueba. |
| `live.tour` | Botón | Recorrido (4 pasos) | 24 | = |
| `live.tour.1` | Paso 1 | Las CVE llegan de fuentes públicas. Si una no responde, sale «sin datos» y nunca se toma por un día tranquilo. | 130 | … sale UNKNOWN y nunca … |
| `live.tour.2` | Paso 2 | Reglas fijas y públicas deciden el nivel. Sin IA. | 130 | — |
| `live.tour.3` | Paso 3 | El agente solo investiga candidatas a B y C. Lee, no ejecuta. Cada cita se comprueba y nunca baja el nivel. | 130 | Solo investiga candidatas B y C. Lee, no ejecuta. Cada cita se verifica y la IA nunca baja el nivel de las reglas. |
| `live.tour.4` | Paso 4 | Todo lo publicado va firmado con una clave que la API no tiene. Cualquiera puede comprobarlo. | 130 | = (con «va firmado») |
| `live.tour.close` / `.skip` | Botones | Cerrar · Saltar | 10 | = |
| `live.top.title` | Panel derecho | Lo que importa hoy | 24 | = |
| `live.top.caption` | Pie | De A a C, y lo más reciente primero. | 50 | nivel A → C, y lo más reciente |
| `live.top.empty` | Sin alertas | Hoy no hay ninguna CVE con nivel A, B o C. | 60 | = |
| `live.top.replayEmpty` | Repetición, sin nada aún | Aún nada con nivel en este momento de la repetición. | 70 | = |
| `live.fix.loading` | Buscando la versión | Buscando la versión corregida en su registro… | 60 | Buscando la solución en su registro… |
| `live.fix.error` | Falla el registro | No se pudo leer su registro: abre la ficha. | 60 | = |
| `live.fix.version` | Con versión | Actualiza a {versión} o posterior. | 60 | {versión} o posterior. |
| `live.fix.none` | Sin versión ni medida | El registro no trae versión corregida. Sigue el aviso del fabricante. | 80 | El registro no trae versión que corrige ni mitigación. |
| `live.fix.mitigation` | Con medida temporal | Mientras tanto: {medida} | 80 | Sin parche: … mitiga |
| `live.cve.path` | Detalle de una CVE | Su camino hoy | 24 | = |
| `live.cve.history` | Detalle | Su historial de nivel | 24 | = |
| `live.cve.what` | Detalle | Qué hacer | 16 | Qué hacer. |
| `live.cve.full` | Enlace | Ficha completa: productos, rangos y fuentes | 50 | = |
| `live.step.rules` | Paso del camino | Reglas: nivel {nivel} | 30 | Reglas: nivel |
| `live.step.agent` | Paso | El agente lee con `fetch_url` (solo GET, dominios permitidos) | 70 | — |
| `live.step.e5` | Paso | Exploit verificado (E5) · nivel final {nivel} | 50 | E5 verificado · max = |
| `live.step.propose` | Paso | La IA propone {nivel} · nivel final {nivel_final} | 60 | Propone {n} · max = |
| `live.step.human` | Paso | Tope de pasos alcanzado: pasa a revisión humana | 60 | Tope de pasos: revisión humana (CTL-006) |
| `live.station.does` / `.stops` / `.last` / `.proof` | Detalle de estación | Qué hace · Qué frena · Último evento · Prueba | 16 | = (sin punto) |
| `live.station.order` | Detalle del verificador | Cómo se valida lo que dice la IA, en orden | 50 | = |
| `live.station.fixed` | Control sin estado | (control fijo, sin estado) | 30 | (propiedad fija, sin estado) |
| `live.agent.title` | Panel | Agente investigador | 24 | = |
| `live.agent.today` | Cifra | Investigaciones hoy | 24 | = |
| `live.agent.cost` | Cifra | Coste hoy | 24 | = |
| `live.agent.blocked` | Cifra | Bajadas bloqueadas | 24 | = |
| `live.agent.reads` | Línea | Leyó {r} registros, {a} avisos y {c} ficheros de código (se leen, no se ejecutan). | 100 | `fetch_url` → … |
| `live.log.title` | Panel | Registro de controles | 30 | = |
| `live.log.caption` | Pie | Hora · control · qué hizo | 40 | hora · control · qué hizo |
| `live.log.empty` | Vacío | Ningún evento todavía en esta ventana. | 50 | = |
| `live.log.noFlow` | Sin documento del día | Sin documento del día no hay registro de controles: solo se publican hechos con dato. | 100 | = |
| `live.funnel.title` | Gráfico | Embudo del día | 30 | = |
| `live.funnel.caption.flow` | Con `flow.json` | Recuento por etapa y alertas por nivel, del documento del día. | 80 | recuento por etapa y alertas por nivel del documento del día |
| `live.funnel.caption.feed` | Solo feed | CVE revisadas hoy y su nivel, del feed completo. Las etapas intermedias no salen por esta vía. | 110 | … las dos etapas del medio no las da esta vía |
| `live.funnel.caption.demo` | Ninguna vía | Ninguna vía respondió: la escena es la de ejemplo. | 60 | ninguna vía respondió: la escena de la demo |
| `live.funnel.note` | Pie | Toda CVE entra en el feed; solo A, B y C avisan. | 60 | = |
| `live.beat.title` | Gráfico | Latido de las fuentes | 30 | = |
| `live.beat.caption` | Pie | Cada lectura de cada fuente, con su hora y lo que trajo, y los tramos sin respuesta. | 100 | = |
| `live.beat.caption.sim` | Pie, lecturas simuladas | Estado de cada fuente y sus tramos sin respuesta. La hora y el volumen de cada lectura, simulados. | 110 | = |
| `live.beat.noFlow` | Sin documento | Sin documento del día no hay recuento por fuente: solo su estado. | 80 | = |
| `live.pulse.title` | Gráfico | Pulso de las 24 horas | 30 | = |
| `live.pulse.caption` | Pie | CVE revisadas en cada hora del día (UTC) y las que acabaron en alerta. | 90 | avisos del documento del día por hora en que se observaron, y las alertas en su hora |
| `live.pulse.axis` | Eje | Hora (UTC) | 12 | = |
| `live.notice.noFlow` | Aviso arriba | La API todavía no publica el documento del día. Aquí solo sale lo real que ya existe: estado de las fuentes, alertas del día y su versión corregida. Agente, citas y firma salen como «previsto». | 220 | … y su solución … |

---

## Tendencias

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `trends.title` | H1 | Tendencias | 20 | = |
| `trends.lead` | Entradilla | Cómo evolucionan las alertas: por día, por mes, por fabricante y por tipo de equipo. | 100 | — |
| `trends.days.title` | Gráfico | Alertas por día y nivel, últimos 30 días | 50 | = |
| `trends.days.caption` | Pie | Alertas de cada nivel por día. Los días sin dato, marcados en la base. | 80 | = |
| `trends.days.demo` | Sin datos aún | La API aún no tiene ningún día con alertas: la serie es de ejemplo. | 80 | … la serie es la de la demo. |
| `trends.year.title` | Gráfico (calendario de 12 meses, un cuadro por día) | Un año de alertas | 30 | Alertas por mes |
| `trends.year.caption` | Pie | Alertas por día de los últimos 12 meses, y días con alguna A. Discontinuo: sin dato. | 100 | alertas por día de los últimos 12 meses y días con alguna de nivel A; hueco discontinuo = sin dato |
| `trends.year.withA` / `.noData` | Leyenda | Días con A · Días sin dato | 16 | = |
| `trends.year.demo` | Sin datos | Aún no hay ningún día con dato: el año es de ejemplo. | 60 | … el año es el de la demo. |
| `trends.vendors.title` | Gráfico | Puesto de cada fabricante por semana | 40 | = |
| `trends.vendors.caption` | Pie | Alertas por fabricante y semana, las 8 últimas. | 60 | = |
| `trends.devices.title` | Gráfico | Alertas por tipo de equipo | 30 | = |
| `trends.devices.caption` | Pie | Últimos 30 días frente a los 30 anteriores. Los avisos revisados por tipo, simulados. | 100 | = |
| `trends.devices.last30` / `.reviewed` | Leyenda | Últimos 30 días · Avisos revisados | 20 | = |
| `trends.devices.simNote` | Nota | Los avisos revisados por tipo de equipo van simulados: la API no publica esa serie. | 100 | Los avisos revisados … van siempre simulados … |
| `trends.flow.title` | Gráfico | Flujo de fuentes a niveles | 30 | = |
| `trends.flow.caption` | Pie | De dónde viene cada CVE de hoy, por qué no alerta y en qué nivel acaba. | 90 | de dónde viene cada aviso de hoy, por qué se descarta y en qué nivel acaba |
| `trends.flow.reasons` | Pie | Motivo de descarte de cada una, del documento del día. | 70 | = |
| `trends.flow.old` | Documento 1.0.0 | Este documento no trae el motivo de cada descarte: solo si pasa la limpieza y su nivel. | 100 | = (sin «(1.0.0)») |
| `trends.flow.demo` | Sin documento | La API aún no publica el documento del día: el flujo es de ejemplo. | 80 | … el flujo es el de la demo. |
| `trends.flow.paths` | Leyenda | CVE por camino | 20 | Avisos por camino |
| `trends.flow.cut` | Recortado | (recortado: es un mínimo) | 30 | = |

---

## Ficha de alerta

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `alert.back` | Enlace | ← Hoy | 12 | = |
| `alert.withdrawn` | Insignia | Retirada | 14 | = |
| `alert.summary` | Bajo el título | Impacto: {impacto} · Publicada {fecha} | 80 | · Impacto: {impact_class} · Publicada |
| `alert.do.title` | Bloque nuevo, arriba | Qué hacer | 16 | — |
| `alert.do.update` | Con versión | Actualiza {producto} a {versión} o posterior. {plazo}. | 120 | — |
| `alert.do.noFix` | Sin versión | Sin versión corregida publicada. Sigue el aviso del fabricante. | 80 | sin versión corregida conocida |
| `alert.do.kevDue` | Con fecha de KEV | Fecha límite de KEV: {fecha} (CISA, agencias federales civiles de EE. UU.). | 90 | — |
| `alert.reasons.title` | Bloque | Por qué tiene este nivel | 30 | Motivos del nivel |
| `alert.products.title` | Bloque | Productos y rangos | 30 | = |
| `alert.products.caption` | Título de tabla | Productos afectados y rangos de versiones | 50 | = |
| `alert.products.col.product` / `.eco` / `.ranges` / `.origin` | Columnas | Producto · Ecosistema / CPE · Versiones afectadas · Origen del rango | 22 | … Rangos afectados … |
| `alert.products.empty` | Sin productos | Sin productos todavía. | 30 | = |
| `alert.signals.title` | Bloque | Evidencia | 20 | Señales |
| `alert.signals.kev` / `.ssvc` / `.epss` / `.exploits` | Filas | CISA KEV · SSVC · EPSS · Exploits | 16 | = |
| `alert.signals.fix` | Fila | Versión corregida | 18 | Parche |
| `alert.signals.none` | Sin exploits | Ninguno conocido | 20 | = |
| `alert.timeline.title` | Bloque | Línea de tiempo | 24 | = |
| `alert.timeline.caption` | Pie | Dos marcas por hecho: cuándo lo publicó la fuente y cuándo lo vimos. | 80 | … y cuándo lo observó el monitor. |
| `alert.timeline.col.fact` / `.published` / `.observed` | Columnas | Hecho · Publicado en la fuente · Visto por vuln-sentinel | 26 | … Observado |
| `alert.sources.title` | Bloque | Fuentes | 16 | = |
| `alert.ai.title` | Bloque | Expediente de IA | 24 | = |
| `alert.ai.done` | Con expediente | El agente revisó esta alerta. Cada cita está comprobada y la IA nunca baja el nivel. | 100 | El investigador revisó esta alerta. La IA nunca baja el nivel. |
| `alert.ai.none` | Sin expediente | Sin expediente: el nivel es el de las reglas. | 60 | Sin expediente: el nivel es solo determinista. |

---

## Fuentes y Métricas (resumen)

| Clave | es | Máx. | Antes |
|---|---|---|---|
| `sources.title` | Fuentes | 20 | = |
| `sources.flow.caption` | Cada fuente alimenta el núcleo; una caída se ve cortada. | 70 | = |
| `sources.table.title` | Estado y última lectura | 30 | Salud y última ejecución |
| `sources.col.*` | Fuente · Estado · Última lectura · Último dato publicado · Vistos / nuevos · Umbral · Error | 22 | … Última ejecución … |
| `metrics.title` | Métricas | 20 | = |
| `metrics.funnel.caption` | Revisadas → elegibles → candidatas → A, B o C, en todo el periodo. | 80 | Ingeridas → … |
| `metrics.perDay.caption` | A, B y C de cada día. | 40 | Lo que despierta a alguien: A, B y C de cada día. |
| `metrics.detection.caption` | Desde que la fuente publica el hecho hasta la alerta. Mediana y p95, en minutos. | 90 | … |
| `metrics.kevLead.caption` | Horas entre la primera alerta B o C y su entrada en CISA KEV (positivo = antes). Precisión ±15 min. | 110 | = |
| `metrics.kevLead.empty` | Todavía ningún caso: ninguna B o C ha entrado después en KEV. | 70 | Sin altas de KEV con alerta previa en el periodo. |
| `metrics.types.caption` | Cambios publicados en el feed completo, por tipo. | 60 | = |

---

## Pendiente para la implementación

- **`live.fix.mitigation`** depende de un campo que el feed no tiene (ver glosario). Hasta que
  exista, no se muestra.
- **`alert.do.*`** es un bloque nuevo: hoy la ficha no tiene «qué hacer» arriba.
- **IDs internos en la UI** (`CTL-001`, `CTL-006`, `TB-003`): fuera del texto visible, en el
  detalle técnico de cada estación, enlazados a `architecture.yaml`.
- **Administración**: fuera de este catálogo (solo la ve Juan).
