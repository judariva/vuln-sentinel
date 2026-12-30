# Catálogo de textos de las pantallas

Preparado para i18n. **No cambia el código**: la implementación es otra tarea.
Base: los textos de `web/src/` en `feat/front5-vivo-tendencias` (29-11-2026) y los textos de la
fase 2 facilitados para VS-COPY-3, corregidos contra el [glosario](glosario.md). La portada está
en [01-portada.md](01-portada.md).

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
| `nav.admin` | Menú; solo con Access | Administración | 18 | = |
| `nav.restricted` | Junto a una entrada restringida | (con acceso restringido) | 26 | (detrás de Access) |
| `nav.theme.light` | Botón de tema | Cambiar a tema claro | 30 | = |
| `nav.theme.dark` | Botón de tema | Cambiar a tema oscuro | 30 | = |
| `nav.group.product` | Menú y pie: nombre del bloque 1 (VS-NAV-1) | Producto | 22 | — |
| `nav.group.panel` | Menú y pie: nombre del bloque 2 | Panel ejecutivo | 22 | — |
| `nav.group.tech` | Menú y pie: nombre del bloque 3 | Para equipos técnicos | 22 | — |
| `nav.docs` | Menú, pie y H1 de `/docs` | Documentación | 16 | — |
| `nav.menu` | Botón del menú en móvil | Menú | 8 | — |
| `foot.more` | Pie: grupo de Claves de firma y Código | Más | 8 | — |
| `purpose.home` | Pregunta bajo el H1 de Inicio | ¿Qué es y qué me resuelve? | 80 | — |
| `purpose.howto` | Pregunta bajo el H1 de Cómo funciona | ¿Con qué criterio decide y qué no hace? | 80 | — |
| `purpose.live` | Pregunta bajo el H1 de En vivo | ¿Qué está haciendo ahora mismo y con qué controles? | 80 | — |
| `purpose.transparency` | Pregunta bajo el H1 de Transparencia | ¿Funciona el monitor, qué se le escapa y cuánto cuesta? | 80 | — |
| `purpose.today` | Pregunta bajo el H1 de Hoy | ¿Qué pide atención hoy? | 80 | — |
| `purpose.alerts` | Pregunta bajo el H1 de Alertas | ¿Qué alertas hay vigentes? Busca una. | 80 | — |
| `purpose.detail` | Pregunta bajo el H1 de la ficha | ¿Qué es esta CVE, qué hago y para cuándo? | 80 | — |
| `purpose.trends` | Pregunta bajo el H1 de Tendencias | ¿Cómo evoluciona y dónde se concentra? | 80 | — |
| `purpose.docs` | Pregunta bajo el H1 de Documentación | ¿Cómo me conecto al feed, lo consumo y compruebo su firma? | 80 | — |
| `docs.lead` | Entradilla de Documentación | Para quien integra el feed en un escáner, un SIEM, un gestor de tickets o un script. | 120 | — |
| `docs.status` | Aviso de Documentación mientras no hay contenido | No hay canal RSS, servidor MCP ni kit de integración. | 140 | — |
| `docs.now.title` | H2 de Documentación | Lo que ya hay | 30 | — |
| `docs.now.reference` | Enlace a la referencia de la API (`/docs/referencia`) | Referencia de la API | 40 | — |
| `docs.now.feed` | Enlace a Cómo funciona#usar-el-feed | Cómo leer el feed | 40 | — |
| `docs.now.sign` | Enlace a Cómo funciona#firma | Cómo comprobar la firma | 40 | — |
| `sources.example` | Sección Fuentes de En vivo con `?ejemplo` | Con datos de ejemplo no se consulta el estado de las fuentes. | 80 | — |
| `sources.example.link` | Enlace al estado real | Ver su estado real | 30 | — |

Nota sobre `purpose.docs`: la página ya trae el tutorial de la primera llamada y las guías
(UI-VS-P1). El mapa (`docs/producto/00-propuesta-portal.md` §5) propone «¿Cómo hago mi primera
llamada y compruebo la firma?»; el texto vigente es el de la fila de arriba.

### Niveles

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `level.A.name` | Insignia y títulos | A · Explotada | 20 | — |
| `level.B.name` | Insignia y títulos | B · Exploit público | 22 | — |
| `level.C.name` | Insignia y títulos | C · Toma de control sin exploit | 34 | — |
| `level.A.chart` | Rótulo en gráficos | A · Explotada | 20 | — |
| `level.B.chart` | Rótulo en gráficos | B · Exploit público | 22 | — |
| `level.C.chart` | Rótulo en gráficos | C · Toma de control | 22 | — |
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
| `device.web_app` | Aplicación web | 20 |
| `device.library` | Librería | 20 |
| `device.iot_ot` | IoT e industrial | 20 |
| `device.os` | Sistema operativo | 20 |
| `device.unknown` | Sin clasificar | 20 |

### Estado de las fuentes

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `source.ok` | Estado | Responde | 12 | ok |
| `source.partial` | Estado | Parcial | 12 | partial |
| `source.unknown` | Estado | Sin datos | 12 | UNKNOWN |
| `source.unknown.short` | Etiqueta corta en la escena | Sin datos | 9 | UNK |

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
| `today.blocks.title` | Antetítulo del bloque L (bloques por tipo de equipo y fabricante) | CVE por tipo de equipo | 30 | Dónde cae el trabajo |
| `today.age.title` | Gráfico | Días desde la publicación | 30 | = |
| `chart.showData` | Botón bajo cada gráfico | Ver los datos | 16 | = |

---

## En vivo

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `live.title` | H1 | En vivo | 24 | = |
| `live.lead` | Entradilla | Las CVE pasan por las fuentes, las reglas y la firma. Puedes ver el estado de cada control y las alertas que requieren atención. | 150 | Las CVE del día cruzan la tubería. Cada estación es un control de seguridad, con su estado sacado de los datos. A la derecha, las que más importan y qué hacer con ellas. |
| `live.scene.title` | Título accesible de la escena | Tubería de hoy, control a control | 40 | = |
| `live.scene.desc` | Descripción accesible | Fuentes, reglas, agente de IA (todavía no está activo), firma, feed y vigilante externo | 90 | = |
| `live.scene.rules` | Rótulo en la escena | Reglas A · B · C | 20 | = |
| `live.scene.rules.sub` | Rótulo | sin IA | 14 | deterministas, sin IA |
| `live.scene.feed.sub` | Rótulo | lo consultan los clientes | 30 | = |
| `live.scene.untrusted` | Rótulo de zona | Contenido externo, no confiable | 34 | Contenido no confiable · TB-003 |
| `live.hint` | Ayuda | Pulsa un control para ver su estado y su prueba. | 110 | Pulsa una CVE para ver su camino y qué hacer, o una estación para ver qué control es y su prueba. |
| `live.tour` | Botón | Recorrido ({n} pasos) | 24 | Recorrido (4 pasos) |
| `live.tour.1` | Paso 1 | Las CVE llegan de fuentes públicas. Si una no responde, sale «sin datos» y nunca se toma por un día tranquilo. | 130 | … sale UNKNOWN y nunca … |
| `live.tour.2` | Paso 2 | Reglas fijas y públicas deciden el nivel. Sin IA. | 130 | — |
| `live.tour.3` | Paso 3 | El agente de IA todavía no está activo. Cuando lo esté, investigará candidatas a B y C, leerá el código sin ejecutarlo y un verificador comprobará cada cita. | 160 | Solo investiga candidatas B y C. Lee, no ejecuta. Cada cita se verifica y la IA nunca baja el nivel de las reglas. |
| `live.tour.4` | Paso 4 | Todo lo publicado va firmado con una clave que la API no tiene. Cualquiera puede comprobarlo. | 130 | = (con «va firmado») |
| `live.station.order` | Detalle del verificador | Cómo se validará lo que diga el agente de IA, en orden | 60 | = |
| `live.station.fixed` | Control sin estado | (control fijo, sin estado) | 30 | (propiedad fija, sin estado) |
| `live.agent.title` | Panel | El agente de IA | 24 | = |
| `live.agent.today` | Cifra | Investigaciones hoy | 24 | = |
| `live.agent.cost` | Cifra | Coste hoy | 24 | = |
| `live.agent.blocked` | Cifra | Bajadas bloqueadas | 24 | = |
| `live.agent.reads` | Línea | Ejemplo: leyó {r}, {a} y {c} (se leen, no se ejecutan). | 100 | `fetch_url` → … |
| `live.log.title` | Panel | Registro de controles | 30 | = |
| `live.log.caption` | Pie | Hora · control · qué hizo | 40 | hora · control · qué hizo |
| `live.log.empty` | Vacío | Ningún evento todavía en esta ventana. | 50 | = |
| `live.log.noFlow` | Sin documento del día | Sin documento del día no hay registro de controles: solo se publican hechos con dato. | 100 | = |
| `live.funnel.title` | Gráfico | Embudo del día | 30 | = |
| `live.funnel.caption.flow` | Con `flow.json` | Recuento por etapa y alertas por nivel, del documento del día. | 80 | recuento por etapa y alertas por nivel del documento del día |
| `live.funnel.caption.feed` | Solo feed | CVE con cambios hoy en el feed completo, y su nivel. Las etapas intermedias no salen por esta vía. | 110 | … las dos etapas del medio no las da esta vía |
| `live.funnel.caption.demo` | Ninguna vía | No se pudieron leer los datos del día. Se muestran datos de ejemplo. | 70 | ninguna vía respondió: la escena de la demo |
| `live.funnel.note` | Pie | Toda CVE entra en el feed; solo A, B y C dan alerta. | 60 | = |
| `live.beat.title` | Gráfico | Latido de las fuentes | 30 | = |
| `live.beat.caption` | Pie | Cada lectura de cada fuente, con su hora y lo que trajo, y los tramos sin respuesta. | 100 | = |
| `live.beat.caption.sim` | Pie, lecturas simuladas | Estado de cada fuente y sus tramos sin respuesta. La hora y el volumen de cada lectura, simulados. | 110 | = |
| `live.beat.noFlow` | Sin documento | Sin documento del día no hay recuento por fuente: solo su estado. | 80 | = |
| `live.pulse.title` | Gráfico | Pulso de las 24 horas | 30 | = |
| `live.pulse.caption` | Pie | CVE vistas por primera vez en cada hora de hoy (UTC) y, de ellas, las que acabaron en alerta. | 100 | avisos del documento del día por hora en que se observaron, y las alertas en su hora |
| `live.pulse.axis` | Eje | Hora (UTC) | 12 | = |
| `live.notice.noFlow` | Aviso arriba | La API todavía no publica el documento del día. Aquí solo sale lo real que ya existe: estado de las fuentes, alertas con novedad hoy y su versión corregida, si la hay. El agente de IA todavía no está activo: agente, citas y firma salen como «previsto». | 260 | … y su solución … |

---

## Tendencias

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `trends.title` | H1 | Tendencias | 20 | = |
| `trends.lead` | Entradilla | Cómo evolucionan las evaluaciones con alerta: por día, por mes, por fabricante y por tipo de equipo. | 100 | — |
| `trends.days.title` | Gráfico | Evaluaciones con alerta por día y nivel, últimos 30 días | 60 | = |
| `trends.days.caption` | Pie | Evaluaciones con alerta de cada nivel por día; una CVE puede contar varios días. Los días sin dato, marcados en la base. | 120 | = |
| `trends.days.demo` | Sin datos aún | La API aún no tiene ningún día con evaluaciones con alerta: la serie es de ejemplo. | 90 | … la serie es la de la demo. |
| `trends.year.title` | Gráfico (calendario de 12 meses, un cuadro por día) | Evaluaciones con alerta por día, últimos 12 meses | 50 | Alertas por mes |
| `trends.year.caption` | Pie | Evaluaciones con alerta por día de los últimos 12 meses, y días con alguna A. Discontinuo: sin dato. | 100 | alertas por día de los últimos 12 meses y días con alguna de nivel A; hueco discontinuo = sin dato |
| `trends.year.demo` | Sin datos | Aún no hay ningún día con dato: el año es de ejemplo. | 60 | … el año es el de la demo. |
| `trends.vendors.title` | Gráfico | Puesto semanal de cada fabricante por evaluaciones con alerta, últimas 8 semanas | 80 | = |
| `trends.vendors.caption` | Pie | Evaluaciones con alerta por fabricante y semana. Se muestran los 6 con más; el resto y las que no traen fabricante se cuentan aparte. | 140 | = |
| `trends.devices.title` | Gráfico | Evaluaciones con alerta por tipo de equipo, últimos 30 días y los 30 anteriores | 80 | = |
| `trends.devices.caption` | Pie | Últimos 30 días frente a los 30 anteriores. Las CVE revisadas por tipo, simuladas. | 100 | = |
| `trends.devices.simNote` | Nota | Las CVE revisadas por tipo de equipo van simuladas: la API todavía no tiene ningún día de esa serie (ingested.by_device_type). | 130 | Los avisos revisados … van siempre simulados … |
| `trends.flow.title` | Gráfico | Flujo de fuentes a niveles | 30 | = |
| `trends.flow.caption` | Pie | Consulta la fuente de cada CVE de hoy, su nivel y por qué no alerta. | 90 | de dónde viene cada aviso de hoy, por qué se descarta y en qué nivel acaba |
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
| `alert.disputed` | Insignia | Disputada por el CNA | 30 | = |
| `alert.summary` | Bajo el título | Impacto: {impacto} · Publicada {fecha} | 80 | · Impacto: {impact_class} · Publicada |
| `alert.do.title` | Bloque nuevo, arriba | Qué hacer | 16 | — |
| `alert.do.update` | Con versión | Actualiza {producto} a {versión} o posterior. {plazo}. | 120 | — |
| `alert.do.noFix` | Sin versión | Sin versión corregida publicada. Sigue el aviso del fabricante. | 80 | sin versión corregida conocida |
| `alert.do.kevDue` | Con fecha de KEV | Fecha límite de KEV: {fecha} (CISA, agencias federales civiles de EE. UU.). | 90 | — |
| `alert.products.title` | Bloque | Productos y rangos | 30 | = |
| `alert.products.caption` | Título de tabla | Productos afectados y rangos de versiones | 50 | = |
| `alert.products.col.product` / `.eco` / `.ranges` / `.origin` | Columnas | Producto · Ecosistema / CPE · Versiones afectadas · Origen del rango | 22 | … Rangos afectados … |
| `alert.products.empty` | Sin productos | Sin productos todavía. | 30 | = |
| `alert.signals.title` | Bloque | Evidencia | 20 | Señales |
| `alert.signals.fix` | Fila | Versión corregida | 18 | Parche |
| `alert.signals.none` | Sin exploits | Ninguno conocido | 20 | = |
| `alert.timeline.title` | Bloque | Línea de tiempo | 24 | = |
| `alert.timeline.caption` | Pie | Dos marcas por hecho: cuándo lo publicó la fuente y cuándo lo vimos. | 80 | … y cuándo lo observó el monitor. |
| `alert.timeline.col.fact` / `.published` / `.observed` | Columnas | Hecho · Publicado en la fuente · Visto por vuln-sentinel | 26 | … Observado |
| `alert.sources.title` | Bloque | Fuentes | 16 | = |
| `alert.ai.title` | Bloque | Expediente de IA | 24 | = |
| `alert.ai.done` | Con expediente | El agente revisó esta alerta. Cada cita está comprobada y la IA nunca baja el nivel. | 100 | El investigador revisó esta alerta. La IA nunca baja el nivel. |

---

## Fuentes y Métricas (resumen)

| Clave | es | Máx. | Antes |
|---|---|---|---|
| `sources.title` | Fuentes | 20 | = |
| `sources.table.title` | Estado y última lectura | 30 | Salud y última ejecución |
| `metrics.funnel.caption` | Evaluaciones del periodo, sumadas día a día (una CVE puede contar varios días): vistas por primera vez (sin la carga inicial); elegibles (recientes o con una señal nueva que sube el nivel); candidatas (elegibles con producto expuesto a Internet y un impacto que cuenta); y evaluaciones con alerta (A, B o C). | 310 | Ingeridas → … |
| `metrics.perDay.caption` | Evaluaciones que acaban en A, B o C cada día. Una CVE puede contar varios días. | 80 | Lo que despierta a alguien: A, B y C de cada día. |
| `metrics.detection.caption` | Desde que la fuente publica el hecho hasta la alerta. Mediana (la mitad de los casos tarda menos) y p95 (el 95 % tarda menos), en minutos, del {day} (UTC). La última columna cuenta las evaluaciones con alerta de ese nivel ese día: no es el tamaño de muestra de p50 y p95, que la API todavía no publica. | 310 | … |
| `metrics.kevLead.caption` | Horas entre la primera alerta B o C y la entrada en CISA KEV, según cuándo la vimos (positivo = antes). Precisión ±15 min, la del sondeo. | 140 | = |
| `metrics.kevLead.empty` | Todavía ningún caso: ninguna B o C ha entrado después en KEV en el periodo. | 90 | Todavía ningún caso: ninguna B o C ha entrado después en KEV. |

