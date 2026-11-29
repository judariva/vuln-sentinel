# vuln-sentinel

**Feed gratuito y firmado de vulnerabilidades priorizadas por explotación real.** Revisa cada CVE
publicada y destaca las que hay que revisar primero: las explotadas (CISA KEV, SSVC) y las que
tienen un exploit público en productos expuestos a Internet. Cada registro lleva la evidencia y,
cuando la fuente la da, la versión corregida. Formato OSV, firma ES256, código Apache-2.0.

| Últimos 30 días (30-10 a 29-11-2026) | |
|---|---|
| CVE publicadas | 16.006 |
| Con CVSS 7 o más | 7.785 |
| En CISA KEV (explotación conocida) | 29 |
| En KEV con CVSS medio (4–6,9) | 5 de 29 |

Fuente: cvelistV5 y catálogo KEV 2026.11.27, medido el 29-11-2026
([método](docs/copy/01-portada.md#cifras-fijas-de-esta-página)).

## Niveles

| Nivel | Criterio | Plazo que proponemos |
|---|---|---|
| **A · Explotada** | En CISA KEV, SSVC `exploitation = active` o aviso oficial de explotación | Hoy |
| **B · Exploit público** | Exploit o PoC público + impacto grave (ejecución de código, salto de autenticación o lectura/escritura arbitraria) + producto expuesto a Internet | Esta semana |
| **C · Toma de control sin exploit** | Ejecución remota de código sin credenciales en un producto expuesto a Internet, sin exploit público conocido | Planificar |

Las reglas, deterministas y públicas, fijan el nivel. La IA solo puede subirlo, con evidencia
comprobada; nunca bajarlo.
Detalle: [cómo funciona](docs/copy/03-como-funciona.md).

## Usar el feed

| Qué | Ruta |
|---|---|
| Alertas vigentes (A, B y C) | `/v1/feed/alerts/latest.json` |
| Cambios de todas las CVE, por cursor | `/v1/feed/all/changes?since=<cursor>` |
| Registro OSV de una CVE | `/v1/vulns/{id}.json` |
| Documento del día | `/v1/today/flow.json` |
| Resumen diario | `/v1/digest/{AAAA-MM-DD}.json` |
| Métricas diarias | `/v1/metrics/daily.json` |
| Clave pública (JWKS) | `/.well-known/vuln-sentinel/keys.json` |

Cada documento tiene su firma en la misma ruta con `.jws`. Para comprobarla, con la huella de la
clave fijada desde [`docs/feed/keys.md`](docs/feed/keys.md) y no desde el JWKS descargado:

```sh
pip install cryptography
python3 examples/verify/verify.py \
  --expected-thumbprint <huella> --max-age 30m --state estado.json \
  latest.json latest.json.jws keys.json
```

Detalle y versión con openssl: [`examples/verify/`](examples/verify/README.md).

## Estándares

CVE Record Format 5 · CISA KEV · SSVC · CWE · CVSS 3.x y 4.0 (vector) · EPSS · OSV Schema 1.9 ·
JWS (RFC 7515, RFC 7797) · SLSA v1 · SPDX 2.3 · OWASP Top 10 for LLM Applications 2025 ·
MITRE ATLAS 5.6.0. Para qué se usa cada uno: [cómo funciona](docs/copy/03-como-funciona.md#estándares).

## Estado

Versión **v0.1.x**, en producción privada mientras se valida. Fases y evidencia:
[STATE.md](STATE.md). Plan: [PLAN.md](PLAN.md). Decisiones: [ADR](docs/architecture/adr/).

| | Hoy | Próximo |
|---|---|---|
| Fuentes | cvelistV5, CISA KEV, SSVC, EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB, PoC públicos | NVD, nuclei-templates, avisos de fabricante, CERT-EU, INCIBE-CERT (solo enlace) |
| Feed | Todas las CVE y alertas, firmado, OSV 1.9 | Snapshot diario; páginas por hora inmutables |
| Web | Hoy, En vivo, Tendencias, ficha, estado de fuentes | Acceso público |
| IA | Agente y verificador de citas, evaluados en CI | En producción para B y C |
| Difusión | Resumen diario | RSS/Atom de alertas aprobadas |

## Probar en local con Docker

Con Docker y Docker Compose, sin cuentas ni secretos:

```bash
docker compose up -d                 # PostgreSQL, migraciones, jobs y API + portal
docker compose logs -f worker        # ingest → publish cada 5 min; daily cada hora
```

- Portal: <http://127.0.0.1:8080>. API: `http://127.0.0.1:8080/v1/feed/all/changes`.
- Datos reales de las fuentes abiertas de `config/instance.public.yaml`. La primera ejecución de
  cada fuente es su **carga inicial**: no alerta. Desde el segundo ciclo solo alerta lo nuevo.
- El primer ciclo tarda más (cvelistV5 lee las últimas 24 h, registro a registro).
- Opcional: `VS_GITHUB_TOKEN=<token sin permisos> docker compose up -d` sube el límite de GitHub
  para GHSA y nomi-sec. Sin él, si se agota el límite anónimo, esas fuentes salen como «sin datos».
- Detrás de un proxy TLS que reinspecciona el tráfico (fallos `CERTIFICATE_VERIFY_FAILED`):
  `docker compose -f compose.yaml -f compose.ca.yaml up -d` usa el almacén de CA del equipo. La
  verificación TLS nunca se desactiva.
- Parar: `docker compose down` (conserva los datos); `docker compose down -v` los borra.

Detalle en [infra/README.md](infra/README.md#probar-en-local).

## Desarrollo

```bash
uv sync
uv run ruff check . && uv run ruff format --check .
uv run pytest
```

Las pruebas con PostgreSQL (`-m db`, entre ellas la de humo de los jobs, `tests/test_jobs.py`) se
saltan sin `VS_TEST_DATABASE_URL`:

```bash
docker run -d --rm --name vs-pg-test -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 postgres:17
VS_TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/postgres uv run pytest
docker stop vs-pg-test
```

Contribuir: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

Código bajo [Apache-2.0](LICENSE). Las atribuciones de los datos de terceros están en [NOTICE](NOTICE).
El feed es gratuito e igual para todos.
