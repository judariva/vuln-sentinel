# Portal (CMP-001)

SPA de Vite + React + TypeScript sobre shadcn/ui y sus gráficas (ADR-0005, ADR-0023). Es un
consumidor más de la API pública (D10): solo `GET`, sin credenciales.

## Pantallas

| Ruta | Pantalla | Datos |
|---|---|---|
| `/` | Inicio (ADR-0030) | `/v1/today/flow.json`; sin él, las alertas del feed (`/v1/feed/alerts/changes`, `latest.json`) y su registro `/v1/vulns/{id}.json`. Series de 30 días: `/v1/metrics/daily.json`, solo días con dato. `?ejemplo`: datos de ejemplo rotulados |
| `/hoy` | Hoy | `/v1/today/flow.json`; sin él, `/v1/feed/alerts/changes` y `/v1/feed/alerts/latest.json` |
| `/en-vivo` | En vivo (ADR-0028), con la sección Fuentes (`#fuentes`; `/fuentes` redirige, VS-NAV-1) | `/v1/today/flow.json`, la cabeza de `/v1/feed/all/changes` y las alertas del día. `?ejemplo` (la sección Fuentes no consulta la API y lo dice) |
| `/alertas` | Alertas | `/v1/feed/alerts/latest.json` (y su `.jws`) |
| `/alertas/:id` | Ficha de alerta | `/v1/vulns/{id}.json` (y su `.jws`) |
| `/tendencias` | Tendencias (ADR-0030) | `/v1/metrics/daily.json` (30 días y el año que acaba el mismo día) y `/v1/today/flow.json`. `?ejemplo` |
| `/transparencia` | Transparencia (antes Métricas; `/metricas` redirige) | `/v1/metrics/daily.json` (nombres en `src/api/metrics.ts`) |
| `/como-funciona` | Cómo funciona | solo texto |
| `/docs` | Documentación (VS-NAV-1): en preparación; enlaza a lo que ya existe | ninguno |
| `/gestion` | Administración: **solo en desarrollo** (`import.meta.env.DEV`); el build público no la monta | datos de ejemplo |

Menú en 3 bloques (VS-NAV-1): **Producto** (Cómo funciona · En vivo · Transparencia) · **Panel
ejecutivo** (Hoy · Alertas · Tendencias) · **Para equipos técnicos** (Documentación); la marca lleva a
Inicio. En móvil, detrás del botón «Menú». Pie: los tres bloques (Inicio en Producto; Feed y API en el
técnico) y, aparte, Claves de firma y Código (este, solo con `VITE_REPO_URL`). Cada página abre con su
pregunta bajo el H1 y cada ruta tiene su título (`titleFor` en `src/routes.ts`). En inglés, las mismas
rutas bajo `/en/`.

Gráficos vivos (ADR-0030): motor común en `src/charts/` (canvas 2D, solo anima en pantalla, quieto con
`prefers-reduced-motion`, un fallo no tumba los demás) y objetos de trazo por tipo de equipo en
`src/devices/` (SVG, sin three.js). Cada gráfico dice qué datos usa y de qué vía de la API salen.

Movimiento y 3D (ADR-0024): Motion, Magic UI (`src/components/magicui/`) y la escena del embudo
(`src/components/funnel/`), que se carga aparte y sola, después de `load` y con el navegador libre
(T8c). Con `prefers-reduced-motion`, sin WebGL o con WebGL por software (sin GPU: SwiftShader,
llvmpipe…), SVG estático con las mismas cifras (T8d). La escena se monta por fases y va a 30 fps; en
pantallas pequeñas o con ≤ 4 núcleos dibuja menos partículas. `?escena=forzar` la carga sin GPU: es
un parámetro de prueba (Playwright, Lighthouse), sin enlace en el portal.

## Configuración

Solo variables `VITE_*` (ADR-0016); ver `env.example`. Colores, temas y tipografía: solo en
`src/theme/tokens.css`.

## Comandos

```bash
npm ci
npm run lint        # eslint + tsc
npm run build
npm test            # Vitest + Testing Library
npx playwright install chromium   # una vez (en Linux puede pedir --with-deps)
npm run test:smoke  # build + API de T6 con fixtures (uv run) + 5 pantallas + axe
npm run budget      # tras el build: JS inicial <= 250 KB y bloque 3D <= 400 KB (gzip)
npm run perf        # tras el build: Lighthouse (móvil y escritorio, mediana de 3, umbrales de ADR-0024)
                    # en las 5 pantallas; en local solo orienta, el juez es el job `lighthouse` de CI.
                    # Añade Hoy móvil con la escena forzada, solo como dato (sin umbral)
npm run shots       # capturas con el fixture de volumen (--volume 240), en ../local/tmp/shots,
                    # oscuro y claro, 1280 y 390 px (VS_SHOTS_ONLY, VS_SHOTS_MOTION: ver e2e/shots.spec.ts)
```

La prueba de humo arranca `uv run python -m tests.portal_fixture` desde la raíz del repo: sirve en
`127.0.0.1` la API con fixtures y el build en el mismo origen.
