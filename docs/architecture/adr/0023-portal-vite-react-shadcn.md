---
adr: "0023"
titulo: Portal con Vite, React, Tailwind y shadcn/ui
estado: aceptado
fecha: 2026-11-26
afecta: [CMP-001, CMP-002, FLW-030, THR-016, CTL-018]
sustituye: null
---

## Contexto

ADR-0005 fija el front como SPA de React construida con Vite y servida con Workers static assets.
Falta decidir sobre qué base se construye. El portal es un consumidor más de la API pública (D10) y
no debe crecer con primitivas propias (botones, tablas, gráficas) que ya existen hechas. Todo el
repo es Apache-2.0 (ADR-0011): cada dependencia debe tener una licencia compatible.

## Decisión

Decisión de Juan (T8a):

- **Vite + React + TypeScript**, con **Tailwind** para el estilo.
- **shadcn/ui** (sobre Radix) para los componentes: se copian a `web/src/components/ui/` con su CLI
  y no se escriben primitivas propias si existen en shadcn.
- **Gráficas de shadcn** (sobre Recharts).
- Sistema visual en un solo fichero, `web/src/theme/tokens.css`: colores de A, B y C iguales en
  todo el portal, tema oscuro por defecto y claro, una sola familia tipográfica (la del sistema, sin
  descargas de terceros). `web/src/theme/tokens.ts` solo nombra las variables.
- Hosts, marca y URL base solo por `VITE_*` (ADR-0016): `VITE_API_BASE_URL` y `VITE_BRAND_NAME`.
- **Versiones exactas** en `web/package.json` (sin `^` ni `~`) y `package-lock.json` en el repo.
- Pruebas: Vitest + Testing Library (componentes) y Playwright + axe (humo de las 5 pantallas contra
  la API de T6 con fixtures, sin violaciones serious/critical).

## Versiones y licencias

Comprobadas el 2026-11-26 en el registro npm (`npm view <paquete> version license`; `version` es
la etiqueta `latest`). URL de cada paquete: `https://www.npmjs.com/package/<paquete>`.

| Paquete | Versión fijada | Licencia | Uso |
|---|---|---|---|
| react, react-dom, react-is | 19.3.1 | MIT | ejecución |
| react-router | 8.5.3 | MIT | ejecución |
| recharts | 3.11.1 | MIT | ejecución (gráficas de shadcn) |
| radix-ui | 1.8.1 | MIT | ejecución (base de shadcn/ui) |
| class-variance-authority | 0.7.1 | Apache-2.0 | ejecución (shadcn/ui) |
| clsx | 2.1.1 | MIT | ejecución (shadcn/ui) |
| tailwind-merge | 3.7.1 | MIT | ejecución (shadcn/ui) |
| lucide-react | 1.81.0 | ISC | ejecución (iconos de shadcn/ui) |
| shadcn (CLI) | 4.23.1 | MIT | solo para copiar componentes (`npx shadcn@4.23.1`); no es dependencia |
| vite | 8.3.8 | MIT | build |
| @vitejs/plugin-react | 6.3.0 | MIT | build |
| typescript | 6.0.3 | Apache-2.0 | build |
| tailwindcss, @tailwindcss/vite | 4.3.5 | MIT | build |
| tw-animate-css | 1.4.0 | MIT | build |
| vitest | 5.1.2 | MIT | tests |
| @testing-library/react | 16.3.3 | MIT | tests |
| @testing-library/dom | 10.4.2 | MIT | tests |
| @testing-library/jest-dom | 8.0.0 | MIT | tests |
| @testing-library/user-event | 14.6.13 | MIT | tests |
| jsdom | 31.0.1 | MIT | tests |
| @playwright/test | 1.65.1 | Apache-2.0 | tests |
| @axe-core/playwright, axe-core | 4.14.1 | **MPL-2.0** | tests (ver abajo) |
| eslint | 10.15.0 | MIT | lint |
| @eslint/js | 10.0.1 | MIT | lint |
| typescript-eslint | 8.74.0 | MIT | lint |
| eslint-plugin-react-hooks | 7.1.1 | MIT | lint |
| globals | 17.14.0 | MIT | lint |
| @types/react 19.3.3, @types/react-dom 19.3.0, @types/node 26.6.11 | — | MIT | tipos |

