# Del producto a su uso: mapa, relato y validación del portal

Estado: **propuesta** (2026-12-10, VS-PAGES-1). Decide Juan. Hasta que apruebe el mapa no se cambia
ninguna pantalla. Esta fase no toca `web/src` ni la API.

| Documento | Qué contiene |
|---|---|
| Este | Públicos, propuesta de valor, tareas, mapa en 3 bloques, relato y navegación |
| [`01-validacion-paginas.md`](01-validacion-paginas.md) | Las 10 páginas actuales contra los métodos, con cita `fichero:línea` |
| [`02-consenso-y-briefs.md`](02-consenso-y-briefs.md) | Consenso con la segunda revisión, briefs de implementación y decisiones abiertas |

Código revisado: `main` en `6b1183e`. Rutas de código relativas a la raíz del repositorio.

## 1. El problema del portal de hoy

| Hecho | Evidencia |
|---|---|
| 10 pantallas sin agrupar: 4 en el menú, 3 en el pie, 1 fuera de los dos | `web/src/components/Layout.tsx:19-27` y `:31-44` |
| Ninguna pantalla para quien consume el feed: solo una tabla de 4 documentos dentro de «Cómo funciona» | `web/src/pages/HowTo.tsx:166-189` |
| La API tiene 9 familias de documentos; esa tabla enseña 4 | `src/vs/api/app.py:5-18` frente a `web/src/pages/HowTo.tsx:172-186` |
| La API no publica su descripción OpenAPI | `src/vs/api/app.py:281-283` (`docs_url`, `redoc_url` y `openapi_url` a `None`) |
| La guía de verificación existe, pero solo en el repositorio | `examples/verify/README.md`, `docs/feed/keys.md` |
| Inicio es presentación y panel a la vez: 9 secciones | `web/src/pages/Home.tsx:153-757` |
| Inicio, Hoy y En vivo repiten las alertas del día | `web/src/pages/Home.tsx:281`, `web/src/pages/Today.tsx`, `web/src/i18n/live.es.ts:4` |

## 2. Públicos

| | Público 1 · Responsables y equipos de ciberseguridad | Público 2 · Equipos técnicos que consumen el feed |
|---|---|---|
| Quién | CISO, responsable de gestión de vulnerabilidades, jefe de SOC | Quien integra el feed en un escáner, un SIEM, un gestor de tickets o un script |
| Qué necesita | Entender en segundos qué pide atención y poder justificarlo | Conectarse, consumir y verificar sin preguntar a nadie |
| Cómo lee | De un vistazo, con cifras y gráficos; baja al detalle solo si hace falta | Copia un ejemplo, lo ejecuta y luego busca la referencia |
| Dónde entra | Inicio → Hoy | Inicio → Documentación, o directo desde un buscador |

## 3. Propuesta de valor (Value Proposition Canvas)

Cada capacidad cita dónde está en el producto. Lo que no existe se dice.

### 3.1 Responsables y equipos de ciberseguridad

