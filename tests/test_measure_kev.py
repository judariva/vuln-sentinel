"""Medición local de catálogos KEV, pares ponderados y cachés CVE 5."""

import json

import pytest

from scripts.measure_device_types import main
from vs.feed.devices import DEVICE_TYPES


@pytest.fixture
def config(tmp_path):
    directory = tmp_path / "config"
    directory.mkdir()
    table = {
        "version": 2,
        "device_types": list(DEVICE_TYPES),
        "categories": {"vpn": "firewall_vpn"},
        "rules": [
            {"device_type": "library", "purls": ["pkg:npm"]},
            {"device_type": "os", "cpe": ["cpe:2.3:o:example:kernel"]},
            {"device_type": "router", "pairs": [{"vendor": "Acme", "product": "Box"}]},
        ],
    }
    for filename, doc in [
        ("device-types", table),
        ("exposed-products", {}),
        ("trusted-exploit-authors", {}),
    ]:
        (directory / f"{filename}.yaml").write_text(json.dumps(doc))
    return directory


def test_kev(tmp_path, capsys, config):
    path, out = tmp_path / "catalog.json", tmp_path / "out.json"
    entries = [{"vendorProject": "Acme", "product": "Box"}, {}]
    path.write_text(json.dumps({"vulnerabilities": entries}))
    assert main([str(path), "--config", str(config), "--out", str(out)]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result == json.loads(out.read_text())
    assert result["cve_evaluated"] == 2
    assert result["by_de"]["kev"]["unknown"] == 1
    assert result["by_type"]["router"] == {
        "count": 1,
        "examples": [{"vendor": "Acme", "product": "Box", "reason": "pair:acme/box", "n": 1}],
    }


def test_weighted_groups_and_reordered_rows(tmp_path, capsys, config):
    path = tmp_path / "pairs.jsonl"
    lib = {"product": "x", "purl": "pkg:npm/x", "n": 3, "de": "rec"}
    rows = [
        lib,
        lib,
        dict(lib, n=2, de="kev"),
        {"cpes": ["cpe:2.3:o:example:kernel"], "de": "kev"},
        dict(lib, product="gateway", category="vpn", n=4),
    ]
    results = []
    for order in [rows, reversed(rows)]:
        path.write_text("\n".join(map(json.dumps, order)))
        assert main([str(path), "--config", str(config)]) == 0
        results.append(capsys.readouterr().out)
    assert results[0] == results[1]
    result = json.loads(results[0])
    by_type, by_de = result["by_type"], result["by_de"]
    assert result["cve_evaluated"] == sum(t["count"] for t in by_type.values()) == 13
    assert by_de["rec"]["library"] == 6 and by_de["kev"]["library"] == 2
    assert sum(by_de["kev"].values()) == 3 and sum(by_de["rec"].values()) == 10
    assert by_type["library"] == {
        "count": 8,
        "examples": [{"vendor": "", "product": "x", "reason": "purl:pkg:npm", "n": 8}],
    }
    assert by_type["os"]["examples"][0]["reason"] == "cpe:cpe:2.3:o:example:kernel"
    assert by_type["firewall_vpn"]["examples"][0]["reason"] == "category:vpn"


@pytest.mark.parametrize(
    ("name", "text"), [("empty.jsonl", "\n"), ("empty.json", '{"vulnerabilities":[]}')]
)
def test_empty_input(tmp_path, capsys, config, name, text):
    path = tmp_path / name
    path.write_text(text)
    assert main([str(path), "--config", str(config)]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result["cve_evaluated"] == 0
    assert result["by_type"] == {kind: {"count": 0, "examples": []} for kind in DEVICE_TYPES}


def test_cve5_directory(tmp_path, capsys, config):
    affected = [{"vendor": "Acme", "product": "Box"}]
    (tmp_path / "CVE-a.json").write_text(
        json.dumps({"containers": {"cna": {"affected": affected}}})
    )
    (tmp_path / "CVE-b.json").write_text('{"cveMetadata":{"state":"REJECTED"}}')
    out = tmp_path / "measurement.json"
    assert main([str(tmp_path), "--config", str(config), "--out", str(out)]) == 0
    result = json.loads(out.read_text())
    summary = json.loads(capsys.readouterr().out)
    assert summary["cve_evaluated"] == summary["cve_skipped"] == 1
    assert result["production"]["by_type"] == result["names"]["by_type"] == {"router": [1, 100.0]}
    assert summary["by_type"]["router"]["examples"][0]["reason"] == "pair:acme/box"