**TypeScript 6 y no 7.** La etiqueta `latest` es 7.0.2, pero `typescript-eslint` 8.74.0 declara
`typescript: '>=4.8.4 <6.1.0'` como dependencia par. Se fija 6.0.3, la última 6.x.

**axe-core (MPL-2.0).** Es copyleft débil por fichero. Solo se usa en los tests: no entra en el
build ni se distribuye con el portal, y no se modifica. La política de licencias de la ASF la pone en
la categoría B (compatible con Apache-2.0 en forma binaria):
https://www.apache.org/legal/resolved.html (leída el 2026-11-26): «Mozilla Public Licenses: MPL 1.0,
MPL 1.1, and MPL 2.0», en la lista que empieza «You may include software under the following
licenses in binary form within an Apache product if you label the inclusion appropriately (see
above):». La misma página no habla de dependencias que solo se usan en los tests.

**Node 26.13.1** en local y en la CI, y `node:26-bookworm-slim` en las dos imágenes (`react-router`
8.5.3 exige `node >=22.22.0`). Enmienda del 2026-11-30 (VS-DEPS-1): antes, Node 24.18.0. Con Node
26.13.1 pasaron `npm ci`, lint, build, presupuestos y tests, y todos los `engines` del lock admiten
la 26. `@types/node` sube con la mayor de Node (`.github/dependabot.yml`).

## Alternativas descartadas

- Primitivas propias o CSS a mano: más código que mantener y más superficie para errores de
  accesibilidad; shadcn/ui da componentes accesibles (Radix) que quedan en el repo y se pueden leer.
- Otra librería de componentes empaquetada (no copiada): el código no queda en el repo y el tema
  depende de su sistema; shadcn/ui usa variables CSS que encajan con un único fichero de tokens.
- Fuente tipográfica descargada de un CDN: añade un tercero en cada visita. Se usa la del sistema.

## Consecuencias

- Los componentes de `web/src/components/ui/` son código del repo (copiado por la CLI de shadcn):
  sus actualizaciones son un cambio revisable, no un `npm update`.
- La CLI de shadcn 4.23.1 no resolvió el alias `@/lib/utils` y escribió `import { cn } from "cn"`
  y una dependencia `cn` que nadie pidió; se corrigió a mano y se quitó la dependencia. Al añadir
  componentes hay que revisar lo que toca la CLI en `package.json`.
- La API y el portal van en orígenes distintos en producción (ADR-0016): la API necesitará CORS para
  el host del portal, o servirse bajo el mismo host. La API de T6 no envía CORS (pregunta abierta).
- Fuentes y Administración muestran datos de ejemplo, no de la API (`/admin/*` es un esqueleto que
  responde 501). Quedan marcadas como «detrás de Access».
- Las rutas del portal no empiezan, ni como cadena, por un prefijo de la API (`/v1`, `/.well-known`,
  `/admin`): en el mismo origen, o con una regla con comodín como `/admin*`, la petición iría a la
  API. Por eso la pantalla de administración vive en `/gestion` (`web/src/routes.ts` y su test).
- Los contenedores de gráficas llevan `role="img"` con su nombre: un `div` sin rol no admite
  `aria-label` (axe `aria-prohibited-attr`). Las cifras van además en tablas donde importan.
- Control nuevo: CTL-018 frente a THR-016 (enlaces del feed que no son https nunca llegan a un `href`).

## Enmienda 2026-11-28: paleta azul pizarra para todo el portal

**Decisión de Juan.** Aprueba la paleta de la referencia de Hoy (`web/design/hoy-referencia.html`,
ADR-0028) y pide que sea la de **todo** el portal, no solo la de la escena: con el gris neutro de
shadcn, Hoy parecería otra aplicación. Sigue habiendo un único fichero de valores,
`web/src/theme/tokens.css`.

