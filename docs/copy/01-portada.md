# Portada · textos

Fuente: [mensaje base](00-mensaje-base.md) y [glosario](glosario.md). Cada texto lleva su
**largo máximo** (caracteres, con espacios) para que el inglés quepa en el mismo hueco.
`[V…]` = dato vivo (tabla en el mensaje base). `[C…]` = cifra fija medida, con su fuente al final.

Orden de la página: cabecera → problema → gravedad frente a explotación → cómo funciona → hoy en
cifras → lo que importa hoy → firma → estándares → hoja de ruta → pie.

---

## 1 · Cabecera

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Vigilancia de vulnerabilidades · actualizado a las `{hh:mm}` `[V4]` | 60 |
| **H1** | **Vulnerabilidades explotadas: qué priorizar hoy** | 60 |
| Entradilla | De ~530 CVE nuevas al día, destacamos las que hay que revisar primero: las explotadas y las que tienen un exploit público en productos expuestos a Internet. Cada alerta trae su evidencia y, si existe, la versión corregida. | 220 |
| Botón principal | Ver lo de hoy | 20 |
| Botón secundario | Usar el feed | 20 |
| Enlace | Cómo comprobar la firma | 30 |

**Tira de cifras** (debajo de los botones, cuatro bloques):

| Cifra | Etiqueta | Máx. etiqueta |
|---|---|---|
| `{revisadas hoy}` `[V4]` | CVE revisadas hoy | 24 |
| `{A+B+C hoy}` `[V4]` | piden actuar | 24 |
| `{fuentes ok}/{total}` `[V4]` | fuentes respondiendo | 24 |
| `{hh:mm}` `[V9]` | última publicación firmada | 28 |

Estados de la tira:
- **0 alertas:** la cifra sale «0» y la etiqueta «piden actuar hoy». Nunca se oculta.
- **Una fuente sin datos:** la cifra de fuentes sale en ámbar y enlaza a su estado.

---

## 2 · El problema

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | El problema | 20 |
| H2 | ¿Qué vulnerabilidades hay que parchear primero? | 70 |
| Bloque de datos | **16.006** CVE en 30 días `[C1]` · **~530** al día `[C2]` · **29** en CISA KEV `[C3]` | — |
| Texto | Cada fuente publica a su ritmo, con su formato y su escala, y no todas indican la versión corregida. Priorizar por orden de llegada o por nota CVSS retrasa lo que ya se está usando en ataques. | 260 |

**Gráfico:** embudo de 30 días, de CVE publicadas a CVE en KEV (16.006 → 683 en productos
expuestos → 29 en KEV). Rótulo: «Últimos 30 días · cvelistV5 y CISA KEV». Mientras la serie viva
no tenga 30 días: «Medido el 29-11-2026».

---

## 3 · Gravedad frente a explotación

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Gravedad frente a explotación | 40 |
| H2 | Una nota CVSS alta no dice si se está explotando | 70 |
| Texto | CVSS mide la gravedad de una vulnerabilidad. CISA KEV recoge las que tienen explotación conocida. | 140 |

**Tabla y gráfico** (barras por banda CVSS; en cada barra, en rojo, las que están en KEV):

| CVSS base | CVE (30 días) | En CISA KEV | % en KEV |
|---|---|---|---|
| Crítica (9–10) | 1.394 | 15 | 1,1 % |
| Alta (7–8,9) | 6.391 | 9 | 0,14 % |
| Media (4–6,9) | 6.851 | 5 | 0,07 % |
| Baja (0,1–3,9) | 755 | 0 | 0 % |
| Sin CVSS | 615 | 0 | 0 % |
| **Total** | **16.006** | **29** | **0,18 %** |

Fuente `[C4]`. Dos lecturas, una por público:

| Para | Texto | Máx. |
|---|---|---|
| Quien decide | Parchear todo lo que tiene CVSS 7 o más son 7.785 CVE en un mes. Solo 24 estaban en CISA KEV. | 120 |
| Equipo técnico | 5 de las 29 CVE en KEV (17 %) tenían CVSS medio. Un corte en CVSS ≥ 7 no las ve. | 120 |

---

## 4 · Cómo funciona

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Cómo funciona | 20 |
| H2 | Recogemos, clasificamos, explicamos y firmamos | 60 |

