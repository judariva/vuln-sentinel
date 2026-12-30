"""Las variantes de una gama requieren tanto el fabricante como el nombre del producto."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types


@pytest.fixture(scope="module")
def tabla():
    return load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product", "tipo"),
    [
        ("Synacor", "Zimbra Collaboration Suite (ZCS)", "server"),
        ("Zimbra", "Zimbra Collaboration 10.1", "server"),
        ("Synacor", "Zimbra Desktop 7", "endpoint"),
        ("Microsoft", "PoWeRSheLL 7.6", "endpoint"),
        ("Microsoft", "Visual Studio Code 1.95", "endpoint"),
        ("Microsoft", "Microsoft Teams SDK", "library"),
        ("Microsoft", "Microsoft Power Apps", "cloud"),
        ("Citrix", "Gateway 13.1", "firewall_vpn"),
        ("Citrix", "Workspace app for Windows", "endpoint"),
        ("D-Link", "DNS-320L", "server"),
        ("Zyxel", "NAS326", "server"),
        ("Zyxel", "DSL CPE Devices", "router"),
        ("Zyxel", "XMG3927-B50A", "router"),
        ("ELECOM CO.,LTD.", "WRC-X1500GS-B", "router"),
        ("Cisco", "Identity Services Engine (ISE)", "server"),
        ("Ivanti", "Cloud Services Appliance (CSA)", "server"),
        ("Progress", "MOVEit Transfer 2023", "server"),
        ("N-able", "N-central 2024.4", "server"),
        ("JFrog", "Artifactory Pro", "server"),
        ("Veeam", "Backup Enterprise Manager 12", "server"),
        ("VMware", "Workstation Player 17", "endpoint"),
        ("Foxit", "PhantomPDF 10", "endpoint"),
        ("argoproj", "argo-rollouts", "cloud"),
        ("GitLab", "Community and Enterprise Editions", "web_app"),
        ("GitLab", "GitLab Runner 17", "server"),
        ("SAP", "NetWeaver Application Server ABAP 7.5", "server"),
        ("Rockwell Automation", "Allen-Bradley CompactLogix 5380", "iot_ot"),
    ],
)
def test_tipo_por_familia(tabla, vendor, product, tipo):
    kind, reason = tabla.classify(None, items=[dict(vendor=vendor, product=product)], explain=True)
    assert kind == tipo
    assert reason.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "product"),
    [
        ("Acme", "DNS-320L"),
        ("Acme", "Gateway 13.1"),
        ("D-Link", "DNS-320Logger"),
        ("Citrix", "Gateway Client"),
        ("GitLab", "RunnerHelper"),
        ("N-able", "N-central Agent"),
        ("Progress", "MOVEit Transfer Client"),
        ("Microsoft", "Visual Studio Team Services"),
        ("Rockwell Automation", "CompactLogix Designer"),
    ],
)
def test_vecinos_no_heredan_la_familia(tabla, vendor, product):
    # Puede situarlo otra regla (una palabra, el fabricante), pero no la familia vecina.
    item = dict(vendor=vendor, product=product)
    _, reason = tabla.classify(None, items=[item], explain=True)
    assert not reason.startswith("family:")