---

## Pendiente para la implementación

- La medida temporal («Mientras tanto») depende de un campo que el feed no tiene (ver glosario). Hasta que
  exista, no se muestra; las claves `live.fix.*` se retiraron con la lista «Lo que importa hoy».
- **`alert.do.*`** es un bloque nuevo: hoy la ficha no tiene «qué hacer» arriba.
- **IDs internos en la UI** (`CTL-001`, `CTL-006`, `TB-003`): fuera del texto visible, en el
  detalle técnico de cada estación, enlazados a `architecture.yaml`.
- **Administración**: fuera de este catálogo (solo la ve Juan).

---

## Fase 2 · Alertas, filtros y comprobaciones

Las claves de esta sección sustituyen los textos escritos directamente en la web en la fase 2. Los recuentos usan `{n}` y `{total}`; el código debe aplicar el formato y el plural del idioma. «Sin datos» indica una lectura fallida, no una cifra cero.

### Alertas

| Clave | Contexto | es | Máx. | Antes en la web |
|---|---|---|---:|---|
| `nav.alerts` | Menú | Alertas | 14 | = |
| `alerts.title` | H1 | Alertas | 24 | Alertas |
| `alerts.lead` | Entradilla | Alertas vigentes, de A a C. Busca una CVE o filtra por nivel, tipo de equipo y fabricante. | 120 | Todo lo que está en alerta ahora, de la más urgente a la menos. Busca una CVE o filtra por nivel, tipo de equipo y fabricante. |
| `alerts.search.label` | Campo | Buscar por CVE | 30 | = |
| `alerts.search.button` | Botón | Buscar | 16 | = |
| `alerts.filter.level` | Filtro | Nivel | 20 | Nivel |
| `alerts.filter.type` | Filtro | Tipo de equipo | 24 | Tipo de equipo |
| `alerts.filter.vendor` | Filtro | Fabricante | 24 | Fabricante |
| `alerts.filter.all` | Opción sin filtro | Todos | 16 | = |
| `alerts.col.alert` | Columna | Alerta | 28 | = |
| `alerts.col.level` | Columna | Nivel | 28 | = |
| `alerts.col.type` | Columna | Tipo de equipo | 28 | = |
| `alerts.col.product` | Columna | Fabricante y producto | 28 | = |
| `alerts.col.cvss` | Columna | CVSS | 28 | = |
| `alerts.col.kevDue` | Columna | Fecha límite de KEV | 28 | = |
| `alerts.col.first` | Columna | Primera alerta (UTC) | 28 | = |
| `alerts.col.last` | Columna | Último cambio (UTC) | 28 | = |
| `alerts.count.one` | Recuento sin filtros | {n} alerta vigente. | 48 | N alertas activas. |
| `alerts.count.other` | Recuento sin filtros | {n} alertas vigentes. | 48 | N alertas activas. |
| `alerts.count.filtered` | Recuento con filtros | Coincidencias con estos filtros: {n} de {total}. | 70 | N de M alertas con estos filtros. |
| `alerts.clear` | Botón | Quitar los filtros | 30 | = |
| `alerts.empty` | Feed leído, sin alertas | Ninguna alerta vigente. | 40 | = |
| `alerts.empty.filtered` | Feed leído, sin coincidencias | Ninguna alerta con estos filtros. | 50 | = |
| `alerts.withdrawn` | CVE retirada | Retirada el {fecha} | 40 | = |
| `alerts.kev.none` | Sin fecha límite publicada | Sin fecha | 24 | sin fecha |
| `alerts.kev.note` | Pie de columna | La fecha límite de KEV solo obliga a las agencias federales civiles de EE. UU. Para los demás, sirve de referencia. | 140 | Pie sin transcripción literal. |
| `alerts.cvss.note` | Pie de columna | La nota CVSS se muestra, pero no decide el nivel. | 70 | El CVSS solo se enseña: el nivel no depende de él. |
| `alerts.filter.ignored` | Filtro de URL no válido | No se entiende el filtro {x} de la dirección. No se aplica. | 100 | No se ha entendido el filtro {x} de la dirección: no se aplica. |
| `alerts.legacy` | Feed de alertas 1.0.0 | Este feed 1.0.0 no incluye todos los datos de esta tabla. | 100 | Mensaje sin transcripción literal. |
| `notFound.search` | 404, CVE indicada | Buscar {CVE} en Alertas | 60 | = |
| `alert.notFound.search` | Ficha no encontrada | Buscar {CVE} en Alertas | 60 | = |
| `alert.device.link.type` | Enlace accesible | Ver todas las alertas de este tipo de equipo | 70 | ver todas las alertas de este tipo |
| `alert.device.link.vendor` | Enlace accesible | Ver todas las alertas de este fabricante | 70 | ver todas las alertas de este fabricante |

### Hoy · filtros y bloques

| Clave | Contexto | es | Máx. | Antes en la web |
|---|---|---|---:|---|
| `today.filter.level` | Etiqueta de filtro | Nivel: | 20 | = |
| `today.filter.type` | Filtro activo | Tipo de equipo: <b>{type}</b>. | 60 | = |
| `today.filter.clearType` | Botón | Quitar el filtro de tipo | 40 | = |
| `today.filter.count` | Recuento filtrado | Alertas listadas con estos filtros: {n} de {total}. | 80 | N de M alertas listadas con estos filtros. |
| `today.filter.empty` | Sin coincidencias | Ninguna con estos filtros. | 40 | = |
| `card.type.link` | Enlace accesible | Ver las alertas con novedad hoy de este tipo de equipo | 70 | ver las alertas de hoy de este tipo |
| `blocks.hint.filter` | Ayuda de bloques | Pulsa un tipo de equipo para ver el detalle y filtrar las alertas. | 90 | Pulsa un tipo de equipo para ampliarlo y filtrar las alertas. |
| `blocks.hint.open` | Ayuda de bloques | Pulsa un bloque con alerta para abrir su ficha. | 70 | = |

### Hoy · cambios desde ayer

Esta lista compara dos lecturas del feed de alertas. No reutiliza la antigua tabla «Cambios del día».

| Clave | Contexto | es | Máx. | Antes en la web |
|---|---|---|---:|---|
| `today.changes.sinceYesterday.title` | Título | Cambios en las últimas 24 horas | 40 | = |
| `today.changes.sinceYesterday.lead` | Entradilla | Del {from} al {to}, según el feed de alertas. | 100 | Del {desde} al {hasta}, en el feed de alertas. |
| `today.changes.sinceYesterday.new` | Grupo | Nuevas | 24 | = |
| `today.changes.sinceYesterday.raised` | Grupo | Suben de nivel | 30 | = |
| `today.changes.sinceYesterday.kev` | Grupo | Entran en KEV | 30 | = |
| `today.changes.sinceYesterday.count.one` | Recuento de grupo | <mono>{n}</mono> caso | 30 | N casos |
| `today.changes.sinceYesterday.count.other` | Recuento de grupo | <mono>{n}</mono> casos | 30 | N casos |
| `today.changes.sinceYesterday.empty` | Comparación leída, sin cambios | Ningún cambio en las últimas 24 horas. | 50 | Vacío sin transcripción literal. |
| `today.changes.sinceYesterday.error` | Falla la consulta de cambios | No se pudieron leer los cambios de las últimas 24 horas. Eso no significa que no los haya. | 90 | No se pudieron comparar los feeds de ayer y hoy. |
| `today.changes.sinceYesterday.kevUnknown.one` | Ficha ilegible | No se pudo leer {n} ficha: no sabemos si entró en KEV. | 110 | De N no se pudo leer la ficha: no sabemos si entraron en KEV. |
| `today.changes.sinceYesterday.kevUnknown.other` | Fichas ilegibles | No se pudieron leer {n} fichas: no sabemos si entraron en KEV. | 110 | De N no se pudo leer la ficha: no sabemos si entraron en KEV. |
| `today.changes.sinceYesterday.source` | Pie | Fuente: /v1/feed/alerts/changes?since= y, para KEV, la ficha firmada de cada CVE. Una alerta nueva que además sube cuenta como nueva. | 140 | Fuente: feed de alertas de ambos días. |

### Fuentes

| Clave | Contexto | es | Máx. | Antes en la web |
|---|---|---|---:|---|
| `header.sources` | Estado global en cabecera | Fuentes {n}/{total} | 40 | Fuentes N/N |
| `header.sources.label` | Nombre accesible del estado global | {n} de {total} fuentes con datos | 80 | Nombre accesible sin transcripción literal. |
| `header.sources.link` | Enlace accesible | Ver el estado de las fuentes | 60 | Nombre accesible sin transcripción literal. |
| `sources.lead` | Entradilla | Estado de cada fuente y hora de su última lectura. Si una fuente no responde, se marca «Sin datos». | 100 | Texto sin transcripción literal. |
| `sources.summary.complete` | Resumen global | Todas las fuentes tienen datos. | 70 | Texto sin transcripción literal. |
| `sources.summary.partial` | Resumen global | Algunas fuentes tienen datos parciales. | 80 | Texto sin transcripción literal. |
| `sources.summary.noData` | Resumen global | Hay fuentes sin datos. Lo que depende de ellas no se puede confirmar. | 110 | Texto sin transcripción literal. |
| `sources.col.source` | Columna | Fuente | 32 | Fuente |
| `sources.col.state` | Columna | Estado | 32 | Estado |
| `sources.col.since` | Columna | Desde (UTC) | 32 | = |
| `sources.col.lastOk` | Columna | Última lectura correcta (UTC) | 36 | = |
| `sources.col.runs` | Columna | Lecturas hoy | 32 | = |
| `sources.failingSince` | Fuente sin datos | Sin datos desde {date} | 60 | falla desde {fecha} |

### Tendencias, Transparencia y firma

| Clave | Contexto | es | Máx. | Antes en la web |
|---|---|---|---:|---|
| `trends.period.title` | Título | El periodo en cifras | 40 | = |
| `trends.flowMoved` | Enlace a En vivo | El flujo de fuentes a niveles de hoy está en <link>En vivo</link>. | 90 | = |
| `transparency.title` | H1 | Transparencia | 30 | Texto sin transcripción literal. |
| `transparency.kevMissed.title` | Métrica | En CISA KEV sin alerta A o B previa | 40 | = |
| `transparency.kevMissed.desc` | Descripción | Altas en CISA KEV del periodo, en productos con categoría, que no tenían una alerta A o B nuestra antes. Se compara con cuándo la vimos nosotros, no con la fecha de CISA, así que incluye el retraso de ingesta (como mucho un ciclo de sondeo). La carga inicial no cuenta. | 270 | Descripción sin transcripción literal. |
| `transparency.kevConsistency.title` | Métrica | Coherencia de A con KEV | 50 | = |
| `transparency.pending` | Antes del cálculo diario | Sin datos: la API todavía no publica esta métrica en el periodo. | 100 | = |
| `transparency.daysWithCases` | V6, cifra | Días con algún caso: {n}. La API publica la mediana de cada día, todavía sin el número de casos de ese día. | 110 | Días con algún caso… |
| `transparency.cost.title` | Bloque | Coste del mes | 30 | = |
| `transparency.signature.title` | Bloque | Firma | 30 | = |
| `signature.valid` | Firma comprobada en navegador | Firma de {qué} válida. Se ha comprobado en tu navegador con los datos que ves (clave {kid}). | 140 | Firma de {qué} comprobada en tu navegador sobre los mismos datos que ves (clave {kid})… |
| `signature.invalid` | Firma no válida | La firma de {qué} no es válida para los datos que ves. No te fíes de esta copia. | 120 | La firma de {qué} no cuadra con lo que ves: no te fíes de esta copia. |
| `signature.unchecked` | No se pudo comprobar | Firma de {qué} sin comprobar. No sabemos si esta copia coincide con la publicada. | 120 | Firma de {qué} sin comprobar… |

### Claves retiradas

No se deben volver a usar las claves de esta tabla. Las antiguas `today.changes.*` nombraban una tabla de cambios del día; la comparación nueva tiene las claves `today.changes.sinceYesterday.*`. `sources.col.*` incluía «Umbral» y «Error», columnas que la pantalla ya no muestra.

| Clave retirada | Valor anterior | Motivo |
|---|---|---|
| `alert.reasons.title` | Por qué tiene este nivel | Sustituida por `alert.reasons.lead` |
| `alert.signals.kev` | CISA KEV | Sustituida por `alert.signals.kev.yes` y `.no` |
| `alert.ai.none` | Sin expediente: el nivel es el de las reglas. | Sin uso: sin agente no hay tarjeta |
| `today.changes.title` | Cambios del día | Tabla sustituida |
| `today.changes.caption` | Del feed de alertas, del más reciente al más antiguo. | Tabla sustituida |
| `today.changes.col.time` | Hora (UTC) | Columna retirada |
| `today.changes.col.alert` | Alerta | Columna retirada |
| `today.changes.col.change` | Cambio | Columna retirada |
| `today.changes.col.level` | Nivel | Columna retirada |
| `today.changes.empty` | Sin cambios hoy. | Vacío de la tabla retirada |
| `sources.col.*` | Fuente · Estado · Última lectura · Último dato publicado · Vistos / nuevos · Umbral · Error | Esquema de columnas retirado |

---

## Puesta al día (UI-VS-P0, 17-12-2026)

Claves de la web que no tenían fila. El texto es el de `web/src/i18n/`; **Contexto** es la pantalla y el bloque de la clave. Máx.: largo con espacios, redondeado a 10 por arriba, y cabe el inglés.

