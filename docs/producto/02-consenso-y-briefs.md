# Consenso, briefs de implementación y decisiones abiertas

Parte de [`00-propuesta-portal.md`](00-propuesta-portal.md). Estado: **propuesta** (2026-12-10).

## 1. Consenso con la segunda revisión

Dos revisiones independientes del mismo código (`6b1183e`), hechas sin verse. Esta propuesta se
escribió antes de leer la segunda. Las 40 citas de la segunda revisión se han abierto: todas
apuntan al sitio que dicen.

### Acuerdos

| # | Punto | Evidencia común |
|---|---|---|
| 1 | El titular y varios textos sugieren que el monitor conoce los equipos del lector | `web/src/i18n/es.ts:152`, `:165`; `web/src/i18n/today.es.ts:60` |
| 2 | El menú empieza por el uso y deja el producto y la documentación en el pie | `web/src/components/Layout.tsx:19-27`, `:31-44` |
| 3 | Inicio no llega pronto a su conclusión: las alertas reales van al final | `web/src/pages/Home.tsx:153-281` |
| 4 | El bloque «Desde dónde se está atacando» (datos inventados) sale del recorrido principal | `web/src/pages/Home.tsx:230` |
| 5 | Falta la guía completa de integración; hay material para una referencia | `web/src/pages/HowTo.tsx:166`; `docs/roadmap-producto.md:20` |
| 6 | «Cómo funciona» se divide: criterio y límites por un lado, feed y firma en documentación | `web/src/pages/HowTo.tsx:166`, `:191` |
| 7 | Hoy y En vivo se pisan; «En vivo» promete más inmediatez de la que hay (refresco cada 5 min) | `web/src/pages/Live.tsx:54`; `web/src/i18n/live.es.ts:3` |
| 8 | Alertas es el índice de consulta y debe distinguirse de «lo nuevo hoy» | `web/src/pages/Alerts.tsx` |
| 9 | La ficha abre con nivel, motivo, plazo y estado de la corrección; el detalle, después | `web/src/pages/AlertDetail.tsx:129-191` |
| 10 | Cifras parecidas con universos distintos, sin explicarlo | `docs/feed/today-flow-1.x.md:263-293` |
| 11 | Series simuladas restan valor a la lectura ejecutiva | `web/src/lib/trendCharts.ts:177` |
| 12 | Gestión sale del relato público | `web/src/pages/Admin.tsx:7` |
| 13 | Diátaxis para la documentación; título de gráfico con conclusión, unidad, periodo y denominador; WCAG 2.2 AA a mano | — |
| 14 | Inicio lleva una muestra viva pequeña, fechada y comprobable, no un panel | — |

### Desacuerdos

| # | Punto | Esta propuesta | Segunda revisión | Dato que lo zanja | Decisión propuesta |
|---|---|---|---|---|---|
| D1 | Número de bloques | 3: Producto, Panel ejecutivo, Para equipos técnicos | 4: Producto, Uso diario, Confianza, Documentación | El encargo fija 3 bloques | **3 bloques.** «Confianza» queda como página (Transparencia) dentro de Producto |
| D2 | En vivo | Página propia en Producto, sin lista de alertas | Absorberla en Inicio y en la página de calidad | El encargo pide que el producto «muestre en tiempo real lo que hace» | **Página propia**, reducida al motor y sus controles |
| D3 | Dónde va Fuentes | Sección de En vivo (es estado de ahora) | Dentro de la página de calidad | **No hay dato de uso.** Las dos la integran; cambia el destino | **A Juan.** Recomendación: estado actual en En vivo y enlace desde cada aviso de «Sin datos» |
| D4 | Tendencias y Transparencia | Separadas: evolución en el Panel, fiabilidad en Producto | Unidas en «Calidad y evolución» | **No hay dato de uso.** Lo zanjaría una prueba de búsqueda de destinos con responsables | **A Juan.** Recomendación: separadas; usan cifras con bases distintas (`docs/feed/today-flow-1.x.md:270-273`) y juntarlas agrava la confusión |
| D5 | Dónde va «Cómo funciona» | En Producto; la documentación la enlaza como «explicación» | En Documentación («Método y límites») | El criterio lo leen los dos públicos (`web/src/i18n/howto.es.ts:58`) | **En Producto**, enlazada desde Documentación. Sin duplicar texto |
| D6 | Un año de tendencias con una serie joven | Mantener el gráfico | Esperar a tener cobertura | La serie empieza el 26-11-2026 (`docs/copy/00-mensaje-base.md:148`): 15 días con dato | **Acepto la segunda revisión.** El gráfico de año se oculta hasta un mínimo de días con dato; el umbral lo fija Juan (recomendación: 90) |
| D7 | Cómo validar con usuarios | Top Tasks con voto | Pruebas de tareas (ISO 9241-11) y búsqueda de destinos sin ver el menú | Son complementarios | **Acepto las dos.** Se añaden a la validación antes de cerrar la navegación |

