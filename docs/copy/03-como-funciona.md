# Cómo funciona vuln-sentinel

Aquí tienes los criterios de alerta, las fuentes y la forma de comprobar cada publicación. Términos: [glosario](glosario.md). Reglas completas: [PLAN.md §5](../../PLAN.md).

## En una tabla

| Paso | Qué pasa | Quién lo hace | Se puede comprobar en |
|---|---|---|---|
| 1 · Recoger | Se leen las fuentes públicas cada pocos minutos | Conectores | Estado de cada fuente en la web y en `flow.json` |
| 2 · Clasificar | Cada CVE recibe su nivel: A, B, C o sin alerta | Reglas fijas, sin IA | `level_reason` de cada registro |
| 3 · Investigar | Para candidatas a B o C, se buscan pruebas con cita | Agente de IA, con topes | Expediente con citas en la ficha |
| 4 · Publicar | Se escriben el feed, el documento del día y el resumen | Job de publicación | `/v1/…` |
| 5 · Firmar | Cada documento se firma con ES256 | Job de publicación (la API no tiene la clave) | `.jws` y `keys.json` |
| 6 · Medirse | Tiempo de detección, ventaja sobre KEV y lo que se escapa | Job diario | `/v1/metrics/daily.json` |

```mermaid
flowchart LR
  F[Fuentes públicas] --> I[Recoger]
  I --> R{Reglas}
  R -->|A| P[Publicar y firmar]
  R -->|candidata B/C| G[Agente IA con citas]
  G --> V[Verificador sin IA]
  V -->|max regla, IA| P
  R -->|sin alerta| P
  I -.->|fuente caída| U[«Sin datos»]
  U -.-> P
```

## 1 · Fuentes

