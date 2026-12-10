# Validación de las 10 páginas actuales

Parte de [`00-propuesta-portal.md`](00-propuesta-portal.md). Código en `main` `6b1183e`. Rutas
relativas a `web/src/` salvo que empiecen por `docs/`, `schema/` o `src/`.

## Cómo se ha validado

| Método | Qué se ha comprobado | Cómo |
|---|---|---|
| Top Tasks y Jobs-to-be-Done | Cada página sirve a una tarea principal de un público | Lectura del código de cada página frente a la tabla de tareas de la propuesta |
| Pirámide invertida y revelación progresiva | El primer texto dice la pregunta; el detalle va debajo | Primer bloque de cada página en el código y sus textos |
| 10 heurísticas de Nielsen | Hallazgos por heurística (N1 a N10) | Lectura de código y textos |
| IBCS y Stephen Few | Título con mensaje, unidad y periodo; sin decoración | Títulos de gráfico en `i18n/` |
| NIST SP 800-55, KEV y SSVC | Cada cifra con definición, fuente y periodo | Cifra a cifra contra `docs/feed/` y `schema/` |
| ISO 24495-1 y glosario | Sin jerga ni promesas que el dato no sostiene | Textos `es` y `en` contra `docs/copy/glosario.md` |
| Datos que funcionan | La API responde y la página lee lo que el contrato dice | Montaje local y lectura del código |

Dos revisiones automáticas por bloque (datos y textos) con el subagente `revisor-producto`. Todas
sus citas se han abierto y contrastado: las que no cuadraban se han corregido o descartado (ver
«Fiabilidad de las citas»).

Heurísticas: N1 estado visible · N2 lenguaje del usuario · N3 control y libertad · N4 coherencia ·
N5 prevención de errores · N6 reconocer antes que recordar · N7 flexibilidad · N8 diseño mínimo ·
N9 recuperación de errores · N10 ayuda y documentación.

## Resumen por página

| Página | Tarea principal | ¿La cumple? | Hallazgos altos | Lo más grave |
|---|---|---|---|---|
| Inicio `/` | Entender qué es y qué resuelve | A medias | 7 | Promete algo personal («te tocan») y pinta ceros como dato cuando el feed no responde |
| Cómo funciona | Entender el criterio | Sí | 1 | Describe la IA en presente; está apagada |
| En vivo | Ver el motor trabajar | A medias | 4 | Gira en torno al agente apagado; sin documento del día cuenta otra población con la misma etiqueta |
| Fuentes | Saber qué fuentes responden | Sí | 2 | «Lecturas hoy» puede quedarse corta sin avisar |
| Hoy | Saber qué pide atención hoy | A medias | 5 | El título dice que todo pide actuar hoy; el plazo depende del nivel |
| Alertas | Buscar una alerta | Sí | 1 | El contador de «activas» suma las CVE retiradas |
| Ficha | Saber qué hacer con una CVE | A medias | 2 | «Expediente de IA» siempre visible; faltan datos que la API ya da |
| Tendencias | Ver la evolución | A medias | 4 | Dice que la API no publica una serie que sí publica, y oculta el tipo «Sin clasificar» |
| Transparencia | Saber si el monitor es fiable | A medias | 1 | «Explotadas sin alerta» rotula una cifra que es de CISA KEV |
| Gestión | — | No | 2 | Maqueta con datos de ejemplo; no lee la API |

## Hallazgos comunes a todo el portal