### Documentación, guías y referencia

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `docs.fetch` | Documentación · `fetch` | Descarga las alertas vigentes sin reformatear el archivo. Debes ver 200. | 80 | — |
| `docs.guides` | Documentación · `guides` | Guías | 10 | — |
| `docs.proof` | Documentación · `proof` | Descarga la firma y la clave pública del montaje. | 50 | — |
| `docs.setup` | Documentación · `setup` | Necesitas el clon con su entorno Python, curl y el montaje local en marcha. Para arrancarlo desde la raíz del clon, ejecuta este comando en otra terminal: | 170 | — |
| `docs.setup.cmd` | Documentación · `setup` | Comando para arrancar el montaje local | 40 | — |
| `docs.start` | Documentación · `start` | Empezar: comprueba tu primera descarga | 40 | — |
| `docs.steps` | Documentación · `steps` | Desde la raíz del clon, copia los tres bloques en orden en la misma terminal. | 90 | — |
| `docs.verify` | Documentación · `verify` | Comprueba la firma. Si coincide, el verificador termina con código 0. Esto no verifica la identidad ni la frescura: para eso, sigue las guías. | 150 | — |
| `guide.age` | Guías · `age` | Exigir frescura | 20 | — |
| `guide.age.body` | Guías · `age` | Para latest.json, añade --max-age 30m si tu límite es media hora. Tras comprobar la firma, el verificador rechaza una fecha más antigua que el límite. La cabecera dinámica de cambios no tiene firma en la API pública; verifica las horas selladas, pero no les exijas frescura si no tienen fecha de publicación. | 310 | — |
| `guide.cursor` | Guías · `cursor` | Procesa la página antes de guardar next. Pásalo como since en la siguiente petición; mientras has_more sea true, sigue leyendo. Si el cursor caduca (410), retoma la sincronización desde la instantánea indicada en la respuesta. | 230 | — |
| `guide.inventory` | Guías · `inventory` | Cruzar con tu inventario | 30 | — |
| `guide.inventory.body` | Guías · `inventory` | Abre /v1/vulns/{id}.json para cada cambio. Compara el paquete, el ecosistema y los rangos afectados de la ficha OSV con el producto y la versión instalados. Para productos de fabricante, consulta también database_specific. Si faltan datos para decidir, no descartes el equipo como no afectado. | 300 | — |
| `guide.pin` | Guías · `pin` | Fijar la huella de la clave | 30 | — |
| `guide.pin.body` | Guías · `pin` | Obtén la huella de docs/feed/keys.md en el repositorio o de las notas de la versión, no del mismo servidor que entrega el documento. Añade --expected-thumbprint HUELLA al verificador del tutorial. Durante una rotación puedes repetir la opción para aceptar las dos claves publicadas. | 290 | — |
| `guide.rollback` | Guías · `rollback` | Detectar un retroceso | 30 | — |
| `guide.rollback.body` | Guías · `rollback` | Añade --state estado-latest.json en cada comprobación de latest.json. Conserva ese fichero entre consultas, uno por URL. Una fecha firmada anterior a la última aceptada se rechaza; la misma fecha es válida. | 210 | — |
| `guide.signature` | Guías · `signature` | El proceso que publica latest.json firma sus bytes exactos con ES256. La API sirve el documento y su firma por separado (.jws). Usa los archivos sin modificar, como en el tutorial. | 190 | — |
| `guide.sync` | Guías · `sync` | Sincronizar por cambios | 30 | — |
| `reference.changes` | Referencia de la API · `changes` | Cambios entre versiones | 30 | — |
| `reference.changes.accept` | Referencia de la API · `changes` | Acepta cualquier schema_version 1.x, no una versión exacta. | 60 | — |
| `reference.changes.ignore` | Referencia de la API · `changes` | Ignora los campos que no conoces y acepta tipos de equipo nuevos. | 70 | — |
| `reference.changes.lead` | Referencia de la API · `changes` | Dentro de 1.x solo se añaden campos y tipos de equipo: nada se quita ni se renombra. Para quien consume el feed significa: | 130 | — |
| `reference.changes.old` | Referencia de la API · `changes` | Lo ya sellado no se reescribe: una hora antigua puede seguir en 1.0.0, con sus bytes y su firma. | 110 | — |
| `reference.changes.strict` | Referencia de la API · `changes` | No valides con un esquema cerrado de una versión anterior: el de 1.0.0 no admite campos nuevos. | 100 | — |
| `reference.col.always` | Referencia de la API · `col` | Siempre presente | 20 | — |
| `reference.col.code` | Referencia de la API · `col` | Código | 10 | — |
| `reference.col.content` | Referencia de la API · `col` | Contenido | 10 | — |
| `reference.col.desc` | Referencia de la API · `col` | Descripción | 20 | — |
| `reference.col.headers` | Referencia de la API · `col` | Cabeceras | 10 | — |
| `reference.col.in` | Referencia de la API · `col` | Dónde | 10 | — |
| `reference.col.method` | Referencia de la API · `col` | Método | 10 | — |
| `reference.col.name` | Referencia de la API · `col` | Nombre | 10 | — |
| `reference.col.path` | Referencia de la API · `col` | Ruta | 10 | — |
| `reference.col.required` | Referencia de la API · `col` | Requerido | 10 | — |
| `reference.col.summary` | Referencia de la API · `col` | Qué da | 20 | — |
| `reference.col.type` | Referencia de la API · `col` | Tipo | 10 | — |
| `reference.common` | Referencia de la API · `common` | Antes de empezar | 20 | — |
| `reference.doc.alerts-latest` | Referencia de la API · `doc` | Alertas vigentes | 20 | — |
| `reference.doc.changes` | Referencia de la API · `doc` | Índice de cambios | 20 | — |
| `reference.doc.cost` | Referencia de la API · `doc` | Coste por mes | 20 | — |
| `reference.doc.digest` | Referencia de la API · `doc` | Resumen diario | 20 | — |
| `reference.doc.error` | Referencia de la API · `doc` | Error | 10 | — |
| `reference.doc.feed` | Referencia de la API · `doc` | Registro de una CVE | 20 | — |
| `reference.doc.gone` | Referencia de la API · `doc` | Fuera de la retención (410) | 30 | — |
| `reference.doc.jwks` | Referencia de la API · `doc` | Claves públicas (JWKS) | 30 | — |
| `reference.doc.metricsdaily` | Referencia de la API · `doc` | Métricas diarias | 20 | — |
| `reference.doc.today-flow` | Referencia de la API · `doc` | Documento del día | 20 | — |
| `reference.documents` | Referencia de la API · `documents` | Documentos y campos | 20 | — |
| `reference.documents.lead` | Referencia de la API · `documents` | «Siempre presente» se refiere al objeto que contiene el campo: si ese objeto falta, sus campos también. Las señales salen de fuentes públicas, como CISA KEV (catálogo de vulnerabilidades explotadas). | 200 | — |
| `reference.documents.show` | Referencia de la API · `documents` | Ver los {n} campos | 20 | — |
| `reference.documents.source` | Referencia de la API · `documents` | De {file} | 20 | — |
| `reference.documents.version` | Referencia de la API · `documents` | schema_version {version} | 30 | — |
| `reference.example` | Referencia de la API · `example` | Ejemplo | 10 | — |
| `reference.example.kid` | Referencia de la API · `example` | Su kid es un nombre fijo, que no es la huella RFC 7638 de la clave: en producción, la clave en uso lleva su huella. | 130 | — |
| `reference.example.note` | Referencia de la API · `example` | Datos de ejemplo: respuesta de la API sobre el montaje local, con CVE ficticias y con claves y firmas de desarrollo, no las de producción. | 140 | — |
| `reference.example.trimmed` | Referencia de la API · `example` | Las listas van recortadas a su primer elemento. | 50 | — |
| `reference.eyebrow` | Referencia de la API · `eyebrow` | Documentación | 20 | — |
| `reference.fields` | Referencia de la API · `fields` | Campos: {name} | 20 | — |
| `reference.in.header` | Referencia de la API · `in` | cabecera | 10 | — |
| `reference.in.path` | Referencia de la API · `in` | ruta | 10 | — |
| `reference.in.query` | Referencia de la API · `in` | consulta | 10 | — |
| `reference.lead` | Referencia de la API · `lead` | Rutas, códigos, cabeceras y campos de la API pública, versión {version} del contrato. Todo sale de la descripción OpenAPI y de los esquemas; lo que el esquema no describe lleva una descripción escrita a mano. | 240 | — |
| `reference.no` | Referencia de la API · `no` | No | 10 | — |
| `reference.older` | Referencia de la API · `older` | Las horas con solo entradas anteriores a 1.1.0 siguen el esquema {schema}. | 80 | — |
| `reference.older.signed` | Referencia de la API · `older` | Un documento firmado antes de esta versión sigue su propio esquema; el anterior es {schema}. | 100 | — |
| `reference.openapi` | Referencia de la API · `openapi` | Descargar el OpenAPI (YAML) | 30 | — |
| `reference.params` | Referencia de la API · `params` | Parámetros | 10 | — |
| `reference.params.caption` | Referencia de la API · `params` | Parámetros de {path} | 20 | — |
| `reference.params.none` | Referencia de la API · `params` | Sin parámetros. | 20 | — |
| `reference.responses` | Referencia de la API · `responses` | Respuestas | 10 | — |
| `reference.responses.caption` | Referencia de la API · `responses` | Respuestas de {path} | 20 | — |
| `reference.routes` | Referencia de la API · `routes` | Rutas | 10 | — |
| `reference.routes.caption` | Referencia de la API · `routes` | Todas las rutas públicas | 30 | — |
| `reference.table.scroll` | Referencia de la API · `table` | {caption} (desplazable) | 30 | — |
| `reference.title` | Referencia de la API · `title` | Referencia de la API | 20 | — |
| `reference.toc` | Referencia de la API · `toc` | En esta página | 20 | — |
| `reference.yes` | Referencia de la API · `yes` | Sí | 10 | — |

### Menú y pie

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `foot.code` | Pie · `code` | Código | 10 | — |
| `foot.keys` | Pie · `keys` | Claves de firma | 20 | — |
| `nav.brand.label` | Menú y pie · `brand` | {brand}: Inicio | 20 | — |
| `nav.footer` | Menú y pie · `footer` | Pie | 10 | — |
| `nav.howto` | Menú y pie · `howto` | Cómo funciona | 20 | — |
| `nav.lang.label` | Menú y pie · `lang` | Read this page in English | 30 | — |
| `nav.lang.switch` | Menú y pie · `lang` | English | 10 | — |
| `nav.main` | Menú y pie · `main` | Principal | 10 | — |
| `nav.reference` | Menú y pie · `reference` | Referencia de la API | 20 | — |
| `nav.theme.dark.short` | Menú y pie · `theme` | Oscuro | 10 | — |
| `nav.theme.light.short` | Menú y pie · `theme` | Claro | 10 | — |
| `nav.transparency` | Menú y pie · `transparency` | Transparencia | 20 | — |

