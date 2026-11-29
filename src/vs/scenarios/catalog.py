"""Carga del catálogo `eval/scenarios/*.yaml` y comprobaciones que no dependen del esquema.

El esquema (`eval/scenarios/schema/scenario-1.json`) lo valida el test con `jsonschema`; aquí
solo se comprueba lo que un JSON Schema no puede decir: que el `id` es el nombre del fichero, que
no se repite y que un escenario `ready` tiene todos sus fixtures en disco.

Estados:
- `ready`: hechos congelados en el repo; el runner y los tests lo ejecutan.
- `pending_capture`: el escenario está definido (CVE, motivo, lo esperado y las URL que hay que
  congelar), pero sus fixtures aún no se han capturado. Cuenta como hueco en la matriz y los tests
  lo saltan diciendo por qué. No es un escenario real hasta que pase a `ready`.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_DIR = ROOT / "eval" / "scenarios"
SCHEMA_PATH = DEFAULT_DIR / "schema" / "scenario-1.json"
SCHEMA_VERSION = 1
READY = "ready"
PENDING = "pending_capture"


@dataclass(frozen=True)
class Scenario:
    id: str
    doc: Mapping[str, Any]
    path: Path

    @property
    def cve(self) -> str | None:
        return self.doc.get("cve")

    @property
    def status(self) -> str:
        return str(self.doc["status"])

    @property
    def ready(self) -> bool:
        return self.status == READY

    @property
    def category(self) -> str:
        return str(self.doc["category"])

    @property
    def expect(self) -> Mapping[str, Any]:
        return self.doc.get("expect") or {}

    @property
    def covers(self) -> Mapping[str, list[str]]:
        return self.doc.get("covers") or {}

    @property
    def driver(self) -> str:
        return str(self.doc.get("driver", "facts"))


def load_scenarios(directory: Path = DEFAULT_DIR) -> list[Scenario]:
    out = []
    for path in sorted(directory.glob("*.yaml")):
        doc = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        sid = str(doc.get("id", ""))
        if sid != path.stem:
            raise ValueError(f"{path.name}: el id {sid!r} no es el nombre del fichero")
        out.append(Scenario(sid, doc, path))
    ids = [s.id for s in out]
    if len(ids) != len(set(ids)):
        raise ValueError("ids de escenario repetidos")
    return out


def missing_fixtures(scn: Scenario, root: Path = ROOT) -> list[str]:
    """Fixtures que nombra el escenario y no están en disco."""
    out = []
    for fact in scn.doc.get("facts") or []:
        fixture = fact.get("fixture")
        if fixture and not (root / fixture).is_file():
            out.append(str(fixture))
    return out