| Trabajo, dolor o ganancia | Qué responde el producto | Dónde está | Estado |
|---|---|---|---|
| **Trabajo:** decidir qué CVE se atiende primero hoy | Tres niveles con criterio fijo: A explotada, B exploit público, C toma de control sin exploit | `src/vs/rules/levels.py`, `src/vs/rules/engine.py`, ADR-0013 | En uso |
| **Trabajo:** justificar la prioridad ante dirección o auditoría | Cada nivel lleva su regla y su evidencia enlazada; las reglas son código público | `/v1/vulns/{id}.json` (`src/vs/api/app.py:373`), ADR-0011 | En uso |
| **Dolor:** unas 530 CVE nuevas al día | Todas pasan por las reglas; solo A, B y C alertan; el resto queda en el feed completo | ADR-0019; cifra en `docs/copy/00-mensaje-base.md:26-27` | En uso |
| **Dolor:** la nota CVSS no dice si se explota | Se ordena por explotación, exploit público y exposición. La nota se muestra y no decide | `src/vs/rules/exploit.py`, `src/vs/rules/impact.py` | En uso |
| **Dolor:** la versión corregida está dispersa | Rangos afectados y versión corregida en la ficha, cuando la fuente los da | `signals.fix.first_fixed_version` (`docs/copy/glosario.md:38`) | En uso, solo si consta |
| **Dolor:** una fuente caída pasa desapercibida | La fuente se marca «Sin datos» y lo que depende de ella no sale como «sin novedades» | `source_runs` en `docs/feed/today-flow-1.x.md:44`; `src/vs/sources/health.py` | En uso |
| **Dolor:** avisos reenviados sin procedencia | Cada documento va firmado (ES256) y el navegador comprueba la firma | ADR-0008, ADR-0026; `web/src/lib/verify.ts` | En uso |
| **Ganancia:** saber si el monitor falla | Explotadas sin alerta previa, tiempo de detección, ventaja sobre KEV y coherencia de A con KEV | `misses.count`, `detection.*`, `kev_lead.*`, `kev_coherence.*` en `/v1/metrics/daily.json` (`docs/feed/alerts-latest-1.x.md:93-104`) | En uso |
| **Ganancia:** saber cuánto cuesta | Coste mensual publicado | `/v1/metrics/cost.json` (`src/vs/api/app.py:484`) | En uso |
| **Ganancia:** un resumen redactado y pruebas buscadas por IA | El agente investigador | `src/vs/jobs/investigate.py:26-40` | **Apagado.** `VS_AGENT_ENABLED` vale 0 por defecto y, aun activado, el job sale con «no conectado». Hoy el nivel lo fijan solo las reglas |
| **Ganancia:** saber si me afecta a mí | — | ADR-0033 (propuesto) | **No existe.** El monitor no conoce el inventario de nadie: lo cruza la herramienta del lector |
| **Ganancia:** medidas mientras no se puede actualizar | — | `docs/copy/glosario.md:40` | **No existe en el feed** |

### 3.2 Equipos técnicos

| Trabajo, dolor o ganancia | Qué responde el producto | Dónde está | Estado |
|---|---|---|---|
| **Trabajo:** traer las alertas vigentes | Un documento con A, B y C y 13 campos por alerta | `/v1/feed/alerts/latest.json`, `schema/alerts-latest-1.1.0.json` | En uso |
| **Trabajo:** mantenerse al día sin bajarlo todo | Índice de cambios con cursor (`since`, `limit`) y horas selladas inmutables | `src/vs/api/app.py:323-349`, `docs/feed/changes-1.x.md` | En uso |
| **Trabajo:** cruzar con el inventario propio | Registro OSV 1.9 por CVE con paquete y rangos; fabricante, producto y tipo de equipo | `/v1/vulns/{id}.json`, `schema/feed-1.0.0.json` | En uso. El cruce lo hace el consumidor |
| **Trabajo:** comprobar que el documento es auténtico y reciente | Firma separada `.jws`, claves en JWKS, huella publicada fuera del origen, script con huella fijada, frescura y retroceso | `examples/verify/verify.py`, `docs/feed/keys.md` | En uso |
| **Dolor:** no saber qué cambia entre versiones | Solo se añaden campos dentro de `1.x`; hay tests que lo fijan | `docs/feed/alerts-latest-1.x.md:11-19` | En uso |
| **Dolor:** gastar ancho de banda | `ETag` y `304`; `Cache-Control: public, max-age=60` en `latest.json` | `src/vs/api/app.py:113-140` | En uso (visto en el montaje local) |
| **Dolor:** no hay dónde leer todo esto | — | `web/src/pages/HowTo.tsx:166-189` | **Falta la página.** Es el hueco principal de esta propuesta |
| **Dolor:** no hay descripción de la API legible por máquina | — | `src/vs/api/app.py:281-283` | **Falta.** OpenAPI está desactivado |
| **Ganancia:** resumen de un día cerrado | Resumen diario firmado | `/v1/digest/{día}.json` (`src/vs/api/app.py:394`) | En uso; ninguna pantalla lo enseña |
| **Ganancia:** suscripción RSS o Atom | — | `STATE.md` (F4) | **No existe** |
| **Ganancia:** servidor MCP, kit de aplicabilidad, exportadores | — | ADR-0033, ADR-0034, ADR-0036 (propuestos) | **No existen** |

## 4. Tareas principales (Top Tasks)

En palabras del usuario, por orden de prioridad.

