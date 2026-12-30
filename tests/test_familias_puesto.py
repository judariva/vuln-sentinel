"""Familias de puesto y móvil en la tabla de producción."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product", "esperado"),
    [
        ("Microsoft", "Windows 7", "endpoint"),
        ("Microsoft", "Windows Server 2025 Datacenter", "server"),
        ("Microsoft", "Win32k Elevation Component", "endpoint"),
        ("Microsoft", "Client-Server Run-time Subsystem (CSRSS)", "endpoint"),
        ("Microsoft", "Microsoft Office 365 for Mac", "endpoint"),
        ("Microsoft", "Microsoft Edge (Chromium-based)", "endpoint"),
        ("Microsoft", "Microsoft Outlook for iOS", "mobile"),
        ("Microsoft", "Microsoft Edge for Android Beta", "mobile"),
        ("Microsoft", "Microsoft JDBC Driver for SQL Server", "library"),
        ("Microsoft", "Microsoft ODBC Driver 19 for SQL Server", "library"),
        ("Microsoft", ".NET 10.0 installed on Linux", "library"),
        ("Microsoft", "SQL Server 2025 Enterprise", "database"),
        ("Microsoft", "Microsoft Exchange Online", "cloud"),
        ("Microsoft", "Exchange Server Subscription Edition", "server"),
        ("Microsoft", "Azure Managed Instance for Apache Cassandra", "cloud"),
        ("Apple", "Mac OS X Sonoma", "endpoint"),
        ("Apple", "iOS and iPadOS", "mobile"),
        ("Google", "Chrome Extended Stable", "endpoint"),
        ("Google", "Pixel 9a", "mobile"),
        ("Mozilla", "Firefox ESR", "endpoint"),
        ("Mozilla", "Firefox for iOS", "mobile"),
        ("Adobe", "Flash Player Extended Support Release", "endpoint"),
        ("Samsung Semiconductor", "Exynos 2600", "mobile"),
        ("Qualcomm", "Snapdragon 8 Gen 4 Mobile Platform", "mobile"),
        ("MediaTek, Inc.", "Dimensity 9500", "mobile"),
    ],
)
def test_familia_de_producto(vendor, product, esperado):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[product], explain=True)
    assert tipo == esperado
    assert motivo.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "product"),
    [
        ("Samsung Semiconductor", "Exynos Auto V920"),
        ("Qualcomm", "Snapdragon Automotive Platform"),
        ("MediaTek, Inc.", "MediaTek chipset"),
        ("Apple", "Multiple Products"),
        ("Otro", "CSRSS"),
    ],
)
def test_sin_senal_concreta(vendor, product):
    assert TABLA.classify(vendors=[vendor], products=[product]) == "unknown"