### En vivo y Fuentes

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `live.agent.advisory.one` | En vivo · `agent` | {n} aviso | 20 | — |
| `live.agent.advisory.other` | En vivo · `agent` | {n} avisos | 20 | — |
| `live.agent.blocked.n` | En vivo · `agent` | {n} bloqueada (CTL-004). | 30 | — |
| `live.agent.busy` | En vivo · `agent` | investiga (ejemplo) | 30 | — |
| `live.agent.code.one` | En vivo · `agent` | {n} fichero de código | 30 | — |
| `live.agent.code.other` | En vivo · `agent` | {n} ficheros de código | 30 | — |
| `live.agent.cost.value` | En vivo · `agent` | {cost} de {cap} USD | 20 | — |
| `live.agent.idle` | En vivo · `agent` | en espera | 10 | — |
| `live.agent.none` | En vivo · `agent` | Sin investigación en curso en este momento de la repetición. | 60 | — |
| `live.agent.none.queue` | En vivo · `agent` | {n} en cola. | 20 | — |
| `live.agent.queue` | En vivo · `agent` | {n} en cola | 20 | — |
| `live.agent.record.one` | En vivo · `agent` | {n} registro | 20 | — |
| `live.agent.record.other` | En vivo · `agent` | {n} registros | 20 | — |
| `live.agent.steps` | En vivo · `agent` | {n} pasos de {max} (tope) | 30 | — |
| `live.agent.tools.and` | En vivo · `agent` |  y  | 10 | — |
| `live.agent.tools.label` | En vivo · `agent` | El agente de IA todavía no está activo. Cuando lo esté, tendrá estas herramientas: <tools/>. Tendrá topes de pasos y de coste al día. | 140 | — |
| `live.bay.atLeast` | En vivo · `bay` | al menos  | 10 | — |
| `live.bay.atMost` | En vivo · `bay` | como mucho  | 20 | — |
| `live.bay.dec` | En vivo · `bay` | Decisiones | 10 | — |
| `live.bay.dec.atMost` | En vivo · `bay` | La lista del documento del día va recortada: A, B y C son un máximo y pueden incluir CVE retiradas; «sin alerta» y las retiradas, un mínimo. | 140 | — |
| `live.bay.dec.chip.max.one` | En vivo · `bay` | como mucho {n} alerta con novedad hoy | 40 | — |
| `live.bay.dec.chip.max.other` | En vivo · `bay` | como mucho {n} alertas con novedad hoy | 40 | — |
| `live.bay.dec.chip.min.one` | En vivo · `bay` | al menos {n} alerta con novedad hoy | 40 | — |
| `live.bay.dec.chip.min.other` | En vivo · `bay` | al menos {n} alertas con novedad hoy | 40 | — |
| `live.bay.dec.chip.one` | En vivo · `bay` | {n} alerta con novedad hoy | 30 | — |
| `live.bay.dec.chip.other` | En vivo · `bay` | {n} alertas con novedad hoy | 40 | — |
| `live.bay.dec.cut` | En vivo · `bay` | El feed completo no se ha leído entero: cada nivel es un mínimo. | 70 | — |
| `live.bay.dec.feedOnly` | En vivo · `bay` | solo feed | 10 | — |
| `live.bay.dec.noLatest` | En vivo · `bay` | Sin latest.json no se sabe cuáles están retiradas: no se reparten por nivel. | 80 | — |
| `live.bay.dec.withdrawn.one` | En vivo · `bay` | {n} retirada | 20 | — |
| `live.bay.dec.withdrawn.other` | En vivo · `bay` | {n} retiradas | 20 | — |
| `live.bay.in` | En vivo · `bay` | Entrada | 10 | — |
| `live.bay.partial` | En vivo · `bay` | PAR | 10 | — |
| `live.bay.srcUnknown` | En vivo · `bay` | Sin datos del estado de las fuentes. | 40 | — |
| `live.beat.caption.head` | En vivo · `beat` | Estado actual de cada fuente y desde cuándo. Las lecturas, simuladas. | 70 | — |
| `live.beat.col.gaps` | En vivo · `beat` | Tramos sin respuesta | 30 | — |
| `live.beat.col.runs` | En vivo · `beat` | Lecturas | 10 | — |
| `live.beat.col.source` | En vivo · `beat` | Fuente | 10 | — |
| `live.beat.col.state` | En vivo · `beat` | Estado | 10 | — |
| `live.beat.down` | En vivo · `beat` | ◌ sin datos · sin respuesta desde {at} | 40 | — |
| `live.beat.down.short` | En vivo · `beat` | ◌ sin datos desde {at} UTC | 30 | — |
| `live.beat.missing` | En vivo · `beat` | la hora y el volumen de cada lectura (source_runs) | 50 | — |
| `live.beat.ok` | En vivo · `beat` | ● al día · última lectura a las {at} UTC | 40 | — |
| `live.beat.ok.none` | En vivo · `beat` | ● al día | 20 | — |
| `live.beat.ok.short` | En vivo · `beat` | ● al día · {at} UTC | 30 | — |
| `live.beat.simulated` | En vivo · `beat` | ritmo de las lecturas; los estados son reales | 50 | — |
| `live.beat.sr.gaps` | En vivo · `beat` | ; {n} tramo(s) sin respuesta en el periodo | 50 | — |
| `live.beat.sr.since` | En vivo · `beat` |  desde las {at} | 20 | — |
| `live.beat.table` | En vivo · `beat` | Estado de cada fuente | 30 | — |
| `live.clock.ago` | En vivo · `clock` | hace {h} h | 10 | — |
| `live.clock.asOf` | En vivo · `clock` | datos de las {at} UTC · sin documento del día no hay recorrido que repetir | 80 | — |
| `live.clock.between` | En vivo · `clock` | entre las {from} y las {to} UTC | 40 | — |
| `live.clock.level` | En vivo · `clock` | Nivel {level} | 20 | — |
| `live.clock.n` | En vivo · `clock` | {n} CVE | 10 | — |
| `live.clock.none` | En vivo · `clock` | sin datos de hora | 20 | — |
| `live.clock.now` | En vivo · `clock` | ahora | 10 | — |
| `live.clock.replay` | En vivo · `clock` | repetición ×60 de las últimas 2 h · {at} UTC | 50 | — |
| `live.clock.total` | En vivo · `clock` | total del día (UTC) | 20 | — |
| `live.count.noData` | En vivo · `count` | Sin datos | 10 | — |
| `live.ev.absent` | En vivo · `ev` | El documento del día (ADR-0029) aún no se publica. Sin ese dato este control no se pinta activo. | 110 | — |
| `live.ev.allOk` | En vivo · `ev` | {n} de {n} fuentes responden en el índice del feed. | 60 | — |
| `live.ev.down` | En vivo · `ev` | La fuente {name} está en «{status}» desde las {since} UTC. | 60 | — |
| `live.ev.downTail` | En vivo · `ev` | Lo que publique entrará al volver. | 50 | — |
| `live.ev.flowError` | En vivo · `ev` | No se pudo leer el documento del día: lo que depende de él es desconocido. | 80 | — |
| `live.ev.headError` | En vivo · `ev` | No se pudo leer el índice del feed: el estado de las fuentes es desconocido. | 80 | — |
| `live.ev.headNoSources` | En vivo · `ev` | El índice del feed no trae el estado de las fuentes. Sin dato no se pinta activo. | 90 | — |
| `live.ev.lastPublish` | En vivo · `ev` | Última publicación completa a las {at} UTC. | 50 | — |
| `live.ev.missingControls` | En vivo · `ev` | El documento del día no trae el estado de {ids}. Sin dato no se pinta activo. | 100 | — |
| `live.ev.noEvidence` | En vivo · `ev` | Algún control de esta estación no trae evidencia del día. Sin dato no se pinta activo. | 90 | — |
| `live.ev.shape` | En vivo · `ev` | El documento del día llegó con una forma inesperada: todo lo que depende de él es desconocido. | 100 | — |
| `live.ev.watchPlanned` | En vivo · `ev` | Implementado y probado en CI, pero no publica su estado en ningún dato del producto (ADR-0029). | 100 | — |
| `live.evc.agent_disabled` | En vivo · `evc` | El agente de IA todavía no está activo. | 40 | — |
| `live.evc.blocked_downgrades` | En vivo · `evc` | {n} bajadas de nivel propuestas y no aplicadas. | 50 | — |
| `live.evc.budget_stops` | En vivo · `evc` | {n} investigaciones paradas por el tope: revisión humana. | 60 | — |
| `live.evc.claims_rejected` | En vivo · `evc` | {n} citas descartadas por el verificador. | 50 | — |
| `live.evc.claims_verified` | En vivo · `evc` | {n} citas verificadas. | 30 | — |
| `live.evc.content_as_data` | En vivo · `evc` | {n} lecturas de contenido externo tratado como dato. | 60 | — |
| `live.evc.documents_signed` | En vivo · `evc` | {n} publicaciones firmadas hoy. | 40 | — |
| `live.evc.e5_confirmed` | En vivo · `evc` | {n} subidas de C a B confirmadas (E5). | 40 | — |
| `live.evc.e5_refused` | En vivo · `evc` | {n} subidas de C a B rechazadas (E5). | 40 | — |
| `live.evc.fetches_allowed` | En vivo · `evc` | {n} lecturas a dominios permitidos. | 40 | — |
| `live.evc.impact_inflation_blocked` | En vivo · `evc` | {n} subidas de impacto bloqueadas. | 40 | — |
| `live.evc.investigations` | En vivo · `evc` | {n} investigaciones hoy. | 30 | — |
| `live.evc.investigations_ok` | En vivo · `evc` | {n} investigaciones terminadas bien. | 40 | — |
| `live.evc.no_event_today` | En vivo · `evc` | Hoy no hay ningún evento que lo demuestre. Sin dato no se pinta activo. | 80 | — |
| `live.evc.not_in_product` | En vivo · `evc` | Implementado y probado en CI, pero no publica su estado en ningún dato del producto (ADR-0029). | 100 | — |
| `live.evc.source_runs_ok` | En vivo · `evc` | {n} lecturas de fuentes correctas hoy. | 40 | — |
| `live.evc.source_runs_unknown` | En vivo · `evc` | {n} lecturas de fuentes sin datos hoy. | 40 | — |
| `live.evc.tools_denied` | En vivo · `evc` | {n} llamadas a herramientas no permitidas, denegadas. | 60 | — |
| `live.evc.unknown` | En vivo · `evc` | Este control publica un dato que la web todavía no sabe describir. | 70 | — |
| `live.evc.urls_blocked` | En vivo · `evc` | {n} URL fuera de la lista, bloqueadas. | 40 | — |
| `live.flow.col.from` | En vivo · `flow` | Desde | 10 | — |
| `live.flow.col.to` | En vivo · `flow` | Hasta | 10 | — |
| `live.flow.demo` | En vivo · `flow` | el flujo de la demo | 20 | — |
| `live.flow.error` | En vivo · `flow` | No se pudo leer el documento del día: su estado es desconocido. | 70 | — |
| `live.flow.missing` | En vivo · `flow` | el documento del día (/v1/today/flow.json responde 404) | 60 | — |
| `live.flow.missing.short` | En vivo · `flow` | el documento del día (/v1/today/flow.json) | 50 | — |
| `live.flow.noDoc` | En vivo · `flow` | /v1/today/flow.json (sin documento) | 40 | — |
| `live.flow.partial` | En vivo · `flow` | el documento va recortado: los hilos son un mínimo | 60 | — |
| `live.flow.summary` | En vivo · `flow` | {n} CVE del documento del {day} | 40 | — |
| `live.flow.tip` | En vivo · `flow` | {n} CVE | 10 | — |
| `live.flow.tip.example` | En vivo · `flow` | (ejemplo) | 10 | — |
| `live.foot.example` | En vivo · `foot` | Datos de ejemplo con la forma de <code>/v1/today/flow.json</code> (ADR-0029) | 80 | — |
| `live.foot.ids` | En vivo · `foot` | Controles e IDs: <code>docs/architecture/architecture.yaml</code> | 70 | — |
| `live.foot.real` | En vivo · `foot` | Fuente: <code>/v1/today/flow.json</code> (ADR-0029), cabeza del índice del feed y registros firmados | 100 | — |
| `live.funnel.act` | En vivo · `funnel` | piden actuar | 20 | — |
| `live.funnel.atMost` | En vivo · `funnel` | La lista del documento del día va recortada: las etapas tras «CVE entran» y A, B y C son un máximo y pueden incluir CVE retiradas. | 130 | — |
| `live.funnel.col.data` | En vivo · `funnel` | Dato | 10 | — |
| `live.funnel.col.n` | En vivo · `funnel` | CVE | 10 | — |
| `live.funnel.col.stage` | En vivo · `funnel` | Etapa | 10 | — |
| `live.funnel.demo` | En vivo · `funnel` | las cifras son las de la demo | 30 | — |
| `live.funnel.eligible` | En vivo · `funnel` | son elegibles | 20 | — |
| `live.funnel.exposed` | En vivo · `funnel` | afectan a algo expuesto | 30 | — |
| `live.funnel.level` | En vivo · `funnel` | Nivel {level} | 20 | — |
| `live.funnel.leveled` | En vivo · `funnel` | con nivel A, B o C | 20 | — |
| `live.funnel.missing` | En vivo · `funnel` | el recuento por etapa del día | 30 | — |
| `live.funnel.missing.frame` | En vivo · `funnel` | recuento por etapa del día (/v1/today/flow.json) | 50 | — |
| `live.funnel.note.feed` | En vivo · `funnel` | Niveles del feed completo. Tener nivel no es alertar: la carga inicial no da alerta. Las alertas salen del feed de alertas. | 130 | — |
| `live.funnel.partial` | En vivo · `funnel` | El feed completo no se ha leído entero: las cifras son un mínimo. | 70 | — |
| `live.funnel.product` | En vivo · `funnel` | pasan la limpieza y traen producto | 40 | — |
| `live.funnel.sample` | En vivo · `funnel` | las partículas son una muestra; las cifras, las del día | 60 | — |
| `live.funnel.simulatedStage` | En vivo · `funnel` | (simulado) | 20 | — |
| `live.funnel.table` | En vivo · `funnel` | Recuento por etapa del embudo del día | 40 | — |
| `live.in.changed` | En vivo · `in` | CVE con cambios hoy | 30 | — |
| `live.in.reviewed` | En vivo · `in` | CVE revisadas hoy | 20 | — |
| `live.legend.noData` | En vivo · `legend` | · sin dato no hay «activo» | 30 | — |
| `live.legend.title` | En vivo · `legend` | Estado de cada control: | 30 | — |
| `live.log.blockedUrls` | En vivo · `log` | Ejemplo: {n} URL fuera de la lista, no salen · {id} | 60 | — |
| `live.log.cites` | En vivo · `log` | Ejemplo: {ok}/{total} citas verificadas{rejected} · {id} | 60 | — |
| `live.log.cites.rejected` | En vivo · `log` | ; {n} descartada(s) | 20 | — |
| `live.log.deniedTools` | En vivo · `log` | Ejemplo: {n} herramienta(s) desconocida(s) denegada(s) · {id} | 70 | — |
| `live.log.e5` | En vivo · `log` | Ejemplo: E5 verificado en el código: {rules}→{final} · {id} | 60 | — |
| `live.log.human` | En vivo · `log` | Ejemplo: tope de {max} pasos, revisión humana · {id} | 60 | — |
| `live.log.proposes` | En vivo · `log` | Ejemplo: el agente de IA propone {proposed}; las reglas dan {rules}: nivel final {final} · {id} | 100 | — |
| `live.log.proposes.unknown` | En vivo · `log` | Ejemplo: el documento no dice qué nivel propuso el agente de IA; nivel final {final} · {id} | 100 | — |
| `live.log.published` | En vivo · `log` | Publicación firmada: {n} documento(s) nuevo(s) | 50 | — |
| `live.log.published.none` | En vivo · `log` | Publicación firmada: sin cambios | 40 | — |
| `live.log.srcBack` | En vivo · `log` | {name} vuelve: entra el atraso | 40 | — |
| `live.log.srcDown` | En vivo · `log` | {name} no responde: sin datos, nada se registra | 60 | — |
| `live.lv` | En vivo · `lv` | nivel {level} | 20 | — |
| `live.lv.none` | En vivo · `lv` | sin alerta | 10 | — |
| `live.noData` | En vivo · `noData` | sin dato | 10 | — |
| `live.panel.title` | En vivo · `panel` | Qué hace cada control | 30 | — |
| `live.pause` | En vivo · `pause` | Pausar | 10 | — |
| `live.play` | En vivo · `play` | Seguir | 10 | — |
| `live.pulse.caption.feed` | En vivo · `pulse` | CVE con cambios en cada hora del día (UTC) en el feed completo y alertas del feed de alertas. | 100 | — |
| `live.pulse.col.alerts` | En vivo · `pulse` | Alertas | 10 | — |
| `live.pulse.col.n` | En vivo · `pulse` | CVE | 10 | — |
| `live.pulse.partial` | En vivo · `pulse` | La vía no se leyó entera: las cifras son un mínimo. | 60 | — |
| `live.pulse.summary` | En vivo · `pulse` | {n} CVE y {a} con nivel A, B o C el {day} (UTC). El reloj enseña las últimas 24 h, con «ahora» arriba; las horas sin dato (antes de las 00:00 UTC), en discontinuo. | 170 | — |
| `live.pulse.table` | En vivo · `pulse` | CVE y alertas por hora, últimas 24 horas | 40 | — |
| `live.pulse.unplaced` | En vivo · `pulse` | {n} CVE del día no sale en ninguna hora: se vieron otro día, no traen hora o el documento va recortado. | 110 | — |
| `live.real` | En vivo · `real` | real | 10 | — |
| `live.refresh` | En vivo · `refresh` | Se actualiza cada {min} minutos. | 40 | — |
| `live.scene.cites` | En vivo · `scene` | Citas | 10 | — |
| `live.scene.fetch` | En vivo · `scene` | solo GET · dominios permitidos · CTL-004 | 40 | — |
| `live.scene.max` | En vivo · `scene` | El nivel nunca baja | 30 | — |
| `live.scene.sandbox.1` | En vivo · `scene` | Lectura | 10 | — |
| `live.scene.sandbox.2` | En vivo · `scene` | sin ejecución | 20 | — |
| `live.scene.stops` | En vivo · `scene` | Frena: {x} | 10 | — |
| `live.src.head` | En vivo · `src` | /v1/feed/all/changes (cabeza) | 30 | — |
| `live.st.agent.ctl003` | En vivo · `st` | El contenido externo entrará como datos; el agente no tendrá herramienta de publicar. | 90 | — |
| `live.st.agent.does` | En vivo · `st` | Todavía no está activo. Cuando lo esté, solo investigará candidatas B y C, con herramientas de solo lectura, dominios permitidos y solo GET. Cada afirmación llevará cita y un verificador determinista la comprobará. Tendrá topes de pasos, de tokens por candidata y de coste al día. El nivel final será el mayor entre reglas e IA. | 330 | — |
| `live.st.agent.line` | En vivo · `st` | Previsto: no bajará el nivel y citará sus fuentes | 70 | — |
| `live.st.agent.threat` | En vivo · `st` | La IA podría bajar un nivel o inventar una cita | 50 | — |
| `live.st.agent.title` | En vivo · `st` | El agente de IA | 20 | — |
| `live.st.agent.v.cites` | En vivo · `st` | Citas | 10 | — |
| `live.st.agent.v.cites.tx` | En vivo · `st` | Cada afirmación llevará cita literal. El verificador la buscará en la fuente leída: si no está, es corta, es de otra CVE o las líneas no son código, la afirmación se descartará. | 200 | — |
| `live.st.agent.v.limits` | En vivo · `st` | Topes | 10 | — |
| `live.st.agent.v.limits.tx` | En vivo · `st` | Tendrá topes de pasos, de tokens por candidata y de coste al día. Al superarlos, pasará a revisión humana. | 110 | — |
| `live.st.agent.v.max` | En vivo · `st` | Nivel final | 20 | — |
| `live.st.agent.v.max.tx` | En vivo · `st` | El nivel final será el mayor de los dos. Si el agente de IA propone bajar, se registrará y no se aplicará. | 140 | — |
| `live.st.agent.v.raise` | En vivo · `st` | Subida acotada | 20 | — |
| `live.st.agent.v.raise.tx` | En vivo · `st` | Lo que el agente de IA pueda subir se recortará a lo que prueben las citas: A solo con aviso oficial de esa CVE; E5 solo de C a B con líneas de código de un repositorio no sospechoso. | 190 | — |
| `live.st.agent.v.sandbox` | En vivo · `st` | Sandbox | 10 | — |
| `live.st.agent.v.sandbox.tx` | En vivo · `st` | Solo tendrá dos herramientas: fetch_url (GET a dominios permitidos, sin redirecciones) y submit_dossier. Cualquier otra se denegará sin ejecutarse. | 150 | — |
| `live.st.agent.v.schema` | En vivo · `st` | Esquema | 10 | — |
| `live.st.agent.v.schema.tx` | En vivo · `st` | El expediente tendrá que validar su JSON Schema y ser de esa CVE. Si no, se rechazará entero. | 120 | — |
| `live.st.sign.ctl016` | En vivo · `st` | La API pública solo admite GET. | 40 | — |
| `live.st.sign.ctl030` | En vivo · `st` | Huella de la clave publicada fuera del origen, para fijarla al verificar. | 80 | — |
| `live.st.sign.does` | En vivo · `st` | El job de publicación firma cada documento con JWS ES256 sobre los bytes exactos, con una clave que la API no tiene (ADR-0026). Se verifica con openssl o Python. | 170 | — |
| `live.st.sign.line` | En vivo · `st` | Feed firmado ES256 | 20 | — |
| `live.st.sign.threat` | En vivo · `st` | Alguien altera el feed entre el origen y tú | 50 | — |
| `live.st.sign.title` | En vivo · `st` | Firma del feed | 20 | — |
| `live.st.src.ctl007` | En vivo · `st` | La primera lectura de cada fuente es la referencia: 0 alertas. | 70 | — |
| `live.st.src.does` | En vivo · `st` | Cada fuente se lee con un tiempo máximo. Un timeout, un HTTP no 2xx, un dato roto, una lectura incompleta o un dato más viejo que el umbral dan «sin datos» y ningún registro. Al volver entra el atraso. | 210 | — |
| `live.st.src.line` | En vivo · `st` | Cada fuente, por separado | 30 | — |
| `live.st.src.threat` | En vivo · `st` | Una fuente sin datos se lee como «sin novedades» | 50 | — |
| `live.st.src.title` | En vivo · `st` | Entrada de las fuentes | 30 | — |
| `live.st.watch.does` | En vivo · `st` | Implementado y probado en CI, pero su estado no se publica en ningún dato del producto: este portal no puede decir si está funcionando. Está pensado para comprobar desde fuera la firma y la frescura del feed. | 210 | — |
| `live.st.watch.line` | En vivo · `st` | Vigilante externo | 20 | — |
| `live.st.watch.threat` | En vivo · `st` | El feed se para y nadie se entera | 40 | — |
| `live.st.watch.title` | En vivo · `st` | Vigilante externo | 20 | — |
| `live.state.active` | En vivo · `state` | Activo | 10 | — |
| `live.state.active.long` | En vivo · `state` | actuó hoy y hay dato | 30 | — |
| `live.state.blocked` | En vivo · `state` | Bloqueó | 10 | — |
| `live.state.blocked.long` | En vivo · `state` | paró algo hoy | 30 | — |
| `live.state.degraded` | En vivo · `state` | Desconocido | 20 | — |
| `live.state.degraded.long` | En vivo · `state` | falló o falta el dato | 30 | — |
| `live.state.planned` | En vivo · `state` | Previsto | 10 | — |
| `live.state.planned.long` | En vivo · `state` | declarado, no operando | 30 | — |
| `live.station.does` | En vivo · `station` | Qué hace. | 20 | — |
| `live.station.head` | En vivo · `station` | {ctl} · frena {thr} | 20 | — |
| `live.station.last` | En vivo · `station` | Último evento. | 20 | — |
| `live.station.none` | En vivo · `station` | Ninguno en esta ventana. | 30 | — |
| `live.station.proof` | En vivo · `station` | Prueba. | 10 | — |
| `live.station.stops` | En vivo · `station` | Qué frena. | 20 | — |
| `live.tour.1.title` | En vivo · `tour` | Entrada | 10 | — |
| `live.tour.2.title` | En vivo · `tour` | Reglas | 10 | — |
| `live.tour.3.title` | En vivo · `tour` | El agente de IA | 20 | — |
| `live.tour.4.title` | En vivo · `tour` | Firma | 10 | — |
| `live.tour.5.title` | En vivo · `tour` | Lo previsto se ve como previsto | 40 | — |
| `live.tour.close` | En vivo · `tour` | Cerrar | 10 | — |
| `live.tour.end` | En vivo · `tour` | Terminar | 10 | — |
| `live.tour.next` | En vivo · `tour` | Siguiente | 10 | — |
| `live.tour.skip` | En vivo · `tour` | Saltar | 10 | — |
| `live.tour.step` | En vivo · `tour` | Recorrido · {n} de {total} | 30 | — |
| `sources.banner.one` | En vivo · Fuentes · `banner` | <mono>{source}</mono> no da datos desde el {since}.  | 60 | — |
| `sources.banner.rest` | En vivo · Fuentes · `banner` | Los datos de hoy pueden estar incompletos. <link>Ver el estado de las fuentes</link>. | 90 | — |
| `sources.beams.core` | En vivo · Fuentes · `beams` | Feed | 10 | — |
| `sources.beams.summary` | En vivo · Fuentes · `beams` | {n} fuentes hacia el feed; {unknown} sin datos: {list}. | 60 | — |
| `sources.conflict` | En vivo · Fuentes · `conflict` | El documento del día dice otro estado: la tabla muestra el de la cabecera del feed. | 90 | — |
| `sources.empty` | En vivo · Fuentes · `empty` | La API todavía no publica el estado de las fuentes: no sabemos cuáles responden. | 80 | — |
| `sources.flow.desc` | En vivo · Fuentes · `flow` | Cada fuente alimenta el feed; una fuente sin datos se ve cortada. | 80 | — |
| `sources.flow.title` | En vivo · Fuentes · `flow` | Fuentes conectadas | 20 | — |
| `sources.foot` | En vivo · Fuentes · `foot` | Fuente: cabecera de /v1/feed/all/changes (sources). El texto de los errores no se publica. | 90 | — |
| `sources.foot.runs` | En vivo · Fuentes · `foot` | Fuente: cabecera de /v1/feed/all/changes (sources) y /v1/today/flow.json (source_runs). El texto de los errores no se publica. | 130 | — |
| `sources.foot.runsCut` | En vivo · Fuentes · `foot` | El documento del día trae como mucho 1000 lecturas, las últimas. Hoy llega a ese tope, así que cada recuento es «al menos». | 130 | — |
| `sources.lastPublish` | En vivo · Fuentes · `lastPublish` | Última publicación del feed: {at}. | 40 | — |
| `sources.loading` | En vivo · Fuentes · `loading` | Cargando el estado de las fuentes… | 40 | — |
| `sources.noData` | En vivo · Fuentes · `noData` | sin datos | 10 | — |
| `sources.noneToday` | En vivo · Fuentes · `noneToday` | ninguna hoy | 20 | — |
| `sources.runs.atLeast` | En vivo · Fuentes · `runs` | al menos {n} | 20 | — |
| `sources.table.caption` | En vivo · Fuentes · `table` | Estado y última lectura de cada fuente | 40 | — |
| `sources.table.desc.noRuns` | En vivo · Fuentes · `table` | Estado de cada fuente y desde cuándo lo tiene. La última lectura correcta sale del documento del día, que la API todavía no publica. | 140 | — |
| `sources.table.desc.runs` | En vivo · Fuentes · `table` | Estado de cada fuente, desde cuándo lo tiene y su última lectura correcta de hoy. | 90 | — |