| Paso | Título | Texto | Máx. texto |
|---|---|---|---|
| 1 · Recogemos | Fuentes públicas, cada pocos minutos | cvelistV5, CISA KEV, SSVC, EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB y PoC públicos. Si una no responde, lo que depende de ella sale como «sin datos». | 180 |
| 2 · Clasificamos | Por lo que ya está pasando | Reglas públicas y fijas: ¿está explotada?, ¿hay exploit público?, ¿da control del equipo?, ¿el producto suele estar expuesto a Internet? | 180 |
| 3 · Explicamos | Una ficha por alerta | Producto, versiones afectadas, versión corregida y plazo. Cada dato con el enlace a su fuente. | 180 |
| 4 · Firmamos | Cualquiera puede comprobarlo | Cada documento va firmado (ES256). Si alguien cambia una coma, la firma deja de ser válida. | 180 |

Botón de la animación: «Simular una fuente sin datos» (máx. 32).

**Niveles** (tres tarjetas):

| Nivel | Título | Texto (quien decide) | Detalle (equipo técnico, desplegable) | Máx. texto |
|---|---|---|---|---|
| A | Explotada | Se está usando en ataques. **Actúa hoy.** | En CISA KEV, SSVC `exploitation = active` o aviso oficial de explotación (cita comprobada). | 60 |
| B | Exploit público | Hay un exploit publicado. **Actúa esta semana.** | Exploit o PoC público + ejecución de código, salto de autenticación o lectura/escritura arbitraria + producto expuesto a Internet. | 60 |
| C | Toma de control sin exploit | Sin exploit público conocido, pero daría el control del equipo. **Planifica la actualización.** | Ejecución remota de código sin credenciales (`AV:N/PR:N/UI:N`) en un producto expuesto a Internet. | 90 |

---

## 5 · Hoy en cifras

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Hoy en cifras | 20 |
| H2 | Lo revisado hoy y cómo va el mes | 50 |

| Gráfico | Título | Pie del gráfico | Dato |
|---|---|---|---|
| Embudo del día | De lo revisado a lo que pide actuar | Revisadas → con producto → expuestas → con impacto → con exploit → alertas. Cada paso dice por qué se quedan las demás. | `[V4]` `discard_counts` |
| Alertas por día, 30 días | Alertas por día | Cada columna es un día, apilada por nivel. | `funnel.alerted` |
| Alertas por tipo de equipo | Dónde cae el trabajo | Alertas de los últimos 30 días por tipo de equipo. | `alerts.by_device_type` |
| Estado de las fuentes, 30 días | Estado de las fuentes | Cada marca es un día. Discontinua: la fuente no respondió y lo que dependía de ella quedó «sin datos». | `sources` |
| Cómo nos medimos | Lo que tardamos y lo que se nos escapa | Tiempo de detección (mediana y p95, con el número de casos), ventaja sobre KEV y explotadas sin alerta previa. | `[V5]` `[V6]` `[V7]` |

Textos de estado:

| Caso | Texto | Máx. |
|---|---|---|
| Serie con menos de 30 días | Datos desde el `{dd-mm}`. La serie completa estará el `{dd-mm}`. | 70 |
| Ventaja sobre KEV sin casos | Todavía ningún caso: ninguna B o C ha entrado después en KEV. | 70 |
| Explotadas sin alerta = 0 | 0 explotadas sin alerta previa en `{n}` días. | 60 |
| Explotadas sin alerta > 0 | `{n}` explotadas sin alerta previa. Ver cuáles. | 60 |

---

## 6 · Lo que importa hoy

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Lo que importa hoy | 24 |
| H2 | `{n}` vulnerabilidades piden actuar, ordenadas por urgencia | 70 |

**Tarjeta de alerta**:

| Línea | Contenido | Ejemplo | Máx. |
|---|---|---|---|
| 1 | Nivel · plazo | A · Explotada · Actúa hoy | 40 |
| 2 | Fabricante y producto | Orbit Gateway VPN (ficticio) | 50 |
| 3 | Qué hacer | Actualiza a 7.2.4 o posterior. | 80 |
| 4 | Por qué | En CISA KEV desde el 28-11. Fecha límite de KEV: 19-12. | 90 |
| 5 | Evidencia (desplegable) | Regla `A.kev_cisa` · CVSS 9,8 (`AV:N/PR:N/UI:N`) · EPSS 94 % · CVE-2026-XXXXX | — |
| Enlace | Ver la ficha | — | 20 |

Si no hay versión corregida, la línea 3 dice: «Sin versión corregida publicada. Sigue el aviso del
fabricante.» (máx. 80).

Estados:

| Caso | Texto | Máx. |
|---|---|---|
| Ninguna alerta | Hoy no hay ninguna vulnerabilidad que pida actuar. Revisadas: `{n}`. | 80 |
| Una fuente sin datos | `{fuente}` no responde desde las `{hh:mm}`. Lo que depende de ella sale como «sin datos»: puede faltar alguna alerta. | 140 |
| Datos de ejemplo | Datos de ejemplo. Fabricantes y productos inventados. | 60 |

