---
adr: "0028"
titulo: Motor de escena propio para Hoy, con el estado de cada control sacado de los datos
estado: propuesto
fecha: 2026-11-28
afecta: [CMP-001, CMP-002, THR-016, THR-021, CTL-018, CTL-025]
sustituye: null
---

## Contexto

Hoy enseña un embudo 3D (ADR-0024): partículas que bajan y se colorean por nivel. Cuenta cuántas
CVE acaban en A, B o C, pero no **por qué** ni **qué controles han actuado**. Juan quiere que la
portada se entienda como lo que es el producto: una tubería de seguridad (fuentes con fail-closed,
reglas deterministas, un agente acotado, verificación de citas, `max(reglas, IA)`, firma y feed),
viva y explicada.

Los prototipos de la sesión de diseño (privados) usaron un motor isométrico de terceros (MIT) y
dieron cuatro fallos medidos:

- una excepción en un fotograma cortaba `requestAnimationFrame` y la escena se quedaba parada;
- picos de 300 ms a 1 s por la presión del recolector de memoria;
- se redibujaba todo en cada fotograma;
- el tema se aplicaba sustituyendo funciones globales.

Y uno de fondo, más grave en un producto de seguridad: el guion de la demo pintaba como activos
controles que no existían o no estaban operando. **Enseñar un control que no existe es el peor
fallo posible de este front.**

## Decisión

Un motor propio, pequeño, en TypeScript, dentro de `web/src/engine/`, sin dependencias nuevas de
ejecución. Sustituye al embudo 3D de Hoy cuando la escena nueva esté implementada; entonces se
revisa ADR-0024 (Motion y Magic UI siguen; three.js y react-three-fiber salen si nada más los usa).

### Capas

| Capa | Hace | No hace | Prueba |
|---|---|---|---|
| `adapter/` | Convierte el documento del día (ADR-0029) en un modelo tipado: CVE, recorridos, eventos de control y estado de cada control. Comprueba la forma; si no cuadra, el modelo entero es «desconocido» | Inventar valores por defecto | Vitest: contrato con fixtures; forma rota → desconocido |
| `sim/` | Función pura `(modelo, t) → estado de la escena`: posición de cada CVE, cola del agente, qué estación está actuando. Reloj real, repetición acelerada y cámara lenta | Leer el DOM, la red o el reloj del sistema | Vitest: monotonía, conteos de la escena = conteos del modelo, sin NaN |
| `scene/` | La escena como datos: estaciones, posiciones, caminos y rótulos en un objeto tipado y validado | Dibujar | Esquema + snapshot; cada estación referencia un `CTL-xxx` declarado |
| `render/` | Proyección isométrica. Capa estática en SVG (estaciones enfocables con teclado, rótulos como texto); capa dinámica (paquetes, haces, destellos) en canvas 2D encima, sin reservar memoria por fotograma | Decidir estados | Playwright: barrido de todos los fotogramas sin excepciones; p95 por fotograma |
| `player/` | Bucle protegido: un fallo en un fotograma se registra y el bucle sigue; pausa fuera de pantalla y con la pestaña oculta; DPR y tamaño | Reintentar sin límite | e2e: llega al final y no se para |
| `a11y/` | Registro de controles en texto (`aria-live="polite"`), panel de cada estación como HTML, versión estática con movimiento reducido o sin canvas | — | axe y Lighthouse sin bajar de los umbrales de ADR-0024 |

### El estado de un control sale de datos, nunca del guion

Cada estación de la escena es un **control** (`CTL-xxx` de `architecture.yaml`), con un rótulo de
la amenaza que frena. Su estado lo calcula `adapter/` a partir del documento del día y solo puede
ser uno de estos:

| Estado | Cuándo | Cómo se ve (sin depender solo del color) |
|---|---|---|
| ACTIVO | El documento trae evidencia de que actuó en la ventana del día | Trazo continuo y marca ✓ con texto |
| BLOQUEÓ ALGO | El documento trae un evento de bloqueo de ese control | Trazo continuo, marca ⛔ y el número de bloqueos |
| DEGRADADO / UNKNOWN | El documento dice que falló, o falta el dato que debería traer | Trazo cortado, marca ! y «desconocido» |
| PREVISTO (no activo) | El control está declarado pero no hay forma de que opere hoy | Gris discontinuo y «previsto» |

Reglas, aplicadas en código y probadas:

1. **Sin evidencia no hay ACTIVO.** Si el documento no trae el dato, el estado es DEGRADADO /
   UNKNOWN, nunca ACTIVO (fail-closed, como CTL-012 en las fuentes).
2. **PREVISTO viene del documento**, no de una lista en el front. El front no sabe qué está
   desplegado.
