"""La familia de producto, y no el fabricante, distingue el equipo IoT/OT."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product"),
    [
        ("D-Link", "DCS-930L"),
        ("D-Link", "D-Link DCS-9876LH firmware"),
        ("Hikvision", "DS-2CD9987G2"),
        ("Hikvision", "Security cameras web server"),
        ("Dahua", "DH-IPC-HFW9988T"),
        ("Dahua", "NVR5999-4KS2"),
        ("HP", "HP Color LaserJet Enterprise M999"),
        ("HP Inc.", "OfficeJet Pro 9876"),
        ("Siemens", "SIMATIC S7-1599 CPU"),
        ("Siemens", "WinCC Unified Engineering"),
        ("Schneider Electric", "Modicon M999"),
        ("Schneider Electric", "EcoStruxure Control Expert 22"),
        ("Cisco", "Unified IP Phone 8999"),
        ("Yealink", "SIP-T99X"),
        ("TP-Link", "Tapo P199"),
        ("Danfoss", "AK-SM 899A"),
        ("zephyrproject", "Zephyr RTOS 4"),
    ],
)
def test_iot_ot_por_familia(vendor, product):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[product], explain=True)
    assert tipo == "iot_ot"
    assert motivo.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "product", "esperado"),
    [
        ("D-Link", "DIR-9876", "router"),
        ("TP-Link", "Archer AX99", "router"),
        ("HP", "LaserJet Print Driver for Windows", "endpoint"),
        ("Hikvision", "iVMS Desktop Client", "endpoint"),
        ("Siemens", "Multiple Products", "unknown"),
        ("Otro", "DCS-930L", "unknown"),
    ],
)
def test_productos_que_no_son_iot_ot(vendor, product, esperado):
    assert TABLA.classify(vendors=[vendor], products=[product]) == esperado
