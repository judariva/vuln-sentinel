"""Contrato de la tabla distribuida y de las categorías de productos expuestos."""

from pathlib import Path

import pytest
import yaml

from vs.feed.devices import load_device_types, parse_device_types

CONFIG = Path(__file__).resolve().parents[1] / "config"
TABLE = CONFIG / "device-types.yaml"


def test_table_version_and_taxonomy():
    assert load_device_types(TABLE).version == 2
    assert yaml.safe_load(TABLE.read_text(encoding="utf-8"))["device_types"] == [
        "firewall_vpn",
        "router",
        "server",
        "database",
        "endpoint",
        "mobile",
        "cloud",
        "web_app",
        "library",
        "iot_ot",
        "os",
        "unknown",
    ]


def test_exposed_categories():
    table = load_device_types(TABLE)
    exposed = yaml.safe_load((CONFIG / "exposed-products.yaml").read_text(encoding="utf-8"))
    assert set(table.categories) == set(exposed["categories"])
    edge = {"vpn", "firewall", "load-balancer", "remote-access"}
    infrastructure = {"identity", "file-transfer", "mail", "web-proxy", "cicd", "hypervisor"}
    assert set(table.categories) == edge | infrastructure
    for category in table.categories:
        assert table.classify(category) == ("firewall_vpn" if category in edge else "server")


def test_table_rejects_foreign_category_type():
    doc = yaml.safe_load(TABLE.read_text(encoding="utf-8"))
    doc["categories"]["vpn"] = "appliance"
    with pytest.raises(ValueError, match="appliance"):
        parse_device_types(doc)