Qué cambia:

- Superficies, texto, bordes y foco pasan del gris neutro al azul pizarra, en claro y en oscuro.
- Tokens nuevos: `--signal` (flujo, selección), cuatro estados de control (`--state-active`,
  `--state-blocked`, `--state-degraded`, `--state-planned`) y los de la escena isométrica.
- Las series de gráficas son una rampa de un solo tono (el azul de la señal), no cinco tonos sueltos.
- Los niveles A, B y C no cambian y siguen siendo iguales en los dos temas.

Correcciones sobre la referencia, a partir de la medición de contraste:

| Problema en la referencia | Corrección |
|---|---|
| El rojo tenía dos significados: «degradado» (`#FF6B6B` / `#C62828`) y el nivel A | El rojo es solo del nivel A. «Degradado», los errores y `--destructive` usan magenta (`#E26ACE` / `#89195D`), con trazo cortado, glifo y rótulo |
| «Bloqueó» (`#8FA8FF`) casi igual que la señal (`#7AA2FF`) | «Bloqueó» pasa a lavanda/violeta (`#DBBAFF` / `#5B199C`) |
| En claro, B (2,38:1) y C (1,33:1) no llegan a 3:1 contra la tarjeta | Los niveles se pintan siempre como relleno con la letra encima (`--level-foreground`, ≥ 5,2:1); nunca como texto ni línea fina. Se quita el trazo de color de nivel del embudo estático |
| En claro, «activo» `#138A57` (4,37:1) no llega a 4,5:1 como texto | `#225C13` (8,05:1) |
| «Previsto» gris azulado, cerca de la señal en oscuro (ΔE 13,7) | Gris neutro `#838383` (4,54:1) |

Validación con el validador de la skill dataviz (`validate_palette.js`, Machado 2009, ΔE OKLab ×100)
y con contraste WCAG, el 2026-11-28. Señal y estados con color, todos los pares:

| Tema (tarjeta) | Separación normal (peor par) | Separación CVD (peor par) | Contraste sobre la tarjeta |
|---|---|---|---|
| Oscuro (`#111B2E`) | 15,0 bloqueó↔señal: pasa (≥ 15) | 8,0 degradado↔señal (deutan): pasa (≥ 8) | todos ≥ 4,5:1 |
| Claro (`#FFFFFF`) | 15,0 degradado↔bloqueó: pasa | 8,9 degradado↔activo (deutan): pasa | todos ≥ 4,5:1 |

- Con el gris de «previsto» y los niveles A/B/C en la matriz: en oscuro pasan todos los pares; en claro
  queda **un aviso**, activo↔A (protan 7,2, en la banda 6–8). Es legal solo con codificación
  secundaria, y la tiene: el estado lleva glifo y rótulo, y el nivel, su letra.
- El validador marca «Lightness band» en los dos temas. Esa banda es para rellenos de gráfica; estos
  colores son de texto y tienen que pasar 4,5:1, lo que los saca de la banda a propósito. No aplica.
- Las rampas de gráficas pasan las cuatro comprobaciones ordinales en los dos temas.
- `web/src/test/tokens.test.ts` comprueba sobre el propio `tokens.css` los contrastes, que A, B y C no
  cambian entre temas, que el rojo de A no se usa en ningún otro token y que `--destructive` es el
  color de degradado.

## Enmienda 2026-11-29: paleta del estilo aprobado, tipografía Geist

**Decisión de Juan (VS-FRONT-5).** Sustituye a la enmienda anterior. El portal adopta la paleta y
la tipografía de la demo de estilo que aprobó: casi negro con trazo fino en oscuro, gris muy claro
en claro, y Geist. Sigue habiendo un único fichero de valores, `web/src/theme/tokens.css`. Lleva los
nombres de la demo (`--bg`, `--surface`, `--hair`, `--line`, `--fg`, `--lvl-*`, `--ok`, `--unknown`,
`--degraded`, `--signal`), y los de shadcn y del portal apuntan a ellos.

