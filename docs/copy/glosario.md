# Glosario es/en · vuln-sentinel

Una palabra por concepto, siempre la misma, en la web, el README, el feed y las redes.
La columna **API** dice el valor que viaja en el feed: el texto de la web se traduce desde ahí.
La columna **No usar** lista los sinónimos que confunden o suenan a marketing.

## Niveles y plazos

| Concepto | es | en | Qué significa (una línea) | API | No usar |
|---|---|---|---|---|---|
| Nivel A | **A · Explotada** | **A · Exploited** | Se está usando en ataques reales: está en CISA KEV, SSVC dice `active` o un aviso oficial lo confirma (cita comprobada). | `level: "A"` | crítica, zero-day, «en el mundo real» |
| Nivel B | **B · Exploit público** | **B · Public exploit** | Hay un exploit o PoC público, el impacto es grave y el producto suele estar expuesto a Internet. | `level: "B"` | alta, peligrosa |
| Nivel C | **C · Toma de control sin exploit** | **C · Takeover, no known exploit** | Permite ejecutar código sin credenciales en un producto expuesto a Internet; sin exploit público conocido. | `level: "C"` | media, teórica |
| Sin alerta | **Sin alerta** | **No alert** | Está en el feed con su nivel, pero no cumple A, B ni C. | `level: "none"` | descartada (ver «motivo de descarte»), ignorada, irrelevante |
| Plazo nuestro | **Plazo**: hoy · esta semana · planificar | **Timeframe**: today · this week · plan | Recomendación de vuln-sentinel según el nivel. No obliga a nadie. | — | SLA, obligatorio |
| Plazo de CISA | **Fecha límite de KEV** | **KEV due date** | Fecha que CISA fija a las agencias federales civiles de EE. UU. (BOD 22-01). Para el resto, referencia. | `signals.kev.due_date` | plazo (a secas), deadline obligatorio |

## Evidencia

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Explotación conocida | **explotada** | **exploited** | En KEV, con SSVC `active` o con aviso oficial comprobado. Solo eso. Es explotación **conocida**: no todas las CVE explotadas están en KEV, así que una cifra de KEV se rotula «en CISA KEV», no «explotadas». | `signals.kev.cisa`, `signals.ssvc.exploitation` | activa, «se explota» sin fuente, in the wild |
| Exploit público | **exploit público** | **public exploit** | Código publicado que aprovecha la CVE: Metasploit, Exploit-DB, autor de confianza o SSVC `poc`. | `signals.exploits[].rule` (E1–E5) | arma, ataque disponible |
| PoC | **PoC** (prueba de concepto) | **PoC** (proof of concept) | Solo en la capa técnica. En la frase para no técnicos se dice «exploit público». | `signals.ssvc.exploitation: "poc"` | — |
| PoC sin verificar | **PoC sin verificar** | **Unverified PoC** | Repositorio que no cumple E1–E5. Se muestra, no sube el nivel. | `signals.exploits[].status: "poc_unverified"` | falso, fake |
| PoC sospechoso | **PoC sospechoso** | **Suspicious PoC** | Con señales de malware u ofuscación. Excluido y con aviso. | `signals.exploits[].status: "poc_suspicious"` | malicioso (sin prueba) |
| Impacto | **ejecución remota de código** · **salto de autenticación** · **lectura o escritura arbitraria** · **solo DoS** | **remote code execution** · **authentication bypass** · **arbitrary read/write** · **DoS only** | La clase de impacto que calculan las reglas con CWE, CVSS y SSVC. | `impact_class`: `rce`, `auth_bypass`, `arbitrary_rw`, `other` | hackeo, compromiso total |
| Nota CVSS | **nota CVSS** | **CVSS score** | De 0 a 10. No decide el nivel ni ordena la lista: se muestra su vector en el detalle técnico de la ficha (brief 9, A2). | `cvss_score` (flow.json) | gravedad (como sinónimo), criticidad |
| Vector CVSS | **vector CVSS** | **CVSS vector** | Cómo se ataca (red, credenciales, interacción). Sí lo usan las reglas. | `severity[]` (OSV) | — |
| EPSS | **probabilidad EPSS** | **EPSS probability** | Probabilidad de explotación en 30 días, de FIRST. Contexto, no decide. | `signals.epss.score` | riesgo, predicción |

