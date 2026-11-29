"""Hechos de un escenario: del fixture congelado a registros, con el normalizador del conector real.

Cada hecho (`facts[]` del escenario) nombra la fuente, el fichero congelado, qué entrada tomar
(`select`) y cuándo lo «vio» el monitor (`observed_at`, `baseline`). El registro sale del mismo
`normalize` que usa producción: si un conector cambia su contrato, el escenario lo nota.

El ejecutor real (`vs.sources.run`) sella `observed_at` y `baseline`; aquí los pone el escenario,
porque el reloj del escenario es simulado.

La única fuente que no es un conector es `restricted_placeholder`: un registro `restricted` **sin
datos** de la fuente de pago (solo el tipo de señal), para probar el filtro por audiencia
(ADR-0022) sin guardar nada que la licencia no permita.
"""

from __future__ import annotations

import csv
import io
import json
from collections.abc import Iterable, Mapping
from dataclasses import replace
from datetime import datetime
from pathlib import Path
from typing import Any

from vs.sources.base import LicenseClass, Record
from vs.sources.cisa_kev import CisaKevConnector
from vs.sources.cvelistv5 import CveListV5Connector
from vs.sources.epss import EpssConnector, _parse_header
from vs.sources.ghsa import GhsaConnector
from vs.sources.http import parse_ts
from vs.sources.metasploit import MetasploitConnector
from vs.sources.nomisec import NomiSecConnector, repo_signal
from vs.sources.osv import OsvConnector

PLACEHOLDER = "restricted_placeholder"
SOURCES = (
    "cvelistv5",
    "cisa_kev",
    "epss",
    "ghsa",
    "osv",
    "metasploit",
    "nomisec",
    PLACEHOLDER,
)


class FactError(ValueError):
    """El hecho no se puede cargar: fichero, selector o fuente no válidos."""


def _json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _cvelistv5(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    raw = _json(path)
    got = (raw.get("cveMetadata") or {}).get("cveId")
    if got != cve:
        raise FactError(f"{path} es de {got!r}, no de {cve}")
    return CveListV5Connector().normalize(raw)


def _cisa_kev(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    catalog = _json(path)
    want = select or cve
    items = [v for v in catalog.get("vulnerabilities") or [] if v.get("cveID") == want]
    if len(items) != 1:
        raise FactError(f"{path}: {len(items)} entradas de {want} en el catálogo")
    raw = {**items[0], "_catalog_version": catalog.get("catalogVersion")}
    return CisaKevConnector().normalize(raw)


def _epss(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    lines = path.read_text(encoding="utf-8").splitlines()
    header = _parse_header(lines[0])
    score_date = parse_ts(header["score_date"], "EPSS score_date")
    want = select or cve
    rows = [r for r in csv.DictReader(io.StringIO("\n".join(lines[1:]))) if r["cve"] == want]
    if len(rows) != 1:
        raise FactError(f"{path}: {len(rows)} filas de {want}")
    raw = {**rows[0], "_score_date": score_date, "_model": header["model_version"]}
    return EpssConnector().normalize(raw)


def _ghsa(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    items = [a for a in _json(path) if a.get("ghsa_id") == select]
    if len(items) != 1:
        raise FactError(f"{path}: {len(items)} avisos {select!r}")
    return GhsaConnector().normalize(items[0])


def _osv(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    return [r for r in OsvConnector().normalize(_json(path)) if r.cve_id == cve]


def _metasploit(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    modules = _json(path)
    if select not in modules:
        raise FactError(f"{path}: no hay módulo {select!r}")
    return [r for r in MetasploitConnector().normalize(modules[select]) if r.cve_id == cve]


def _nomisec(path: Path, select: str | None, cve: str) -> Iterable[Record]:
    items = [i for i in _json(path) if i.get("full_name") == select]
    if len(items) != 1:
        raise FactError(f"{path}: {len(items)} repositorios {select!r}")
    conn = NomiSecConnector({"inspect": False})
    # Sin inspección (`inspector=None`): sin el código del PoC, el veredicto nunca es «limpio».
    return [repo_signal(conn, cve, items[0], listed_by="nomi-sec", inspector=None)]


def _placeholder(fact: Mapping[str, Any], cve: str) -> list[Record]:
    return [
        Record(
            source=str(fact["as_source"]),
            cve_id=cve,
            kind=str(fact["kind"]),
            license_class=LicenseClass.RESTRICTED,
            licensee=str(fact["licensee"]),
            value={"placeholder": True},
        )
    ]


_LOADERS = {
    "cvelistv5": _cvelistv5,
    "cisa_kev": _cisa_kev,
    "epss": _epss,
    "ghsa": _ghsa,
    "osv": _osv,
    "metasploit": _metasploit,
    "nomisec": _nomisec,
}


def observed(fact: Mapping[str, Any]) -> datetime:
    return parse_ts(str(fact["observed_at"]), "observed_at del hecho")


def load_fact(fact: Mapping[str, Any], cve: str, root: Path) -> list[Record]:
    """Registros de un hecho, sellados con su `observed_at` y su `baseline`."""
    source = fact["source"]
    if source == PLACEHOLDER:
        records = _placeholder(fact, cve)
    else:
        loader = _LOADERS.get(source)
        if loader is None:
            raise FactError(f"fuente sin cargador: {source!r}")
        path = root / str(fact["fixture"])
        if not path.is_file():
            raise FactError(f"no existe el fixture {path}")
        records = list(loader(path, fact.get("select"), cve))
    if not records:
        raise FactError(f"el hecho {fact.get('fixture')} ({source}) no da ningún registro de {cve}")
    at = observed(fact)
    baseline = bool(fact.get("baseline", False))
    return [replace(r, observed_at=at, baseline=baseline) for r in records]
