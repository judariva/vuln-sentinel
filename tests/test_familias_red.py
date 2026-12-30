"""Familias de red y pasarelas en la tabla de producción."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product", "esperado"),
    [
        ("Cisco", "Adaptive Security Appliance (ASA)", "firewall_vpn"),
        ("Cisco", "ASA 5599-X", "firewall_vpn"),
        ("Cisco", "Firepower Threat Defense Software", "firewall_vpn"),
        ("Cisco", "Cisco IOS XE Software", "router"),
        ("Cisco", "Catalyst 9750 Series", "router"),
        ("Ivanti", "Pulse Connect Secure", "firewall_vpn"),
        ("Juniper", "Junos OS on SRX4600", "firewall_vpn"),
        ("Juniper Networks", "EX4999", "router"),
        ("Zyxel", "Multiple Firewalls", "firewall_vpn"),
        ("Zyxel", "USG FLEX 850H", "firewall_vpn"),
        ("Fortinet", "FortiWeb 8", "firewall_vpn"),
        ("Fortinet", "FortiClient EMS", "server"),
        ("Fortinet", "FortiAP-999K", "router"),
        ("F5", "BIG-IP APM", "firewall_vpn"),
        ("Palo Alto Networks", "PA-5499", "firewall_vpn"),
        ("D-Link", "DIR-X7890", "router"),
        ("D-Link", "DGS-1520", "router"),
        ("D-Link", "DAP-2695", "router"),
        ("SonicWall", "SMA100 Appliances", "firewall_vpn"),
        ("DrayTek", "Vigor Routers", "router"),
        ("TP-Link", "Archer BE900", "router"),
        ("Netgear", "RAX120", "router"),
        ("MikroTik", "CCR2216", "router"),
        ("Tenda", "AC23", "router"),
        ("TOTOLINK", "X5000R", "router"),
        ("Linksys", "WRT3200ACM", "router"),
        ("Wavlink", "WL-WN579X3", "router"),
        ("Cudy", "WR3000", "router"),
        ("GL.iNet", "GL-MT6000", "router"),
    ],
)
def test_familia_de_red(vendor, product, esperado):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[product], explain=True)
    assert tipo == esperado
    assert motivo.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "product", "esperado"),
    [
        ("Cisco", "IOS XE", "router"),
        ("Apple", "iOS", "mobile"),
        ("Otro", "ASA 5599-X", "unknown"),
        ("D-Link", "Multiple Products", "unknown"),
        ("Juniper Networks", "Multiple Products", "unknown"),
        ("F5", "NGINX Open Source", "server"),
        ("Fortinet", "FortiManager", "server"),
    ],
)
def test_el_fabricante_no_decide_por_si_solo(vendor, product, esperado):
    assert TABLA.classify(vendors=[vendor], products=[product]) == esperado


def test_la_camara_dcs_no_es_equipo_de_red():
    assert TABLA.classify(vendors=["D-Link"], products=["DCS-930L"]) != "router"