## Producto y corrección

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Expuesto | **expuesto a Internet** (producto que suele estarlo) | **internet-facing** | El producto está en la lista pública `config/exposed-products.yaml`: cortafuegos, VPN, acceso remoto, correo… Habla del producto, **nunca de tus equipos**. | `exposed: true` | tus activos expuestos, vulnerable |
| Afectado | **afectado** · **versiones afectadas** | **affected** · **affected versions** | Producto y rango de versiones que tienen el fallo. | `affected[].ranges` | vulnerable (como sinónimo) |
| Arreglo | **versión corregida** | **fixed version** | Primera versión que ya no tiene el fallo. Solo si la fuente la da. | `signals.fix.first_fixed_version`; rangos en `affected[].ranges` (OSV) | parche, fix, arreglo, solución |
| Acción | **actualizar** | **update** | Lo que hay que hacer con la versión corregida. | — | parchear (salvo en «gestión de parches», por SEO) |
| Mientras tanto | **Mientras tanto** | **Until you can update** | Medida temporal hasta poder actualizar (desactivar una función, filtrar un puerto). Con su fuente. Mientras no exista en el feed, la web no la promete: solo la enseña si el registro la trae. | **No existe en el feed** (solo en el ejemplo de PLAN §3) | workaround, solución temporal, mitigación (en la capa no técnica) |

## Por qué no alerta (motivo de descarte)

Etiqueta de la web: **Por qué no alerta** / **Why no alert**. El término interno es «motivo de descarte».

| API (`discard_reason`) | es | en | Qué significa |
|---|---|---|---|
| `alerted` | Alerta | Alerted | Tiene nivel A, B o C. |
| `rejected` | Retirada | Rejected | El CVE Program la ha retirado. |
| `not_eligible_baseline` | Carga inicial | Baseline | Se vio en la primera lectura de la fuente. La carga inicial no alerta. |
| `not_eligible_old` | Antigua, sin novedades | Old, nothing new | Publicada hace tiempo y sin un hecho nuevo que suba el nivel. |
| `no_product` | Sin producto | No product | La CVE no dice qué producto afecta. |
| `not_exposed` | No expuesto a Internet | Not internet-facing | El producto no está en la lista de expuestos. |
| `no_impact` | Impacto insuficiente | Insufficient impact | Ni ejecución de código, ni salto de autenticación, ni lectura o escritura arbitraria (p. ej. solo DoS). |
| `no_exploit_evidence` | Sin exploit | No exploit | Sin exploit público y no es ejecución remota sin credenciales. |
| `other` | Otro | Other | No encaja en ninguno. No debería darse: se cuenta, no se oculta. |

## Tipo de equipo

| API (`device_type`) | es | en |
|---|---|---|
| `firewall_vpn` | Cortafuegos y VPN | Firewall & VPN |
| `router` | Router | Router |
| `server` | Servidor | Server |
| `database` | Base de datos | Database |
| `endpoint` | Equipo de usuario | Endpoint |
| `mobile` | Móvil | Mobile |
| `cloud` | Nube | Cloud |
| `web_app` | Aplicación web | Web app |
| `library` | Librería | Library |
| `iot_ot` | IoT e industrial | IoT & industrial |
| `os` | Sistema operativo | Operating system |
| `unknown` | Sin clasificar | Unclassified |

## Fuentes y estado

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Fuente | **fuente** | **source** | Cada origen de datos: cvelistV5, KEV, EPSS… | `sources[]` | proveedor, feed (para una fuente) |
| Fuente bien | **Responde** | **Up** | La última lectura fue correcta. | `ok` | — |
| Fuente a medias | **Parcial** | **Partial** | Respondió con parte de los datos. | `partial` | degradada |
| Fuente caída | **Sin datos** | **No data** | No respondió. Lo que depende de ella sale como «no lo sabemos», nunca como «sin novedades». | `unknown` | caída (en la UI), error, sin novedades |
| Carga inicial | **carga inicial** | **baseline** | Primera lectura de cada fuente: sirve de referencia y no alerta. | `not_eligible_baseline` | histórico, backfill |