| # | Hallazgo | Método | Cita |
|---|---|---|---|
| G1 | No hay ninguna página para quien consume el feed. La documentación es una tabla de 4 filas | N10, Diátaxis | `pages/HowTo.tsx:166-189` |
| G2 | El menú no agrupa: 4 páginas arriba, 3 en el pie; «Cómo funciona» y «Fuentes» solo en el pie | N6, Top Tasks | `components/Layout.tsx:19-27`, `:34-37` |
| G3 | Promesas de IA en 5 páginas con el agente apagado | ISO 24495-1 | `i18n/es.ts:194-196`, `i18n/howto.es.ts:51`, `i18n/live.es.ts:147-148`, `i18n/alerts.es.ts:96`; `src/vs/jobs/investigate.py:26-40` |
| G4 | «Qué hacer mientras tanto» se promete en 3 páginas y no existe en el feed | Glosario | `i18n/es.ts:196`, `:300`, `:302`; `i18n/today.es.ts:36`, `:38`; `i18n/live.es.ts:160-161`; `docs/copy/glosario.md:40` |
| G5 | «Arreglo», «parche» y «fix» en vez de «versión corregida» | Glosario («No usar») | `i18n/es.ts:300`, `i18n/today.es.ts:60`, `i18n/shared.es.ts:63`, `i18n/es.ts:178` |
| G6 | «Avisos», «CVE» y «revisadas» para la misma cifra | N4, glosario | `i18n/today.es.ts:12`, `:14`; `i18n/es.ts:209`; `i18n/live.es.ts:250` |
| G7 | «Desconocido», «UNKNOWN» y «SIN DATOS» para una fuente sin datos | N4, glosario | `i18n/live.es.ts:16`, `:58`, `:125` |
| G8 | Nombres de campo y rutas de la API en pies de página del panel | Revelación progresiva | `i18n/today.es.ts:22`, `i18n/sources.es.ts:23` |
| G9 | Tres estilos de cabecera: 4 páginas con `vs-h1` y el resto con otro | N4 | `pages/Alerts.tsx:42`, `pages/Today.tsx:138` frente a `pages/Metrics.tsx:39` |
| G10 | Dos gramáticas de gráfico: canvas propio y Recharts | N4, IBCS | `pages/MetricsCharts.tsx:9` |
| G11 | 5 documentos públicos de la API que ninguna pantalla usa ni enseña: coste mensual, resumen diario, documento de un día pasado, horas selladas y firma del índice | N10 | `src/vs/api/app.py:345`, `:394`, `:442`, `:484` (ninguna llamada en `web/src`) |
| G12 | «Alertas» y «revisadas» nombran bases distintas según la página (ver H8, T7 y T8) | NIST SP 800-55 | `docs/feed/today-flow-1.x.md:270-273` |

## Bloque 1 · Producto

### Inicio `/`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| I1 | El titular promete algo personal. El monitor no conoce el inventario del lector. Además se aparta del H1 aprobado en el mensaje base | Alta | Glosario (regla 4), ISO 24495-1 | `i18n/es.ts:152` «Qué vulnerabilidades te tocan hoy…»; `docs/copy/00-mensaje-base.md:11` |
| I2 | «Más de cien vulnerabilidades nuevas» al día. El mensaje base dice unas 530 y ADR-0019 mide 587 de media | Alta | NIST SP 800-55 | `i18n/es.ts:153`; `docs/copy/00-mensaje-base.md:27`; `docs/architecture/adr/0019-feed-completo-y-feed-de-alertas.md:28` |
| I3 | Con el feed de alertas sin responder, la portada pinta A, B y C a 0 y «Ningún equipo afectado hoy» | Alta | N1, N9; contrato (`null` no es 0) | `pages/Home.tsx:112`; `i18n/es.ts:168` |
| I4 | Sin documento del día, «Fuentes respondiendo» sale con 3 fuentes inventadas y en estado correcto, sin rótulo propio | Alta | N1, glosario («Simulado») | `home/simulated.ts:60`; `i18n/es.ts:238` |
| I5 | «Nada que actuar» se calcula solo con las alertas que cambiaron hoy; las vigentes de días anteriores no cuentan | Alta | N1, N5 | `lib/today.ts:31`; `i18n/es.ts:304` |
| I6 | La serie de 30 días mezcla `metrics/daily.json` con `flow.json` de hoy. El contrato pide no mezclarlos en una pantalla | Alta | NIST SP 800-55 | `pages/Home.tsx:516`, `:523`; `docs/feed/today-flow-1.x.md:293` |
| I7 | «Explotadas (KEV)» rotula una cifra de KEV como explotadas | Alta | Vocabulario KEV | `i18n/es.ts:149`, `:186` |
| I8 | La etapa «3 · Explicamos» atribuye el trabajo al agente, que está apagado | Alta | ISO 24495-1 | `i18n/es.ts:194-196` |
| I9 | El embudo define «expuesto» distinto que En vivo: la misma cifra del mismo documento difiere | Media | N4 | `lib/day.ts:175` frente a `lib/liveCharts.ts:77` |
| I10 | El validador descarta el documento entero si `observed_at` o `since` son `null`, que el esquema permite | Media | N9 | `engine/contract.ts:168`, `:180`; `schema/today-flow-1.1.0.json:399`, `:219` |
| I11 | «Equipos afectados hoy» cuenta alertas por tipo de producto, no equipos | Media | Glosario (regla 4) | `i18n/es.ts:165`; `lib/day.ts:211` |
| I12 | Porcentaje de disponibilidad de fuentes sin periodo y con un peso de 0,5 para «parcial» que no está en ningún contrato | Media | NIST SP 800-55 | `home/Blocks.tsx:169` |
| I13 | 9 secciones: presentación, panel del día y concepto sin datos (globo) en la misma página | Media | N8, pirámide invertida | `pages/Home.tsx:153-757`; `i18n/es.ts:213` |
| I14 | Nivel A descrito como «Hay ataques reales en marcha»: afirma más que «explotación conocida» | Media | Vocabulario KEV | `i18n/es.ts:200-201` |