| # | Responsables y equipos de ciberseguridad | Página que la resuelve |
|---|---|---|
| 1 | «¿Hay algo explotado hoy que tenga que mirar ya?» | Hoy |
| 2 | «¿Qué hago con esta CVE y para cuándo?» | Ficha |
| 3 | «¿Por qué esta es prioritaria y aquella no?» | Cómo funciona, Ficha |
| 4 | «¿Me puedo fiar? ¿Qué se le escapa y cuánto tarda?» | Transparencia |
| 5 | «¿Cómo va el mes y dónde se concentran las alertas?» | Tendencias |

| # | Equipos técnicos | Página que la resuelve |
|---|---|---|
| 1 | «Dame la URL y un ejemplo que funcione» | Documentación · Empezar (nueva) |
| 2 | «¿Cómo compruebo que el documento es auténtico y reciente?» | Documentación · Guías (nueva) |
| 3 | «¿Cómo me mantengo al día sin bajarlo todo?» | Documentación · Guías (nueva) |
| 4 | «¿Qué significa cada campo y qué puede cambiar?» | Documentación · Referencia (nueva) |
| 5 | «¿Cómo lo cruzo con mi inventario?» | Documentación · Guías (nueva) |

> **Límite del método.** Top Tasks pide que usuarios reales voten una lista larga de tareas. Aquí no
> ha votado nadie: la lista sale del mensaje base, del catálogo de pantallas y de lo que la API
> permite. Es una hipótesis de partida. Se valida con 5 a 10 personas de cada público antes de darla
> por cerrada (ver decisiones abiertas).

## 5. Mapa propuesto en 3 bloques

De 10 pantallas sin agrupar a 11 en 3 bloques. Se añaden 3 (documentación), se integra 1 (Fuentes)
y 1 queda fuera del portal público (Gestión).

### Bloque 1 · Producto: qué es, qué resuelve y qué hace ahora

| Página | Pregunta que responde | Público | Dato principal | Gráfico | Sale de |
|---|---|---|---|---|---|
| **Inicio** `/` | ¿Qué es y qué me resuelve? | Los dos | Hoy: CVE revisadas → A, B y C (`counts` de `/v1/today/flow.json`) y la tabla de 30 días del mensaje base | Uno: el embudo del día, de revisadas a alertas | Inicio, reducida a 4 secciones: qué es, el problema, cómo decide (resumen) y dos salidas («Ver lo de hoy», «Conectar el feed») |
| **Cómo funciona** `/como-funciona` | ¿Con qué criterio decide y qué no hace? | Los dos | Tabla de niveles y plazos; quién decide; qué no hace | Ninguno | Cómo funciona, sin «Cómo leer el feed» ni «Cómo comprobar la firma» (pasan al bloque 3) |
| **En vivo** `/en-vivo` | ¿Qué está haciendo ahora mismo y con qué controles? | Los dos (quien evalúa el producto) | Etapas del motor hoy, estado de cada fuente y hora de la última publicación | Recorrido del motor y latido de las fuentes | En vivo, sin la lista de alertas; **Fuentes** entra aquí como sección |
| **Transparencia** `/transparencia` | ¿Funciona el monitor, qué se le escapa y cuánto cuesta? | Responsables | En CISA KEV sin alerta A o B previa (`misses.count`), también cuando es 0 | Tiempo de detección por nivel; ventaja sobre KEV; coste | Transparencia, con frase de propósito y ficha de cada métrica |

### Bloque 2 · Panel ejecutivo: qué pasa hoy y su tendencia

| Página | Pregunta que responde | Público | Dato principal | Gráfico | Sale de |
|---|---|---|---|---|---|
| **Hoy** `/hoy` | ¿Qué pide atención hoy? | Responsables | Alertas A, B y C vigentes y las nuevas de hoy, con su plazo; fuentes que responden | Revisadas frente a alertas («N de M»); cambios desde ayer | Hoy, con la respuesta en la primera pantalla y sin lo que repite Inicio |
| **Alertas** `/alertas` | ¿Qué alertas hay activas? Búscame una | Responsables y analistas | Tabla de A, B y C de `/v1/feed/alerts/latest.json` | Ninguno | Alertas |
| **Ficha** `/alertas/{id}` | ¿Qué es esta CVE, qué hago y para cuándo? | Responsables y analistas | Nivel, plazo, versión corregida si consta y evidencia | Línea de tiempo | Ficha |
| **Tendencias** `/tendencias` | ¿Cómo evoluciona y dónde se concentra? | Responsables | Alertas de los últimos 30 días frente a los 30 anteriores | Por día y nivel; por fabricante; por tipo de equipo | Tendencias |