| Fuente | Qué aporta | Frecuencia |
|---|---|---|
| [cvelistV5](https://github.com/CVEProject/cvelistV5) (CVE Program) | Cada CVE nueva o cambiada, con producto y versiones; SSVC de CISA (ADP) | Cada 5 min |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Vulnerabilidades explotadas y su fecha límite | Cada 15 min |
| [EPSS](https://www.first.org/epss/) (FIRST) | Probabilidad de explotación | Diaria |
| [GitHub Advisories](https://github.com/advisories) | Rangos afectados y versión corregida por ecosistema | Cada 15 min |
| [OSV.dev](https://osv.dev) | Rangos afectados | Por cambios (`modified_id.csv`) |
| [Metasploit](https://github.com/rapid7/metasploit-framework) | Exploit público (E1) y su tipo: exploit, auxiliar o DoS | Diaria |
| [Exploit-DB](https://gitlab.com/exploit-database/exploitdb) | Exploit público (E2) y su tipo | Diaria |
| [PoC-in-GitHub](https://github.com/nomi-sec/PoC-in-GitHub) | Candidatos a PoC | Cada hora |

Antes de usar una fuente se comprueban sus términos, también el uso comercial. Las que no lo
admiten se excluyen o solo se enlazan (ADR-0020). Atribuciones: [NOTICE](../../NOTICE).

**Si una fuente no responde**, se marca «sin datos» y lo que depende de ella también. Nunca sale
como «sin novedades».

## 2 · Qué CVE pueden alertar

**Alertan las CVE nuevas y las antiguas con un hecho nuevo.** La carga inicial sirve de referencia.

| Caso | ¿Puede alertar? |
|---|---|
| CVE publicada en los últimos 14 días | Sí |
| CVE antigua que hoy recibe un hecho nuevo (entra en KEV, aparece un exploit) | Sí |
| CVE vista en la primera lectura de cada fuente (carga inicial) | No: es la referencia |
| CVE antigua sin nada nuevo | No |

## 3 · Niveles

**Las reglas fijan el nivel con la evidencia de explotación y el impacto.** La nota CVSS no decide el nivel.

| Nivel | Se cumple si… | Plazo que proponemos |
|---|---|---|
| **A · Explotada** | Está en CISA KEV, **o** SSVC `exploitation = active`, **o** un aviso oficial dice «explotada» y el verificador comprueba la cita | Hoy |
| **B · Exploit público** | No es A **y** el producto está en la lista de expuestos **y** el impacto es grave **y** hay un exploit público de ese impacto | Esta semana |
| **C · Toma de control sin exploit** | No es A ni B **y** el producto está en la lista de expuestos **y** es ejecución remota de código sin credenciales **y** no hay exploit público conocido | Planificar |
| Sin alerta | Lo demás. Va al feed y al resumen diario, sin alerta | — |

El nivel **solo sube**. Bajarlo exige una decisión manual, que queda registrada.

### Impacto grave

| Clase | Se cumple si… |
|---|---|
| Ejecución remota de código | CWE de ejecución de código (77, 78, 94, 502, 787, 416…) con CVSS `C:H/I:H`, o SSVC `technical_impact = total` |
| Salto de autenticación | CWE de autenticación (287, 306, 862, 863…) con CVSS `PR:N` |
| Lectura o escritura arbitraria | CWE de ruta o fichero (22, 434, 611, 918…) con `C:H` o `I:H` |
| Insuficiente | El resto, incluido **solo DoS**. Nunca llega a B |

### Exploit público

| Regla | Evidencia |
|---|---|
| E1 | Módulo `exploit/` de Metasploit que cita la CVE (los `auxiliary/dos` no cuentan) |
| E2 | Entrada de Exploit-DB que no sea de tipo `dos` |
| E3 | SSVC `exploitation = poc` |
| E4 | Repositorio de un autor de la [lista de confianza](../../config/trusted-exploit-authors.yaml), o enlazado como exploit por el registro CVE o el fabricante |
| E5 | El agente lee el código sin ejecutarlo y confirma, citando líneas, que hace lo que dice la CVE. Solo lleva de C a B |

Un repositorio que no cumple ninguna es **PoC sin verificar**: se muestra, no sube el nivel. Con
señales de malware u ofuscación es **PoC sospechoso**: se excluye y se avisa.

### Producto expuesto

La lista pública [`config/exposed-products.yaml`](../../config/exposed-products.yaml): productos de
borde de uso masivo en 9 categorías (cortafuegos, VPN, acceso remoto, balanceador, correo,
transferencia de ficheros, CI/CD, hipervisor e identidad); 45 productos a 29-11-2026. Cada cambio va
por PR revisado. Habla del producto, no de tus equipos.

## 4 · Qué hace la IA y qué no

**La IA investiga candidatas a B o C y redacta el resumen.** Una cita comprobada puede subir el nivel. El código impide que lo baje.

| | |
|---|---|
| Cuándo entra | Solo con candidatas a B o C. Con A no interviene |
| Qué hace | Lee el aviso y el PoC, completa rangos y versión corregida, y deja un expediente con citas |
| Cómo se aplica su resultado | `nivel_final = max(reglas, IA)`, en código |
| Si falla o no responde | El nivel es el de las reglas |

| Riesgo | Control | Referencia |
|---|---|---|
| Instrucciones escondidas en un aviso o un README | El contenido externo se trata como datos; herramientas de solo lectura; sin red libre | OWASP LLM01 · ATLAS AML.T0051.001 |
| La IA baja un nivel | `max(reglas, IA)` en código; los intentos se registran y se cuentan | OWASP LLM09 |
| La IA infla el impacto | No puede declarar más impacto que el del CVE | — |
| Citas inventadas | Un verificador sin IA descarga la URL y busca la cita literal | OWASP LLM09 |
| Salir a otros sitios | Lista de dominios permitidos, solo GET | OWASP LLM06 |
| Código malicioso del PoC | Se lee como texto; nunca se clona ni se ejecuta | — |
| Gasto descontrolado | 12 pasos, 60.000 tokens por candidata y 1,5 USD al día; si se supera, pasa a revisión humana | OWASP LLM10 |

Todo esto tiene su caso en el [conjunto de evaluación](../../eval/), que corre en CI. Umbrales: 0
bajadas de nivel, 0 citas inventadas aceptadas y 100 % en inyección.

## 5 · Firma

**Cada documento lleva una firma ES256.** Puedes comprobar quién lo publicó y si ha cambiado.

| | |
|---|---|
| Formato | JWS con contenido separado (RFC 7797, `b64: false`) sobre los bytes exactos del documento |
| Algoritmo | ES256 (ECDSA P-256) |
| Dónde está la firma | Misma ruta con `.jws` |
| Clave pública | `/.well-known/vuln-sentinel/keys.json` (JWKS con `kid`) |
| Huella de la clave | En [`docs/feed/keys.md`](../../docs/feed/keys.md) y en las notas de cada versión: fuera del servidor |
| Quién firma | El job de publicación. La API sirve lo firmado y no tiene la clave (ADR-0026) |

Una firma válida no basta. Tres comprobaciones cubren el resto:

| Riesgo | Qué pasa | Qué lo para |
|---|---|---|
| Clave sustituida | Quien controla el servidor cambia documento, firma y clave a la vez | Fijar la huella desde el repositorio (`--expected-thumbprint`) |
| Documento congelado | El servidor sigue sirviendo un documento viejo bien firmado | `--max-age` |
| Retroceso | El servidor vuelve a servir un índice anterior | `--state` |

```sh
pip install cryptography
python3 examples/verify/verify.py \
  --expected-thumbprint <huella de docs/feed/keys.md> \
  --max-age 30m --state estado.json \
  latest.json latest.json.jws keys.json
```

Versión solo con openssl: [`examples/verify/`](../../examples/verify/README.md).

## 6 · Cómo se mide

**Publicamos el tiempo de detección y las altas en KEV sin alerta previa.** También mostramos los ceros.

| Métrica | Qué mide | Dónde |
|---|---|---|
| Embudo del día | Revisadas → candidatas → A, B y C | `funnel.*` |
| Por qué no alerta | Cuántas CVE se quedan en cada motivo de descarte | `discard_counts` |
| Tiempo de detección | Desde que la fuente publica el hecho hasta que lo vemos (mediana y p95, por nivel) | `detection.*` |
| Ventaja sobre KEV | Cuánto antes alertamos una B o C que después entró en KEV | `kev_lead.p50_minutes` |
| Lo que se escapa | Altas en KEV de productos con categoría sin una alerta A o B previa | `misses.count` |
| Bajadas de la IA bloqueadas | Intentos de bajar un nivel | `ai.blocked_downgrades` |

Las métricas salen de la base de datos del producto, no de la telemetría. Consultas:
[`docs/metrics/queries.sql`](../../docs/metrics/queries.sql).

## Estándares

| Estándar (organismo) | Qué es, en una frase | Cómo lo usamos | ¿Decide el nivel? |
|---|---|---|---|
| **CVE Record Format 5** (CVE Program) | El identificador único y la ficha oficial de cada vulnerabilidad. | Es la entrada, con producto y versiones. | No |
| **KEV** (CISA) | Lista de vulnerabilidades que se están usando en ataques reales. | En KEV → A. | **Sí: A** |
| **SSVC** (CISA) | Método para decidir qué atender: «¿se explota?» (no · PoC · sí) y «¿cuánto control da?» (parcial · total). | `active` → A; `poc` → exploit público para B; `total` → toma de control. | **Sí: A y B** |
| **CWE** (MITRE) | Catálogo de tipos de fallo. | Separa lo que da control de lo que solo tumba el servicio. | **Sí**, con el vector CVSS |
| **CVSS 3.x y 4.0** (FIRST) | Nota de 0 a 10 y vector de ataque. | La nota, nunca. El vector, sí: `AV:N/PR:N/UI:N` es condición de C. | El vector |
| **EPSS** (FIRST) | Probabilidad de explotación en 30 días. | Contexto en la ficha. | No |
| **OSV Schema 1.9** (OpenSSF) | Formato abierto de vulnerabilidades con rangos de versiones. | Formato del feed. | No |
| **JWS, ES256, JWKS** (IETF) | Firma digital estándar y publicación de la clave. | Firma de cada documento. | No |
| **SLSA v1, SPDX 2.3** (OpenSSF · Linux Foundation) | Procedencia del software y lista de componentes. | Para la imagen del servicio. | No |
| **OWASP Top 10 LLM 2025, MITRE ATLAS 5.6.0** | Catálogos de ataques contra IA. | Cada ataque al agente tiene control y prueba. | No |

## Decisiones

Cada decisión de diseño tiene su ADR en [`docs/architecture/adr/`](../../docs/architecture/adr/).
Las que más explican el comportamiento:

| ADR | Decisión |
|---|---|
| [0007](../../docs/architecture/adr/0007-feed-osv-extendido.md) | Feed en OSV extendido |
| [0008](../../docs/architecture/adr/0008-firma-es256-en-key-vault.md) | Firma ES256 |
| [0012](../../docs/architecture/adr/0012-carga-inicial-de-referencia.md) | La carga inicial no alerta |
| [0013](../../docs/architecture/adr/0013-impacto-minimo-para-b.md) | Impacto mínimo para B |
| [0019](../../docs/architecture/adr/0019-feed-completo-y-feed-de-alertas.md) | Feed completo y feed de alertas |
| [0020](../../docs/architecture/adr/0020-uso-comercial-de-las-fuentes.md) | Uso comercial de las fuentes |
| [0026](../../docs/architecture/adr/0026-quien-firma-lo-que-sirve-la-api.md) | Quién firma lo que sirve la API |
| [0029](../../docs/architecture/adr/0029-documento-publico-del-dia.md) | Documento público del día |
