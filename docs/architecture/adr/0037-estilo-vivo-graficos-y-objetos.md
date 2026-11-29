---
adr: "0037"
titulo: Estilo vivo del portal: motor común de gráficos y objetos de trazo por tipo de equipo
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-001, THR-021, CTL-025]
sustituye: null
---

## Contexto

Juan aprobó una dirección visual para el portal en una sesión de diseño (referencias privadas):
- sobria, oscura por defecto y con modo claro;
- trazo fino de 1 px;
- una portada con historia;
- objetos de trazo fino por **tipo de equipo** (cortafuegos y VPN, router, servidor, base de
  datos, portátil, móvil y nube), sin logos;
- gráficos «vivos» en los que lo que se mueve son los datos de la API.

La galería de diseño era HTML con three.js y canvas 2D desde un CDN y datos inventados. Aquí se
porta, no se copia.

Lo que ya estaba decidido y no cambia:
- `tokens.css` manda (ADR-0023 y su enmienda):
  - A, B y C son iguales en los dos temas y solo de relleno;
  - el rojo es solo de A;
  - lo desconocido va en magenta con trazo cortado;
- el portal no pide nada a terceros;
- presupuestos de ADR-0024 y ADR-0028: JS inicial ≤ 250 KB, bloque 3D ≤ 400 KB diferido y En
  vivo ≤ 40 KB.

## Decisión

### Motor común de gráficos (`web/src/charts/`)

- `useLiveCanvas` / `LiveCanvas`: un bucle por gráfico, en canvas 2D.
  - Solo se anima en pantalla: `IntersectionObserver` cuando entra y cuando sale, y pausa con la
    pestaña oculta.
  - Como mucho a 30 fps y con DPR ≤ 2.
  - Con `prefers-reduced-motion`, un fotograma **quieto y completo** que se vuelve a pintar al
    cambiar de tamaño, de tema o de datos.
- **Aislamiento de fallos:**
  - Un fotograma que lanza una excepción se registra.
  - Con 3 seguidos, ese gráfico se para y lo dice en su recuadro.
  - `ChartBoundary` hace lo mismo con los errores de React.
  - Ningún fallo de un gráfico tumba la pantalla ni los otros gráficos.
- **`ChartFrame`**: cada gráfico lleva título, la frase «Datos: …» y la **vía de la API** de la
  que salen sus cifras. Ningún gráfico mezcla vías: el feed de cambios y el documento del día
  cuentan cosas distintas.
  - Con datos de ejemplo, lleva la etiqueta «ejemplo».
  - Si la API aún no publica el dato, lleva «previsto» y dice qué falta. Nunca se inventa un dato
    como si fuera real.
- **Accesibilidad:** el lienzo va siempre con `aria-hidden`. El dato va en HTML (cifra, frase o
  tabla). El detalle al pasar el ratón es solo un complemento.
- **Colores:** se leen de `tokens.css` con `getComputedStyle` (`palette.ts`) y se vuelven a leer al
  cambiar de tema. Ningún gráfico escribe un color.

### Objetos por tipo de equipo (`web/src/devices/`)

- Cada objeto es una lista de vértices 3D y aristas. Se proyectan con un giro y una inclinación
  fijos y se pintan en **SVG** (tarjetas) o en canvas (gráficos). **Sin three.js:**
  - pesan unos pocos KB;
  - funcionan sin WebGL y con WebGL por software;
  - no abren un contexto WebGL por tarjeta (los navegadores limitan los contextos activos).
- El trazo es `currentColor` y de 1 px. Nunca es el color de un nivel: en claro, B y C no llegan
  a 3:1 como línea.
- **Tipo de equipo desde la API.** No hay ningún campo de tipo.
  - Lo único real es la categoría del producto expuesto que las reglas escriben en `level_reason`
    de B y C (`B.exposed_product:<categoría>`).
  - Sin eso, el objeto es «Equipo sin clasificar» (una caja con interrogante): **nunca se adivina
    por el nombre del producto**.
  - El campo `device_type` queda como tarea de API aparte.

### Peso de three.js en En vivo (medido el 2026-11-29 con `npm run budget`)

| Variante | En vivo |
|---|---|
| Sin three (hoy) | 18,4 KB gzip |
| Escena R3F mínima importada de forma estática | 253,0 KB gzip (supera el máximo de 40) |
| La misma, diferida (`lazy`) | 18,6 KB gzip; la escena añade 0,33 KB sobre el bloque compartido three + R3F |

three + R3F son ~234 KB fijos y una escena de trazo fino añade menos de 1 KB. **Decisión por
defecto (VS-FRONT-4b): no se sube ningún presupuesto.**
- En vivo sigue con la tubería isométrica SVG de ADR-0028.
- Si alguna pieza usa three, irá diferida dentro del presupuesto del bloque 3D, nunca en En vivo
  ni en el JS inicial.

