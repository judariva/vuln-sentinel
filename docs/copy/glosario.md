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
| Nota CVSS | **nota CVSS** | **CVSS score** | De 0 a 10. Se muestra; no decide el nivel. | `cvss_score` (flow.json) | gravedad (como sinónimo), criticidad |
| Vector CVSS | **vector CVSS** | **CVSS vector** | Cómo se ataca (red, credenciales, interacción). Sí lo usan las reglas. | `severity[]` (OSV) | — |
| EPSS | **probabilidad EPSS** | **EPSS probability** | Probabilidad de explotación en 30 días, de FIRST. Contexto, no decide. | `signals.epss.score` | riesgo, predicción |

## Producto y corrección

| Concepto | es | en | Qué significa | API | No usar |
|---|---|---|---|---|---|
| Expuesto | **expuesto a Internet** (producto que suele estarlo) | **internet-facing** | El producto está en la lista pública `config/exposed-products.yaml`: cortafuegos, VPN, acceso remoto, correo… Habla del producto, **nunca de tus equipos**. | `exposed: true` | tus activos expuestos, vulnerable |
| Afectado | **afectado** · **versiones afectadas** | **affected** · **affected versions** | Producto y rango de versiones que tienen el fallo. | `affected[].ranges` | vulnerable (como sinónimo) |
| Arreglo | **versión corregida** | **fixed version** | Primera versión que ya no tiene el fallo. Solo si la fuente la da. | `signals.fix.first_fixed_version`; rangos en `affected[].ranges` (OSV) | parche, fix, arreglo, solución |
| Acción | **actualizar** | **update** | Lo que hay que hacer con la versión corregida. | — | parchear (salvo en «gestión de parches», por SEO) |
| Mientras tanto | **Mientras tanto** | **Until you can update** | Medida temporal hasta poder actualizar (desactivar una función, filtrar un puerto). Con su fuente. | **No existe en el feed** (solo en el ejemplo de PLAN §3) | workaround, solución temporal, mitigación (en la capa no técnica) |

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
| Revisadas | **revisadas** | **reviewed** | CVE nuevas o cambiadas que han pasado hoy por las reglas. | `counts.ingested` | analizadas, procesadas, escaneadas |

## Datos que no son reales

| Concepto | es | en | Cuándo | Cómo se rotula |
|---|---|---|---|---|
| Ejemplo | **ejemplo** | **example** | Datos inventados de la demo (fabricantes y productos ficticios). | Etiqueta visible «Datos de ejemplo» / «Example data» en el bloque, no solo en el pie. |
| Simulado | **simulado** | **simulated** | Serie que la API todavía no da y la web calcula o rellena (p. ej. «revisados por tipo»). | Etiqueta visible «Simulado» / «Simulated» y trazo distinto en el gráfico. |
| Concepto | **concepto** | **concept** | Función que no existe todavía (p. ej. mapa de ataques). | «Concepto · datos inventados» / «Concept · made-up data». |

## Reglas de uso

1. En la frase para no técnicos: nivel, qué hacer y plazo. «A · Explotada. Actúa hoy: actualiza a
   2.4.1.» «Actualiza» solo cuando hay versión corregida; si no, «actúa» y el aviso del fabricante.
2. El detalle técnico (PoC, vector CVSS, EPSS, regla E1–E5) va debajo, desplegable.
3. Las siglas se escriben completas la primera vez en cada página: «CISA KEV (catálogo de
   vulnerabilidades explotadas)».
4. Nunca «tus equipos expuestos»: el monitor no conoce tu inventario.
5. Una cifra sin fuente no se publica. Si es inventada, se rotula «ejemplo».
