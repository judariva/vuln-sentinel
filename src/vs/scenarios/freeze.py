"""Congela los datos de un escenario `pending_capture`: `python -m vs.scenarios.freeze <id>`.

Descarga con GET las URL de `capture` que apuntan a un dato concreto (un registro cvelistV5, el
catálogo KEV, una fila de EPSS) y las deja en `eval/scenarios/fixtures/<id>/`, con un
`MANIFEST.json` que lleva la URL, la fecha de captura y el sha256 de lo descargado. Del catálogo
KEV solo guarda la cabecera y la entrada de la CVE (`count` ajustado). Las URL que piden elegir
(deltaLog, README) no se descargan: las resuelve una persona.

No cambia el estado del escenario: pasar a `ready` exige escribir `facts` y `expect` a mano,
contra las reglas de PLAN §5, antes de ejecutar el motor (evaluación primero, ADR del brief).

Solo hosts de la lista de esta tarea; nunca se desactiva la verificación TLS (si un proxy la
rompe, `REQUESTS_CA_BUNDLE`/`SSL_CERT_FILE`).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from vs.scenarios.catalog import DEFAULT_DIR, load_scenarios
from vs.sources.http import Transport, UrllibTransport

ALLOWED_HOSTS = frozenset(
    {
        "cveawg.mitre.org",
        "www.cisa.gov",
        "api.first.org",
        "api.osv.dev",
        "raw.githubusercontent.com",
        "nvd.nist.gov",
        "services.nvd.nist.gov",
    }
)
FIXTURES = DEFAULT_DIR / "fixtures"


def _direct(url: str, cve: str | None) -> bool:
    """¿La URL es un dato concreto (se descarga) o un punto de partida (lo resuelve una persona)?"""
    if not cve:
        return False
    return cve in url or url.endswith("known_exploited_vulnerabilities.json")


def _trim_kev(body: bytes, cve: str) -> bytes:
    catalog = json.loads(body)
    items = [v for v in catalog.get("vulnerabilities") or [] if v.get("cveID") == cve]
    keep = {k: catalog[k] for k in ("title", "catalogVersion", "dateReleased") if k in catalog}
    slim = [{k: v for k, v in i.items() if k not in ("shortDescription", "notes")} for i in items]
    return json.dumps({**keep, "count": len(slim), "vulnerabilities": slim}, indent=2).encode()


def freeze(scenario_id: str, transport: Transport | None = None) -> Path:
    scn = next((s for s in load_scenarios() if s.id == scenario_id), None)
    if scn is None:
        raise SystemExit(f"no hay escenario {scenario_id!r}")
    transport = transport or UrllibTransport()
    out = FIXTURES / scn.id
    out.mkdir(parents=True, exist_ok=True)
    manifest: list[dict[str, Any]] = []
    for item in scn.doc.get("capture") or []:
        url = item["url"]
        host = urlsplit(url).hostname or ""
        entry: dict[str, Any] = {"url": url, "what": item["what"], "source": item.get("source")}
        if host not in ALLOWED_HOSTS:
            entry["skipped"] = f"host fuera de la lista de la tarea: {host}"
        elif not _direct(url, scn.cve):
            entry["skipped"] = "punto de partida: lo resuelve una persona"
        else:
            resp = transport.get(url)
            if resp.status != 200:
                entry["skipped"] = f"HTTP {resp.status}"
            else:
                body = resp.body
                name = f"{item.get('source') or 'data'}.json"
                if url.endswith("known_exploited_vulnerabilities.json"):
                    body = _trim_kev(body, str(scn.cve))
                    name = "cisa_kev.json"
                (out / name).write_bytes(body)
                entry.update(
                    file=str((out / name).relative_to(DEFAULT_DIR.parents[1])),
                    sha256=hashlib.sha256(resp.body).hexdigest(),
                )
        entry["captured_at"] = datetime.now(UTC).date().isoformat()
        manifest.append(entry)
    (out / "MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return out


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m vs.scenarios.freeze", description=__doc__)
    p.add_argument("scenario", help="id de un escenario pending_capture")
    args = p.parse_args(argv)
    path = freeze(args.scenario)
    sys.stdout.write(f"{path}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
