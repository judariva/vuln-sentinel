# vuln-sentinel

**vuln-sentinel reviews published CVEs and flags those needing attention first.** It gives priority to exploited vulnerabilities (CISA KEV, SSVC) and public exploits affecting internet-facing products. Each record links to the evidence and gives the fixed version when the source provides one. The feed is free, signed with ES256 and uses OSV format. Apache-2.0 code.

| Last 30 days (2026-10-30 to 2026-11-29) | |
|---|---|
| CVEs published | 16,006 |
| CVSS 7 or higher | 7,785 |
| In CISA KEV (known exploited) | 29 |
| In KEV with a medium CVSS (4–6.9) | 5 of 29 |

Source: cvelistV5 and KEV catalog 2026.11.27, measured on 2026-11-29
([method](docs/copy/01-portada.md#cifras-fijas-de-esta-página)).

## Levels

| Level | Criteria | Suggested timeframe |
|---|---|---|
| **A · Exploited** | In CISA KEV, SSVC `exploitation = active`, or an official exploitation advisory | Today |
| **B · Public exploit** | Public exploit or PoC + serious impact (code execution, authentication bypass or arbitrary read/write) + internet-facing product | This week |
| **C · Takeover, no known exploit** | Unauthenticated remote code execution in an internet-facing product, no known public exploit | Plan |

Public rules set the level. AI can raise it with a verified citation. If AI fails, the rules' level stands.
Details: [how it works](docs/copy/03-como-funciona.md) (Spanish).

## Using the feed

| What | Path |
|---|---|
| Current alerts (A, B and C) | `/v1/feed/alerts/latest.json` |
| Changes to all CVEs, by cursor | `/v1/feed/all/changes?since=<cursor>` |
| OSV record for a CVE | `/v1/vulns/{id}.json` |
| Daily document | `/v1/today/flow.json` |
| Daily digest | `/v1/digest/{YYYY-MM-DD}.json` |
| Daily metrics | `/v1/metrics/daily.json` |
| Public key (JWKS) | `/.well-known/vuln-sentinel/keys.json` |

Every document has a `.jws` signature at the same path. Verify it using the key thumbprint in [`docs/feed/keys.md`](docs/feed/keys.md):

```sh
pip install cryptography
python3 examples/verify/verify.py \
  --expected-thumbprint <thumbprint> --max-age 30m --state state.json \
  latest.json latest.json.jws keys.json
```

Details and an openssl-only version: [`examples/verify/`](examples/verify/README.md).

## Standards

CVE Record Format 5 · CISA KEV · SSVC · CWE · CVSS 3.x and 4.0 (vector) · EPSS · OSV Schema 1.9 ·
JWS (RFC 7515, RFC 7797) · SLSA v1 · SPDX 2.3 · OWASP Top 10 for LLM Applications 2025 ·
MITRE ATLAS 5.6.0. What each is used for: [core message](docs/copy/en/00-core-message.md#standards-what-they-are-and-how-we-use-them).

## Status

Version **v0.1.x**, in private production while it's validated. Phases and evidence:
[STATE.md](STATE.md) (Spanish). Plan: [PLAN.md](PLAN.md). Decisions: [ADRs](docs/architecture/adr/).

| | Today | Next |
|---|---|---|
| Sources | cvelistV5, CISA KEV, SSVC, EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB, public PoCs | NVD, nuclei-templates, vendor advisories, CERT-EU, INCIBE-CERT (link only) |
| Feed | All CVEs and alerts, signed, OSV 1.9 | Daily snapshot; immutable hourly pages |
| Web | Today, Live, Trends, alert record, source status | Public access |
| AI | Agent and citation verifier, evaluated in CI | In production for B and C |
| Distribution | Daily digest | RSS/Atom of approved alerts |

## Run locally with Docker

With Docker and Docker Compose, no accounts or secrets:

```bash
docker compose up -d                 # PostgreSQL, migrations, jobs, API + portal
docker compose logs -f worker        # ingest → publish every 5 min; daily every hour
```

- Portal: <http://127.0.0.1:8080>. API: `http://127.0.0.1:8080/v1/feed/all/changes`.
- Real data from the open sources in `config/instance.public.yaml`. Each source's first run is its
  **baseline**: it doesn't alert. From the second cycle on, only new things alert.
- The first cycle takes longer (cvelistV5 reads the last 24 h, record by record).
- Optional: `VS_GITHUB_TOKEN=<token with no scopes> docker compose up -d` raises the GitHub rate
  limit for GHSA and nomi-sec. Without it, if the anonymous limit runs out, those sources show as
  "no data".
- Behind a TLS-inspecting proxy (`CERTIFICATE_VERIFY_FAILED` errors):
  `docker compose -f compose.yaml -f compose.ca.yaml up -d` uses the host CA store. TLS
  verification is never disabled.
- Stop: `docker compose down` (keeps data); `docker compose down -v` deletes it.

Details in [infra/README.md](infra/README.md#probar-en-local) (Spanish).

## Development

```bash
uv sync
uv run ruff check . && uv run ruff format --check .
uv run pytest
```

PostgreSQL tests (`-m db`, including the jobs smoke test, `tests/test_jobs.py`) are skipped
without `VS_TEST_DATABASE_URL`:

```bash
docker run -d --rm --name vs-pg-test -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 postgres:17
VS_TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/postgres uv run pytest
docker stop vs-pg-test
```

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Code under [Apache-2.0](LICENSE). Third-party data attributions are in [NOTICE](NOTICE).
The feed is free and the same for everyone.
