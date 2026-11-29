# Mensaje base · vuln-sentinel

Aprobado el 29-11-2026; quedan retoques menores. Fuente de la portada, el
README, las pantallas y el inglés. `[V1]`…`[V10]` = dato vivo de la API (tabla al final). El valor
que aparece es el medido el 29-11-2026 y se usa mientras la serie viva no tenga 30 días.

---

## SEO

- **Title (53):** Priorizar vulnerabilidades explotadas | vuln-sentinel
- **Meta description (≤ 155):** Feed gratuito y firmado de CVE priorizadas por explotación real,
  exploit público y exposición. Con evidencia y versión corregida. Formato OSV.
- **H1:** Vulnerabilidades explotadas: qué priorizar hoy
- **H2:** Cómo se priorizan las CVE · Niveles y plazos · Estándares · Qué se puede comprobar ·
  Cobertura y hoja de ruta · Cómo usar el feed
- **Términos que deben aparecer tal cual:** priorización de vulnerabilidades · gestión de
  vulnerabilidades · vulnerabilidades explotadas · vulnerabilidades con exploit público · CISA KEV ·
  SSVC · EPSS · feed de vulnerabilidades · alertas de vulnerabilidades CVE · versión corregida ·
  formato OSV.

---

## Primera pantalla

# Vulnerabilidades explotadas: qué priorizar hoy

vuln-sentinel recoge cada CVE publicada y destaca las que hay que revisar primero: las explotadas y
las que tienen un exploit público en productos que suelen estar expuestos a Internet. Cada ficha
trae la evidencia y, cuando las fuentes la dan, la versión corregida. El feed es gratuito, va
firmado y usa el formato OSV.

| Últimos 30 días (30-10 a 29-11-2026) | |
|---|---|
| CVE publicadas | **16.006** `[V1]` |
| Media diaria | **~530** `[V2]` |
| En CISA KEV (explotación conocida) | **29**, 1,8 de cada 1.000 `[V3]` |
| En productos que suelen estar expuestos a Internet | **683** (4,3 %) |

---

## Por qué hace falta priorizar

- **~530 CVE nuevas al día.** Hay que decidir cuáles revisar primero.
- **La nota CVSS no confirma explotación activa.** En 30 días, 29 de 16.006 CVE estaban en CISA KEV (explotación conocida).
- **Las fuentes no siempre indican la versión corregida**, y cada una usa su formato y su escala.

Priorizar solo por fecha de publicación o por CVSS puede retrasar la revisión de una CVE explotada.

## Cómo se priorizan las CVE

| Sin priorizar | Con vuln-sentinel |
|---|---|
| ~530 CVE al día, sin orden | Las que cumplen los criterios A, B o C, con plazo |
| Orden por CVSS | Orden por explotación, exploit público y exposición |
| Buscar la versión corregida aviso por aviso | Rangos afectados y versión corregida en la ficha, cuando constan |
| Fiarse de quien reenvía el aviso | Cada publicación firmada y comprobable |
| Una fuente caída pasa desapercibida | La fuente caída se marca y lo que depende de ella sale como «sin datos» |

## Niveles y plazos

| Nivel | Criterio | Plazo que proponemos |
|---|---|---|
| **A · Explotada** | En CISA KEV, SSVC `exploitation = active` o aviso oficial de explotación (cita comprobada) | Hoy |
| **B · Exploit público** | Exploit o PoC público (Metasploit, Exploit-DB, autor de confianza o SSVC `poc`) + RCE, salto de autenticación o lectura/escritura arbitraria (nunca solo DoS) + producto de la [lista de expuestos](../../config/exposed-products.yaml) | Esta semana |
| **C · Toma de control sin exploit** | RCE sin autenticación (`AV:N/PR:N/UI:N`) en un producto de la lista de expuestos, sin exploit público conocido | Planificar |
| Resto | En el feed y en el resumen diario, sin alerta | — |

### Quién decide el nivel

| | Qué hace | Qué no puede hacer |
|---|---|---|
| **Las reglas** | Deciden el nivel. Son fijas y públicas: con los mismos datos dan siempre el mismo resultado, y cualquiera puede leerlas y probarlas. | Inventar datos: solo usan hechos de las fuentes. |
| **La IA** | Escribe el resumen de la ficha y busca pruebas: un aviso oficial que diga «explotada», o si el código de un exploit publicado hace lo que dice. Cada afirmación lleva el enlace a su fuente, y un verificador sin IA comprueba que la cita existe. | **Bajar un nivel.** Solo puede subirlo, y solo con una cita comprobada: aviso oficial de explotación → A; exploit demostrado con líneas del código → de C a B. |