### Cómo funciona `/como-funciona`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| C1 | Describe lo que hace la IA en presente, sin decir que está apagada | Alta | ISO 24495-1 | `i18n/howto.es.ts:51`, `:53` |
| C2 | La vía «aviso oficial con cita comprobada» hacia A depende del agente. Hoy A sale solo de KEV y SSVC, y la tabla no lo dice | Media | ISO 24495-1 | `i18n/howto.es.ts:17` |
| C3 | La parte para técnicos (feed y firma) va al final de una página de criterio | Media | Top Tasks, Diátaxis | `pages/HowTo.tsx:166`, `:191` |
| C4 | Jerga en la capa no técnica: «job de publicación», «JWS con contenido separado» | Media | ISO 24495-1 | `i18n/howto.es.ts:82`, `:88` |
| C5 | «El feed «all» lleva todas las CVE»: son las nuevas o cambiadas, con 30 días de retención en el índice | Baja | NIST SP 800-55 | `i18n/howto.es.ts:71`; `docs/feed/changes-1.x.md:38` |

Es la página mejor resuelta: niveles, plazos y firma coinciden con el glosario y con ADR-0008.

### En vivo `/en-vivo`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| V1 | Estación, panel y recorrido del agente, con «El agente investiga», y el agente está apagado | Alta | ISO 24495-1, N1 | `i18n/live.es.ts:147-148` |
| V2 | Sin documento del día, el embudo y «Entrada» cuentan CVE con cambios en el feed completo y las rotulan «CVE revisadas hoy». Es otra población que `counts.ingested` | Alta | NIST SP 800-55 | `pages/Live.tsx:69-74`; `i18n/live.es.ts:23`; `docs/feed/today-flow-1.x.md:270` |
| V3 | «Hoy no hay ninguna CVE con nivel A, B o C» no mira si el documento va recortado | Alta | N1, N5 | `lib/live.ts:34`; `i18n/live.es.ts:140` |
| V4 | Jerga para el lector general: «fail-closed», «UNKNOWN», «max(reglas, IA)» | Alta | ISO 24495-1, N2 | `i18n/live.es.ts:110`, `:117`, `:201` |
| V5 | El título «Hoy en vivo» compite con «Hoy» y no dice cada cuánto se actualiza. La página refresca cada 5 minutos | Media | N1, N4 | `i18n/live.es.ts:3`; `pages/Live.tsx:54` |
| V6 | La entradilla empieza por el mecanismo, no por la pregunta | Media | Pirámide invertida | `i18n/live.es.ts:4` |
| V7 | El latido de fuentes lleva estado «real» aunque sus lecturas sean simuladas | Media | Glosario («Simulado») | `pages/Live.tsx:253` |
| V8 | El pulso suma CVE por hora (una CVE puede contar varias veces) y el embudo cuenta CVE distintas, con la misma palabra | Media | NIST SP 800-55 | `lib/liveCharts.ts:246` |
| V9 | Con documento del día, las horas del pulso descartan lo observado otro día; el total no cuadra con la tabla | Media | NIST SP 800-55 | `lib/pulse.ts:59` |
| V10 | Recuentos por fuente sin «al menos» cuando el documento va recortado | Media | N1 | `pages/Live.tsx:757` |
| V11 | «Traen producto y versión»: el contrato solo comprueba el producto | Media | NIST SP 800-55 | `i18n/live.es.ts:34`; `docs/feed/today-flow-1.x.md:73` |
| V12 | La estación «Vigilante externo» lo describe como activo y su estado dice que no publica dato | Media | N4 | `i18n/live.es.ts:226`, `:294` |
| V13 | Topes del agente escritos en el código del portal | Media | NIST SP 800-55 | `engine/catalog.ts:34` |
| V14 | Crédito interno en el pie de una página pública | Baja | N8 | `i18n/live.es.ts:135` |