**Los niveles ya no son iguales en los dos temas.** La regla anterior no se puede mantener con esta
paleta: en claro hacen falta tonos más oscuros para llegar a 3:1. Cada tema tiene los suyos, y en los
dos se exige la misma separación entre A, B y C.

Ajuste mínimo sobre la demo (suma de ΔE OKLab ×100, buscada en OKLCH alrededor de cada color):

| Token | Demo | Portal | Por qué |
|---|---|---|---|
| B oscuro | `#F0A43A` | `#F29E27` | B↔C: 8,0 normal y 6,0 deutan (mínimos 15 y 8) |
| C oscuro | `#D8C27A` | `#C3D59F` | ídem; el dorado pálido pasa a salvia claro |
| A claro | `#C8302F` | `#CA3151` | A↔B 9,3 normal y 2,5 deutan |
| B claro | `#B35A00` | `#BF6E00` | B↔C 0,5 protan: el mismo color para un protanope |
| C claro | `#7A6A10` | `#6E6301` | ídem |
| `--unknown` claro | `#7E838C` | `#6C717A` | 3,81:1 como texto (mínimo 4,5) |

Resultado (normal / protan / deutan, ΔE OKLab ×100):

| Tema | A↔B | A↔C | B↔C |
|---|---|---|---|
| Oscuro | 17,6 / 18,2 / 11,9 | 28,6 / 28,5 / 17,4 | 15,0 / 15,7 / 11,5 |
| Claro | 15,2 / 14,6 / 8,7 | 22,0 / 9,1 / 8,1 | 15,0 / 8,1 / 13,0 |

- En claro, los niveles siguen yendo como relleno con la letra encima o como marca de 3:1 o más,
  nunca como texto suelto. La letra es `--level-foreground` (claro) sobre A y C, y
  `--level-b-foreground` (oscuro) sobre B: 4,78, 5,64 y 4,65:1. Como marca sobre el fondo, el
  peor es B con 3,57:1. En oscuro, la letra es el fondo, con 5,90:1 o más.
- Estados y señal sobre la tarjeta nueva, con el validador de la skill dataviz, todos los pares:
  - oscuro: peor par normal, bloqueó↔señal, 16,1; peor CVD, degradado↔señal, 8,5 (protan);
  - claro: peor par normal, degradado↔bloqueó, 15,0; peor CVD, degradado↔activo, 8,9 (deutan);
  - todo el texto llega a 4,5:1 o más.

  Como en la enmienda anterior, el validador marca «banda de luminosidad», que no aplica a colores
  de texto, y «suelo de croma» en el gris de «previsto», que es gris a propósito.
- Las rampas de gráficas, ahora sobre el azul de la señal nueva, pasan las cuatro comprobaciones
  ordinales en los dos temas.
- `--input` (borde de campo) llega a 3:1 o más sobre la tarjeta (WCAG 1.4.11). `--hair` y `--line`
  son decorativos.
- **Tipografía:** Geist y Geist Mono (`@fontsource-variable`, 5.3.0, OFL-1.1), alojadas en el
  build. Nada se descarga de Google Fonts en tiempo de ejecución, por la CSP y la privacidad. El
  subconjunto latino de las dos pesa 51,3 KB (presupuesto: 60).
- `web/src/test/tokens.test.ts` comprueba sobre `tokens.css`:
  - los contrastes de texto, de la letra sobre cada nivel y de cada nivel como marca;
  - la separación de A, B y C con visión normal, protan y deutan, con las mismas fórmulas que el
    validador;
  - los valores aprobados;
  - que el rojo de A no se usa en ningún otro token.

## Evidencia

- Registro npm, `npm view <paquete> version license` y `peerDependencies`, 2026-11-26.
- https://www.apache.org/legal/resolved.html, 2026-11-26 (citas arriba).
- Decisión de stack: Juan, tarea T8a de la noche del 2026-11-25.