Lo que la segunda revisión no vio y esta sí: los fallos de datos (ceros pintados como dato,
recuentos recortados sin aviso, CVE retiradas contadas como activas, serie que la API ya publica
dada por inexistente) y las promesas de IA con el agente apagado. Están en
[`01-validacion-paginas.md`](01-validacion-paginas.md).

## 2. Briefs de implementación

Un PR por brief, en este orden. Cada uno lleva su test de extremo a extremo contra el montaje local
(`tests.portal_fixture --volume 240 --flow`), en `web/e2e/`.

| Orden | Brief | Qué hace | Criterios de aceptación | Test que fija los datos |
|---|---|---|---|---|
| 1 | **Datos correctos** | Corrige los fallos de datos de la validación, sin cambiar el diseño: I3, I5, I10, F1, F2, F4, H9, A9, A10, T5, T6 | Ningún 0 donde no hay dato. «Ninguna alerta» solo si no hay ninguna vigente. Un documento con `null` permitido se lee. El contador de activas no suma retiradas. «Sin clasificar» se cuenta | Con el feed de alertas cortado, Inicio dice «Sin datos» y no «0». Con `observed_at: null`, la página carga. Alertas: contador = entradas de `latest.json` con `withdrawn: false` |
| 2 | **Vocabulario y promesas** | Textos `es` y `en`: IA apagada dicha como tal, sin «mientras tanto», «versión corregida», «revisadas», «Sin datos», «en CISA KEV» (G3 a G7, I1, I7, R1, H1, H3) | Ningún término de la columna «No usar» del glosario en el texto pintado. Ninguna frase en presente sobre la IA sin «todavía no está activo» | Prueba que recorre las 10 rutas en `es` y `en` y falla si aparece un término de «No usar» |
| 3 | **Navegación en 3 bloques** | Menú y pie agrupados; cabecera única con la frase de propósito; `/fuentes` redirige; Gestión fuera del portal público | Cada página abre con su pregunta. Tres grupos en el menú. Ninguna ruta empieza por un prefijo de la API | Cada ruta del mapa carga con título único y pasa `axe`; `/fuentes` llega a su destino; el menú tiene los 3 grupos en `es` y `en` |
| 4 | **Descripción OpenAPI 3.1** | Un `openapi.yaml` versionado que referencia `schema/*.json`, servido como fichero estático | Describe las rutas públicas, parámetros, códigos (200, 304, 400, 404, 410) y cabeceras (`ETag`, `Cache-Control`, `X-VS-Schema`). No cambia ningún contrato firmado | Test que compara las rutas de `src/vs/api/app.py` con las del fichero: ninguna de más ni de menos. Validación del fichero contra OpenAPI 3.1 |
| 5 | **Documentación · Empezar y Guías** | Páginas `/docs` y `/docs/guias`; salen de «Cómo funciona» las secciones de feed y firma | Tutorial de 3 pasos copiables. Guías: sincronizar por cambios, fijar la huella, exigir frescura, detectar un retroceso, cruzar con el inventario. Dice lo que no existe (RSS, MCP, kit) | La prueba ejecuta los comandos del tutorial contra el montaje local: `latest.json` responde 200 y `examples/verify/verify.py` sale con 0. Cronómetro: menos de 5 minutos para una persona que no conoce el producto |
| 6 | **Documentación · Referencia** | Página `/docs/referencia` generada del OpenAPI y de `schema/` | Todas las rutas públicas, con ejemplo, campos, versión y política de cambios (`1.x` solo añade) | Cada ruta listada en la página responde en el montaje con el código que dice |
| 7 | **Inicio** | 4 secciones: qué es, el problema, cómo decide y dos salidas. H1 del mensaje base | La primera pantalla dice qué es y enseña la cifra del día con su hora. Un solo gráfico. Sin datos inventados ni series simuladas | Revisadas y A, B, C de la página = `counts` de `/v1/today/flow.json`. Sin documento del día, la cifra dice «Sin datos» |
| 8 | **Hoy** | Panel de una pantalla: 4 cifras, lista por plazo y cambios desde ayer | Cabe en 1280 × 800 sin desplazarse. Orden por fecha límite de KEV y nivel. «Alertas vigentes» y «con novedad hoy» con nombres distintos | Vigentes por nivel = `latest.json`. Con novedad hoy = `discard_counts.alerted`. Cambios = `changes?since=`. Fuentes = cabeza del índice |
| 9 | **Alertas y Ficha** | Lista sin columna de nota; ficha con nivel, motivo en una frase, plazo y versión corregida arriba; CWE, vector y EPSS plegados; sin «Expediente de IA» mientras esté apagado | Los motivos del nivel se leen como frase. El fabricante de la ficha es el de la lista. EPSS con unidad | Para 3 CVE del montaje, cada dato de la ficha = `/v1/vulns/{id}.json`; fabricante de la lista = fabricante de la ficha |
| 10 | **Transparencia** | Frase de propósito; ficha de cada métrica (definición, fórmula, fuente, periodo, casos); coste de `/v1/metrics/cost.json`; gráficos en la gramática común | Toda cifra con su denominador y sus casos. «En CISA KEV sin alerta A o B previa», también a 0. Sin escalas no lineales sin aviso | Cada cifra de la página = la consulta equivalente a `/v1/metrics/daily.json` y a `cost.json` |
| 11 | **Tendencias** | Títulos con mensaje, unidad y periodo; «revisados por tipo» de la API (`ingested.by_device_type`); gráfico de año oculto bajo el umbral | Ninguna serie simulada con la API bien. «Sin clasificar» visible. La suma por tipo = el total del periodo | Suma de los desgloses = `funnel.alerted` del periodo; días con dato = filas de la API |
| 12 | **En vivo y Fuentes** | Solo el motor y sus controles; fuentes como sección; sin estación del agente mientras esté apagado; dice cada cuánto se actualiza | Sin lista de alertas. Un solo nombre para la cifra de entrada. Recuentos con «al menos» si el documento va recortado | Estado de cada fuente = cabeza de `/v1/feed/all/changes`; revisadas = `counts.ingested`; hora de última publicación = `modified` |
| 13 | **Cómo funciona** | Criterio, niveles, quién decide y qué no hace; IA descrita como prevista | Sin secciones de feed ni firma (ya en Documentación). Tabla de niveles igual que el glosario | Los enlaces a Documentación llegan; ningún término de «No usar» |