### Móvil a 390 px

La prueba de humo pasa ahora cada pantalla a 390 × 844 en los dos temas, con axe y sin
desbordamiento horizontal de la página. Al añadirla salió un fallo que ya existía: las tablas
anchas se desplazan dentro de su caja y esa caja no se podía enfocar con el teclado (axe
`scrollable-region-focusable`, grave). `components/ui/table.tsx` la hace enfocable **solo cuando
se desborda**.

### Portada (tramo 2)

- **Rutas.** La portada pasa a ocupar `/` y Hoy se mueve a `/hoy`. Las dos van en el JS inicial; el
  resto de pantallas sigue en bloques aparte.
  - Lighthouse mide también la portada, con los umbrales de Hoy: móvil ≥ 85 y escritorio ≥ 90.
  - La medida forzada de la escena pasa a `/hoy?escena=forzar`.
- **Piezas.** Cada una lleva su petición y su recuadro:
  - **Plano de equipos:** alertas del día (feed de alertas) y su registro firmado para tipo y
    fabricante. Como mucho 24 registros, primero las más urgentes; el texto dice cuántos se
    leyeron.
  - **F «N de M»:** del documento del día; si no está publicado, del feed completo. La vía cambia
    el texto («avisos con un hecho nuevo hoy» frente a «CVE con algún cambio hoy, incluidas las
    que solo se reenriquecen»).
  - **A Río:** solo del documento del día. Si responde 404, «previsto»; si llega roto,
    desconocido.
  - **I Gravedad frente a uso:** nota CVSS 3.x calculada en el portal desde el vector del registro
    (fórmula de FIRST v3.1; 2.0 y 4.0 no dan nota) y EPSS. **Solo las alertas:** no hay ningún
    índice con CVSS o EPSS de todas las CVE.
- **`?ejemplo`** pinta todo con datos de ejemplo (fabricantes ficticios), rotulado y sin llamar a
  la API.
- **Historia en lenguaje llano:** el problema, cómo funciona (recoger, clasificar, explicar,
  firmar), los tres niveles y cómo comprobar la firma. Sin etiquetas de IA.

### Hoy (tramo 3)

- **El embudo 3D se queda en Hoy.** El plan inicial lo movía a En vivo, pero la decisión por
  defecto de esta sesión deja En vivo con la tubería SVG. Quitar el embudo de Hoy habría obligado a
  cambiar ADR-0024 (aceptada), el presupuesto del bloque 3D y sus pruebas.
- **F en Hoy** es la tarjeta «El día en cifras», que ya da «N de M» desde el feed completo. Ahora
  rotula su vía y qué cuenta.
- **Tarjetas A, B y C:** cada alerta lleva el objeto de su tipo de equipo y el fabricante y
  producto de su registro. Si el registro no se lee, lo dice («equipo desconocido»).
- **H Cuánto llevan abiertas:**
  - una barra por alerta desde su publicación hasta el `generated_at` de la API (nunca el reloj
    del navegador), en escala logarítmica de días;
  - el rombo marca la entrada en CISA KEV;
  - a la derecha, «✓ arreglo» o «sin arreglo» en texto;
  - previsto: la fecha del arreglo y el plazo de KEV, que el registro no publica.
- **L Dónde cae el trabajo:** treemap *squarified* por tipo de equipo y, al pulsar (o con su
  botón HTML, con teclado), por fabricante. Cada bloque lleva la ficha de su nivel más urgente; el
  bloque, en trazo fino.
- Los registros se piden aparte, como mucho 24 y empezando por los más urgentes. Las tarjetas no
  los esperan.

### En vivo (tramo 4)

- **La tubería isométrica SVG de ADR-0028 se queda tal cual.** No hay embudo 3D en En vivo:
  presupuesto ≤ 40 KB sin cambios (18,9 KB).
- **J Latido de las fuentes:** una fila por fuente a lo largo del día UTC.
  - Con el documento del día: estado, ventanas en UNKNOWN (trazo cortado, magenta y «!») y
    número de lecturas.
  - Sin el documento: solo el estado actual y desde cuándo, de la cabeza del índice; lo anterior,
    en punteado.
  - Las fuentes en OK laten en «ahora»; una caída no late. El estado va también en texto.
  - Si la API no publica la salud de las fuentes, el recuadro dice «desconocido», nunca «todo
    bien».
  - Previsto: la hora y el volumen de cada lectura.