### Fuentes `/fuentes`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| F1 | «Lecturas hoy» cuenta filas de `source_runs`, que el contrato limita a 1.000 («las últimas»). Con recorte se queda corta sin avisar | Alta | NIST SP 800-55 | `lib/sourcesHealth.ts:64`, `:69`; `docs/feed/today-flow-1.x.md:46` |
| F2 | «Última lectura correcta» ignora las lecturas correctas con `finished_at` a `null`, que el esquema permite | Alta | N1 | `lib/sourcesHealth.ts:66`; `schema/today-flow-1.1.0.json:184` |
| F3 | El estado sale de la cabeza del índice y la última lectura del documento del día: una fila puede contradecirse | Media | N4 | `lib/sourcesHealth.ts:77-78` |
| F4 | Con `sources: []` en la cabeza no se usa el documento del día: tabla vacía aunque haya dato | Media | N9 | `lib/sourcesHealth.ts:77` |
| F5 | «Flujo hacia el núcleo»: término que no está en el glosario | Media | Glosario | `i18n/sources.es.ts:25`, `:28` |

El mismo dato sale ya en En vivo. Por eso la propuesta integra esta página allí.

## Bloque 2 · Panel ejecutivo

### Hoy `/hoy`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| H1 | «Avisos que piden actuar hoy» para A, B y C. El plazo depende del nivel: hoy, esta semana o planificar | Alta | Glosario, ISO 24495-1 | `i18n/today.es.ts:12`; `docs/copy/glosario.md:15` |
| H2 | Promete «qué hacer mientras tanto» desde la ficha firmada | Alta | Glosario | `i18n/today.es.ts:36`, `:38` |
| H3 | «Lo que lleva días con arreglo sin aplicar»: «arreglo» no se usa y «sin aplicar» sugiere que el monitor sabe qué ha aplicado el lector | Alta | Glosario (regla 4) | `i18n/today.es.ts:60`, `:61` |
| H4 | El primer texto es la fecha y «Hoy». La pregunta de la página aparece más abajo | Media | Pirámide invertida, Few | `pages/Today.tsx:130-138` |
| H5 | «Plazo KEV» y «KEV deadline». El glosario dice «Fecha límite de KEV» y «KEV due date» | Media | Glosario | `i18n/today.es.ts:74-75`; `i18n/today.en.ts:76-77` |
| H6 | «Cambios desde ayer» sobre una ventana de «últimas 24 horas» | Baja | NIST SP 800-55 | `i18n/today.es.ts:128-129` |
| H7 | No ordena por fecha límite de KEV aunque el dato está en `latest.json` | Media | Top Tasks | `docs/feed/alerts-latest-1.x.md:38` |
| H8 | «Alertas» tiene tres bases en tres páginas: en Hoy es `discard_counts.alerted` (CVE con un hecho nuevo hoy y nivel A, B o C), en Alertas son las vigentes y en Tendencias es `funnel.alerted`. El contrato dice que no tienen por qué cuadrar | Alta | NIST SP 800-55, N4 | `pages/Today.tsx:180`; `docs/feed/today-flow-1.x.md:271-273` |
| H9 | Sin documento del día, «Ninguna alerta hoy» cuenta solo las alertas con cambio hoy; las vigentes sin cambio no salen | Alta | N1, N5 | `lib/today.ts:31` |
| H10 | «Abierta hace N d» mide desde la publicación de la CVE, no desde la alerta (`first_alerted_at` existe). «Abierta» no está definida en ningún contrato | Media | NIST SP 800-55 | `i18n/today.es.ts:71`; `hoy/data.ts:164` |
| H11 | El gráfico de abiertas promete «cada alerta» y pinta 10 filas; sin filas, pinta una serie simulada | Media | N1 | `pages/Today.tsx:202` |
| H12 | «Por fabricante» y el mapa de bloques usan solo las CVE listadas, que van recortadas en días de más de 2.000 | Media | NIST SP 800-55 | `hoy/data.ts:56` |