### Hoy

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `today.age.empty` | Hoy · `age` | No hay alertas con novedad hoy con fecha de publicación que dibujar. | 80 | — |
| `today.age.foot.example` | Hoy · `age` | Datos de ejemplo. | 20 | — |
| `today.age.foot.noFixDate` | Hoy · `age` | Ninguna ficha trae aún la fecha de la versión corregida: va en gris discontinuo. | 80 | — |
| `today.age.foot.noPub.one` | Hoy · `age` | {n} alerta sin fecha de publicación: no sale en la línea de tiempo. | 70 | — |
| `today.age.foot.noPub.other` | Hoy · `age` | {n} alertas sin fecha de publicación: no salen en la línea de tiempo. | 70 | — |
| `today.age.foot.real` | Hoy · `age` | Fuente: /v1/vulns/{id}.json · publicación, signals.fix.first_fixed_at (fecha del aviso que trae la versión corregida, no la de la versión) y signals.kev.due_date. | 170 | — |
| `today.age.h2` | Hoy · `age` | Publicación y, si la hay, versión corregida | 50 | — |
| `today.age.lead` | Hoy · `age` | Las alertas con novedad hoy (hasta 10), cada una como una línea de tiempo desde que se publicó. Si la ficha trae la fecha del aviso con la versión corregida, también cuándo salió. En las de CISA KEV, su fecha límite de KEV. | 240 | — |
| `today.age.noData` | Hoy · `age` | Sin datos | 10 | — |
| `today.alerts.active.error` | Hoy · `alerts` | No se pudo leer el feed de alertas: no sabemos si quedan alertas vigentes de días anteriores. | 100 | — |
| `today.alerts.active.link` | Hoy · `alerts` | Ver las alertas vigentes | 30 | — |
| `today.alerts.active.one` | Hoy · `alerts` | Sigue {n} alerta vigente de días anteriores. | 50 | — |
| `today.alerts.active.other` | Hoy · `alerts` | Siguen {n} alertas vigentes de días anteriores. | 50 | — |
| `today.alerts.atMost` | Hoy · `alerts` | La lista del documento del día va recortada: las cifras de alertas con novedad hoy son un máximo y pueden incluir CVE retiradas; «Retirada» en el desglose por motivo, un mínimo. | 180 | — |
| `today.alerts.cut` | Hoy · `alerts` | El feed de alertas no se ha leído entero: puede haber alertas con novedad hoy que no salen aquí. | 100 | — |
| `today.alerts.eyebrow` | Hoy · `alerts` | Por nivel de urgencia | 30 | — |
| `today.alerts.lead.example` | Hoy · `alerts` | Fabricantes y productos ficticios del documento de ejemplo. | 60 | — |
| `today.alerts.lead.feed` | Hoy · `alerts` | Del feed de alertas (sin documento del día). Cada tarjeta enlaza a su ficha firmada, con la versión corregida si la fuente la da. | 130 | — |
| `today.alerts.lead.real` | Hoy · `alerts` | Del documento del día. Cada tarjeta enlaza a su ficha firmada, con la versión corregida si la fuente la da. | 120 | — |
| `today.alerts.listed` | Hoy · `alerts` | El documento lista {n} de las {total} alertas con novedad hoy; el resto, en <link>el feed de alertas</link>. | 120 | — |
| `today.alerts.maxRecords` | Hoy · `alerts` | Fichas leídas: las {n} más urgentes. Las demás, en su enlace. | 70 | — |
| `today.alerts.recsError` | Hoy · `alerts` | No se pudieron leer las fichas de las alertas: no sabemos su versión corregida. | 80 | — |
| `today.alerts.title.active` | Hoy · `alerts` | Ninguna alerta vigente con novedad hoy | 40 | — |
| `today.alerts.title.cut` | Hoy · `alerts` | Alertas con novedad hoy | 30 | — |
| `today.alerts.title.max.one` | Hoy · `alerts` | Como mucho {n} alerta con novedad hoy | 40 | — |
| `today.alerts.title.max.other` | Hoy · `alerts` | Como mucho {n} alertas con novedad hoy, ordenadas por urgencia | 70 | — |
| `today.alerts.title.min.one` | Hoy · `alerts` | Al menos {n} alerta con novedad hoy | 40 | — |
| `today.alerts.title.min.other` | Hoy · `alerts` | Al menos {n} alertas con novedad hoy, ordenadas por urgencia | 60 | — |
| `today.alerts.title.none` | Hoy · `alerts` | Ninguna alerta vigente hoy | 30 | — |
| `today.alerts.title.one` | Hoy · `alerts` | Una alerta con novedad hoy | 30 | — |
| `today.alerts.title.other` | Hoy · `alerts` | {n} alertas con novedad hoy, ordenadas por urgencia | 60 | — |
| `today.alerts.title.unknown` | Hoy · `alerts` | Ninguna alerta vigente con novedad hoy | 40 | — |
| `today.blocks.alert` | Hoy · `blocks` | Alerta {level}: {alert} | 30 | — |
| `today.blocks.back` | Hoy · `blocks` | ← Todos los equipos | 20 | — |
| `today.blocks.cell` | Hoy · `blocks` | {n} CVE · {pct} % del tipo | 30 | — |
| `today.blocks.col.alert` | Hoy · `blocks` | Alerta | 10 | — |
| `today.blocks.col.n` | Hoy · `blocks` | CVE | 10 | — |
| `today.blocks.col.type` | Hoy · `blocks` | Tipo | 10 | — |
| `today.blocks.col.vendor` | Hoy · `blocks` | Fabricante | 10 | — |
| `today.blocks.count` | Hoy · `blocks` | {n} CVE | 10 | — |
| `today.blocks.foot` | Hoy · `blocks` | {src} · cves[].device_type y cves[].vendor de {n} CVE. | 60 | — |
| `today.blocks.foot.cut` | Hoy · `blocks` | {src} · cves[].device_type y cves[].vendor de {n} CVE listadas (el documento va recortado). | 100 | — |
| `today.blocks.foot.simulated` | Hoy · `blocks` | Simulado: falta el tipo de equipo y el fabricante de cada CVE. | 70 | — |
| `today.blocks.foot.source` | Hoy · `blocks` | Fuente: /v1/today/flow.json | 30 | — |
| `today.blocks.h2` | Hoy · `blocks` | Las CVE de hoy por tipo de equipo y fabricante | 50 | — |
| `today.blocks.hint.back` | Hoy · `blocks` | Vuelve con «← Todos los equipos». | 40 | — |
| `today.blocks.hint.zoom` | Hoy · `blocks` | Pulsa un tipo de equipo para ver el detalle. | 50 | — |
| `today.blocks.lead` | Hoy · `blocks` | El tamaño es la cantidad. Los bloques con alerta laten en su color. | 70 | — |
| `today.blocks.list` | Hoy · `blocks` | Ampliar un tipo de equipo | 30 | — |
| `today.blocks.simulated` | Hoy · `blocks` | reparto de un día normal | 30 | — |
| `today.blocks.table` | Hoy · `blocks` | CVE de hoy por tipo de equipo y fabricante | 50 | — |
| `today.blocks.tip` | Hoy · `blocks` | {n} CVE hoy · {pct} % de {of} del tipo | 50 | — |
| `today.changes.sinceYesterday.cut` | Hoy · `changes` | La ventana tiene más cambios de los que se leen de una vez: las listas pueden ir cortas. | 90 | — |
| `today.changes.sinceYesterday.eyebrow` | Hoy · `changes` | Ventana de 24 horas | 20 | — |
| `today.changes.sinceYesterday.level` | Hoy · `changes` | , nivel {level} | 20 | — |
| `today.changes.sinceYesterday.loading` | Hoy · `changes` | Leyendo los cambios de las últimas 24 horas… | 50 | — |
| `today.changes.sinceYesterday.more` | Hoy · `changes` | Y {n} más, en <link>Alertas</link>. | 40 | — |
| `today.changes.sinceYesterday.none` | Hoy · `changes` | Ninguna. | 10 | — |
| `today.filter.all` | Hoy · `filter` | Todos | 10 | — |
| `today.filter.ignored` | Hoy · `filter` | No se entiende el filtro {x} de la dirección. No se aplica. | 70 | — |
| `today.filter.ignored.join` | Hoy · `filter` |  ni el filtro  | 20 | — |
| `today.filter.nav` | Hoy · `filter` | Filtrar por nivel | 20 | — |
| `today.filter.typeNote` | Hoy · `filter` | El tipo sale de cada alerta; si no se conoce, la alerta no entra en el filtro. | 90 | — |
| `today.flow.absent` | Hoy · `flow` | La API aún no publica el documento del día (/v1/today/flow.json). | 70 | — |
| `today.flow.error` | Hoy · `flow` | El documento del día no se pudo leer: su estado es desconocido. | 70 | — |
| `today.flow.fromFeed` | Hoy · `flow` | Las alertas salen del feed de alertas; el recuento del día y el reparto por tipo y fabricante, simulados. | 110 | — |
| `today.group.count.one` | Hoy · `group` | {n} alerta | 10 | — |
| `today.group.count.other` | Hoy · `group` | {n} alertas | 20 | — |
| `today.group.none` | Hoy · `group` | Ninguna hoy. | 20 | — |
| `today.home` | Hoy · `home` | ← Inicio | 10 | — |
| `today.loading` | Hoy · `loading` | Cargando el documento del día… | 30 | — |
| `today.missing.flow` | Hoy · `missing` | el documento del día | 20 | — |
| `today.open.ago` | Hoy · `open` | hace {d} d | 10 | — |
| `today.open.col.alert` | Hoy · `open` | Alerta | 10 | — |
| `today.open.col.due` | Hoy · `open` | Fecha límite de KEV | 20 | — |
| `today.open.col.fix` | Hoy · `open` | Aviso con versión corregida | 30 | — |
| `today.open.col.level` | Hoy · `open` | Nivel | 10 | — |
| `today.open.col.published` | Hoy · `open` | Publicada | 10 | — |
| `today.open.due` | Hoy · `open` | fecha límite de KEV: {d} d | 30 | — |
| `today.open.due.past` | Hoy · `open` | fecha límite de KEV: vencida hace {d} d | 40 | — |
| `today.open.fixLoading` | Hoy · `open` | leyendo la ficha | 30 | — |
| `today.open.fixNoRecord` | Hoy · `open` | sin ficha: no se sabe si hay versión corregida | 70 | — |
| `today.open.fixUnknown` | Hoy · `open` | hay versión corregida; fecha desconocida | 40 | — |
| `today.open.in` | Hoy · `open` | en {d} d | 10 | — |
| `today.open.legend` | Hoy · `open` | ●  publicada      ◆  sale el aviso con versión corregida      ┄  sin versión corregida, o no se sabe      ━  versión corregida disponible | 140 | — |
| `today.open.noFix` | Hoy · `open` | sin versión corregida | 30 | — |
| `today.open.row` | Hoy · `open` | {level} · publicada hace {d} d | 30 | — |
| `today.open.tail.loading` | Hoy · `open` |  · leyendo la ficha | 30 | — |
| `today.open.tail.noFix` | Hoy · `open` |  · sin versión corregida | 30 | — |
| `today.open.tail.noRecord` | Hoy · `open` |  · sin ficha: no se sabe si hay versión corregida | 50 | — |
| `today.open.tail.unknown` | Hoy · `open` |  · versión corregida: fecha desconocida | 40 | — |
| `today.open.today` | Hoy · `open` | hoy | 10 | — |
| `today.radar.bar` | Hoy · `radar` | ({n} CVE) | 10 | — |
| `today.radar.cellGroup` | Hoy · `radar` | Cada cuadro es un grupo de {k} CVE revisadas hoy. | 50 | — |
| `today.radar.cellOne` | Hoy · `radar` | Cada cuadro es una CVE revisada hoy. | 40 | — |
| `today.radar.foot.example` | Hoy · `radar` | Datos de ejemplo · <src/> · counts.ingested y discard_counts del día entero. | 80 | — |
| `today.radar.foot.real` | Hoy · `radar` | Fuente: <src/> · counts.ingested y discard_counts del día entero. | 70 | — |
| `today.radar.foot.simulated` | Hoy · `radar` | Simulado: sin documento del día no hay recuento del día. | 60 | — |
| `today.radar.litOne` | Hoy · `radar` | En color, la que tiene alerta (A, B o C). | 50 | — |
| `today.radar.litOther` | Hoy · `radar` | En color, las {n} que tienen alerta (A, B o C). | 50 | — |
| `today.radar.missing` | Hoy · `radar` | falta en la API: {what} | 30 | — |
| `today.radar.of` | Hoy · `radar` | de {total} | 10 | — |
| `today.radar.simulated` | Hoy · `radar` | cifras de un día normal | 30 | — |
| `today.radar.tabs` | Hoy · `radar` | Detalle | 10 | — |
| `today.radar.title` | Hoy · `radar` | Alertas con novedad hoy, de las CVE revisadas | 60 | — |
| `today.signature.what` | Hoy · `signature` | el documento del día | 20 | — |
| `today.sim.agent.short` | Hoy · `sim` | agente de gestión | 20 | — |
| `today.sim.db.short` | Hoy · `sim` | base de datos | 20 | — |
| `today.sim.mail.short` | Hoy · `sim` | servidor de correo | 20 | — |
| `today.sim.otherVendors` | Hoy · `sim` | Otros {n} fabricantes | 30 | — |
| `today.sim.router.short` | Hoy · `sim` | router de oficina | 20 | — |
| `today.sim.storage.short` | Hoy · `sim` | almacenamiento | 20 | — |
| `today.sim.vendor` | Hoy · `sim` | fabricante {n} | 20 | — |
| `today.sim.vpn.short` | Hoy · `sim` | pasarela vpn | 20 | — |
| `today.table.simulated` | Hoy · `table` | Simulado: estas filas no son datos reales. | 50 | — |
| `today.tabs.listedNote` | Hoy · `tabs` | De las {n} CVE que lista el documento (va recortado). | 60 | — |
| `today.tabs.noVendor` | Hoy · `tabs` | Sin fabricante publicado | 30 | — |
| `today.tabs.otherVendors` | Hoy · `tabs` | Otros {n} fabricantes y sin fabricante | 40 | — |
| `today.tabs.type` | Hoy · `tabs` | Por tipo de equipo | 20 | — |
| `today.tabs.vendor` | Hoy · `tabs` | Por fabricante | 20 | — |
| `today.tree.others` | Hoy · `tree` | Otros | 10 | — |
| `today.withdrawn.min.one` | Hoy · `withdrawn` | Al menos {n} retirada (CVE Program) | 40 | — |
| `today.withdrawn.min.other` | Hoy · `withdrawn` | Al menos {n} retiradas (CVE Program) | 40 | — |
| `today.withdrawn.one` | Hoy · `withdrawn` | {n} retirada (CVE Program) | 30 | — |
| `today.withdrawn.other` | Hoy · `withdrawn` | {n} retiradas (CVE Program) | 30 | — |
| `today.withdrawn.unchecked` | Hoy · `withdrawn` | Cifras sin comprobar retiradas: el documento del día no dice cuáles son. | 100 | — |