- **B Pulso del día:** CVE con cambios por hora del día UTC y, encima, las que tienen nivel
  (relleno con su color). Las horas futuras, en discontinuo: no son «cero».
  - En datos reales, sale del feed completo que la pantalla ya pedía, sin petición nueva.
  - En el ejemplo, del documento del día.
  - Cada vía con su texto.

### Tendencias (tramo 5)

- **Pantalla nueva `/tendencias`** en su propio bloque (5 KB gzip). Métricas no cambia. Lighthouse
  la mide con los umbrales de Métricas: móvil 85 y escritorio 90.
- **E Alertas de los últimos 30 días:** áreas apiladas por nivel, rellenas y con su letra. Un día
  sin fila en `metric_daily` corta el área y se marca en discontinuo: no es cero.
- **N Un año de alertas:** rejilla día a día. Un día con cero alertas no es lo mismo que un día
  sin dato (hueco punteado).
  - Primero se pide el rango por defecto (30 días hasta el «ayer» de la API) y luego el año que
    acaba ese día. Nunca se usa el reloj del navegador.
- **O De las fuentes a los niveles:** Sankey en canvas propio, sin ECharts. Se construye CVE a CVE
  con el documento del día: fuente → elegibles o descartadas → nivel final de las elegibles.
  - Sin documento, «previsto».
  - Previsto también: el motivo de cada descarte.
- **Q Ranking de fabricantes y P Radar por tipo de equipo:** «previsto», con la tarea de API que
  falta (`alerts.by_vendor`, `device_type`). No se pintan con datos inventados, tampoco con
  `?ejemplo`.
- La navegación tiene ahora 7 enlaces. Al añadir el séptimo, la prueba a 390 px encontró que los
  textos `sr-only` (posición absoluta) escapaban de la barra que se desplaza y ensanchaban la
  página 76 px. La barra lleva `relative`.

## Alternativas descartadas

- **three.js / R3F para los objetos de las tarjetas:** un contexto WebGL por tarjeta y ~234 KB por
  unas líneas.
- **ECharts para el Sankey y el mapa:** pesa más que todo el JS inicial. El Sankey va en canvas
  propio y el mapa queda aplazado hasta que haya una fuente de datos.
- **Adivinar el tipo de equipo por el nombre del producto** en el portal: sería una clasificación
  sin prueba, hecha en el sitio equivocado.

## Consecuencias

- Los gráficos nuevos usan `ChartFrame` + `LiveCanvas` y heredan las garantías anteriores sin
  volver a escribirlas.
- Tareas de API anotadas (aparte):
  - `device_type` por CVE;
  - nota CVSS numérica y EPSS en un índice (para I con todas las CVE);
  - motivo de descarte por CVE en el documento del día (para A y F).
- El JS inicial pasa de 134 a 148 KB gzip con la portada y a 152 con Hoy (máximo 250).
- Tareas de API anotadas (aparte): fecha del arreglo y plazo de KEV (`dueDate`) en el registro;
  hora y volumen de cada lectura de fuente; métrica `alerts.by_vendor`.
- Pruebas: `charts-engine.test.tsx` (fotograma quieto con movimiento reducido, fallo aislado,
  previsto y ejemplo rotulados), `devices.test.tsx` (modelos válidos, proyección dentro de su
  caja, el tipo solo desde la categoría) y la prueba de humo a 390 px.

## Enmienda 2026-11-29: la capa visual se reconstruye desde la demo aprobada (VS-FRONT-5)

**Decisión de Juan.** Las piezas de VS-FRONT-4 no se parecían a la demo de estilo aprobada. La capa
visual (gráficos, escenas 3D, objetos de equipo y maquetación) **se reescribe a partir del código de
la demo**, traducido a la estructura del portal. No se adaptan los componentes anteriores: lo que
deja de usarse se borra en el mismo tramo, con sus tests y sus dependencias. Se mantienen `api/`,
`lib/`, `hooks/`, `fixtures/`, rutas, tests de datos y accesibilidad, CI, presupuestos y Lighthouse.

Lo que deja el tramo 1 como base común:

- **Paleta y tipografía:** las de ADR-0023, enmienda 2026-11-29.
- **Motor three directo, sin React Three Fiber** (`web/src/three/`). Porta el motor de escenas de la
  demo:
  - cámara isométrica ortográfica o en perspectiva, con el mismo encuadre (`fit`, `minH`);
  - objetos de trazo fino (`EdgesGeometry` + `LineSegments`, contornos compartidos);
  - rótulos HTML colocados con `project()`, siempre con `textContent`.

  Mantiene las garantías del portal:
  - un solo bucle, solo para la escena visible y nunca con la pestaña oculta;
  - 30 fps y DPR de 2 como mucho;
  - con movimiento reducido, un fotograma quieto y completo;
  - colores de `tokens.css`, releídos al cambiar el tema;
  - una escena que falla se para sola y lo dice en su recuadro.

  Quien use `Stage3D` se carga con `lazy()`. El presupuesto falla si three aparece en el JS inicial.
