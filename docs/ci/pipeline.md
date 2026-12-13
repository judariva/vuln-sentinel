# Pipeline de CI

Cómo se valida un cambio antes de llegar a `main` (VS-CI-1). Los workflows están en
`.github/workflows/`; las rutas, en `.github/scripts/ci-changes.sh`.

## Una sola comprobación obligatoria: `ci-ok`

`ci-ok` espera a todos los jobs de `ci.yml` y:

- falla si alguno ha fallado o se ha cancelado;
- acepta los jobs **saltados** por sus rutas;
- exige que `changes`, `infra`, `test`, `secretos` y `lighthouse` hayan pasado, porque corren
  siempre (`lighthouse` es el agregado de la matriz y pasa si la matriz se salta). `image` entra
  como los demás filtrados: si corre, tiene que pasar.

Así, un PR solo de documentación no espera a Lighthouse, y un fallo en cualquier job bloquea.

## Qué dispara qué

En un **PR** se mira lo que cambia el PR (el commit de fusión contra su base). En **`main`**, en la
**cola de fusión**, **cada noche** (03:17 UTC) y **a mano**, corre todo.

| Ruta cambiada | `terraform` | `web` | `lighthouse` | `image` |
|---|:-:|:-:|:-:|:-:|
| `.github/workflows/ci.yml`, `.github/scripts/**` | sí | sí | sí | sí |
| `infra/terraform/**` | sí | | | |
| `Dockerfile`, `infra/compose/**` | | | | sí |
| `web/package.json`, `web/package-lock.json` | | sí | sí | sí |
| resto de `web/**` | | sí | sí | |
| `pyproject.toml`, `uv.lock` | | sí | sí | sí |
| `src/vs/api/**`, `tests/portal_fixture.py` | | sí | sí | |
| `schema/**` (el build del portal genera la referencia de la API) | | sí | sí | |
| resto de `src/**`, `tests/**`, `config/**` | | sí | | |
| cualquier otra (`docs/**`, `*.md`, otros workflows…) | | | | |

`image` construye las dos imágenes (`Dockerfile` e `infra/compose/Dockerfile`) **sin publicarlas** y
les pasa la prueba de humo de `images.yml`: importa la API y las migraciones sin red y comprueba que
no corre como root. Sin secretos ni login en ningún registro; solo `contents: read`. Así un cambio de
base o de dependencias falla en el PR y no al fusionar en `main`.

Corren **siempre**, cambie lo que cambie:

| Job | Qué hace | Por qué siempre |
|---|---|---|
| `changes` | decide las rutas | — |
| `infra` | actionlint y zizmor sobre los workflows | 15 s; un workflow roto no se ve en las rutas |
| `test` | ruff, pytest (con PostgreSQL) y la evaluación del agente | los tests leen `docs/`, `web/`, `.github/`, `Dockerfile` |
| `secretos` | gitleaks sobre todo el historial | un secreto puede entrar por cualquier ruta |
| `dependency-review` | dependencias nuevas con vulnerabilidades (solo PR) | 10 s |

La razón de que el backend no dispare Lighthouse: el backend solo llega al portal a través de los
fixtures, y eso ya lo cubren la prueba de humo y axe (`web`). `main` y la ejecución nocturna vuelven
a medir todas las pantallas con la mediana de 3.

## Lighthouse

Una pantalla por job (8 en paralelo), móvil y escritorio en cada una, con los **mismos umbrales**
(`THRESHOLDS` en `web/scripts/lighthouse.mjs`) en todos los casos.

| Evento | Pasadas | Si no llega al umbral | Hoy con escena forzada (dato) | Tope por pantalla |
|---|---|---|---|---|
| PR, cola de fusión | 1 | completa hasta 3, vale la mediana y, si falla, para ahí | no | 10 min |
| `main`, noche, a mano | mediana de 3 | sigue y mide todo | sí | 20 min |

Cada pasada tiene además un tope de 90 s (`VS_PERF_PASS_TIMEOUT_S`): una página que nunca se
queda quieta falla con su nombre, en vez de agotar el job. Medido en CI el 29-11: una pasada normal
tarda unos 11 s y la más lenta que pasa (`en-vivo`), unos 54 s. Es un criterio nuevo y estricto a
propósito (fail-closed): antes, una página así colgaba el job hasta los 30 min.

Por qué basta una pasada en PR (medido el 29-11):

- **En el mismo runner**, la diferencia entre la peor y la mejor de 3 pasadas fue como mucho de 5
  puntos (`en-vivo` móvil en `main`, 92/97/97) y casi siempre de 0 a 1.
- **Entre runners** varía más: `metricas` móvil dio 86 en un runner lento (benchmarkIndex 2152) y 93
  en otro (2946), con umbral 85. Eso afecta igual a la mediana de 3, que también se mide en un solo
  runner.
- Si una pasada única cae por debajo, se confirma con la mediana de 3 en el mismo runner: es el
  criterio de `main`, con el mismo umbral. El riesgo que queda es un falso verde (una pasada por
  encima con la mediana por debajo), que exige una dispersión que cruce el umbral; `main` y la
  noche lo vuelven a medir con la mediana de 3. No se propone margen ni se baja ningún umbral.

## Otros workflows

| Workflow | Cuándo | Qué hace |
|---|---|---|
| `codeql.yml` | PR, cola, `main`, semanal | CodeQL de Python, JS/TS y Actions, a Code scanning |
| `scorecard.yml` | `main`, semanal, cambio de protección | OpenSSF Scorecard, a Code scanning y como artefacto |
| `images.yml` | `main`, a mano | imagen en GHCR por digest, SBOM y procedencia SLSA firmados |
| `watchdog.yml` | cada 30 min | vigilante externo del feed |

## Reglas de los workflows

- `permissions: contents: read` en el workflow y permisos mínimos por job, con un comentario si
  escriben.
- Acciones fijadas por SHA con la etiqueta en un comentario (lo comprueba
  `tests/test_infra.py`). Binarios (terraform, tflint, gitleaks) por versión y sha256.
- `persist-credentials: false` en todos los checkout.
- Nada de `pull_request_target`. Ningún dato del PR dentro de `run:`: pasa por `env:`.
- `concurrency` cancela la ejecución anterior de un PR; en `main` nunca se cancela nada.
- Cachés: npm (`setup-node`), uv (`setup-uv`, una clave por job con `cache-suffix`) y los
  navegadores de Playwright (clave con su versión). No hay cachés en `images.yml`, que publica.