## Publicación y confianza

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Feed | **feed completo** · **feed de alertas** | **full feed** · **alerts feed** | Todas las CVE con su nivel · solo A, B y C. | `/v1/feed/all`, `/v1/feed/alerts` | API (como sinónimo), suscripción |
| Ficha | **ficha** | **alert page** | Página de una alerta: qué pasa, qué hacer, para cuándo y la evidencia. | `/v1/vulns/{id}.json` | informe, boletín |
| Resumen diario | **resumen diario** | **daily digest** | Todo lo del día, también lo que no alertó. | `/v1/digest/{día}.json` | newsletter |
| Firma | **firma** · **firma válida** · **firma no válida** | **signature** · **valid signature** · **invalid signature** | Prueba de que el documento es nuestro y no ha cambiado (ES256). | `*.jws` | sello, certificado, verificado (a secas) |
| Clave pública | **clave pública** | **public key** | La que permite comprobar la firma. | `/.well-known/vuln-sentinel/keys.json` | certificado |
| Revisadas | **revisadas** | **reviewed** | CVE nuevas o cambiadas que han pasado hoy por las reglas. | `counts.ingested` | analizadas, procesadas, escaneadas, «avisos» como cifra de CVE (un aviso es el del fabricante o el oficial) |
| Vistas por primera vez | **vistas por primera vez** | **first seen** | CVE observadas por primera vez ese día, sin la carga inicial. Primera etapa del embudo de métricas. No son las revisadas y no tienen por qué cuadrar con ellas (`docs/feed/today-flow-1.x.md`, «Los números del día»). | `/v1/metrics/daily.json` → `funnel.ingested` | — |

## Cifras de alertas

Tres cifras distintas, con un nombre cada una. No tienen por qué cuadrar entre sí
(`docs/feed/today-flow-1.x.md`, «Qué cifra usar»).

| Cifra | es | en | Qué cuenta | API | No usar |
|---|---|---|---|---|---|
| Lista | **alertas vigentes** | **current alerts** | Vigente = con nivel A, B o C y no retirada, según `latest.json`, sea de hoy o de días anteriores. Una retirada se puede listar, marcada, pero no cuenta. | `/v1/feed/alerts/latest.json` → `alerts[]` | alertas activas |
| Documento del día | **alertas con novedad hoy** | **alerts new or changed today** | CVE con un hecho nuevo hoy que acaban con nivel A, B o C, **sin contar las retiradas** / **not counting rejected ones**. Las retiradas se publican aparte: «N retiradas (CVE Program)» / «N rejected (CVE Program)». Con un documento anterior a 1.2.0 no se sabe cuáles son: «sin comprobar retiradas» / «rejections not checked». | `/v1/today/flow.json` → `discard_counts.alerted` | alertas activas (para esta cifra), alertas de hoy, alerta de hoy, alertas del día, alerta del día |
| Métricas | **evaluaciones con alerta por día** | **alerting evaluations per day** | Suma, día a día, de las evaluaciones que acaban en A, B o C. Una CVE puede contar varios días: no son alertas distintas. | `/v1/metrics/daily.json` → `funnel.alerted` | alertas por día |

## Embudo, tiempos y agente de IA

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Elegibles | **elegibles** | **eligible** | CVE recientes o con una señal nueva que sube el nivel. Las antiguas sin novedad y la carga inicial no lo son. Segunda etapa del embudo de métricas. | `funnel.eligible` | — |
| Candidatas | **candidatas** | **candidates** | Elegibles con un producto expuesto a Internet y un impacto que cuenta (no solo DoS). Tercera etapa del embudo; las que investigará el agente de IA son las B y C. | `funnel.candidate` | — |
| Mediana (p50) | **mediana (p50)** | **median (p50)** | La mitad de los casos tarda menos. Se dice «mediana» y entre paréntesis p50. | `detection.p50_minutes` | media (como sinónimo) |
| p95 | **p95** | **p95** | El 95 % de los casos tarda menos. Es el tiempo de los casos lentos, no el peor caso. | `detection.p95_minutes` | — |
| Sin clasificar | **Sin clasificar** | **Unclassified** | Tipo de equipo que las reglas no saben decidir. Se cuenta, no se oculta. | `device_type: "unknown"` | — |
| Evaluación | **evaluación** | **evaluation** | Una pasada de las reglas sobre una CVE en un día. Las cifras de métricas suman evaluaciones: una CVE puede contar varios días. | `funnel.*` | — |
| Agente de IA | **el agente de IA** | **the AI agent** | Un solo nombre en todo el portal. Mientras esté apagado, «todavía no está activo» o en futuro (regla 6). | — | agente investigador, agente acotado, investigación con IA |

