"""Tipo de equipo de una CVE (`device_type`) y nombres normalizados de fabricante y producto.

Solo **expone** datos para el portal (plano de equipos, gráficos L, P, G y Q): no entra en las
reglas ni en el nivel. Puro y determinista.

`device_type` es de una taxonomía cerrada (`DEVICE_TYPES`). Se decide en este orden y gana lo
primero que casa:

1. La categoría del producto expuesto (`config/exposed-products.yaml`, la misma que usan las
   reglas) → tipo, con la tabla `categories` de `config/device-types.yaml`.
2. Las reglas de `config/device-types.yaml`, en orden: CPE (prefijo
   `cpe:2.3:<part>:<vendor>:<product>` o `target_sw`), par fabricante/producto, fabricante, o un
   término como palabra entera en el nombre del producto.
3. Si nada casa, `unknown`. Se cuenta (`device_type_counts` del documento del día), no se adivina.

`normalize_name`: minúsculas, sin acentos, sin espacios repetidos y solo caracteres de una lista
fija. Los marcadores vacíos de CVE 5 (`n/a`, `unknown`…) son `None`. Así un nombre nunca es texto
libre de terceros sin forma (lista blanca de ADR-0029).
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

DEVICE_TYPES = (
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
    "unknown",
)
MAX_NAME = 64
NAME_RE = re.compile(r"[a-z0-9][a-z0-9 ._+&/,()'-]{0,63}")
_NOT_ALLOWED = re.compile(r"[^a-z0-9 ._+&/,()'-]+")
_PLACEHOLDERS = frozenset(
    {"n/a", "na", "-", "*", "unknown", "unspecified", "none", "not applicable", "null"}
)
_WORD_SPLIT = re.compile(r"[^a-z0-9]+")


def normalize_name(value: object) -> str | None:
    """Fabricante o producto normalizado, o None si no hay nombre o no cabe en la forma fija."""
    if not isinstance(value, str):
        return None
    text = unicodedata.normalize("NFKD", value)
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    text = " ".join(_NOT_ALLOWED.sub(" ", text).split())
    text = text.lstrip(" ._+&/,()'-")
    if not text or text in _PLACEHOLDERS or len(text) > MAX_NAME:
        return None
    return text if NAME_RE.fullmatch(text) else None


def _words(value: str | None) -> tuple[str, ...]:
    return tuple(w for w in _WORD_SPLIT.split((value or "").lower()) if w)


def _has_term(words: tuple[str, ...], term: tuple[str, ...]) -> bool:
    n = len(term)
    return any(words[i : i + n] == term for i in range(len(words) - n + 1))


def _cpe_parts(cpe: str) -> list[str]:
    return cpe.lower().split(":")


@dataclass(frozen=True)
class DeviceRule:
    device_type: str
    cpe: tuple[str, ...] = ()  # prefijos cpe:2.3:<part>:<vendor>:<product>
    target_sw: tuple[str, ...] = ()  # campo target_sw del CPE 2.3
    pairs: tuple[tuple[str, str], ...] = ()  # (fabricante, producto) normalizados
    vendors: tuple[str, ...] = ()  # fabricante normalizado
    terms: tuple[tuple[str, ...], ...] = ()  # palabras enteras en el producto

    def matches(self, vendors: Iterable[str], products: Iterable[str], cpes: Iterable[str]) -> bool:
        cpe_list = [c.lower() for c in cpes]
        for c in cpe_list:
            if any(c == p or c.startswith(p + ":") for p in self.cpe):
                return True
            parts = _cpe_parts(c)
            if len(parts) > 10 and parts[10] in self.target_sw:
                return True
        vendor_list, product_list = list(vendors), list(products)
        if any((v, p) in self.pairs for v in vendor_list for p in product_list):
            return True
        if any(v in self.vendors for v in vendor_list):
            return True
        return any(_has_term(_words(p), t) for p in product_list for t in self.terms)


@dataclass(frozen=True)
class DeviceTypes:
    """Tabla de `config/device-types.yaml`. La vacía da siempre `unknown`."""

    categories: Mapping[str, str] = field(default_factory=dict)
    rules: tuple[DeviceRule, ...] = ()
    version: int = 0

    def classify(
        self,
        category: str | None,
        vendors: Iterable[object] = (),
        products: Iterable[object] = (),
        cpes: Iterable[object] = (),
    ) -> str:
        if category and category in self.categories:
            return self.categories[category]
        vs = [n for n in (normalize_name(v) for v in vendors) if n]
        ps = [n for n in (normalize_name(p) for p in products) if n]
        cs = [c for c in cpes if isinstance(c, str) and c.lower().startswith("cpe:2.3:")]
        for rule in self.rules:
            if rule.matches(vs, ps, cs):
                return rule.device_type
        return "unknown"


EMPTY_DEVICE_TYPES = DeviceTypes()


def _strings(raw: Any, what: str) -> tuple[str, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list) or not all(isinstance(x, str) and x.strip() for x in raw):
        raise ValueError(f"device-types: '{what}' tiene que ser una lista de cadenas")
    return tuple(raw)


def parse_device_types(doc: Mapping[str, Any]) -> DeviceTypes:
    """Valida la tabla: tipos de la taxonomía cerrada, sin claves desconocidas."""
    if not isinstance(doc, Mapping):
        raise ValueError("device-types: el documento no es un objeto")
    declared = tuple(doc.get("device_types") or ())
    if declared != DEVICE_TYPES:
        raise ValueError(f"device-types: la taxonomía tiene que ser {list(DEVICE_TYPES)}")
    categories = doc.get("categories") or {}
    if not isinstance(categories, Mapping):
        raise ValueError("device-types: 'categories' tiene que ser un objeto")
    for cat, dt in categories.items():
        if dt not in DEVICE_TYPES or dt == "unknown":
            raise ValueError(f"device-types: categoría {cat!r} con tipo no válido {dt!r}")
    rules = []
    allowed = {"device_type", "cpe", "target_sw", "pairs", "vendors", "terms", "why"}
    for i, raw in enumerate(doc.get("rules") or []):
        if not isinstance(raw, Mapping) or set(raw) - allowed:
            raise ValueError(f"device-types: regla {i} con claves no válidas")
        dt = raw.get("device_type")
        if dt not in DEVICE_TYPES or dt == "unknown":
            raise ValueError(f"device-types: regla {i} con tipo no válido {dt!r}")
        pairs = []
        for pair in raw.get("pairs") or []:
            if not isinstance(pair, Mapping) or set(pair) != {"vendor", "product"}:
                raise ValueError(f"device-types: regla {i}: cada par lleva vendor y product")
            v, p = normalize_name(pair["vendor"]), normalize_name(pair["product"])
            if not v or not p:
                raise ValueError(f"device-types: regla {i}: par no normalizable {dict(pair)}")
            pairs.append((v, p))
        vendors = []
        for v in _strings(raw.get("vendors"), "vendors"):
            n = normalize_name(v)
            if not n:
                raise ValueError(f"device-types: regla {i}: fabricante no normalizable {v!r}")
            vendors.append(n)
        terms = tuple(_words(t) for t in _strings(raw.get("terms"), "terms"))
        if any(not t for t in terms):
            raise ValueError(f"device-types: regla {i}: término vacío")
        cpe = tuple(c.lower() for c in _strings(raw.get("cpe"), "cpe"))
        if any(not c.startswith("cpe:2.3:") or len(c.split(":")) != 5 for c in cpe):
            raise ValueError(f"device-types: regla {i}: prefijo CPE no válido")
        rules.append(
            DeviceRule(
                device_type=dt,
                cpe=cpe,
                target_sw=tuple(t.lower() for t in _strings(raw.get("target_sw"), "target_sw")),
                pairs=tuple(pairs),
                vendors=tuple(vendors),
                terms=terms,
            )
        )
    return DeviceTypes(categories=dict(categories), rules=tuple(rules), version=int(doc["version"]))


def load_device_types(path: Path) -> DeviceTypes:
    """La tabla del fichero; si no existe, la vacía (todo `unknown`, nunca un tipo inventado)."""
    if not path.is_file():
        return EMPTY_DEVICE_TYPES
    return parse_device_types(yaml.safe_load(path.read_text(encoding="utf-8")))


def first_name(*candidates: object) -> str | None:
    """El primer nombre que se puede normalizar, en el orden dado."""
    for c in candidates:
        n = normalize_name(c)
        if n:
            return n
    return None


__all__ = [
    "DEVICE_TYPES",
    "EMPTY_DEVICE_TYPES",
    "NAME_RE",
    "DeviceRule",
    "DeviceTypes",
    "first_name",
    "load_device_types",
    "normalize_name",
    "parse_device_types",
]