- **Brillo y estela** para canvas 2D (`charts/fx.ts`). `shadowBlur` solo en los puntos de nivel,
  nunca en la nube. Lleva también el azar con semilla y la curva de entrada de la demo.
- **«simulado»** (`components/Simulated.tsx` y `ChartFrame status="simulated"`): si la API no da un
  dato, el gráfico sale con el comportamiento de la demo y ese rótulo, nunca vacío ni como
  «previsto».
- **Clases de escena** (`theme/scene.css`): recuadro, rótulos, cifra grande, detalle y tipografía de
  sección de la demo, sin valores propios.

**Pesos y presupuestos** (aprobados por Juan, medidos con `npm run budget`). three directo con las
25 clases que usa la demo pesa 129,9 KB gzip; con R3F son 233,9.

| Bloque | Máximo | Medido en el tramo 1 |
|---|---|---|
| JS inicial | 250 KB gzip | 152,8 |
| Portada 3D (`src/home/Scenes3D.tsx`, diferido) | 160 KB gzip | aún no existe (tramo 2) |
| En vivo, three incluido | 175 KB gzip | 18,9 |
| Fuentes (woff2 latino) | 60 KB | 51,3 |
| Escena R3F de Hoy (sale en el tramo 3 con R3F y drei) | 400 KB gzip | 240,1 |

Sustituye, en lo que contradiga, a «Peso de three.js en En vivo» y a la alternativa descartada
«three.js / R3F para los objetos de las tarjetas». Las miniaturas de las tarjetas se pintan una vez a
imagen con un único renderizador, como en la demo: no hay un contexto WebGL por tarjeta.

Pruebas: `tokens.test.ts` (paleta) y `three-stage.test.tsx` (bucle, movimiento reducido, fallo
aislado, sin WebGL, rótulos como texto y brillo que no se queda puesto).

### Tramos 2 y 3 (2026-11-29): portada y Hoy desde el contrato del documento del día

- **Un solo número del día.** `web/src/lib/day.ts` saca de `/v1/today/flow.json` todo lo que
  enseñan la portada y Hoy:
  - el total, de `counts.ingested`;
  - «piden actuar», de `discard_counts.alerted`;
  - los desgloses, de `discard_counts` y `device_type_counts`;
  - las alertas, de `cves[]`.

  Nunca se cuenta la lista, que puede ir recortada, y nunca se mezcla con las métricas.
  `same-number.test.tsx` comprueba que portada, Hoy y En vivo enseñan las mismas cifras con el
  mismo documento.
- **Campos 1.1.0 opcionales** (contrato `docs/feed/today-flow-1.x.md`). Si un campo falta o se sale
  del contrato, cuenta como ausente, y la pieza sale con la densidad de la demo y el rótulo
  «simulado» que dice qué falta.
- **Sin documento del día:**
  - la portada es entera simulada y lo dice arriba;
  - Hoy sigue enseñando las alertas del feed de alertas, porque son hechos firmados y no se
    esconden, y rotula como simuladas F y L.
- **Firma.** La portada comprueba la firma del documento del día en el navegador
  (`lib/verify.ts`: WebCrypto, JWS separado ES256, RFC 7797) con la clave de `keys.json`. Dice al
  lado que la comprobación fuerte es fijar la huella fuera del origen (`docs/feed/keys.md`).
- **Piezas portadas:**
  - **Escenas three**: el plano de equipos, la tubería, el globo (concepto) y las columnas de 30
    días, en `home/Scenes3D.tsx`.
  - **Objetos de trazo fino y miniaturas**: en `three/objects.ts` y `three/thumbs.ts`.
  - **Canvas**: A, I, H y L.
  - **HTML**: F.
  - **Accesibilidad**: cada una lleva su tabla «Ver los datos» o su texto, `aria-hidden` en los
    lienzos y su fotograma quieto.
- **Salen:**
  - de la portada: el plano SVG, el río y la nube anteriores, «N de M» y `lib/home.ts`;
  - de Hoy: el embudo R3F, H, L, los iconos SVG de equipos y `lib/funnel.ts`.

| Bloque | Máximo | Medido en el tramo 3 |
|---|---|---|
| JS inicial | 250 KB gzip | 158,6 |
| Portada 3D (three incluido) | 160 KB gzip | 139,3 |
| En vivo | 175 KB gzip | 20,0 |
| Fuentes | 60 KB | 51,3 |