### Transparencia

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `transparency.cases.one` | Transparencia · `cases` | {n} caso | 10 | — |
| `transparency.cases.other` | Transparencia · `cases` | {n} casos | 10 | — |
| `transparency.chart.kevHours` | Transparencia · `chart` | Horas antes de KEV | 20 | — |
| `transparency.cost.desc` | Transparencia · `cost` | Lo que cuesta tener el monitor en marcha, en euros, por proveedor, en el mes {month} (UTC). Es el coste mensual de la API, no la suma de los días del periodo. | 170 | — |
| `transparency.cost.none` | Transparencia · `cost` | Sin datos de coste del mes {month}. | 40 | — |
| `transparency.daysWithData.one` | Transparencia · `daysWithData` | {n} día con dato. | 20 | — |
| `transparency.daysWithData.other` | Transparencia · `daysWithData` | {n} días con dato. | 20 | — |
| `transparency.detection.chart` | Transparencia · `detection` | Tiempo de detección por nivel | 30 | — |
| `transparency.detection.col.cases` | Transparencia · `detection` | Evaluaciones con alerta ese día | 40 | — |
| `transparency.detection.col.level` | Transparencia · `detection` | Nivel | 10 | — |
| `transparency.detection.table` | Transparencia · `detection` | Tiempo de detección en cifras | 30 | — |
| `transparency.detection.title` | Transparencia · `detection` | Tiempo de detección, en minutos | 40 | — |
| `transparency.funnel.chart` | Transparencia · `funnel` | Gráfica del embudo | 20 | — |
| `transparency.funnel.table` | Transparencia · `funnel` | Embudo en cifras | 20 | — |
| `transparency.funnel.title` | Transparencia · `funnel` | Embudo del periodo | 30 | — |
| `transparency.funnel.unit` | Transparencia · `funnel` | evaluaciones | 20 | — |
| `transparency.kevConsistency.aInKev` | Transparencia · `kevConsistency` | A que están en KEV: <b>{n}</b> de {cases}. | 50 | — |
| `transparency.kevConsistency.desc` | Transparencia · `kevConsistency` | Si nuestras A están en el catálogo de CISA, y si lo que entra en KEV tuvo antes una A nuestra. | 100 | — |
| `transparency.kevConsistency.kevNotA` | Transparencia · `kevConsistency` | Altas de KEV sin A nuestra: <b>{n}</b> de {cases} | 60 | — |
| `transparency.kevConsistency.lead` | Transparencia · `kevConsistency` | Ventaja de la A sobre el alta en KEV, en días: | 50 | — |
| `transparency.kevConsistency.lead.median` | Transparencia · `kevConsistency` | mediana <b>{n}</b> días ({cases}; positivo = antes). Se compara con la fecha de alta de CISA, que es un día entero. | 120 | — |
| `transparency.kevConsistency.lead.none` | Transparencia · `kevConsistency` | todavía ningún caso. | 20 | — |
| `transparency.kevLead.cases` | Transparencia · `kevLead` | Casos en el periodo: <b>{n}</b>. | 40 | — |
| `transparency.kevLead.chart` | Transparencia · `kevLead` | Ventaja sobre KEV en horas | 30 | — |
| `transparency.kevLead.title` | Transparencia · `kevLead` | Ventaja de la primera alerta B o C sobre CISA KEV, en horas | 60 | — |
| `transparency.kevLead.unknownDays.one` | Transparencia · `kevLead` | Más {n} día con algún caso sin el número de casos. | 60 | — |
| `transparency.kevLead.unknownDays.other` | Transparencia · `kevLead` | Más {n} días con algún caso sin el número de casos. | 60 | — |
| `transparency.kevMissed.noN.one` | Transparencia · `kevMissed` | <b>{x}</b> alta en CISA KEV sin alerta A o B previa; la API todavía no publica el total de altas del periodo. | 130 | — |
| `transparency.kevMissed.noN.other` | Transparencia · `kevMissed` | <b>{x}</b> altas en CISA KEV sin alerta A o B previa; la API todavía no publica el total de altas del periodo. | 130 | — |
| `transparency.kevMissed.none` | Transparencia · `kevMissed` | Sin datos: la API no publica esta cifra en el periodo. | 60 | — |
| `transparency.kevMissed.of.one` | Transparencia · `kevMissed` | <b>{x}</b> de {n} alta en CISA KEV del periodo. | 50 | — |
| `transparency.kevMissed.of.other` | Transparencia · `kevMissed` | <b>{x}</b> de {n} altas en CISA KEV del periodo. | 60 | — |
| `transparency.kevMissed.pct` | Transparencia · `kevMissed` | {pct} % sin alerta previa. | 30 | — |
| `transparency.kevMissed.zero` | Transparencia · `kevMissed` | Sin casos que evaluar en el periodo. | 40 | — |
| `transparency.lead` | Transparencia · `lead` | Del {from} al {to} (UTC), precalculadas cada día en la base de datos del producto. El embudo y los tipos de cambio están en <link>Tendencias</link>. | 150 | — |
| `transparency.noCase` | Transparencia · `noCase` | ningún caso | 20 | — |
| `transparency.noData` | Transparencia · `noData` | sin dato | 10 | — |
| `transparency.perDay.title` | Transparencia · `perDay` | Evaluaciones con alerta por día y nivel | 40 | — |
| `transparency.signature.desc` | Transparencia · `signature` | Cada documento del feed va firmado. En esta página solo se comprueba la firma de la lista de alertas, en tu navegador; las métricas de esta página no se comprueban. | 170 | — |
| `transparency.signature.none` | Transparencia · `signature` | Sin documento firmado que comprobar. | 40 | — |
| `transparency.signature.what` | Transparencia · `signature` | la lista de alertas | 20 | — |
| `transparency.signature.what.path` | Transparencia · `signature` | la lista de alertas (/v1/feed/alerts/latest.json) | 50 | — |
| `transparency.step.alerted` | Transparencia · `step` | A, B o C | 10 | — |
| `transparency.step.candidates` | Transparencia · `step` | Candidatas | 10 | — |
| `transparency.step.eligible` | Transparencia · `step` | Elegibles | 10 | — |
| `transparency.step.firstSeen` | Transparencia · `step` | Vistas por primera vez | 30 | — |
| `transparency.types.chart` | Transparencia · `types` | Cambios por tipo | 20 | — |
| `transparency.types.col.n` | Transparencia · `types` | Cambios | 10 | — |
| `transparency.types.col.type` | Transparencia · `types` | Tipo | 10 | — |
| `transparency.types.desc` | Transparencia · `types` | Cambios publicados en el feed completo, por tipo, en el periodo. | 70 | — |
| `transparency.types.table` | Transparencia · `types` | Cambios por tipo en cifras | 30 | — |
| `transparency.types.title` | Transparencia · `types` | Tipos de cambio | 20 | — |

### Tendencias

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `trends.alerts.one` | Tendencias · `alerts` | {n} evaluación con alerta | 30 | — |
| `trends.alerts.other` | Tendencias · `alerts` | {n} evaluaciones con alerta | 30 | — |
| `trends.bump.axis` | Tendencias · `bump` | Puesto por evaluaciones con alerta | 40 | — |
| `trends.bump.demo` | Tendencias · `bump` | fabricantes de la demo | 30 | — |
| `trends.bump.missing` | Tendencias · `bump` | evaluaciones con alerta por fabricante y semana (alerts.by_vendor) | 70 | — |
| `trends.bump.rank` | Tendencias · `bump` | {n}.º | 10 | — |
| `trends.bump.this` | Tendencias · `bump` | esta semana | 20 | — |
| `trends.bump.thisShort` | Tendencias · `bump` | esta | 10 | — |
| `trends.bump.week` | Tendencias · `bump` | semana −{n} | 20 | — |
| `trends.bump.wk` | Tendencias · `bump` | sem −{n} | 10 | — |
| `trends.col.day` | Tendencias · `col` | Día | 10 | — |
| `trends.col.total` | Tendencias · `col` | Total | 10 | — |
| `trends.col.type` | Tendencias · `col` | Tipo | 10 | — |
| `trends.col.vendor` | Tendencias · `col` | Fabricante | 10 | — |
| `trends.days.none` | Tendencias · `days` | sin días con dato | 20 | — |
| `trends.days.one` | Tendencias · `days` | {n} día | 10 | — |
| `trends.days.other` | Tendencias · `days` | {n} días | 10 | — |
| `trends.days.summary` | Tendencias · `days` | Del {from} al {to}: A {a} · B {b} · C {c}. Días con dato: {n} de 30. | 70 | — |
| `trends.devices.caption.real` | Tendencias · `devices` | Últimos 30 días frente a los 30 anteriores, y las CVE revisadas por tipo en los últimos 30. | 100 | — |
| `trends.devices.last30` | Tendencias · `devices` | Últimos 30 días | 20 | — |
| `trends.devices.prev30` | Tendencias · `devices` | 30 anteriores | 20 | — |
| `trends.devices.reviewed` | Tendencias · `devices` | CVE revisadas | 20 | — |
| `trends.links.type` | Tendencias · `links` | Ver las alertas de un tipo en Alertas | 40 | — |
| `trends.links.vendor` | Tendencias · `links` | Ver sus alertas en Alertas | 30 | — |
| `trends.loading` | Tendencias · `loading` | Cargando las series del año… | 30 | — |
| `trends.months.caption` | Tendencias · `months` | Evaluaciones con alerta por mes | 40 | — |
| `trends.months.col.alerts` | Tendencias · `months` | Evaluaciones con alerta | 30 | — |
| `trends.months.col.month` | Tendencias · `months` | Mes | 10 | — |
| `trends.noData` | Tendencias · `noData` | sin dato | 10 | — |
| `trends.radar.demo` | Tendencias · `radar` | los tres polígonos son de la demo | 40 | — |
| `trends.radar.last30` | Tendencias · `radar` | evaluaciones con alerta, últimos 30 días | 40 | — |
| `trends.radar.missing` | Tendencias · `radar` | evaluaciones con alerta por tipo de equipo (alerts.by_device_type) | 70 | — |
| `trends.radar.prev30` | Tendencias · `radar` | evaluaciones con alerta, 30 días anteriores | 50 | — |
| `trends.radar.reviewed` | Tendencias · `radar` | CVE revisadas (simulado) | 30 | — |
| `trends.radar.reviewed.real` | Tendencias · `radar` | CVE revisadas, últimos 30 días | 30 | — |
| `trends.rank.cell` | Tendencias · `rank` | {rank} ({score}) | 20 | — |
| `trends.seriesStarts` | Tendencias · `seriesStarts` | La serie empieza el {date}. | 30 | — |
| `trends.simulatedParen` | Tendencias · `simulatedParen` | (simulado) | 20 | — |
| `trends.summary.empty` | Tendencias · `summary` | Todavía no hay ningún día con evaluaciones con alerta hasta el {date} (UTC): la serie empezará con el primero. | 110 | — |
| `trends.summary.example` | Tendencias · `summary` | Ejemplo:  | 10 | — |
| `trends.summary.last` | Tendencias · `summary` | Últimos 30 días, hasta el {date} (UTC): {alerts} (A {a} · B {b} · C {c}), en {days} con dato. | 100 | — |
| `trends.summary.less` | Tendencias · `summary` | {n} menos ahora | 20 | — |
| `trends.summary.more` | Tendencias · `summary` | {n} más ahora | 20 | — |
| `trends.summary.prev` | Tendencias · `summary` | Los 30 anteriores: {total}, en {days} con dato ({diff}). | 60 | — |
| `trends.summary.prev.none` | Tendencias · `summary` | De los 30 anteriores no hay dato para comparar. | 50 | — |
| `trends.summary.same` | Tendencias · `summary` | igual | 10 | — |
| `trends.vendors.empty` | Tendencias · `vendors` | Ninguna evaluación con alerta de estas 8 semanas trae fabricante publicado: no hay ranking que dibujar. | 110 | — |
| `trends.vendors.totals` | Tendencias · `vendors` | De {total} evaluaciones con alerta de estas 8 semanas: {shown} en el ranking, {hidden} de otros fabricantes fuera de los 6 primeros y {unattributed} sin fabricante publicado. | 180 | — |
| `trends.waves.ago30` | Tendencias · `waves` | hace 30 días | 20 | — |
| `trends.waves.alerts` | Tendencias · `waves` | {n} evaluaciones con alerta | 30 | — |
| `trends.waves.demo` | Tendencias · `waves` | la serie de la demo | 20 | — |
| `trends.waves.lastDay` | Tendencias · `waves` | Último día | 10 | — |
| `trends.waves.lastMetrics` | Tendencias · `waves` | último día con métricas | 30 | — |
| `trends.waves.missing` | Tendencias · `waves` | evaluaciones con alerta por día | 40 | — |
| `trends.waves.since` | Tendencias · `waves` | desde el {date} | 20 | — |
| `trends.waves.today` | Tendencias · `waves` | hoy | 10 | — |
| `trends.year.demoTag` | Tendencias · `year` | el año de la demo | 20 | — |
| `trends.year.few.one` | Tendencias · `year` | Hay {n} día con dato: el gráfico del año sale a partir de {min}. | 70 | — |
| `trends.year.few.other` | Tendencias · `year` | Hay {n} días con dato: el gráfico del año sale a partir de {min}. | 70 | — |
| `trends.year.less` | Tendencias · `year` | Menos | 10 | — |
| `trends.year.months` | Tendencias · `year` | ene,feb,mar,abr,may,jun,jul,ago,sep,oct,nov,dic | 50 | — |
| `trends.year.more` | Tendencias · `year` | Más | 10 | — |
| `trends.year.noData` | Tendencias · `year` | Días sin dato | 20 | — |
| `trends.year.none` | Tendencias · `year` | Todavía no hay ningún día con dato: cada cuadro sale como «sin dato». | 70 | — |
| `trends.year.ofA` | Tendencias · `year` | {n} de nivel A | 20 | — |
| `trends.year.summary` | Tendencias · `year` | {n} evaluaciones con alerta en {days} días con dato, desde el {from}; {a} días con nivel A. | 100 | — |
| `trends.year.total` | Tendencias · `year` | {n} evaluaciones con alerta en el año · {a} días con nivel A | 60 | — |
| `trends.year.weekdays` | Tendencias · `year` | lun,,mié,,vie,,dom | 20 | — |
| `trends.year.withA` | Tendencias · `year` | Días con A | 20 | — |
| `trends.year.withA.legend` | Tendencias · `year` | día con alguna evaluación de nivel A | 40 | — |

---

## Inicio y ficha de alerta (UI-VS-P0b, 18-12-2026)

Claves `home.*` y `alert.*` que no tenían fila. El texto es el de `web/src/i18n/`; **Contexto** es el bloque de la clave. Máx.: largo con espacios, redondeado a 10 por arriba, y cabe el inglés. «Sin uso» marca claves que ningún componente lee hoy.