En cada brief de página, además: revisión WCAG 2.2 AA a mano (teclado, lector de pantalla,
contraste) y capturas a 1280 y 390 px, en claro y oscuro.

### Dependencias

| Brief | Necesita antes |
|---|---|
| 3 Navegación | 2 Vocabulario (nombres de menú) |
| 5 Empezar y Guías | 3 Navegación |
| 6 Referencia | 4 OpenAPI |
| 7 a 13 | 1, 2 y 3 |

## 3. Decisiones para Juan

| # | Decisión | Recomendación |
|---|---|---|
| 1 | Aprobar el mapa en 3 bloques y la navegación | Aprobar |
| 2 | Fuentes: ¿dentro de En vivo o dentro de Transparencia? (D3) | En vivo |
| 3 | Tendencias y Transparencia: ¿separadas o unidas? (D4) | Separadas |
| 4 | Nombre y ruta del bloque técnico | «Documentación», `/docs` |
| 5 | El tutorial de «primera llamada en 5 minutos» no se puede cumplir en producción mientras el despliegue sea privado | Publicar la documentación ya y probarla contra el montaje local; el criterio de los 5 minutos en producción espera a que el feed sea público |
| 6 | OpenAPI: ¿fichero estático versionado o activar la ruta de la API? | Fichero estático con test. No toca la API |
| 7 | Gestión fuera del portal público hasta que lea la API | Sí |
| 8 | Título de Inicio: volver al H1 aprobado en el mensaje base | Sí |
| 9 | Un nombre por cifra: «alertas vigentes» (lista), «alertas con novedad hoy» (documento del día), «evaluaciones con alerta por día» (métricas) | Aprobar los tres nombres o proponer otros; entran en el glosario |
| 10 | Umbral de días con dato para enseñar el gráfico de año | 90 días |
| 11 | Validación con usuarios: 5 a 10 personas por público (voto de tareas, prueba de tareas y búsqueda de destinos) | Hacerla antes del brief 3. Quién y cuándo lo decide Juan |
| 12 | Hacer primero el brief 1 (datos correctos), antes de cualquier rediseño | Sí: son fallos que hoy enseñan datos falsos |