En la práctica: si la IA falla o no está disponible, el nivel no cambia. Lo calculan las reglas.
Un nivel solo baja por una decisión manual, que queda registrada.

### Dos plazos distintos

| Plazo | Qué es | Quién lo fija | A quién obliga |
|---|---|---|---|
| **Plazo de vuln-sentinel** (hoy · esta semana · planificar) | Recomendación según el nivel | vuln-sentinel | A nadie. Es una recomendación para cualquier organización |
| **Fecha límite de KEV** (`dueDate`) | Fecha en que hay que haber corregido una CVE del catálogo KEV | CISA, por la directiva [BOD 22-01](https://www.cisa.gov/news-events/directives/bod-22-01-reducing-significant-risk-known-exploited-vulnerabilities) | Solo a las agencias federales civiles de EE. UU. Para el resto es una referencia |

La ficha muestra los dos por separado.

## Estándares: qué son y cómo los usamos

| Estándar (organismo) | Qué es, en una frase | Cómo lo usamos | ¿Decide el nivel? |
|---|---|---|---|
| **CVE Record Format 5** (CVE Program) | El identificador único (CVE-AAAA-NNNN) y la ficha oficial de cada vulnerabilidad. | Es la entrada: cada CVE nueva llega por aquí, con su producto y sus versiones. | No. Es el punto de partida. |
| **KEV** (CISA) | Lista de la agencia de ciberseguridad de EE. UU. con las vulnerabilidades que se están usando en ataques reales. | Si una CVE está en KEV, es A. | **Sí: A.** |
| **SSVC** (CISA) | Método para decidir qué atender primero. Responde a preguntas como «¿se está explotando?» (no · hay PoC · sí) y «¿cuánto control da al atacante?» (parcial · total). | Explotación «sí» → A. «Hay PoC» → cuenta como exploit público para B. Control «total» → impacto de toma de control. | **Sí: A y B.** |
| **CWE** (MITRE) | Catálogo de tipos de fallo: inyección de comandos, salto de autenticación, desbordamiento… | Separa lo que da control al atacante de lo que solo tumba el servicio (DoS). Una CVE que solo es DoS nunca llega a B. | **Sí**, junto con el vector CVSS: decide si el impacto basta para B o C. |
| **CVSS 3.x y 4.0** (FIRST) | Una nota de gravedad de 0 a 10 y un vector que describe cómo se ataca. | **La nota no la usamos.** Usamos el vector: «por red, sin credenciales y sin que el usuario haga nada» (`AV:N/PR:N/UI:N`) es condición de C. | El vector sí; la nota, nunca. |
| **EPSS** (FIRST) | Probabilidad, de 0 a 100 %, de que una CVE se explote en los próximos 30 días. | Se muestra en la ficha como contexto. | No. |
| **OSV Schema 1.9** (OpenSSF) | Formato abierto para describir vulnerabilidades con paquetes y rangos de versiones. | Es el formato del feed. Las herramientas OSV leen los campos estándar (paquete y rangos de versiones). Los productos de fabricante y nuestros datos van en campos extra, que una herramienta genérica puede ignorar. | No. |
| **JWS, ES256 y JWKS** (IETF: RFC 7515, 7797, 7518, 7517) | La firma digital estándar de la web y la forma de publicar la clave para comprobarla. | Firmamos cada documento. La clave pública está en `/.well-known/vuln-sentinel/keys.json`. | No. |
| **SLSA v1 y SPDX 2.3** (OpenSSF · Linux Foundation) | Un certificado de cómo se construyó el software y la lista de sus componentes. | Para la imagen del servicio: se puede comprobar que sale de este repositorio y qué lleva dentro. | No. |
| **OWASP Top 10 LLM 2025 y MITRE ATLAS 5.6.0** | Catálogos de ataques contra sistemas de IA, como la inyección de instrucciones. | Cada ataque posible contra el agente tiene su control y una prueba en CI. | No. |

## Qué se puede comprobar

Todo lo que dice vuln-sentinel se puede verificar. Lo que hoy es una prueba puntual pasa a ser un
dato vivo de la web.

| Qué | Hoy | En vivo (propuesto) |
|---|---|---|
| **La publicación es nuestra y está intacta** | Cualquiera puede verificar la firma con openssl o Python. En la validación del 29-11-2026: 165/165 firmas válidas. | El navegador verifica la firma de cada documento que carga y la web enseña el resultado `[V9]`. **No existe**: tarea del front. |
| **El nivel A coincide con KEV y SSVC** | Validación del 29-11-2026: 88 CVE, 0 discrepancias. | Cada día, el job diario compara las CVE en KEV y SSVC `active` con las A del feed y publica las discrepancias `[V10]`. **No existe**: métrica nueva. |
| **Qué se le escapa** | Métrica ya calculada: altas en KEV de productos expuestos sin una alerta A o B previa `[V7]`. | Igual, en la portada, también cuando es 0. |
| **Cuánto tarda** | Métricas ya calculadas: tiempo de detección `[V5]` y ventaja sobre KEV `[V6]`. | Igual, con el número de casos detrás. |
| **Por qué una CVE tiene su nivel** | Regla y evidencia en la ficha, con enlace a cada fuente. | — |
| **Las reglas** | Código, pruebas y decisiones (ADR) públicos, licencia Apache-2.0. | — |

Las cifras del 29-11 solo se publican cuando el informe de esa validación esté en el repositorio.

## Qué no hace

- No conoce tus equipos: tu herramienta cruza el feed con tu inventario.
- No escanea ni prueba sistemas.
- No registra quién lo usa: sin cuentas ni lista de suscriptores.

## Cobertura y hoja de ruta

| | Hoy | Próximo |
|---|---|---|
| **Fuentes** | cvelistV5, CISA KEV, SSVC (Vulnrichment), EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB, PoC públicos en GitHub | NVD (CPE y CVSS de KEV y software crítico), nuclei-templates, avisos de fabricante (Fortinet, Palo Alto, Cisco, MSRC, Red Hat, Siemens), CERT-EU, INCIBE-CERT (solo enlace) |
| **Feed** | Todas las CVE y alertas A/B/C, firmado, OSV 1.9 | Snapshot diario completo; páginas por hora inmutables |
| **Web** | Hoy, En vivo, Tendencias, ficha de alerta, estado de fuentes | Acceso público |
| **IA** | Agente investigador y verificador de citas, evaluados en CI | En producción para B y C |
| **Vigilancia** | Latido y vigilante externo | Alertas de caída y de presupuesto |
| **Difusión** | Resumen diario | RSS/Atom de alertas aprobadas; consumidor de ejemplo para Teams |
| **Transparencia** | — | Coste mensual publicado `[V8]`; donaciones en Bitcoin sin custodia |

## Cómo usar el feed

| Canal | Para qué |
|---|---|
| **Web** | Lo de hoy, la ficha de cada alerta y el estado de las fuentes |
| **Feed firmado** | Alertas o todas las CVE, para cruzarlas con tu inventario |
| **Registro OSV por CVE** | `/v1/vulns/{id}.json`: rangos afectados, versión corregida y evidencia |
| **RSS/Atom** | Próximamente |

---

## Datos vivos

`daily.json` = `/v1/metrics/daily.json` · `flow.json` = `/v1/today/flow.json` (firmado).

| Marca | Dato | Fuente | Antes de publicarlo |
|---|---|---|---|
| V1, V2 | CVE publicadas (30 días, media) | `daily.json` → `funnel.ingested` | Confirmar que cuenta solo las nuevas. Serie desde 26-11: 30 días el 26-12 |
| V3 | Explotadas | `daily.json` → `funnel.alerted` (A) | Cuenta alertas, que incluyen CVE antiguas que entran hoy en KEV. El respaldo cuenta CVE de la ventana en KEV. Elegir una definición |
| V4 | Hoy: revisadas, A/B/C, estado de fuentes | `flow.json` | — |
| V5 | Tiempo de detección p50/p95 por nivel | `daily.json` → `detection.*` | Enseñar también el número de casos |
| V6 | Ventaja sobre KEV | `daily.json` → `kev_lead.p50_minutes` | Sin casos: «todavía ningún caso» |
| V7 | Explotadas sin alerta | `daily.json` → `misses.count` | Enseñarla siempre, también en 0 |
| V8 | Coste del mes | `/v1/metrics/cost.json` | Comprobar si `cost.eur` se rellena |
| V9 | Firma verificada en el navegador | `*.jws` + `keys.json`, con WebCrypto | **No existe.** Tarea del front |
| V10 | Coherencia del nivel A con KEV y SSVC | `daily.json` → métrica nueva (p. ej. `check.level_a_mismatch`) | **No existe.** Tarea del job diario; hace falta un ADR o ampliar el de métricas |

## Cifras fijas y su fuente

| Cifra | Fuente |
|---|---|
| 16.006 CVE (30-10 a 29-11-2026; fuera 366 rechazadas o ilegibles) | cvelistV5, medido el 29-11-2026 |
| 29 en KEV | Catálogo KEV 2026.11.27 cruzado con esas 16.006 |
| 683 en productos de la lista de expuestos | `scripts/measure_device_types.py` (PR #35), misma muestra |
| 88 CVE / 0 discrepancias; 165/165 firmas | Validación del 29-11-2026 (sin publicar todavía) |
| B y C en 30 días | No medido |