### Bloque 3 · Para equipos técnicos: conectar, consumir y verificar

Estructura Diátaxis: un tutorial, guías prácticas, referencia y explicación.

| Página | Pregunta que responde | Tipo Diátaxis | Dato principal | Sale de |
|---|---|---|---|---|
| **Empezar** `/docs` | ¿Cómo hago mi primera llamada y compruebo la firma? | Tutorial | 3 pasos copiables: pedir `latest.json`, pedir su `.jws` y las claves, verificar con la huella fijada | **Nueva.** Parte de `examples/verify/README.md` |
| **Guías** `/docs/guias` | ¿Cómo sincronizo por cambios, exijo frescura, detecto un retroceso y cruzo con mi inventario? | Guías prácticas | Una receta por tarea, con su comando | **Nueva.** Parte de `docs/feed/changes-1.x.md` y `examples/verify/README.md` |
| **Referencia** `/docs/referencia` | ¿Qué documentos hay, qué campos llevan y qué puede cambiar? | Referencia | Tabla de endpoints, códigos, caché, retención y versiones; esquemas | **Nueva.** Se genera de un OpenAPI 3.1 y de `schema/`; absorbe la tabla de `HowTo.tsx:166-189` |
| Explicación | ¿Por qué el nivel no es una alerta, por qué firma separada, por qué «Sin datos»? | Explicación | — | No es página nueva: enlaza a **Cómo funciona** |

### Fuera de los 3 bloques

| Página | Propuesta | Motivo |
|---|---|---|
| **Fuentes** `/fuentes` | Se integra en En vivo; la ruta redirige | Es el mismo dato (`sources` de la cabeza del índice) que ya pinta En vivo |
| **Gestión** `/gestion` | Fuera del portal público hasta que lea la API | Todo sale de `web/src/fixtures/restricted.ts` (`web/src/pages/Admin.tsx:7`) y `/admin/*` responde 501 (`src/vs/api/app.py:18`) |

### Navegación

| Dónde | Hoy | Propuesta |
|---|---|---|
| Marca | Inicio | Inicio |
| Menú | Hoy · Alertas · Tendencias · En vivo | **Producto** (Cómo funciona · En vivo · Transparencia) · **Panel** (Hoy · Alertas · Tendencias) · **Documentación** |
| Pie | Cómo funciona · Transparencia · Fuentes · Feed y API · Claves · Código | Los tres bloques con sus páginas · Claves de firma · Código |
| Rutas nuevas | — | `/docs`, `/docs/guias`, `/docs/referencia` y sus `/en/docs…`. No chocan con los prefijos de la API (`/v1`, `/.well-known`, `/admin`; `web/src/routes.ts:66`) |

## 6. El relato, de la portada a la primera llamada

| Paso | Página | Qué entiende el lector |
|---|---|---|
| 1 | Inicio | Se publican unas 530 CVE al día y la nota CVSS no dice cuáles se explotan. |
| 2 | Inicio | Este monitor las revisa todas y señala solo tres casos: explotada, exploit público o toma de control sin exploit. Hoy son N de M. |
| 3 | Cómo funciona | El nivel lo fijan reglas públicas con datos de fuentes reconocidas (CISA KEV, SSVC, CVSS, EPSS); puedo leerlas y comprobarlas. |
| 4 | En vivo | Lo veo trabajar ahora: qué fuentes responden, por qué etapas pasa una CVE y qué control hay en cada una. |
| 5 | Hoy | Esto es lo que pide atención hoy, con su plazo; cada alerta abre una ficha con la evidencia y la versión corregida si consta. |
| 6 | Transparencia | Sé qué se le escapa, cuánto tarda y cuánto cuesta, con el número de casos detrás de cada cifra. |
| 7 | Documentación | Hago mi primera llamada al feed y verifico su firma en menos de 5 minutos; a partir de ahí lo cruzo con mi inventario. |

## 7. Reglas de página, de gráfico y de métrica

