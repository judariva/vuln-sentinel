"""CNA de fabricante (`config/vendor-cnas.yaml`, VS-RULES-1): quién puede dar E4 por referencia.

Una referencia del registro CVE etiquetada `exploit` solo cuenta para E4 si la pone el fabricante
del producto: el CNA está en la lista y todos los `vendor` afectados del registro son suyos. Los CNA
de investigación (VulnCheck, VulDB, WPScan) etiquetan casi todo lo que publican y MITRE no es
fabricante: están en `excluded` y no pueden aparecer en `cnas`.
"""

from __future__ import annotations

import os
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[3]
FILE_NAME = "vendor-cnas.yaml"


def _key(text: object) -> str:
    return " ".join(str(text or "").split()).casefold()


def default_path() -> Path:
    """`vendor-cnas.yaml` en `VS_CONFIG_DIR` (como `vs.jobs.settings`) o en `config/` del repo."""
    base = os.environ.get("VS_CONFIG_DIR", "").strip()
    return (Path(base) if base else ROOT / "config") / FILE_NAME


@dataclass(frozen=True)
class VendorCnas:
    vendors_by_cna: Mapping[str, frozenset[str]]
    excluded: frozenset[str]

    def owns(self, short_name: object, vendors: Iterable[object]) -> bool:
        """¿El CNA es de fabricante y todos los `vendor` del registro son suyos?"""
        cna = _key(short_name)
        if not cna or cna in self.excluded or cna not in self.vendors_by_cna:
            return False
        seen = [_key(v) for v in vendors]
        return bool(seen) and all(v and v in self.vendors_by_cna[cna] for v in seen)


def parse(doc: Mapping[str, Any]) -> VendorCnas:
    excluded = frozenset(_key(e["short_name"]) for e in doc.get("excluded") or [])
    out: dict[str, frozenset[str]] = {}
    for item in doc.get("cnas") or []:
        name = _key(item.get("short_name"))
        vendors = frozenset(_key(v) for v in item.get("vendors") or [] if _key(v))
        if not name or not vendors:
            raise ValueError(f"vendor-cnas: entrada sin short_name o sin vendors: {item!r}")
        if name in excluded:
            raise ValueError(f"vendor-cnas: {name!r} está excluido y no puede ser de fabricante")
        if name in out:
            raise ValueError(f"vendor-cnas: {name!r} repetido")
        out[name] = vendors
    return VendorCnas(out, excluded)


def load(path: Path | None = None) -> VendorCnas:
    path = path or default_path()
    return parse(yaml.safe_load(path.read_text(encoding="utf-8")) or {})