3. **Lo que no es un control no se dibuja como control.** Nada de cajas con nombre de producto o de
   proveedor que sugieran una protección.
4. **Las propiedades que no cambian en ejecución** (por ejemplo, «la API solo admite GET») no
   tienen estado: el panel de la estación las enumera con su prueba de CI y el enlace.
5. **Los datos de ejemplo y la velocidad se rotulan siempre** («datos de ejemplo», «×60»,
   «cámara lenta»).

### Explicación por capas

La escena no se explica con texto pintado en el canvas, sino con HTML accesible encima: panel por
estación (al pulsar o tabular), «sigue una CVE» (resalta su camino real), recorrido guiado corto la
primera vez y el registro de controles en texto. Qué capas entran y en qué orden lo elige Juan sobre
el prototipo; el motor las soporta todas porque el estado y los caminos ya están en el modelo.

### Diseño elegido (Juan, 2026-11-28)

Referencia visual: `web/design/hoy-referencia.html` (prototipo autocontenido con datos de ejemplo
y productos ficticios; no entra en el build). Juan descartó el esquema 2,5D y el plano 2D: quiere
volumen.

- **Isométrico de primitivas con una sola luz** (arriba a la izquierda): losa con rejilla y canto,
  sombra arrojada, cajas de tres caras. Paleta azul de la V6 en oscuro y su equivalente en claro;
  los niveles A, B y C son los de `tokens.css`.
- **Escena**: cuatro fuentes como racks con LED (en rojo y «UNKNOWN» si la fuente cae) → estación
  de entrada (CTL-012) → nodo de reglas A·B·C, deterministas → **agente** dentro del sandbox
  (TB-003), con su única salida de lectura, `fetch_url`, en el borde → compuertas **Citas**
  (CTL-002) y **max(reglas, IA)** (CTL-001) → **firma** (CTL-014) → feed. Las CVE sin agente van
  por un desvío que se une antes de la firma. El vigilante externo (CTL-023), en gris discontinuo.
- **Cada estación** lleva rótulo con el control, la amenaza que frena («Frena: …»), una píldora de
  estado con glifo y el ID. La pantalla de la máquina enciende un piloto del color del estado.
- **«Lo que importa hoy»**, a la derecha: las 5 CVE con nivel, ordenadas por nivel (A, B, C) y
  después por la más reciente. Cada una con su estado en vivo en la tubería («en cola del
  agente», «el agente investiga · paso n/12», «firmada HH:MM · en el feed») y **la solución**:
  versión que corrige o, si no hay parche, la mitigación. Al pulsarla: qué hacer, por qué tiene
  ese nivel en lenguaje llano y su camino resaltado en la escena, con hora y control de cada paso.
- **Tarjetas** (las de la V6, mejoradas): Entrada (CVE del día y barras por fuente, UNKNOWN en
  rojo), Decisiones (A, B, C y «solo feed»), Agente investigador (CVE en curso, pasos sobre el
  tope de 12, traza `fetch_url → tipo de documento`, coste del día sobre 1,50 USD, bajadas
  bloqueadas) y Registro de controles (hora, CTL, qué hizo).
- **Panel de estación**: qué hace, qué frena, estado y evidencia, último evento, prueba de CI y
  propiedades fijas. En el agente, además, **cómo se valida lo que dice la IA, en orden**: sandbox
  (CTL-003, CTL-004), esquema (CTL-022), citas (CTL-002), subida acotada (CTL-022, CTL-028),
  `max(reglas, IA)` (CTL-001) y topes (CTL-006).
- **Explicación**: recorrido de 4 pasos la primera vez (se salta y se recuerda), registro en texto
  con `aria-live` y leyenda fija de estados. Es una aplicación, no un tutorial: nada de texto
  explicativo permanente.
- **Tiempo**: «repetición ×60 de las últimas 2 h», siempre rotulado; «datos de ejemplo» si lo son.

**Precisión.** Los textos de cada control salen de un catálogo en `web/src/engine/` y un test
comprueba que cada ID existe en `architecture.yaml`, que cada prueba citada existe en el repo y
que las cifras del texto (12 pasos, 60.000 tokens, 1,5 USD) están en el nombre del control. El
agente solo tiene dos herramientas (`fetch_url` y `submit_dossier`): la escena no pinta otras.

### Seguridad del propio motor

- Ningún dato del feed se interpreta como HTML ni como código: el texto va al canvas con
  `fillText` o al DOM como texto de React (THR-016, CTL-018).
- Ninguna petición a terceros: ni fuentes ni sprites ni librerías remotas.
- Los identificadores se validan antes de construir una URL.
- Sin seguimiento: lo único que se guarda en el navegador es si ya se vio el recorrido guiado
  (`localStorage`, con `try/catch`; si falla, el recorrido se ofrece y ya está).