### Inicio

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `home.unknown` | Inicio · `unknown` · sin uso | desconocido | 20 | — |
| `home.noData` | Inicio · `noData` | Sin datos | 10 | — |
| `home.sim.vendor` | Inicio · `sim` | fabricante {n} | 20 | — |
| `home.sim.vpn` | Inicio · `sim` | pasarela vpn | 20 | — |
| `home.sim.mail` | Inicio · `sim` | servidor de correo | 20 | — |
| `home.sim.router` | Inicio · `sim` | router de oficina | 20 | — |
| `home.sim.db` | Inicio · `sim` | base de datos | 20 | — |
| `home.sim.agent` | Inicio · `sim` | herramienta de gestión remota | 30 | — |
| `home.sim.storage` | Inicio · `sim` | almacenamiento | 20 | — |
| `home.sim.src.public` | Inicio · `sim` | Base pública | 20 | — |
| `home.sim.src.kev` | Inicio · `sim` | En CISA KEV | 20 | — |
| `home.sim.src.vendors` | Inicio · `sim` | Fabricantes | 20 | — |
| `home.simCount` | Inicio · `simCount` · sin uso | recuento simulado | 20 | — |
| `home.h1` | Inicio · `h1` | Vulnerabilidades explotadas: qué priorizar hoy | 60 | — |
| `home.lead` | Inicio · `lead` | {brand} revisa cada CVE publicada. Señala las explotadas y las que tienen un exploit público en productos que suelen estar expuestos a Internet. En la ficha puedes ver la evidencia y, si la fuente la indica, la versión corregida. El feed es gratuito, está firmado y usa el formato OSV. | 290 | — |
| `home.flow.error` | Inicio · `flow` | No se pudo leer el documento del día: su estado es desconocido. | 70 | — |
| `home.flow.absent` | Inicio · `flow` | La API todavía no ha publicado el documento del día. | 60 | — |
| `home.flow.fromFeed` | Inicio · `flow` · sin uso | Las alertas salen del feed de alertas firmado. El recuento del día es simulado, con la densidad de un día normal, y cada pieza lo rotula. | 140 | — |
| `home.cta.today` | Inicio · `cta` | Ver lo de hoy | 20 | — |
| `home.via.feed` | Inicio · `via` · sin uso | Simulado: la API todavía no ha publicado el documento del día. | 70 | — |
| `home.via.example` | Inicio · `via` | Datos de ejemplo · {what} de fixtures/todayFlow11.ts | 60 | — |
| `home.via.counts` | Inicio · `via` | Recuentos del día entero | 30 | — |
| `home.via.fates` | Inicio · `via` · sin uso | Destinos del día | 20 | — |
| `home.seriesStarts` | Inicio · `seriesStarts` · sin uso | La serie empieza el {date}. | 30 | — |
| `home.hero.note` | Inicio · `hero` · sin uso | Productos por tipo de equipo y fabricante · en color, los afectados hoy | 80 | — |
| `home.hero.missing` | Inicio · `hero` · sin uso | el tipo de equipo y el fabricante de cada alerta | 50 | — |
| `home.hero.shown.one` | Inicio · `hero` · sin uso | {n} producto afectado hoy en el plano | 40 | — |
| `home.hero.shown.other` | Inicio · `hero` · sin uso | {n} productos afectados hoy en el plano | 40 | — |
| `home.hero.shown.min.one` | Inicio · `hero` · sin uso | Al menos {n} producto afectado hoy en el plano: el feed de alertas no se ha leído entero | 90 | — |
| `home.hero.shown.min.other` | Inicio · `hero` · sin uso | Al menos {n} productos afectados hoy en el plano: el feed de alertas no se ha leído entero | 90 | — |
| `home.table.simulated` | Inicio · `table` · sin uso | Simulado: estas filas no son datos reales. | 50 | — |
| `home.hero.noType` | Inicio · `hero` · sin uso | Ninguna alerta con novedad hoy trae su tipo de equipo | 60 | — |
| `home.hero.none` | Inicio · `hero` · sin uso | Ningún producto afectado hoy | 30 | — |
| `home.hero.none.active.one` | Inicio · `hero` · sin uso | Ninguna alerta vigente con novedad hoy en el plano; sigue {n} alerta vigente de días anteriores | 100 | — |
| `home.hero.none.active.other` | Inicio · `hero` · sin uso | Ninguna alerta vigente con novedad hoy en el plano; siguen {n} alertas vigentes de días anteriores | 100 | — |
| `home.hero.none.unknown` | Inicio · `hero` · sin uso | Ninguna alerta vigente con novedad hoy en el plano; no sabemos si quedan alertas vigentes | 110 | — |
| `home.hero.noData` | Inicio · `hero` · sin uso | Productos afectados hoy: sin datos, no se pudo leer el feed de alertas | 70 | — |
| `home.hero.cut` | Inicio · `hero` · sin uso | Productos afectados hoy: sin datos, el feed de alertas no se ha leído entero | 80 | — |
| `home.hero.hidden` | Inicio · `hero` · sin uso | {n} alertas más en la tabla (tipo desconocido o casilla ocupada) | 70 | — |
| `home.hero.table` | Inicio · `hero` · sin uso | Productos afectados hoy por tipo de equipo y fabricante | 60 | — |
| `home.hero.col.type` | Inicio · `hero` · sin uso | Tipo de equipo | 20 | — |
| `home.hero.col.vendor` | Inicio · `hero` · sin uso | Fabricante | 10 | — |
| `home.hero.col.alert` | Inicio · `hero` · sin uso | Alerta | 10 | — |
| `home.prob.eyebrow` | Inicio · `prob` | El problema | 20 | — |
| `home.prob.title` | Inicio · `prob` | Demasiados avisos, y lo importante llega tarde | 50 | — |
| `home.prob.p1` | Inicio · `prob` | Un equipo de seguridad recibe avisos de muchos sitios: la base de datos pública de vulnerabilidades, los boletines de cada fabricante y el catálogo de la agencia de ciberseguridad de Estados Unidos con las que ya se están usando en ataques reales. | 250 | — |
| `home.prob.p2` | Inicio · `prob` | Cada fuente escribe a su manera y puntúa cada vulnerabilidad con su propia escala. Una nota alta no quiere decir que alguien la esté aprovechando. Y la parte que de verdad hace falta, si hay que actualizar hoy y a qué versión, suele aparecer al final del aviso, si aparece. | 280 | — |
| `home.prob.p3` | Inicio · `prob` | El resultado es conocido: se actualiza por orden de llegada, se pierde tiempo en lo que no corre prisa y lo urgente se descubre cuando ya ha pasado algo. | 160 | — |
| `home.prob.card` | Inicio · `prob` | De las CVE revisadas hoy a las que tienen alerta | 60 | — |
| `home.how.title` | Inicio · `how` · sin uso | Recogemos, clasificamos, explicamos y firmamos | 50 | — |
| `home.how.lead` | Inicio · `how` · sin uso | Cada objeto que ves recorrer la tubería es una CVE de un producto concreto. La mayoría se queda por el camino, siempre con un motivo. Los que llegan al final son los que hay que mirar hoy. | 190 | — |
| `home.how.reconnect` | Inicio · `how` · sin uso | Volver a conectar la fuente | 30 | — |
| `home.how.simulate` | Inicio · `how` · sin uso | Simular que una fuente no responde | 40 | — |
| `home.how.missing` | Inicio · `how` · sin uso | nada: es un esquema del recorrido; las cifras del día están en el río de abajo | 80 | — |
| `home.how.tag` | Inicio · `how` · sin uso | esquema del recorrido | 30 | — |
| `home.how.kevDown` | Inicio · `how` · sin uso | Simulación: CISA KEV (catálogo de vulnerabilidades explotadas) no responde. Sus CVE quedan sin datos y lo que sería A no se da por bueno. | 140 | — |
| `home.how.levels` | Inicio · `how` | Los tres niveles | 20 | — |
| `home.how.src.n` | Inicio · `how` · sin uso | 1 · Recogemos | 20 | — |
| `home.how.src.title` | Inicio · `how` · sin uso | Leemos todas las fuentes, periódicamente | 40 | — |
| `home.how.src.text` | Inicio · `how` · sin uso | Fuentes públicas y boletines de fabricantes. Si una no responde, lo decimos claramente: preferimos «no lo sabemos» a dar algo por bueno sin comprobarlo. | 160 | — |
| `home.how.clas.n` | Inicio · `how` · sin uso | 2 · Clasificamos | 20 | — |
| `home.how.clas.title` | Inicio · `how` · sin uso | Por lo que ya está pasando | 30 | — |
| `home.how.clas.text` | Inicio · `how` · sin uso | Miramos hechos comprobables: si alguien la está usando en ataques, si hay un exploit publicado o si permite tomar el control del equipo. | 150 | — |
| `home.how.agent.n` | Inicio · `how` · sin uso | 3 · Explicamos | 20 | — |
| `home.how.agent.title` | Inicio · `how` · sin uso | Una ficha corta, con lo que hay que hacer | 50 | — |
| `home.how.agent.text` | Inicio · `how` · sin uso | Qué producto y qué versiones están afectadas, y la versión corregida si la fuente la da. Cada dato lleva el enlace a su fuente. | 130 | — |
| `home.how.sign.n` | Inicio · `how` · sin uso | 4 · Firmamos y publicamos | 30 | — |
| `home.how.sign.title` | Inicio · `how` · sin uso | Cualquiera puede comprobarlo | 30 | — |
| `home.how.sign.text` | Inicio · `how` · sin uso | Cada publicación va firmada. Así se sabe que la alerta es nuestra y que nadie la ha tocado por el camino. | 110 | — |
| `home.how.lv.A.title` | Inicio · `how` | Explotada | 10 | — |
| `home.how.lv.A.text` | Inicio · `how` | Explotación conocida: lo confirman CISA KEV o SSVC. Actúa hoy. | 70 | — |
| `home.how.lv.B.title` | Inicio · `how` | Hay un exploit público | 30 | — |
| `home.how.lv.B.text` | Inicio · `how` | Cualquiera puede usarlo. Actúa esta semana. | 50 | — |
| `home.how.lv.C.title` | Inicio · `how` | Permite tomar el control | 30 | — |
| `home.how.lv.C.text` | Inicio · `how` | Aún no hay exploit conocido. Planifica la actualización. | 60 | — |
| `home.river.eyebrow` | Inicio · `river` · sin uso | De la fuente al nivel | 30 | — |
| `home.river.title` | Inicio · `river` · sin uso | El día entero, comprimido en {s} segundos | 50 | — |
| `home.river.lead` | Inicio · `river` · sin uso | Cada punto es una CVE de hoy. Sale de su fuente; la mayoría se desvía en la limpieza o en la clasificación, y los pocos que llegan al final se separan en A, B y C. | 170 | — |
| `home.river.summary` | Inicio · `river` · sin uso | {total} CVE revisadas hoy · {d1} descartadas en la limpieza · {d2} no llegan a C · A {a} · B {b} · C {c}. | 110 | — |
| `home.river.summary.noAlerts` | Inicio · `river` · sin uso | {total} CVE revisadas hoy · {d1} descartadas en la limpieza · A, B y C: sin datos, no se pudo leer el feed de alertas. | 120 | — |
| `home.river.v10` | Inicio · `river` · sin uso | (documento 1.0.0: la limpieza se cuenta como «no elegibles») | 60 | — |
| `home.kpi.eyebrow` | Inicio · `kpi` · sin uso | Hoy en cifras | 20 | — |
| `home.kpi.eyebrow.sim` | Inicio · `kpi` · sin uso | recuento del día simulado | 30 | — |
| `home.kpi.eyebrow.example` | Inicio · `kpi` · sin uso | datos de ejemplo | 20 | — |
| `home.kpi.title` | Inicio · `kpi` · sin uso | Lo revisado hoy, y cómo va el mes | 50 | — |
| `home.kpi.in30` | Inicio · `kpi` · sin uso | en 30 días, sumando día a día | 30 | — |
| `home.kpi.inDays.one` | Inicio · `kpi` · sin uso | en {n} día | 10 | — |
| `home.kpi.inDays.other` | Inicio · `kpi` · sin uso | en {n} días, sumando día a día | 30 | — |
| `home.kpi.reviewed` | Inicio · `kpi` | CVE revisadas hoy | 20 | — |
| `home.kpi.at` | Inicio · `kpi` | a las {at} UTC | 20 | — |
| `home.kpi.discarded` | Inicio · `kpi` · sin uso | Descartados con motivo | 30 | — |
| `home.kpi.pct` | Inicio · `kpi` · sin uso | {pct} % del total | 20 | — |
| `home.kpi.level` | Inicio · `kpi` | Nivel {level} hoy | 20 | — |
| `home.kpi.noFeed` | Inicio · `kpi` · sin uso | no se pudo leer el feed de alertas | 40 | — |
| `home.kpi.cut` | Inicio · `kpi` · sin uso | el feed de alertas no se ha leído entero | 40 | — |
| `home.kpi.atMost` | Inicio · `kpi` · sin uso | un mínimo: la lista del documento del día va recortada | 60 | — |
| `home.river.summary.atMost` | Inicio · `river` · sin uso | {total} CVE revisadas hoy · A {a} · B {b} · C {c}: la lista del documento del día va recortada y pueden incluir CVE retiradas. | 130 | — |
| `home.river.summary.cut` | Inicio · `river` · sin uso | {total} CVE revisadas hoy · {d1} descartadas en la limpieza · A, B y C: sin datos, el feed de alertas no se ha leído entero. | 130 | — |
| `home.days.sr.noData.cut` | Inicio · `days` · sin uso | Sin datos de días anteriores. Hoy: sin datos, el feed de alertas no se ha leído entero. | 90 | — |
| `home.days.sr.cut` | Inicio · `days` · sin uso | {span}: media de {avg} evaluaciones con alerta al día. Hoy: sin datos, el feed de alertas no se ha leído entero. | 120 | — |
| `home.kpi.sources` | Inicio · `kpi` | Fuentes respondiendo | 20 | — |
| `home.kpi.sources.value` | Inicio · `kpi` | {ok} de {total} | 20 | — |
| `home.kpi.sources.allOk` | Inicio · `kpi` | todas responden | 20 | — |
| `home.kpi.sources.unknown` | Inicio · `kpi` | {n} sin datos o con datos parciales | 40 | — |
| `home.kpi.linesNote` | Inicio · `kpi` · sin uso | Las líneas solo pintan días con dato. Los anteriores salen de <code>/v1/metrics/daily.json</code>; hoy, si hay dato, del documento del día o, sin él, del feed de alertas (solo A, B y C) | 200 | — |
| `home.kpi.linesError` | Inicio · `kpi` · sin uso | ; las métricas no se han podido leer, así que solo sale hoy | 60 | — |
| `home.days.title` | Inicio · `days` · sin uso | Evaluaciones con alerta por día, últimos 30 días; hoy, alertas con novedad hoy | 80 | — |
| `home.days.sub` | Inicio · `days` · sin uso | Cada columna es un día, apilada por nivel. Pasa el ratón por encima para ver el detalle. | 90 | — |
| `home.days.last30` | Inicio · `days` · sin uso | Últimos 30 días | 20 | — |
| `home.days.withData.one` | Inicio · `days` · sin uso | {n} día con dato | 20 | — |
| `home.days.withData.other` | Inicio · `days` · sin uso | {n} días con dato | 20 | — |
| `home.days.sr` | Inicio · `days` · sin uso | {span}: media de {avg} al día, juntando evaluaciones con alerta de días anteriores y alertas con novedad hoy. Hoy, alertas con novedad hoy: {n}: {a} A, {b} B y {c} C. | 180 | — |
| `home.days.sr.noFeed` | Inicio · `days` · sin uso | {span}: media de {avg} evaluaciones con alerta al día. Hoy: sin datos, no se pudo leer el feed de alertas. | 110 | — |
| `home.days.sr.noData` | Inicio · `days` · sin uso | Sin datos de días anteriores. Hoy: sin datos, no se pudo leer el feed de alertas. | 90 | — |
| `home.types.title` | Inicio · `types` · sin uso | Alertas con novedad hoy por tipo de equipo | 50 | — |
| `home.types.sub` | Inicio · `types` · sin uso | Las alertas sin tipo de equipo conocido salen en «Sin clasificar». | 70 | — |
| `home.types.atLeast` | Inicio · `types` | al menos {n} | 20 | — |
| `home.sources.title.30` | Inicio · `sources` · sin uso | Estado de las fuentes, últimos 30 días | 40 | — |
| `home.sources.title.today` | Inicio · `sources` · sin uso | Estado de las fuentes hoy | 30 | — |
| `home.sources.sub.30` | Inicio · `sources` · sin uso | Cada marca es un día. En magenta, días con respuesta parcial. Las discontinuas son días en los que la fuente no respondió y lo que dependía de ella quedó como desconocido. | 180 | — |
| `home.sources.sub.today` | Inicio · `sources` · sin uso | La API todavía no publica el estado diario de cada fuente: solo sale hoy. En magenta, respuesta parcial. Discontinua, la fuente no respondió y lo que dependía de ella quedó como desconocido. | 190 | — |
| `home.sources.missing` | Inicio · `sources` · sin uso | el estado de las fuentes (va en el documento del día) | 60 | — |
| `home.month.unknown` | Inicio · `month` · sin uso | no respondió | 20 | — |
| `home.month.partial` | Inicio · `month` · sin uso | respuesta parcial | 20 | — |
| `home.month.ok` | Inicio · `month` · sin uso | responde | 10 | — |
| `home.month.region` | Inicio · `month` · sin uso | Estado de las fuentes, 30 días (se desplaza a lo ancho) | 60 | — |
| `home.month.days` | Inicio · `month` · sin uso | Estado diario de las fuentes en {n} días | 40 | — |
| `home.gravity.zone` | Inicio · `gravity` | Zona de ataques probables | 30 | — |
| `home.gravity.highScore` | Inicio · `gravity` | Nota alta, uso poco probable | 30 | — |
| `home.gravity.axisX` | Inicio · `gravity` | Nota CVSS | 10 | — |
| `home.gravity.axisY` | Inicio · `gravity` | Probabilidad de uso en 30 días (EPSS) | 40 | — |
| `home.river.simPrefix` | Inicio · `river` | simulado ·  | 20 | — |
| `home.river.clean` | Inicio · `river` | Limpieza | 10 | — |
| `home.river.classify` | Inicio · `river` | Clasificación | 20 | — |
| `home.river.d1` | Inicio · `river` | descartados en limpieza | 30 | — |
| `home.river.d2` | Inicio · `river` | no llegan a C | 20 | — |
| `home.river.in` | Inicio · `river` | CVE | 10 | — |
| `home.pipe.record` | Inicio · `pipe` | Ficha | 10 | — |
| `home.pipe.sign` | Inicio · `pipe` | Firma | 10 | — |
| `home.pipe.publish` | Inicio · `pipe` | Publicación | 20 | — |
| `home.pipe.down` | Inicio · `pipe` | no responde → sin datos | 30 | — |
| `home.pipe.noKev` | Inicio · `pipe` | sin KEV: lo que sería A queda como desconocido | 50 | — |
| `home.days3d.ago30` | Inicio · `days3d` | hace 30 días | 20 | — |
| `home.days3d.today` | Inicio · `days3d` | hoy | 10 | — |
| `home.days3d.avg` | Inicio · `days3d` | media {avg} al día | 20 | — |
| `home.days3d.alerts` | Inicio · `days3d` | {n} evaluaciones con alerta | 30 | — |
| `home.days3d.todayAlerts` | Inicio · `days3d` | Alertas con novedad hoy: {n} | 40 | — |
| `home.gravity.eyebrow` | Inicio · `gravity` · sin uso | Por qué no basta con la nota | 30 | — |
| `home.gravity.title` | Inicio · `gravity` · sin uso | La nota no es lo mismo que el uso real | 50 | — |
| `home.gravity.lead` | Inicio · `gravity` · sin uso | La nota CVSS mide cuánto daño podría hacer una vulnerabilidad. EPSS estima la probabilidad de que se use en ataques en los próximos 30 días. Casi todo se amontona abajo: mucha nota alta con muy poca probabilidad de uso. El nivel de cada alerta no sale de ninguna de las dos: sale de hechos. | 310 | — |
| `home.gravity.missing` | Inicio · `gravity` · sin uso | la nota CVSS y el EPSS de cada CVE del día (cvss_score y epss en flow 1.1.0) | 80 | — |
| `home.gravity.tag.all` | Inicio · `gravity` · sin uso | nube y alertas | 20 | — |
| `home.gravity.tag.cloud` | Inicio · `gravity` · sin uso | nube de {n} CVE | 20 | — |
| `home.gravity.cloudSim` | Inicio · `gravity` · sin uso | La nube es la de un día normal (simulada). | 50 | — |
| `home.gravity.cloud` | Inicio · `gravity` · sin uso | {n} CVE sin alerta con nota y EPSS. | 60 | — |
| `home.gravity.cloud.cut` | Inicio · `gravity` · sin uso | {n} CVE sin alerta con nota y EPSS, de {total} del día (el documento va recortado). | 110 | — |
| `home.gravity.alertsSim` | Inicio · `gravity` · sin uso | Las alertas también son simuladas. | 40 | — |
| `home.gravity.alertsFeed` | Inicio · `gravity` · sin uso | Las alertas del feed no traen nota ni EPSS: no salen en la nube. | 80 | — |
| `home.gravity.alerts` | Inicio · `gravity` · sin uso | {n} de {total} alertas con nota y EPSS. | 50 | — |
| `home.gravity.table` | Inicio · `gravity` · sin uso | CVSS y EPSS de cada alerta | 30 | — |
| `home.gravity.col.level` | Inicio · `gravity` · sin uso | Nivel | 10 | — |
| `home.cards.eyebrow` | Inicio · `cards` · sin uso | Lo que importa hoy | 20 | — |
| `home.cards.title.unknown` | Inicio · `cards` | Alertas con novedad hoy | 30 | — |
| `home.cards.title.min.one` | Inicio · `cards` · sin uso | Al menos {n} alerta con novedad hoy, por urgencia | 60 | — |
| `home.cards.title.min.other` | Inicio · `cards` · sin uso | Al menos {n} alertas con novedad hoy, por urgencia | 60 | — |
| `home.cards.cut` | Inicio · `cards` | El feed de alertas no se ha leído entero: no sabemos si hay alertas con novedad hoy. | 100 | — |
| `home.cards.title.none` | Inicio · `cards` | Ninguna alerta vigente hoy | 30 | — |
| `home.cards.title.active` | Inicio · `cards` | Ninguna alerta vigente con novedad hoy | 40 | — |
| `home.cards.words` | Inicio · `cards` | Ninguna,Una alerta,Dos alertas,Tres alertas,Cuatro alertas,Cinco alertas,Seis alertas | 90 | — |
| `home.cards.n.one` | Inicio · `cards` · sin uso | {n} alerta | 10 | — |
| `home.cards.n.other` | Inicio · `cards` · sin uso | {n} alertas | 20 | — |
| `home.cards.title` | Inicio · `cards` | {head} con novedad hoy, por urgencia | 40 | — |
| `home.cards.lead.feed` | Inicio · `cards` | Del feed de alertas (sin documento del día). Las más urgentes primero. Cada tarjeta enlaza a su ficha firmada, con la versión corregida si la fuente la da. | 160 | — |
| `home.cards.lead.example` | Inicio · `cards` | Fabricantes y productos ficticios del documento de ejemplo. | 60 | — |
| `home.cards.lead.real` | Inicio · `cards` | Las más urgentes primero. Cada tarjeta enlaza a su ficha firmada, con la versión corregida si la fuente la da. | 110 | — |
| `home.cards.feedError` | Inicio · `cards` | No se pudo leer el feed de alertas: no sabemos qué alertas hay hoy. No significa que no haya alertas. | 120 | — |
| `home.cards.empty.feed` | Inicio · `cards` | El feed de alertas no tiene ninguna alerta vigente. | 60 | — |
| `home.cards.empty` | Inicio · `cards` | Ninguna alerta vigente. | 30 | — |
| `home.cards.empty.active.one` | Inicio · `cards` · sin uso | Ninguna alerta vigente con novedad hoy, pero sigue {n} alerta vigente de días anteriores. | 90 | — |
| `home.cards.empty.active.other` | Inicio · `cards` · sin uso | Ninguna alerta vigente con novedad hoy, pero siguen {n} alertas vigentes de días anteriores. | 100 | — |
| `home.cards.empty.activeLink` | Inicio · `cards` | Ver las alertas vigentes | 30 | — |
| `home.cards.activeError` | Inicio · `cards` | Ninguna alerta vigente con novedad hoy. No se pudo leer el feed de alertas: no sabemos si quedan alertas vigentes de días anteriores. | 140 | — |
| `home.cards.all` | Inicio · `cards` | Ver las alertas con novedad hoy ({n}) | 50 | — |
| `home.cards.all.min` | Inicio · `cards` | Ver las alertas con novedad hoy (al menos {n}) | 50 | — |
| `home.cards.all.max` | Inicio · `cards` | Ver las alertas con novedad hoy (como mucho {n}) | 50 | — |
| `home.cards.title.max.one` | Inicio · `cards` · sin uso | Como mucho {n} alerta con novedad hoy, por urgencia | 60 | — |
| `home.cards.title.max.other` | Inicio · `cards` · sin uso | Como mucho {n} alertas con novedad hoy, por urgencia | 60 | — |
| `home.types.atMost` | Inicio · `types` | como mucho {n} | 20 | — |
| `home.atMost` | Inicio · `atMost` · sin uso | La lista del documento del día va recortada: las cifras de alertas con novedad hoy son un máximo y pueden incluir CVE retiradas; «Descartados con motivo», un mínimo. | 170 | — |
| `home.sig.eyebrow` | Inicio · `sig` · sin uso | Confianza | 10 | — |
| `home.sig.title` | Inicio · `sig` · sin uso | Cómo saber que la alerta es nuestra | 40 | — |
| `home.sig.p1` | Inicio · `sig` | Cada publicación sale firmada con una clave que solo tiene {brand}. La clave pública está a la vista de todos. Con ella, cualquiera puede comprobar dos cosas: que la alerta la publicamos nosotros y que nadie ha cambiado ni una coma desde entonces. | 250 | — |
| `home.sig.p2` | Inicio · `sig` | Si alguien copia una alerta y la altera, la comprobación falla. Esto importa cuando una alerta dice «actualiza a tal versión»: tienes que poder fiarte de quién lo dice. | 170 | — |
| `home.sig.group` | Inicio · `sig` | Cómo se firma la publicación de hoy | 40 | — |
| `home.sig.valid` | Inicio · `sig` | Firma válida | 20 | — |
| `home.sig.bad` | Inicio · `sig` | La firma no cuadra con el documento | 40 | — |
| `home.sig.unchecked` | Inicio · `sig` | Firma sin comprobar | 30 | — |
| `home.sig.unreadable` | Inicio · `sig` | Firma sin comprobar (no se pudo leer) | 40 | — |
| `home.sig.checking` | Inicio · `sig` | Comprobando la firma… | 30 | — |
| `home.sig.signed` | Inicio · `sig` | Publicación firmada | 20 | — |
| `home.sig.doc` | Inicio · `sig` | documento del día, {at} UTC | 30 | — |
| `home.sig.example` | Inicio · `sig` | el ejemplo no lleva firma | 30 | — |
| `home.sig.noDoc` | Inicio · `sig` | sin documento del día | 30 | — |
| `home.sig.alg` | Inicio · `sig` | Algoritmo | 10 | — |
| `home.sig.alg.unknown` | Inicio · `sig` | desconocido (no se pudo leer la clave) | 40 | — |
| `home.sig.key` | Inicio · `sig` | Clave | 10 | — |
| `home.sig.key.unknown` | Inicio · `sig` | desconocida | 20 | — |
| `home.sig.content` | Inicio · `sig` | Contenido | 10 | — |
| `home.sig.content.v` | Inicio · `sig` | ({total} CVE; alertas con novedad hoy: {n}) | 50 | — |
| `home.sig.when` | Inicio · `sig` | Firmado | 10 | — |
| `home.sig.verify` | Inicio · `sig` | Comprobar | 10 | — |
| `home.sig.verify.ok` | Inicio · `sig` | Comprobada aquí con la clave de <keys>keys.json</keys>. Para fiarte de verdad, fija la huella de la clave publicada fuera de este sitio. | 140 | — |
| `home.sig.verify.todo` | Inicio · `sig` | Descarga el documento y su firma y compruébalos con la clave de <keys>keys.json</keys>. Para fiarte de verdad, fija la huella de la clave publicada fuera de este sitio. | 170 | — |