### Alertas `/alertas` y Ficha `/alertas/{id}`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| A1 | «Expediente de IA» siempre visible; con el agente apagado solo dice «Sin expediente» | Alta | ISO 24495-1 | `pages/AlertDetail.tsx:404-408`; `i18n/alerts.es.ts:96`, `:98` |
| A2 | Columna «CVSS» en la lista. El producto no ordena por nota | Media | N2, principio del producto | `pages/Alerts.tsx:206`; `i18n/alerts.es.ts:31` |
| A3 | La ficha no pinta CWE, vector CVSS, explotación confirmada por el fabricante ni variación de EPSS, que el registro ya trae | Media | Top Tasks (tarea 3) | `pages/AlertDetail.tsx` (sin `cwe`, `severity` ni `vendor_exploited`) |
| A4 | Los motivos del nivel salen como códigos | Media | N2 | `pages/AlertDetail.tsx:180-182` |
| A5 | SSVC con valores en crudo y sin explicar | Media | ISO 24495-1 | `i18n/alerts.es.ts:83` |
| A6 | En inglés la ficha es «record»; el glosario dice «alert page» | Media | Glosario | `i18n/alerts.en.ts:37`, `:71` |
| A7 | El pie de Alertas junta cuatro ideas en un párrafo | Media | ISO 24495-1 | `i18n/alerts.es.ts:17` |
| A8 | «Ninguno conocido» y «No disponible» para lo mismo que otras claves llaman de otra forma | Baja | N4 | `i18n/alerts.es.ts:86`, `:88` |
| A9 | «N alertas activas» incluye las CVE retiradas (`withdrawn: true`), que el contrato mantiene en la lista. La fila lo marca; el contador las suma | Alta | NIST SP 800-55 | `pages/Alerts.tsx:85`, `:228`; `i18n/alerts.es.ts:13`; `docs/feed/alerts-latest-1.x.md:61-66` |
| A10 | «No tiene ficha… puede que no tenga alerta»: la API sirve ficha de toda CVE del feed completo, con o sin alerta | Alta | N9 | `i18n/alerts.es.ts:51`; `src/vs/api/app.py:373` |
| A11 | La ficha toma el fabricante de otro campo que la lista: la misma CVE puede mostrar fabricantes distintos | Media | N4 | `lib/alertDo.ts:74`; `docs/feed/alerts-latest-1.x.md:49-52` |
| A12 | «Cada cita está comprobada» se muestra solo con `ai.used`; ningún campo lo prueba | Media | ISO 24495-1 | `pages/AlertDetail.tsx:408`; `i18n/alerts.es.ts:97` |
| A13 | EPSS sin unidad: probabilidad de 0 a 1 pintada tal cual | Baja | IBCS | `pages/AlertDetail.tsx:310` |
| A14 | «Activa» no está definida: ni hasta cuándo ni quién la baja | Media | NIST SP 800-55 | `i18n/alerts.es.ts:5` |

### Tendencias `/tendencias`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| T1 | El polígono «revisados» del gráfico por tipo de equipo es siempre de demostración y se pinta como los reales | Media | Glosario («Simulado»), IBCS | `lib/trendCharts.ts:177`, `:198` |
| T2 | «Puesto de cada fabricante por semana»: sin unidad ni periodo en el título | Media | IBCS | `i18n/trends.es.ts:64` |
| T3 | La entradilla enumera ejes; no dice qué decisión ayuda a tomar | Baja | Pirámide invertida | `i18n/trends.es.ts:4` |
| T4 | «Hasta el {date}» sin zona horaria | Baja | NIST SP 800-55 | `i18n/trends.es.ts:15` |
| T5 | La nota dice que la API no publica los revisados por tipo de equipo. Sí los publica (`ingested.by_device_type`); el portal no los pide | Alta | N1 | `i18n/trends.es.ts:82`; `src/vs/metrics/daily.py:21`, `:35` |
| T6 | El radar deja fuera el tipo «Sin clasificar», que el contrato pide contar; el ranking descarta `unknown` en silencio. Los totales no suman `funnel.alerted` | Alta | NIST SP 800-55 | `lib/trendCharts.ts:135`, `:159`; `docs/feed/today-flow-1.x.md:239` |
| T7 | «Alertas por día» suma evaluaciones diarias: la misma CVE puede contar varios días. No son las alertas de la página Alertas | Alta | NIST SP 800-55 | `docs/feed/today-flow-1.x.md:273`; `i18n/trends.es.ts:15` |
| T8 | «Revisadas» del periodo es `funnel.ingested`; «revisadas hoy» es `counts.ingested`. Misma palabra, dos bases | Alta | NIST SP 800-55, N4 | `api/metrics.ts:35`; `docs/feed/today-flow-1.x.md:270`, `:272` |
| T9 | Ejes en escala de raíz cuadrada sin avisarlo: las barras no son proporcionales a las cifras | Media | IBCS | `pages/MetricsCharts.tsx:68`, `:121` |