### Crédito

La proyección isométrica y la idea de laboratorio vivo vienen de SIMULAB (KAPRI LAB, MIT). Si se
copia código, se conserva su licencia junto al código, como con Magic UI.

### Implementación, paso 1 (2026-11-28)

- **Dónde.** Pestaña nueva «En vivo» (`/en-vivo`), decisión de Juan. Hoy y su embudo 3D no se
  tocan hasta que Juan vea la escena con datos reales. La pestaña usa el ancho de la referencia
  (1320 px); las demás pantallas siguen en el suyo.
- **Sin el documento del día** (la API aún no lo sirve; es otra tarea): decisión de Juan, «real +
  previsto». Sale lo real que ya existe: la salud de las fuentes desde la cabeza del índice (CTL-012),
  las alertas del día del feed firmado y la solución de cada una desde su registro firmado. Agente,
  firma y vigilante salen PREVISTO, con el motivo. Si el documento existe pero falla o llega roto,
  DESCONOCIDO, nunca PREVISTO. Sin documento no hay recorridos ni registro de controles: no se
  inventa ninguno.
- **Con `?ejemplo`**, el documento de ejemplo con la forma de ADR-0029 (`web/src/fixtures/todayFlow.ts`,
  productos ficticios), rotulado «datos de ejemplo». No llama a la API.
- **La traza del agente** llega como recuento por tipo, sin orden, como el agente real hasta que
  tenga un registro único de llamadas (ADR-0029). La escena enseña el haz a `fetch_url` mientras
  investiga, pero no qué leyó en cada paso, y los bloqueos de URL se registran al terminar.
- **Desviación: la capa dinámica es SVG, no canvas 2D.** Un conjunto fijo de 60 paquetes y unos
  pocos marcadores que `draw(t)` mueve sin crear nodos ni objetos por fotograma. Con ese volumen rinde
  igual y no hay que alinear dos sistemas de coordenadas. Si un día hacen falta cientos de paquetes,
  se pasa a canvas sin tocar `sim/`.
- **Tamaño:** el bloque de «En vivo», motor incluido, pesa 18,3 KB gzip; `check-budgets.mjs` lo
  limita a 40.
- **Pruebas:** `engine-catalog.test.ts` (IDs, pruebas y cifras contra `architecture.yaml` y
  `src/vs/agent/tools.py`), `engine-adapter.test.ts` (forma, sin evidencia no hay ACTIVO, con una
  prueba de propiedades, monotonía y conteos de la simulación), `live.test.tsx` y la prueba de humo
  (axe en los dos temas, vuelta sin errores, estaciones con teclado).

## Alternativas descartadas

- **Usar SIMULAB tal cual.** Tiene los cuatro fallos medidos y está pensado para piezas didácticas
  con guion, no para pintar estados desde datos.
- **Seguir con react-three-fiber.** El embudo no explica el porqué; una escena técnica en 3D pesaría
  más que el presupuesto del bloque 3D de ADR-0024 y no se ve en WebGL por software.
- **SVG animado sin motor.** Válido para la versión estática (se mantiene), pero con decenas de CVE
  moviéndose el DOM no aguanta 30 fps en móvil.
- **Un mapa de estados escrito a mano en el front** («este control está activo»). Es justo el fallo
  que se quiere evitar.

## Consecuencias

- Un control nuevo frente a una amenaza nueva: «el portal enseña como activo un control que no
  existe o que no ha actuado». Se declaran en `architecture.yaml` con la implementación, con su
  prueba: un test que alimenta el adaptador con un documento sin evidencia y comprueba que ninguna
  estación sale ACTIVO.
- Depende de ADR-0029. Sin ese documento, la escena solo puede enseñar lo que ya hay (salud de las
  fuentes en la cabeza del índice y métricas diarias); el resto de estaciones sale DEGRADADO /
  UNKNOWN o PREVISTO, y se dice.
- Presupuesto: el motor va en un bloque aparte, como la escena actual; objetivo ≤ 40 KB gzip, medido
  en `check-budgets.mjs`.
- Se vigila: p95 por fotograma en el barrido de CI y Lighthouse de Hoy con los umbrales vigentes.

## Evidencia

- Fallos del motor de los prototipos: barrido de fotogramas cada 0,05 s, sesión de diseño del
  2026-11-28 (informe privado).
- Hallazgo de controles pintados sin existir: revisión de la sesión directora del 2026-11-28.
- Petición de Juan, 2026-11-28: «debería entenderse más desde la perspectiva de seguridad» y «debe
  existir un mecanismo que [la tubería] la explique mejor».