### Ficha de alerta

| Clave | Contexto | es | Máx. | Antes |
|---|---|---|---|---|
| `alert.impact.rce` | Ficha de alerta · `impact` | ejecución remota de código | 30 | — |
| `alert.impact.auth_bypass` | Ficha de alerta · `impact` | salto de autenticación | 30 | — |
| `alert.impact.arbitrary_rw` | Ficha de alerta · `impact` | lectura o escritura arbitraria | 30 | — |
| `alert.backTo` | Ficha de alerta · `backTo` | ← Volver a {name} | 20 | — |
| `alert.notFound.cve` | Ficha de alerta · `notFound` | {cve} no tiene ficha en {brand}: no está en el feed completo. Toda CVE del feed completo tiene ficha, tenga alerta o no. Puede que todavía no haya llegado de ninguna fuente o que el identificador esté mal. | 220 | — |
| `alert.notFound.other` | Ficha de alerta · `notFound` | Esta dirección no corresponde a ninguna ficha: no está en el feed completo. Puede que el identificador esté mal. | 120 | — |
| `alert.notFound.searchAny` | Ficha de alerta · `notFound` | Buscar en Alertas | 20 | — |
| `alert.notFound.today` | Ficha de alerta · `notFound` | Ver las alertas con novedad hoy | 40 | — |
| `alert.level.meaning` | Ficha de alerta · `level` | : qué significa este nivel | 30 | — |
| `alert.device` | Ficha de alerta · `device` | Tipo de equipo: | 20 | — |
| `alert.vendor` | Ficha de alerta · `vendor` | · Fabricante: | 20 | — |
| `alert.do.meanwhile` | Ficha de alerta · `do` | Mientras tanto: {measure} | 40 | — |
| `alert.strip` | Ficha de alerta · `strip` | Historia del nivel: | 20 | — |
| `alert.strip.none` | Ficha de alerta · `strip` | sin alerta | 10 | — |
| `alert.strip.link` | Ficha de alerta · `strip` | (ver la línea de tiempo) | 30 | — |
| `alert.signed` | Ficha de alerta · `signed` | Registro firmado: <json>JSON</json> · <jws>firma JWS</jws> · <how>cómo comprobarla</how> | 90 | — |
| `alert.signature.what` | Ficha de alerta · `signature` | esta ficha | 20 | — |
| `alert.products.desc` | Ficha de alerta · `products` | Versiones afectadas según cada fuente. Corregida en: {versions}. | 70 | — |
| `alert.products.noFix` | Ficha de alerta · `products` | sin versión corregida conocida | 30 | — |
| `alert.products.col.eco` | Ficha de alerta · `products` | Ecosistema / CPE | 20 | — |
| `alert.products.col.ranges` | Ficha de alerta · `products` | Versiones afectadas | 20 | — |
| `alert.products.col.origin` | Ficha de alerta · `products` | Origen del rango | 20 | — |
| `alert.noData` | Ficha de alerta · `noData` | Sin datos | 10 | — |
| `alert.signals.fix.none` | Ficha de alerta · `signals` | Sin versión corregida publicada | 40 | — |
| `alert.technical.title` | Ficha de alerta · `technical` | Detalle técnico | 20 | — |
| `alert.technical.cwe` | Ficha de alerta · `technical` | CWE (tipo de fallo) | 20 | — |
| `alert.technical.vector` | Ficha de alerta · `technical` | Vector CVSS | 20 | — |
| `alert.technical.vendorExploited` | Ficha de alerta · `technical` | Explotación confirmada por el fabricante | 40 | — |
| `alert.epss.percentile` | Ficha de alerta · `epss` | percentil {n} | 20 | — |
| `alert.epss.delta` | Ficha de alerta · `epss` | {n} puntos en 7 días | 20 | — |
| `alert.ssvc.exploitation.none` | Ficha de alerta · `ssvc` · sin uso | ninguna conocida | 20 | — |
| `alert.ssvc.exploitation.poc` | Ficha de alerta · `ssvc` · sin uso | PoC público | 20 | — |
| `alert.ssvc.exploitation.active` | Ficha de alerta · `ssvc` · sin uso | explotada | 10 | — |
| `alert.ssvc.automatable.yes` | Ficha de alerta · `ssvc` · sin uso | sí | 10 | — |
| `alert.ssvc.automatable.no` | Ficha de alerta · `ssvc` · sin uso | no | 10 | — |
| `alert.ssvc.technical_impact.partial` | Ficha de alerta · `ssvc` · sin uso | parcial | 10 | — |
| `alert.ssvc.technical_impact.total` | Ficha de alerta · `ssvc` · sin uso | total | 10 | — |
| `alert.reason.kev` | Ficha de alerta · `reason` | está en CISA KEV | 20 | — |
| `alert.reason.vendor` | Ficha de alerta · `reason` | el fabricante confirma que se explota | 50 | — |
| `alert.reason.ssvc` | Ficha de alerta · `reason` | SSVC la marca como explotada | 30 | — |
| `alert.reason.official` | Ficha de alerta · `reason` | un aviso oficial comprobado confirma la explotación | 60 | — |
| `alert.reason.unauth` | Ficha de alerta · `reason` | permite ejecutar código sin credenciales | 50 | — |
| `alert.reason.e1` | Ficha de alerta · `reason` | hay un exploit público (módulo de Metasploit) | 50 | — |
| `alert.reason.e2` | Ficha de alerta · `reason` | hay un exploit público (Exploit-DB) | 40 | — |
| `alert.reason.e3` | Ficha de alerta · `reason` | SSVC indica que hay un PoC público | 40 | — |
| `alert.reason.e4` | Ficha de alerta · `reason` | hay un exploit público (de un autor de confianza o enlazado como exploit) | 80 | — |
| `alert.reason.e5` | Ficha de alerta · `reason` | hay un PoC público cuyo código se ha revisado | 50 | — |
| `alert.reason.exposed` | Ficha de alerta · `reason` | es un producto que suele estar expuesto a Internet ({category}) | 70 | — |
| `alert.reason.impact` | Ficha de alerta · `reason` | su impacto es {impact} | 30 | — |
| `alert.signals.kev.no` | Ficha de alerta · `signals` | No | 10 | — |
| `alert.signals.ssvc` | Ficha de alerta · `signals` | explotación: {exploitation} · automatizable: {automatable} · impacto técnico: {impact} | 90 | — |
| `alert.signals.epss` | Ficha de alerta · `signals` | Probabilidad EPSS de explotación en 30 días: {score} %{detail} | 70 | — |
| `alert.signals.exploits` | Ficha de alerta · `signals` | Exploits | 10 | — |
| `alert.timeline.table` | Ficha de alerta · `timeline` | Línea de tiempo de la alerta | 30 | — |
| `alert.timeline.col.published` | Ficha de alerta · `timeline` | Publicado en la fuente | 30 | — |
| `alert.timeline.col.observed` | Ficha de alerta · `timeline` | Visto por {brand} | 20 | — |
| `alert.do.theProduct` | Ficha de alerta · `do` | el producto | 20 | — |
| `alert.do.updateMany` | Ficha de alerta · `do` | Actualiza {product} a una versión corregida: {versions}, o posterior en su rama. | 80 | — |
| `alert.vendor.missing` | Ficha de alerta · `vendor` · sin uso | no publicado | 20 | — |