| Método | Regla para todas las páginas | Cómo se comprueba |
|---|---|---|
| Pirámide invertida | Bajo el título, una frase que dice la pregunta; después, la respuesta en una cifra o una lista; el detalle, debajo | Revisión del primer bloque visible a 1280 y a 390 px |
| Revelación progresiva | El detalle técnico (vector CVSS, regla, campos de la API) va plegado o a un clic | Ningún nombre de campo ni ruta de la API en el primer bloque de una página del panel |
| IBCS (SUCCESS) | El título del gráfico dice el mensaje o la pregunta, con unidad y periodo. A, B y C con el mismo color y orden en todo el portal | Lista de títulos de gráfico revisada contra esta regla |
| Stephen Few | El panel (Hoy) cabe en una pantalla sin desplazarse: 4 cifras y una lista. Sin 3D ni animación en el panel | Captura a 1280 × 800 |
| NIST SP 800-55 | Toda cifra tiene ficha: definición, fórmula, fuente (endpoint y campo), periodo, frecuencia y número de casos | Tabla de fichas en Transparencia; una cifra sin ficha no se publica |
| Vocabulario KEV y SSVC | «Explotada» solo con KEV, SSVC `active` o aviso oficial; una cifra de KEV se rotula «en CISA KEV» | Prueba sobre el texto con la columna «No usar» del glosario |
| ISO 24495-1 | Frases cortas, una idea por frase, sin jerga en la capa no técnica | `revisor-producto`, dimensión `textos` |
| WCAG 2.2 AA | Todo gráfico tiene su tabla de datos; foco visible; nada depende solo del color; movimiento reducido respetado | `axe` en la prueba de humo, más revisión a mano por página |
| Datos que funcionan | Cada cifra de la página coincide con la de la API en la misma prueba | Test de extremo a extremo por página (ver briefs) |

### Cifras del panel ejecutivo y su fuente

Todas existen ya en la API. Ninguna pide un dato nuevo.

| Cifra | Definición | Fuente | Periodo |
|---|---|---|---|
| Alertas vigentes por nivel | A, B y C activas ahora | `/v1/feed/alerts/latest.json` → `alerts[].level` | Ahora |
| CVE revisadas hoy | CVE nuevas o cambiadas que han pasado hoy por las reglas | `/v1/today/flow.json` → `counts.ingested` | Día UTC |
| Alertas de hoy por nivel | A, B y C del día | `/v1/today/flow.json` → `counts.A`, `counts.B`, `counts.C` | Día UTC |
| Fuentes que responden | Fuentes con última lectura correcta, de las que hay | Cabeza de `/v1/feed/all/changes` → `sources` | Ahora |
| Próxima fecha límite de KEV | La más cercana entre las A vigentes | `latest.json` → `alerts[].kev_due_date` | Ahora |
| Cambios desde ayer | Cambios por tipo en las últimas 24 horas | `/v1/feed/alerts/changes?since=` → `types[]` | 24 horas |
| En CISA KEV sin alerta A o B previa | Altas en KEV de productos con categoría sin alerta previa | `/v1/metrics/daily.json` → `misses.count` | 30 días |
| Tiempo de detección | Mediana y p95 desde que la fuente publica hasta la alerta, con casos | `detection.p50_minutes`, `detection.p95_minutes` | 30 días |
| Ventaja sobre KEV | Mediana de la primera B o C frente a la señal de KEV, con casos | `kev_lead.p50_minutes`, `kev_lead.n` | 30 días |
| Coherencia de A con KEV | A que están en KEV y altas de KEV que no son A | `kev_coherence.*` | 30 días |
| Coste del mes | Coste de operar el monitor | `/v1/metrics/cost.json` | Mes |

## 8. Qué no promete esta propuesta

| No se promete | Motivo |
|---|---|
| Resumen ni pruebas de IA en las fichas | El agente está apagado (`src/vs/jobs/investigate.py:26-40`) |
| «Qué hacer mientras tanto» | No existe en el feed (`docs/copy/glosario.md:40`) |
| «Te afecta» ni «tus equipos» | El monitor no conoce ningún inventario |
| RSS, Atom, servidor MCP, kit de aplicabilidad | No existen (`STATE.md`, ADR-0033, ADR-0034) |
| Primera llamada en 5 minutos **en producción** | El despliegue es privado, con acceso autenticado (`STATE.md`, P-16). El tutorial se prueba contra el montaje local hasta que el feed sea público |