## Datos que no son reales

| Concepto | es | en | Cuándo | Cómo se rotula |
|---|---|---|---|---|
| Ejemplo | **ejemplo** | **example** | Datos inventados de la demo (fabricantes y productos ficticios). | Etiqueta visible «Datos de ejemplo» / «Example data» en el bloque, no solo en el pie. |
| Simulado | **simulado** | **simulated** | Serie que la API todavía no da y la web calcula o rellena (p. ej. «revisados por tipo»). | Etiqueta visible «Simulado» / «Simulated» y trazo distinto en el gráfico. |
| Concepto | **concepto** | **concept** | Función que no existe todavía (p. ej. mapa de ataques). | «Concepto · datos inventados» / «Concept · made-up data». |

## Navegación

Bloques del menú y del pie (VS-NAV-1; mapa en `docs/producto/00-propuesta-portal.md` §5).

| Bloque | es | en | Páginas | Ruta |
|---|---|---|---|---|
| Producto | **Producto** | **Product** | Cómo funciona · En vivo (con Fuentes) · Transparencia; Inicio en el pie | `/como-funciona`, `/en-vivo`, `/transparencia` |
| Panel ejecutivo | **Panel ejecutivo** | **Executive dashboard** | Hoy · Alertas · Tendencias | `/hoy`, `/alertas`, `/tendencias` |
| Para equipos técnicos | **Para equipos técnicos** | **For technical teams** | Documentación | `/docs` |
| Página técnica | **Documentación** | **Documentation** | Conectar, consumir y comprobar la firma del feed | `/docs`, `/en/docs` |

## Reglas de uso

1. En la frase para no técnicos: nivel, qué hacer y plazo. «A · Explotada. Actúa hoy: actualiza a
   2.4.1.» «Actualiza» solo cuando hay versión corregida; si no, «actúa» y el aviso del fabricante.
2. El detalle técnico (PoC, vector CVSS, EPSS, regla E1–E5) va debajo, desplegable.
3. Las siglas se escriben completas la primera vez en cada página: «CISA KEV (catálogo de
   vulnerabilidades explotadas)».
4. Nunca «tus equipos expuestos» ni «las que te tocan»: el monitor no conoce tu inventario.
5. Una cifra sin fuente no se publica. Si es inventada, se rotula «ejemplo».
6. El agente de IA está apagado (`src/vs/jobs/investigate.py`). Se describe como previsto:
   «todavía no está activo» / «not active yet», o en futuro. Nunca en presente. Única salvedad: lo
   que cuenta un hecho del documento de ejemplo lo dice en el propio texto, con «Ejemplo: …» al
   principio o «(ejemplo)».

## Comprobación automática

`web/src/test/vocabulario.test.tsx` pinta las rutas del portal en `es` y en `en` (también los
diccionarios enteros; en la referencia de la API no mira lo que va en `code`, que son valores del
contrato) y falla si aparece un término de esta tabla. Cada término de la columna
**No usar** de arriba está aquí o en la tabla de excepciones. Sin distinguir mayúsculas, salvo los
términos escritos en mayúsculas; `*` al final admite cualquier terminación.

