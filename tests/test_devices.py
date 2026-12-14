"""Tipo de equipo (`device_type`) y nombres normalizados (`vs.feed.devices`, VS-API-2).

Incluye la medida del brief: con los productos de los fixtures de test, `unknown` no pasa del
60 %. Si pasara, se amplía la tabla por PR con la decisión de Juan; no se baja el umbral.
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import jsonschema
import pytest
import yaml
from hypothesis import given
from hypothesis import strategies as st

from tests.portal_fixture import publisher
from tests.test_feed import CVE_EXPOSED, CVE_OTHER, LISTS, SCHEMA, make, run_day
from vs.feed.devices import (
    DEVICE_TYPES,
    EMPTY_DEVICE_TYPES,
    NAME_RE,
    load_device_types,
    normalize_name,
    parse_device_types,
)
from vs.feed.osv import alert_id, product_names
from vs.feed.today import CveOfDay, DayInputs, build_today_flow
from vs.model.schema import AffectedProduct, Vulnerability
from vs.rules.lists import EMPTY_LISTS, ProductRef, load_lists, producto_expuesto
from vs.sources.base import Entity, LicenseClass, Record
from vs.store import _day_product

ROOT = Path(__file__).resolve().parents[1]
TABLE_PATH = ROOT / "config" / "device-types.yaml"
DEVICES = load_device_types(TABLE_PATH)
MAX_UNKNOWN = 0.60


# -- nombres -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "want"),
    [
        ("Fortinet", "fortinet"),
        ("  Palo   Alto  Networks ", "palo alto networks"),
        ("F5, Inc.", "f5, inc."),
        ("Hewlett Packard Enterprise (HPE)", "hewlett packard enterprise (hpe)"),
        ("Électricité Générale", "electricite generale"),
        ("D-Link", "d-link"),
        ("n/a", None),
        ("N/A", None),
        ("unknown", None),
        ("", None),
        ("   ", None),
        (None, None),
        (42, None),
        ("x" * 65, None),
        ("<script>alert(1)</script>", "script alert(1) /script"),
        ("Acme: VPN", "acme vpn"),  # «:» separa nivel y fabricante en las métricas
    ],
)
def test_normalize_name(raw, want):
    assert normalize_name(raw) == want


@given(st.text(max_size=120))
def test_normalized_name_always_has_the_fixed_form(text):
    got = normalize_name(text)
    assert got is None or NAME_RE.fullmatch(got)
    assert got is None or normalize_name(got) == got  # idempotente


# -- clasificación -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("category", "vendor", "product", "cpes", "want"),
    [
        ("vpn", "Acme", "Anything", [], "firewall_vpn"),
        ("load-balancer", "F5", "BIG-IP", [], "firewall_vpn"),
        ("mail", "Microsoft", "Exchange Server", [], "server"),
        ("hypervisor", "VMware", "ESXi", [], "server"),
        (None, "Juniper Networks", "Session Smart Conductor", [], "router"),
        (None, "HPE", "Session Smart Router", [], "router"),
        (None, "Cisco", "IOS XE", [], "router"),
        (None, "Apple", "iOS", [], "mobile"),
        (None, "Google", "Android", [], "mobile"),
        (None, "Oracle", "MySQL Server", [], "database"),
        (None, "Microsoft", "SQL Server", [], "database"),
        (None, "Microsoft", "Windows Server 2022", [], "server"),
        (None, "Microsoft", "Windows 11", [], "endpoint"),
        (None, "Mozilla", "Firefox", [], "endpoint"),
        (None, "Microsoft", "Azure Monitor", [], "cloud"),
        (None, "F5", "NGINX Open Source", [], "server"),
        (
            None,
            "someone",
            "Contact Form Plugin",
            ["cpe:2.3:a:someone:cf:*:*:*:*:*:wordpress:*:*"],
            "server",
        ),  # fmt: skip
        (None, "Acme", "Widget", [], "unknown"),
        (None, None, None, [], "unknown"),
        (None, "Linux", "Linux", [], "unknown"),  # a propósito: corre en todo tipo de equipo
    ],
)
def test_classify(category, vendor, product, cpes, want):
    assert DEVICES.classify(category, [vendor], [product], cpes) == want


def test_category_wins_over_rules_and_every_category_maps():
    # Un cortafuegos de la lista con «Server» en el nombre sigue siendo `firewall_vpn`.
    assert DEVICES.classify("firewall", ["X"], ["Management Server"]) == "firewall_vpn"
    real = yaml.safe_load((ROOT / "config" / "exposed-products.yaml").read_text("utf-8"))
    assert set(real["categories"]) <= set(DEVICES.categories)


def test_words_are_whole_words():
    assert DEVICES.classify(None, ["x"], ["Routers Hub"]) == "unknown"  # «router», no «routers»
    assert DEVICES.classify(None, ["x"], ["Webcam"]) == "unknown"  # «web» no casa «webcam»


def test_empty_table_is_always_unknown():
    assert EMPTY_DEVICE_TYPES.classify("vpn", ["Fortinet"], ["FortiOS"]) == "unknown"
    assert load_device_types(ROOT / "no-existe.yaml") is EMPTY_DEVICE_TYPES


@pytest.mark.parametrize(
    "bad",
    [
        {"device_types": ["server", "unknown"]},
        {"categories": {"vpn": "toaster"}},
        {"categories": {"vpn": "unknown"}},
        {"rules": [{"device_type": "toaster", "terms": ["x"]}]},
        {"rules": [{"device_type": "server", "regex": ".*"}]},
        {"rules": [{"device_type": "server", "cpe": ["cpe:2.3:a:x"]}]},
        {"rules": [{"device_type": "server", "pairs": [{"vendor": "n/a", "product": "x"}]}]},
        {"rules": [{"device_type": "server", "terms": ["--"]}]},
    ],
)
def test_table_is_validated(bad):
    doc = yaml.safe_load(TABLE_PATH.read_text("utf-8"))
    doc.update(bad)
    with pytest.raises(ValueError):
        parse_device_types(doc)


def test_table_taxonomy_is_the_closed_one():
    doc = yaml.safe_load(TABLE_PATH.read_text("utf-8"))
    assert tuple(doc["device_types"]) == DEVICE_TYPES
    for name in ("today-flow-1.1.0.json", "today-flow-1.2.0.json", "feed-1.0.0.json"):
        text = (ROOT / "schema" / name).read_text("utf-8")
        assert json.dumps(list(DEVICE_TYPES)).replace(" ", "") in text.replace(" ", ""), name


# -- regresión con pares reales (VS-API-3) ---------------------------------------------------------

REGRESSION = yaml.safe_load(
    (ROOT / "tests" / "fixtures" / "device-types" / "regression.yaml").read_text("utf-8")
)
REAL_LISTS = load_lists(
    ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
)


@pytest.mark.parametrize("case", REGRESSION["cases"], ids=lambda c: c["cve"])
def test_regression_real_pairs(case):
    # Como producción (`vs.store._day_product`): categoría con las listas de las reglas y luego la
    # tabla, con el fabricante, el producto y el CPE guardados.
    cpes = [case["cpe"]] if case.get("cpe") else []
    found = producto_expuesto(
        [ProductRef(case["vendor"], case["product"], cpes[0] if cpes else None)], REAL_LISTS
    )
    got = DEVICES.classify(
        found.category if found else None, [case["vendor"]], [case["product"]], cpes
    )
    assert got == case["want"], case.get("why")


def test_regression_sample_is_small_covers_every_type_and_explains_doubts():
    cases = REGRESSION["cases"]
    assert len(cases) <= 70  # 60 + las alertas reales de VS-DATA-1
    assert len({c["cve"] for c in cases}) == len(cases)
    assert {c["want"] for c in cases} == set(DEVICE_TYPES)
    assert all(c.get("why") for c in cases if c["want"] == "unknown")


# -- medida del brief: <= 60 % unknown con los datos de los tests --------------------------------


def _fixture_products() -> list[tuple[str, str | None, str | None, list[str]]]:
    """(lista de reglas, fabricante, producto, CPE) de cada CVE o entrada de los fixtures."""
    fx = ROOT / "tests" / "fixtures"
    out = []
    for path in sorted(fx.rglob("kev*.json")):
        lists = "fixture" if path.parent.name == "lists" else "real"
        for v in json.loads(path.read_text("utf-8")).get("vulnerabilities", []):
            out.append((lists, v.get("vendorProject"), v.get("product"), []))
    seen = set()
    for path in sorted(fx.rglob("CVE-*.json")):
        doc = json.loads(path.read_text("utf-8"))
        if not isinstance(doc, dict) or "cveMetadata" not in doc:  # p. ej. respuestas de NVD
            continue
        if doc["cveMetadata"]["cveId"] in seen:
            continue
        seen.add(doc["cveMetadata"]["cveId"])
        affected = doc["containers"]["cna"].get("affected") or [{}]
        a = affected[0]
        out.append(("real", a.get("vendor"), a.get("product"), a.get("cpes") or []))
    small = json.loads((fx / "lists" / "cvelist_small.json").read_text("utf-8"))
    for rec in (r for r in small.values() if isinstance(r, dict)):
        a = rec["containers"]["cna"]["affected"][0]
        cpes = [c for adp in rec["containers"].get("adp", []) for x in adp["affected"]
                for c in x.get("cpes", [])]  # fmt: skip
        out.append(("fixture", a.get("vendor"), a.get("product"), cpes))
    return out


def test_unknown_share_on_test_data_is_at_most_60_percent():
    real = load_lists(
        ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
    )
    counts: Counter[str] = Counter()
    for which, vendor, product, cpes in _fixture_products():
        refs = [ProductRef(vendor, product, c) for c in cpes] or [ProductRef(vendor, product)]
        found = producto_expuesto(refs, LISTS if which == "fixture" else real)
        counts[DEVICES.classify(found.category if found else None, [vendor], [product], cpes)] += 1
    total = sum(counts.values())
    assert total >= 40
    share = counts["unknown"] / total
    print(f"device_type en fixtures: {dict(counts)} · unknown {share:.1%}")  # noqa: T201
    assert share <= MAX_UNKNOWN, dict(counts)


# -- documento del día y registro OSV ----------------------------------------------------------


def _cve(n: int, **kw) -> CveOfDay:
    from tests.test_today_flow import cve

    return cve(n, **kw)


def test_flow_vendor_product_and_device_type():
    from tests.test_today_flow import DAY, NOW, VALIDATOR

    cves = (
        _cve(1, vendor="  Juniper   Networks ", product="Session Smart Conductor"),
        _cve(2, vendor="Acme", product="Widget"),
        _cve(3, vendor=None, product=None),
        _cve(4, vendor="Fortinet", product="FortiOS", category="firewall"),
    )
    doc = build_today_flow(DayInputs(day=DAY, generated_at=NOW, cves=cves, devices=DEVICES))
    VALIDATOR.validate(doc)
    got = {c["id"]: (c["vendor"], c["product"], c["device_type"]) for c in doc["cves"]}
    assert got == {
        "VS-CVE-2099-0001": ("juniper networks", "session smart conductor", "router"),
        "VS-CVE-2099-0002": ("acme", "widget", "unknown"),
        "VS-CVE-2099-0003": (None, None, "unknown"),
        "VS-CVE-2099-0004": ("fortinet", "fortios", "firewall_vpn"),
    }
    counts = doc["device_type_counts"]
    assert counts["unknown"] == 2 and counts["router"] == 1 and counts["firewall_vpn"] == 1
    assert sum(counts.values()) == doc["counts"]["ingested"]


def test_osv_record_has_device_type_only_with_the_table():
    _, pub = run_day()  # sin tabla: el registro de antes
    rec = pub.record(alert_id(CVE_EXPOSED))
    assert "device_type" not in rec["database_specific"]["vuln_sentinel"]

    engine, pub = make(devices=DEVICES)
    from tests.test_feed import T1, cve5_affected, ghsa_affected, ssvc, vuln

    engine.ingest(
        [vuln(CVE_EXPOSED), cve5_affected(CVE_EXPOSED), ssvc(CVE_EXPOSED),
         vuln(CVE_OTHER, product="example-left-pad"), ghsa_affected(CVE_OTHER)],
        T1,
    )  # fmt: skip
    pub.publish_from_engine(engine, T1)
    validator = jsonschema.Draft202012Validator(SCHEMA)
    exposed = pub.record(alert_id(CVE_EXPOSED))
    other = pub.record(alert_id(CVE_OTHER))
    validator.validate(exposed)
    validator.validate(other)
    # Exampled es `web-proxy` en la lista de fixture → server; el paquete npm, unknown.
    assert exposed["database_specific"]["vuln_sentinel"]["device_type"] == "server"
    assert other["database_specific"]["vuln_sentinel"]["device_type"] == "unknown"
    assert exposed["database_specific"]["vuln_sentinel"]["level"] == "C"  # el nivel no cambia


def test_portal_fixture_records_carry_device_type():
    pub = publisher()
    rec = pub.record(alert_id(CVE_EXPOSED))
    assert rec["database_specific"]["vuln_sentinel"]["device_type"] == "server"


# -- VS-DATA-1: respaldo de KEV para fabricante y producto ---------------------------------------


def _kev_record(cve: str, vendor: str, product: str) -> Record:
    return Record(
        source="cisa_kev",
        cve_id=cve,
        kind="kev_cisa",
        license_class=LicenseClass.OPEN,
        entity=Entity.SIGNAL,
        value={"date_added": "2018-10-24", "vendor_project": vendor, "product": product},
    )


def _cve_record(cve: str, vendor: str = "n/a", product: str = "n/a") -> Record:
    return Record(
        source="cvelistv5",
        cve_id=cve,
        kind="vulnerability",
        license_class=LicenseClass.OPEN,
        entity=Entity.VULNERABILITY,
        value={"vendor": vendor, "product": product},
    )


def test_osv_record_names_fall_back_to_kev():
    cve = "CVE-2018-19320"
    kev = _kev_record(cve, "GIGABYTE", "Multiple Products")
    vendors, products, _ = product_names([_cve_record(cve), kev])
    assert DEVICES.classify(None, vendors, products) == "endpoint"
    # Con nombre en la CVE, KEV no entra.
    vendors, products, _ = product_names([_cve_record(cve, "OpenBSD", "OpenSSH"), kev])
    assert vendors == ["OpenBSD"] and products == ["OpenSSH"]


def test_day_product_falls_back_to_kev_and_skips_placeholders():
    v = Vulnerability(cve_id="CVE-2016-5195", vendor="n/a", product="n/a")
    assert _day_product(v, [], EMPTY_LISTS)[:2] == (None, None)
    vendor, product, _cat, _cpes = _day_product(v, [], EMPTY_LISTS, ("Linux", "Kernel"))
    assert (vendor, product) == ("Linux", "Kernel")
    # Linux genérico se queda en `unknown` a propósito (A1).
    assert DEVICES.classify(None, [vendor], [product]) == "unknown"
    # El `affected_product` con nombre va antes que KEV; el marcador `n/a` de la CVE, nunca.
    p = AffectedProduct(cve_id="CVE-2016-5195", vendor="OpenBSD", product="OpenSSH")
    assert _day_product(v, [p], EMPTY_LISTS, ("Linux", "Kernel"))[:2] == ("OpenBSD", "OpenSSH")
