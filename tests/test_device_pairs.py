"""Reglas de par exacto: la identidad depende de ambos nombres, no de un indicio."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types


@pytest.fixture(scope="module")
def tabla():
    return load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product", "tipo"),
    [
        ("ArangoDB", "ArangoDB", "database"),
        ("D-Link Corporation", "DWR-M961", "router"),
        ("ZTE", "NX741J", "mobile"),
        ("strongSwan", "strongSwan", "firewall_vpn"),
        ("Microsoft", "Microsoft Visual Studio 2017 version 15.9", "endpoint"),
        ("Microsoft", "Microsoft Dataverse", "cloud"),
        ("isaacs", "node-tar", "library"),
        ("open-webui", "open-webui", "web_app"),
        ("OpenIses", "Tickets", "web_app"),
        ("Polterguy", "Magic", "server"),
        ("MongoDB", "Ops Manager", "server"),
        ("Pexip", "Infinity", "server"),
        ("Alinto", "SOGo", "web_app"),
        ("COPA-DATA", "zenon", "iot_ot"),
    ],
)
def test_par_identifica_producto(tabla, vendor, product, tipo):
    assert tabla.classify(None, items=[{"vendor": vendor, "product": product}], explain=True) == (
        tipo,
        f"pair:{vendor.lower()}/{product.lower()}",
    )


@pytest.mark.parametrize(
    ("vendor", "product"),
    [
        ("Acme", "Magic"),
        ("Acme", "Tickets"),
        ("Acme", "Infinity"),
        ("Acme", "NX741J"),
        ("Polterguy", "Magic Tools"),
        ("Pexip", "Infinity Lite"),
        ("MongoDB", "Ops Manager Connect"),
    ],
)
def test_homonimo_o_nombre_parcial_no_hereda_tipo(tabla, vendor, product):
    assert tabla.classify(None, items=[{"vendor": vendor, "product": product}]) == "unknown"
