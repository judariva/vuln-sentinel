"""Tabla de productos, colección, patrón de nombre y tipo de fallo en `device_type`."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
import yaml

from vs.feed.devices import (
    DEVICE_TYPES,
    load_device_types,
    parse_device_products,
    parse_device_types,
)
from vs.feed.osv import product_items
from vs.sources.base import Entity, LicenseClass, Record

CONFIG = Path(__file__).resolve().parents[1] / "config"
REAL = load_device_types(CONFIG / "device-types.yaml")


def _table(**extra):
    doc = {"version": 1, "device_types": list(DEVICE_TYPES), "rules": []}
    return parse_device_types({**doc, **extra})


def _one(table, **item):
    return table.classify(items=[item], explain=True)


def _record(entity, kind, source="cvelistv5", **value):
    return Record(
        source=source,
        cve_id="CVE-2026-1000",
        kind=kind,
        license_class=LicenseClass.OPEN,
        entity=entity,
        value=value,
        source_published_at=datetime(2026, 12, 1, tzinfo=UTC),
        url=None,
    )


# -- orden de las fases ----------------------------------------------------------------------------


def test_la_regla_escrita_manda_sobre_la_tabla(tmp_path):
    base = {"version": 1, "device_types": list(DEVICE_TYPES)}
    rule = {"device_type": "router", "pairs": [{"vendor": "acme", "product": "one"}]}
    (tmp_path / "device-types.yaml").write_text(yaml.safe_dump({**base, "rules": [rule]}))
    (tmp_path / "device-products.yaml").write_text(
        yaml.safe_dump(
            {"version": 1, "products": {"server": {"acme": ["one", "two"]}}, "vendors": {}}
        )
    )
    table = load_device_types(tmp_path / "device-types.yaml")
    assert _one(table, vendor="Acme", product="One") == ("router", "pair:acme/one")
    assert _one(table, vendor="ACME", product="Two") == ("server", "product:acme/two")
    assert _one(table, vendor="other", product="two") == ("unknown", "unknown")


def test_el_producto_de_la_tabla_manda_sobre_el_purl():
    # Flowise se publica en npm, pero es una aplicación, no una biblioteca.
    kind = REAL.classify(
        items=[dict(vendor="FlowiseAI", product="Flowise", purls=["pkg:npm/flowise"])]
    )
    assert kind == "web_app"
    assert REAL.classify(items=[dict(vendor="x", product="y", purls=["pkg:npm/y"])]) == "library"


@pytest.mark.parametrize(
    ("url", "kind"),
    [
        ("https://wordpress.org/plugins", "web_app"),
        ("https://WordPress.org/plugins/", "web_app"),
        ("https://wordpress.org/plugins/algo", "web_app"),
        ("https://wordpress.org/plugins-falsos", "unknown"),
        ("https://pypi.org", "library"),
        ("https://example.org", "unknown"),
        (None, "unknown"),
        (7, "unknown"),
    ],
)
def test_coleccion(url, kind):
    assert REAL.classify(items=[dict(vendor="nadie", product="cosa", collection=url)]) == kind


def test_el_tipo_de_fallo_es_el_ultimo_recurso():
    assert _one(REAL, vendor="nadie", product="cosa", cwes=["CWE-79"]) == ("web_app", "cwe:CWE-79")
    assert _one(REAL, vendor="nadie", product="cosa", cwes=["CWE-787"])[0] == "unknown"
    # Un XSS en un router sigue siendo de un router.
    assert _one(REAL, vendor="nadie", product="wifi router", cwes=["CWE-79"])[0] == "router"


@pytest.mark.parametrize(
    ("name", "kind"),
    [
        ("AcmeCMS", "web_app"),
        ("Hotel Booking System", "web_app"),
        ("php-zip", "library"),
        ("json-parser", "library"),
        ("GuruxDLMS", "unknown"),
        ("cosa", "unknown"),
    ],
)
def test_patron_del_nombre(name, kind):
    assert REAL.classify(items=[dict(vendor="nadie", product=name)]) == kind


# -- de los registros guardados a la clasificación -------------------------------------------------


def test_coleccion_y_cwe_salen_de_lo_ya_guardado():
    rows = [
        _record(Entity.VULNERABILITY, "vulnerability", cwe=["CWE-79"]),
        _record(
            Entity.AFFECTED_PRODUCT,
            "affected_product",
            vendor="v",
            product="p",
            ecosystem="https://wordpress.org/plugins",
        ),
    ]
    (item,) = product_items(rows)
    assert item["collection"] == "https://wordpress.org/plugins"
    assert item["cwes"] == ["CWE-79"]


def test_cwe_del_kev_y_sin_cwe():
    row = _record(
        Entity.SIGNAL, "kev_cisa", "cisa_kev", vendor_project="v", product="p", cwes=["CWE-89"]
    )
    assert product_items([row])[0]["cwes"] == ["CWE-89"]
    row = _record(Entity.VULNERABILITY, "vulnerability", vendor="v", product="p", cwe=None)
    assert "cwes" not in product_items([row])[0]


# -- validación ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "extra",
    [
        {"collections": {"nada": ["https://a"]}},
        {"collections": {"server": ["https://a"], "cloud": ["https://a"]}},
        {"collections": ["https://a"]},
        {"cwes": {"unknown": ["CWE-1"]}},
        {"names": [{"type": "server"}]},
        {"names": [{"type": "server", "pattern": "("}]},
        {"names": [{"type": "unknown", "pattern": "a"}]},
        {"names": {}},
    ],
)
def test_reglas_no_validas(extra):
    with pytest.raises(ValueError, match="device-types"):
        _table(**extra)


@pytest.mark.parametrize(
    "doc",
    [
        {"version": 1, "products": {}},
        {"version": 1, "products": {"nada": {}}, "vendors": {}},
        {"version": 1, "products": {"unknown": {"a": ["b"]}}, "vendors": {}},
        {"version": 1, "products": {"server": {"Acme": ["one"]}}, "vendors": {}},
        {"version": 1, "products": {"server": {"acme": ["One"]}}, "vendors": {}},
        {"version": 1, "products": {"server": {"a": ["b"]}, "cloud": {"a": ["b"]}}, "vendors": {}},
        {"version": 1, "products": {}, "vendors": {"server": ["Acme"]}},
        {"version": 1, "products": {}, "vendors": {"server": ["a"], "cloud": ["a"]}},
    ],
)
def test_tabla_de_productos_no_valida(doc):
    with pytest.raises(ValueError, match="device-"):
        parse_device_products(doc)


def test_la_tabla_publicada_carga_y_situa_productos_conocidos():
    assert len(REAL.products) > 800
    for vendor, product, kind in (
        ("Claris", "FileMaker Server", "database"),
        ("Grafana", "Grafana", "web_app"),
        ("GNU", "GNU Bash", "os"),
        ("Fortinet", "FortiManager", "server"),
        ("Cisco", "Small Business RV320 and RV325 Dual Gigabit WAN VPN Routers", "router"),
    ):
        assert REAL.classify(items=[dict(vendor=vendor, product=product)]) == kind, product
