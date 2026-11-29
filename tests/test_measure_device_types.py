"""El script de medición de `device_type` (`scripts/measure_device_types.py`, VS-API-3).

Con los registros CVE 5 de `tests/fixtures/cvelistv5`: cuenta lo mismo que producción, es
determinista y no escribe nada salvo `--out`.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

from vs.feed.devices import load_device_types
from vs.rules.lists import load_lists

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "tests" / "fixtures" / "cvelistv5"
_spec = importlib.util.spec_from_file_location(
    "measure_device_types", ROOT / "scripts" / "measure_device_types.py"
)
measure_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(measure_mod)


def _inputs():
    config = ROOT / "config"
    return (
        load_device_types(config / "device-types.yaml"),
        load_lists(config / "exposed-products.yaml", config / "trusted-exploit-authors.yaml"),
    )


def test_counts_every_record_once_and_is_deterministic():
    devices, lists = _inputs()
    a = measure_mod.measure(CACHE, devices, lists)
    b = measure_mod.measure(CACHE, devices, lists)
    assert a == b
    n = a["cve_evaluated"]
    assert n + a["cve_skipped"] == len(list(CACHE.glob("CVE-*.json")))
    for mode in ("names", "production"):
        assert sum(v[0] for v in a[mode]["by_type"].values()) == n
    assert sum(v[0] for v in a["exposed"]["by_type_rules_only"].values()) == a["exposed"]["cve"]


def test_production_inputs_follow_the_stored_record():
    # Como `vs.sources.cvelistv5` + `vs.store._day_product`: el primer `affected` da fabricante y
    # producto (o su `packageName`); de cada `affected`, solo el primer CPE.
    affected = [
        {"vendor": "Acme", "packageName": "widget", "cpes": ["cpe:2.3:a:acme:widget", "cpe:x"]},
        {"vendor": "Other", "product": "Thing", "cpes": ["cpe:2.3:a:other:thing"]},
    ]
    vendor, product, refs, cpes = measure_mod.production_inputs(affected)
    assert (vendor, product) == ("Acme", "widget")
    assert cpes == ("cpe:2.3:a:acme:widget", "cpe:2.3:a:other:thing")
    assert len(refs) == 3


def test_main_writes_only_the_requested_file(tmp_path, capsys):
    out = tmp_path / "m.json"
    assert measure_mod.main([str(CACHE), "--out", str(out)]) == 0
    assert json.loads(out.read_text("utf-8"))["cve_evaluated"] >= 1
    assert json.loads(capsys.readouterr().out)["cve_evaluated"] >= 1
    assert measure_mod.main([str(tmp_path / "missing")]) == 2
