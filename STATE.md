# Estado · vuln-sentinel

Actualizado: 2026-12-18.

## Fase actual: F1b en vivo, privado; siguiente, verificación en vivo de F2 y F3

El núcleo (F1a) está hecho y desplegado en Azure por la plataforma, por digest (ADR-0025). El
despliegue es **privado**, con acceso autenticado, para probar (P-16). El portal lo sirve la propia
imagen, en el mismo origen que la API (ADR-0027). Última versión: **v0.1.6** (2026-11-28).

Lo que dice «según la sesión directora» lo comprobó la sesión directora el 2026-11-28; esta sesión
solo comprobó el repo.

## 2026-12-17/18 · cierre de la revisión de seguridad y capa de presentación

- **Revisión de seguridad cerrada**: R1–R10 arreglados, cada uno con su test (PR #99, #102, #105). Activar
  `require_on_read` (R10) y la configuración de Access es del gate de plataforma.
- **Portal**: paquetes P1–P6 y P0 fase 1 fusionados (#103, #104, #106–#112): Inicio en cuatro secciones,
  Hoy, Alertas y ficha, En vivo, Transparencia y Tendencias con métricas de consenso («X de N altas en
  CISA KEV», retiradas aparte), vocabulario único y catálogos de textos al día. P0 fase 2 (Inicio y
  ficha) en curso. Siguiente versión: un solo estilo de gráficos.
- **CI**: Lighthouse calibra la CPU por `benchmarkIndex` (mediana de tres lecturas; suelo 3× móvil,
  1× escritorio); los umbrales no cambian.
- **Regla 9**: la sesión directora fusiona tras verificar y con `ci-ok` en verde.
- **Despliegue (18-12)**: la plataforma desplegó `main` `707e833` por digest (apply con aprobación de Juan,
  0 añadidos, 6 cambiados, 0 destruidos). Antes corría `4f93777` (13-12, entrega continua de la plataforma),
  no v0.1.6.
- **R10 corregido (#115)**: el flag no se podía activar y, activado, solo protegía `changes`. Ahora se
  configura por entorno y por la variable `access` del módulo, y protege toda lectura de `/v1/`. Apagado;
  activarlo pide tag del módulo, vendorizarlo y un plan nuevo.

## Fases

| Fase | Estado | Evidencia |
|---|---|---|
| F0 · arranque | **Hecho** | `docs/journey/F0-arranque.md`; `.github/workflows/ci.yml` |
| Repo | **Hecho. Público** | `gh repo view` → `PUBLIC` (2026-11-28). `main` protegido con los checks test, web, infra y lighthouse: según la sesión directora (esta sesión no lo comprobó) |
| F1a-0 · listas | **Hecho** | PR #3; `config/exposed-products.yaml`, `config/trusted-exploit-authors.yaml`, `src/vs/lists/` |
| F1a · núcleo | **Hecho**, salvo el conector de nginx.org (no existe en `src/vs/sources/`) | `tests/test_nginx2root_reconstruction.py`, `docs/journey/nginx2root-reconstruccion.md`; v0.1.0 (2026-11-26) |
| F1b · resto y en vivo | **Parcial** | Ingesta de 8 fuentes: cvelistV5, CISA KEV, EPSS, GHSA, OSV, Metasploit, Exploit-DB y nomi-sec (`src/vs/sources/__init__.py`; la búsqueda de GitHub solo para candidatos). Que corren en vivo: según la sesión directora. Portal con 5 pantallas (`web/src/pages/`), en la imagen desde v0.1.4. Faltan NVD, nuclei, fabricantes y CERT. 72 h sin UNKNOWN no explicados: SIN VERIFICAR |
| F2 · IA | **Parcial**: código y evaluación con modelo simulado | `src/vs/agent/`, `src/vs/jobs/investigate.py`, `eval/cases/` (18 casos), paso de CI `vs.agent.eval --model fake`. VS-EVAL-1 (rama `feat/eval-escenarios-reales`, sin fusionar): catálogo de escenarios reales `eval/scenarios/` (44 definidos: 26 con datos congelados, 18 pendientes de captura por falta de red en la sesión), matriz `eval/COVERAGE.md` y plan de G-6 en `docs/eval/G-6-plan.md`. Con el modelo real en vivo: pendiente (G-6) |
| F3 · vigilancia | **Parcial**: latido y vigilante externo | `src/vs/heartbeat/`, `src/vs/watchdog.py`, `.github/workflows/watchdog.yml`, `tests/test_heartbeat.py`, `tests/test_watchdog.py`. VS-OBS-1 (rama `feat/obs-latido-vigilante`, sin fusionar): latido en cada ejecución de cada job, stream sin nombre por defecto, columnas = contrato v1 de la plataforma, vigilante en modo privado (W-1). Reglas de Sentinel, `SentinelHealth` y presupuesto (G-7…G-9): de la plataforma, SIN VERIFICAR. Comprobación de producción diaria (VS-CLOSE-1, B3/B4): `src/vs/prodcheck.py`, `tests/test_prodcheck.py`, `.github/workflows/prodcheck.yml` (saltado hasta tener service token de Access y `vars.VS_PRODCHECK_ENABLED`), `docs/ci/prodcheck.md` |
| F4 · publicación | **Parcial**: solo el resumen | `src/vs/api/digest.py`, `src/vs/jobs/daily.py`. **No existen** `/v1/social.atom`, `SocialPublisher` (`src/vs/publish/` solo tiene `__init__.py`) ni `examples/teams-consumer/` versionado. La cola de aprobación solo tiene la pantalla |
| F4b · donaciones | **Sin empezar** (solo interruptor y tablas) | `config/donations.example.yaml`; `cost_daily` y `donation_received` en `src/vs/model/schema.py` |
| F5 · arquitectura | **Sin empezar** | `docs/architecture/architecture.yaml` y `tests/test_architecture_ids.py` existen desde F0; el paquete completo, no |

## Versiones

| Versión | Fecha | Qué |
|---|---|---|
| v0.1.0 | 2026-11-26 | Primera versión de punta a punta (PR #4) |
| v0.1.1 | 2026-11-27 | Módulo alineado con la plataforma (PR #7) |
| v0.1.2 | 2026-11-27 | El módulo no declara el endpoint privado de PostgreSQL (PR #8) |
| v0.1.3 | 2026-11-27 | Runtime en Azure sin SDK (PR #10) |
| v0.1.4 | 2026-11-27 | Portal en la imagen, mismo origen (PR #11); ingress desde CIDR privados (PR #12); API con rol de solo lectura (PR #14); ADR-0026 aceptado (PR #13) |
| v0.1.5 | 2026-11-28 | ADR-0026 (a): firma `publish` y la API sirve lo firmado (PR #15) |
| v0.1.6 | 2026-11-28 | Portal con `credentials: same-origin` (PR #19) |

## Decisiones del 2026-11-28 (PLAN, «Decisiones de Juan»)

- **P-16**: de momento no es público. Lo público de §10 y §12 queda diferido.
- **P-17**: el front lo sirve la imagen (ADR-0027; ADR-0005 sustituido en ese punto).
- **P-18**: en todo manda la plataforma. G-10, la parte de Cloudflare de G-17 y el token de R2 de
  G-15, bloqueados y a rediseñar. G-2 sustituido por ADR-0025. G-12 ya no aplica.

## Pendiente

1. Verificación en vivo de F2 (agente con el modelo real) y F3 (latido en Sentinel, incidente
   provocado, vigilante externo provocado). Otra sesión.
2. J-10: el modo privado del vigilante (W-1) está en código; falta configurar en el repo
   `VS_WATCHDOG_MODE` y los secretos `VS_FEED_BASE_URL` y `VS_WATCHDOG_LOGIN_HOST`, y pasar al
   módulo `heartbeat` con el stream que da la plataforma (PLAN §11).
3. Juan prueba el portal y apunta mejoras.
4. Estabilidad del borde y etiqueta **v1.0.0** tras al menos 7 días estable.
5. J-9: rediseñar lo bloqueado por P-18 (páginas selladas y snapshot de ADR-0019, purga de caché,
   coste de Cloudflare).
6. Después: F4, F4b y F5. En F1b quedan NVD, nuclei, fabricantes y CERT; en F1a, nginx.org.
7. ADR en estado «propuesto» que ya están en uso (0001–0003, 0007, 0008, 0010, 0012–0014, 0022,
   0025): revisarlos y aceptarlos o no.
8. `CLAUDE.md`, regla 9, habla todavía de un repo privado sin protección de rama.
9. Capturar los 18 escenarios pendientes (`python -m vs.scenarios.freeze <id>`, necesita red) y
   decidir Q-1, Q-2 y Q-3 de `eval/COVERAGE.md`.

## Siguiente

Verificación en vivo de F2 y F3, en una sesión nueva.

La búsqueda de fugas de cada push se registra en `local/` (informe de la sesión), no aquí.