### Transparencia `/transparencia`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| R1 | «Explotadas sin alerta»: la cifra son altas en CISA KEV sin alerta A o B previa. Una cifra de KEV no se rotula «explotadas», y «sin alerta» es otro concepto del glosario | Alta | Vocabulario KEV, glosario | `i18n/transparency.es.ts:29-30`; `docs/copy/glosario.md:21` |
| R2 | `es` dice «sin alerta»; `en` dice «without a prior alert» | Media | Glosario | `i18n/transparency.es.ts:29`; `i18n/transparency.en.ts:31` |
| R3 | La entradilla empieza por un rango de fechas y «precalculadas… en la base de datos del producto». No dice la pregunta | Media | Pirámide invertida | `i18n/transparency.es.ts:6` |
| R4 | Dos «ventajas sobre KEV» con precisiones distintas (un día y ±15 min) bajo la misma palabra | Media | NIST SP 800-55 | `i18n/transparency.es.ts:43`, `:59` |
| R5 | «Tiempo de detección» sin unidad ni periodo en el título | Media | IBCS | `i18n/transparency.es.ts:52` |
| R6 | «Elegibles», «Candidatas», «p95»: sin definir | Media | ISO 24495-1 | `i18n/transparency.es.ts:18-19`, `:53` |
| R7 | Promete una hora fija de cálculo («05:00 UTC») | Baja | N5 | `i18n/transparency.es.ts:40` |
| R8 | Gráficos en Recharts, distintos del resto del portal | Media | N4 | `pages/MetricsCharts.tsx:9` |
| R9 | El coste suma `cost.eur` de las métricas diarias; `/v1/metrics/cost.json` existe para el coste mensual y no se usa | Media | NIST SP 800-55 | `src/vs/api/app.py:484` (ninguna llamada en `web/src`) |
| R10 | La cifra de KEV sin alerta previa sale sin denominador (altas de KEV del periodo) | Media | NIST SP 800-55 | `i18n/transparency.es.ts:30` |
| R11 | La firma que se comprueba es la de la lista de alertas, no la de las métricas que pinta la página. El texto lo dice | Baja | N1 | `i18n/transparency.es.ts:5` |

## Fuera de bloque · Gestión `/gestion`

| # | Hallazgo | Sev. | Método | Cita |
|---|---|---|---|---|
| M1 | Toda la página sale de datos de ejemplo; no llama a la API | Alta | N1 | `pages/Admin.tsx:7`; `src/vs/api/app.py:18` |
| M2 | «Trazas del agente» y coste de IA pintan actividad que no existe | Alta | ISO 24495-1 | `pages/Admin.tsx:129`, `:97` |
| M3 | Textos escritos en el componente, sin diccionario: en inglés sale en español | Media | N4 | `pages/Admin.tsx:13`, `:75` |
| M4 | Coste en USD aquí y en euros en Transparencia | Baja | N4 | `pages/Admin.tsx:97`, `:107`; `i18n/transparency.es.ts:70` |

## Datos que funcionan: montaje local

Comando: `uv run python -m tests.portal_fixture --port 8790 --static web/dist --volume 240 --flow`,
tras `npm ci && npm run build` en `web/` (2026-12-10).

| Documento | Respuesta | Contenido |
|---|---|---|
| `/v1/feed/alerts/latest.json` | 200 | `1.1.0`, 14 alertas (A 3 · B 5 · C 6) |
| `/v1/feed/alerts/latest.json.jws` | 200 | `application/jose` |
| `/v1/feed/all/changes` | 200 | 46.804 bytes |
| `/v1/feed/alerts/changes` | 200 | 3.778 bytes |
| `/v1/today/flow.json` | 200 | `1.1.0`, 245 revisadas, A 3 · B 5 · C 6, `complete: true` |
| `/v1/today/flow.json.jws` | 200 | `application/jose` |
| `/.well-known/vuln-sentinel/keys.json` | 200 | JWKS |
| `/v1/metrics/daily.json` | 200 | 836 filas, 21 métricas |
| `/v1/metrics/cost.json` | 200 | 842 bytes |
| `/openapi.json`, `/docs` | No existen | Devuelven la página del portal |