---

## 7 · Firma

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Firma | 20 |
| H2 | Cómo saber que la alerta es nuestra | 50 |
| Texto | Cada publicación va firmada con una clave que solo tiene vuln-sentinel. Con la clave pública, y su huella fijada desde el repositorio, cualquiera comprueba que la publicamos nosotros y que nadie la ha cambiado. | 220 |
| Por qué importa | Una alerta dice «actualiza a tal versión». Tienes que poder fiarte de quién lo dice. | 100 |

Recuadro de la firma:

| Campo | Valor | Dato |
|---|---|---|
| Estado | Firma válida · Firma no válida · Sin comprobar | `[V9]` |
| Algoritmo | ES256 (ECDSA P-256) | fijo |
| Clave | `{kid}` · `{huella}` | `keys.json` |
| Contenido | `sha256:{…}` (`{n}` alertas) | `flow.json` |
| Firmado | `{fecha ISO}` | `flow.json.jws` |
| Comprobar | Descarga el documento y su firma y compruébalos con la clave pública. | 90 |

Mientras el navegador no verifique la firma `[V9]`, el estado sale «Sin comprobar» con el enlace a
las instrucciones. **Nunca «Firma válida» sin haberla comprobado.**

---

## 8 · Estándares

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Estándares | 20 |
| H2 | Sobre estándares públicos, no sobre una escala propia | 60 |
| Texto | Usamos los catálogos y formatos que ya usa el sector. Así cada nivel se puede contrastar con su fuente. | 130 |

Tabla resumida (la completa, en «cómo funciona»): KEV y SSVC (CISA) → nivel A y B · CWE (MITRE) y
vector CVSS (FIRST) → impacto · EPSS (FIRST) → contexto · OSV (OpenSSF) → formato del feed ·
JWS/ES256 (IETF) → firma.

---

## 9 · Cobertura y hoja de ruta

| Pieza | Texto | Máx. |
|---|---|---|
| Antetítulo | Cobertura | 20 |
| H2 | Lo que cubre hoy y lo que viene | 50 |

Tabla de dos columnas, «Hoy» y «Próximo»: la del mensaje base, en cuatro filas (Fuentes, Feed,
Web, Difusión).

---

## 10 · Pie

| Pieza | Texto | Máx. |
|---|---|---|
| Línea 1 | vuln-sentinel · código abierto (Apache-2.0) · feed gratuito e igual para todos | 90 |
| Línea 2 | Datos de CVE Program, CISA, FIRST, GitHub y OpenSSF. Atribuciones en NOTICE. | 90 |
| Enlaces | Repositorio · Feed · Clave pública · Estado de las fuentes | — |

---

## Prueba de 5 segundos

Qué tiene que entender alguien que mira la primera pantalla 5 segundos:

| Pregunta | Respuesta que debe llevarse | Dónde la ve |
|---|---|---|
| ¿Qué es esto? | Una lista de vulnerabilidades que hay que parchear primero. | H1 |
| ¿Por qué debería importarme? | De ~530 al día, solo unas pocas piden actuar. | Entradilla y tira de cifras |
| ¿Hay algo hoy? | Sí o no, y cuántas. | Tira: «piden actuar» |
| ¿Me puedo fiar? | Está firmado y actualizado a una hora concreta. | Tira: «última publicación firmada» |
| ¿Qué hago ahora? | Ver lo de hoy. | Botón principal |

Lo que **no** debe llevarse: que vuln-sentinel conoce sus equipos, que escanea su red o que «todo
está bien» si una fuente no responde.

---

## Cifras fijas de esta página

| | Cifra | Fuente |
|---|---|---|
| C1 | 16.006 CVE (30-10 a 29-11-2026) | cvelistV5, medido el 29-11-2026 |
| C2 | ~530 al día | C1 / 30 |
| C3 | 29 en CISA KEV | Catálogo KEV 2026.11.27 cruzado con C1 |
| C4 | Tabla CVSS frente a KEV | Mismas 16.006. Nota base CVSS del CNA en la versión más alta (4.0 > 3.1 > 3.0); si no hay, la del ADP de CISA. Medido el 29-11-2026 |

## Pendiente

- **«Mientras tanto»** no está en la tarjeta: el feed no tiene ese campo (ver glosario).
- **La tabla CVSS frente a KEV** es una medición puntual. Para hacerla viva hace falta una métrica
  diaria por banda CVSS: no existe.
- **El embudo de 30 días** mezcla «683 en productos expuestos» (lista actual) con datos de otra
  fecha: si la lista cambia, se vuelve a medir.