| es | en | Concepto |
|---|---|---|
| `zero-day` · `en el mundo real` · `in the wild` · `crítica` | `zero-day` · `in the wild` · `critical` | Nivel A |
| `peligrosa` · `teórica` | `dangerous` · `theoretical` | Niveles B y C |
| `ignorada` · `irrelevante` | `ignored` · `irrelevant` | Sin alerta |
| `SLA` · `obligatorio` · `obligatoria` | `SLA` · `mandatory` | Plazo nuestro |
| `plazo KEV` · `plazo de KEV` · `deadline` | `KEV deadline` · `deadline` | Fecha límite de KEV |
| `explotación activa` · `alerta activa` · `alertas activas` | `active exploitation` · `actively exploited` · `active alert*` | Explotada · alertas vigentes |
| `Explotadas (KEV)` · `explotadas sin alerta` | `Exploited (KEV)` · `exploited without` | Una cifra de KEV se rotula «en CISA KEV» |
| `arma` · `ataque disponible` | `weaponized` | Exploit público |
| `falso` · `fake` | `fake` | PoC sin verificar |
| `hackeo` · `compromiso total` | `hack*` · `full compromise` | Impacto |
| `criticidad` | `criticality` | Nota CVSS |
| `riesgo` · `predicción` | `risk` · `prediction` | EPSS |
| `tus activos` · `tus equipos expuestos` · `te tocan` | `your assets` · `your exposed` · `affect you` | Regla 4: no conoce tu inventario |
| `parche*` · `arregl*` · `fix` · `solución` · `workaround` | `patch*` · `fix` · `fixes` · `fixing` · `solution` · `workaround` | Versión corregida y actualizar |
| `qué hacer mientras tanto` · `sin aplicar` | `what to do meanwhile` · `not applied` · `not yet applied` · `without being applied` | «Mientras tanto» no está en el feed; el monitor no sabe qué aplicó nadie |
| `piden actuar hoy` · `pide actuar hoy` | `need action today` · `needs action today` | El plazo depende del nivel |
| `degradad*` · `caída` · `caídas` · `caído` · `caídos` · `UNKNOWN` · `SIN DATOS` | `degraded` · `down source*` · `is down` · `UNKNOWN` · `NO DATA` | Fuente sin datos: «Sin datos» |
| `histórico` · `backfill` | `backfill` | Carga inicial |
| `suscripción` · `newsletter` · `informe` | `subscription` · `newsletter` · `report` | Feed, resumen diario y ficha |
| `sello` · `certificado` | `seal` · `certificate` | Firma y clave pública |
| `analizad*` · `procesad*` · `escanead*` | `analyzed` · `processed` · `scanned` | Revisadas |
| `alertas por día` | `alerts per day` | Evaluaciones con alerta por día |
| `agente investigador` · `agente acotado` · `investigación con IA` | `research agent` · `bounded agent` · `AI research` | Nombres antiguos del agente de IA |
| `alertas de hoy` · `alerta de hoy` · `alertas del día` · `alerta del día` | `today's alert*` · `today’s alert*` · `alerts of the day` · `no alert today` · `alert pages for today` | Alertas con novedad hoy |

### Excepciones: dependen del contexto y no las comprueba el test

| Término | Por qué |
|---|---|
| `alta` | Prohibido como nombre del nivel B; «altas en CISA KEV» es otra cosa. |
| `media` | Prohibido como nombre del nivel C; «media diaria» es otra cosa. |
| `descartada` | Prohibido para «sin alerta»; «descartadas en la limpieza» cuenta motivos de descarte. |
| `plazo` | «Plazo» es nuestro término; lo prohibido es «plazo» a secas para la fecha de KEV (se comprueba «plazo KEV»). |
| `activa` | Prohibido como sinónimo de explotada; se comprueban «explotación activa» y «alertas activas». |
| `avisos como cifra de CVE` | «Aviso» es el del fabricante o el oficial («sigue el aviso del fabricante»); lo prohibido es contar CVE como «avisos». |
| `se explota sin fuente` | Exige leer la fuente de cada frase. |
| `malicioso` | Solo está prohibido sin prueba. |
| `gravedad` | Solo está prohibido como sinónimo de nota CVSS. |
| `vulnerable` | Solo está prohibido como sinónimo de afectado. |
| `mitigación` | Solo está prohibido en la capa no técnica. |
| `proveedor` | Prohibido para una fuente; «proveedor» de nube en el coste es otra cosa. |
| `feed` | Prohibido para una fuente; es el nombre del feed. |
| `error` | Prohibido como estado de una fuente; los mensajes de error lo necesitan. |
| `sin novedades` | Prohibido como estado de una fuente sin datos; «nunca como sin novedades» y el motivo «Antigua, sin novedades» lo necesitan. |
| `API` | Solo está prohibido como sinónimo de feed. |
| `boletín` | Prohibido para la ficha; los boletines de los fabricantes son otra cosa. |
| `verificado` | Prohibido a secas para la firma; «citas verificadas» es otra cosa. |