Cabeceras de `latest.json`: `x-vs-schema: 1.0.0`, `etag`, `cache-control: public, max-age=60`.

Las alertas de `latest.json` y las de `flow.json` coinciden en el montaje (A 3 · B 5 · C 6).

## Qué se aplicó de la auditoría de experiencia del 30-11

| Recomendación | Estado | Evidencia |
|---|---|---|
| Gestión fuera del menú | Aplicada | `components/Layout.tsx:14-17` |
| Página de Alertas con filtros | Aplicada | `pages/Alerts.tsx` |
| Título distinto por ruta | Aplicada | `routes.ts:112-126` |
| Firma comprobada en el navegador | Aplicada | `lib/verify.ts` |
| Sin datos simulados en «abiertas» de Hoy con la API bien | **Sin aplicar** | `pages/Today.tsx:202` (`simulatedOpen()` si no hay filas) |
| Inicio corta, sin repetir Hoy | **Sin aplicar** | `pages/Home.tsx:153-757` (9 secciones) |
| En vivo solo para el motor | **Sin aplicar** | `i18n/live.es.ts:3-4` |
| Fuentes integrada en otra página | **Sin aplicar** | `routes.ts:26` |
| Escena de En vivo con el trazo del resto | **Sin aplicar** | `theme/tokens.css:76` |
| Gráficos de Transparencia en la gramática común | **Sin aplicar** | `pages/MetricsCharts.tsx:9` |
| Ficha ampliada (CWE, vector, EPSS a 7 días) | **Sin aplicar** | `pages/AlertDetail.tsx` |
| Motivos del nivel como frase | **Sin aplicar** | `pages/AlertDetail.tsx:180-182` |
| Quitar la columna CVSS de Alertas | **Sin aplicar** | `pages/Alerts.tsx:206` |
| «Versión corregida» en vez de «arreglo» | **Sin aplicar** | `i18n/today.es.ts:60` |
| «Sin datos» en vez de «desconocido» | **Sin aplicar** | `i18n/live.es.ts:58`, `:125` |
| Cifra de la portada con fuente | **Sin aplicar** | `i18n/es.ts:153` |
| Polígono «revisados» sin demostración | **Sin aplicar** | `lib/trendCharts.ts:177` |
| Una sola cabecera de página | **Sin aplicar** | `pages/Metrics.tsx:39` |
| Gestión con datos reales o fuera | **Sin aplicar** | `pages/Admin.tsx:7` |
| Una sola moneda | **Sin aplicar** | `pages/Admin.tsx:97` |
| Crédito interno fuera de la página pública | **Sin aplicar** | `i18n/live.es.ts:135` |

4 aplicadas y 17 sin aplicar, de las 21 comprobadas.

## Fiabilidad de las citas

| Revisión | Citas abiertas | Resultado |
|---|---|---|
| Textos · bloque Producto | 55 | 54 exactas; 1 con la clave equivocada, descartada |
| Textos · bloque Panel | 45 | El texto citado existe en 44; la línea estaba desplazada en casi todas y se ha corregido aquí; 1 texto no existe, descartado |
| Datos · bloque Producto | 38 | 35 exactas; 3 con la línea desplazada, corregidas aquí |
| Datos · bloque Panel | 40 | 38 exactas; 2 con la línea desplazada, corregidas aquí. De sus 36 hallazgos se recogen los 16 comprobados de mayor gravedad |

## No comprobado

| Qué | Por qué |
|---|---|
| WCAG 2.2 AA a mano (contraste, orden de foco, lector de pantalla) | Solo se ha leído código. La prueba de humo pasa `axe` en cada página (`web/e2e/smoke.spec.ts:83`), que no cubre lo manual. Va en cada brief de implementación |
| Aspecto real de cada página | No se han hecho capturas nuevas en esta fase |
| Producción | Está detrás de acceso autenticado. Todo lo de datos es del montaje local |
| Top Tasks con usuarios reales | Nadie ha votado la lista |
