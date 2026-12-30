"""El sistema es el producto afectado, no la plataforma donde corre una aplicación."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "producto"),
    [
        ("Linux", "Linux"),
        ("Linux", "Kernel"),
        ("Linux", "Linux Kernel 9.2-rc1"),
        ("Red Hat", "Red Hat Enterprise Linux Server 13.2"),
        ("Red Hat", "RHEL 14"),
        ("Debian", "Debian GNU/Linux 18"),
        ("FreeBSD", "FreeBSD 19.1-RELEASE-p2"),
        ("OpenBSD", "OpenBSD 10.2"),
        ("NetBSD", "NetBSD 16"),
        ("Canonical", "Ubuntu Server 32.04 LTS"),
        ("SUSE", "SUSE Linux Enterprise Server 19 SP3"),
        ("Oracle", "Oracle Linux 14"),
    ],
)
def test_sistema_por_familia(vendor, producto):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[producto], explain=True)
    assert tipo == "os"
    assert motivo.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "producto", "tipo"),
    [
        ("Linux", "Linux Kernel Tools", "unknown"),
        ("Debian", "Debian Installer", "unknown"),
        ("Debian", "PostgreSQL on Debian GNU/Linux", "database"),
        ("FreeBSD", "FreeBSD 19.1 Migration Assistant", "unknown"),
        ("OpenBSD", "OpenSMTPD", "server"),
        ("Microsoft", ".NET 10.0 installed on Linux", "library"),
        ("Microsoft", "Azure App Service for Linux", "cloud"),
        ("Red Hat", "Red Hat OpenShift on RHEL 12", "cloud"),
        ("Canonical", "MicroK8s", "cloud"),
        ("Android", "Kernel", "mobile"),
    ],
)
def test_plataforma_no_es_producto(vendor, producto, tipo):
    assert TABLA.classify(vendors=[vendor], products=[producto]) == tipo
