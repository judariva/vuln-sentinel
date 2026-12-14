"""Las descripciones de los esquemas son públicas: sin identificadores internos.

Los identificadores de trabajo (VS-API-2, decisión 2, PLAN §5, módulos `vs.feed.*`) van en
`$comment`, que el portal no pinta. Vocabulario: `docs/copy/glosario.md`.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

SCHEMA_DIR = Path(__file__).resolve().parents[1] / "schema"
SCHEMAS = sorted(SCHEMA_DIR.glob("*.json"))

INTERNAL = re.compile(
    r"VS-[A-Z]+-\d+|PLAN(?:\.md)?\s*§|PLAN §|decisión \d|opción [a-z]\b|\bvs\.feed(?:\.\w+)*",
)


def _descriptions(node: Any, path: str = "") -> Iterator[tuple[str, str]]:
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "description" and isinstance(value, str):
                yield path, value
            else:
                yield from _descriptions(value, f"{path}/{key}")
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _descriptions(value, f"{path}/{i}")


def _load(name: str) -> dict[str, Any]:
    return json.loads((SCHEMA_DIR / f"{name}.json").read_text(encoding="utf-8"))


def _get(doc: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        doc = doc[key]
    return doc


def test_hay_esquemas() -> None:
    assert SCHEMAS


def test_ninguna_descripcion_lleva_identificadores_internos() -> None:
    found = [
        f"{p.name}{where}: {m.group(0)}"
        for p in SCHEMAS
        for where, text in _descriptions(json.loads(p.read_text(encoding="utf-8")))
        for m in INTERNAL.finditer(text)
    ]
    assert not found, "\n".join(found)


def test_las_cuatro_descripciones_usan_el_vocabulario_del_glosario() -> None:
    feed, alerts, flow = (
        _load(n) for n in ("feed-1.1.0", "alerts-latest-1.1.0", "today-flow-1.2.0")
    )
    texts = {name: text for doc in (feed, alerts, flow) for name, text in _by_field(doc)}
    assert "plazo de CISA" not in texts["due_date"]
    assert "fecha límite de KEV" in texts["due_date"]
    assert "arreglo" not in texts["first_fixed_at"]
    assert "versión corregida" in texts["first_fixed_at"]
    assert "plazo" not in texts["kev_due_date"]
    assert "fecha límite" in texts["kev_due_date"]
    assert "`unknown`" in texts["device_type_counts"]


def _by_field(doc: dict[str, Any]) -> Iterator[tuple[str, str]]:
    wanted = {"due_date", "first_fixed_at", "kev_due_date", "device_type_counts"}

    def walk(node: Any, name: str = "") -> Iterator[tuple[str, str]]:
        if isinstance(node, dict):
            if name in wanted and isinstance(node.get("description"), str):
                yield name, node["description"]
            for key, value in node.items():
                yield from walk(value, key)
        elif isinstance(node, list):
            for value in node:
                yield from walk(value, name)

    yield from walk(doc)


def test_today_flow_describe_los_topes_del_codigo() -> None:
    from vs.feed import today

    flow = _load("today-flow-1.2.0")
    defs = flow["$defs"]
    windows = _get(defs, "source", "properties", "unknown_windows", "description")
    trace = next(t for p, t in _descriptions(defs) if p.endswith("/trace"))
    assert f"{today.MAX_WINDOWS} " in windows and "últimas" in windows
    assert f"{today.MAX_TRACE} " in trace
    assert "máximo" in trace
