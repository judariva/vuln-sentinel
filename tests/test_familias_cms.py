"""Distingue CMS y extensiones instalables de la infraestructura y del alojamiento."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product"),
    [
        ("WordPress", "Core"),
        ("WordPress", "Azulejo Mail Plugin"),
        ("Drupal", "Aljibe Search Module"),
        ("Joomla! Project", "Celosía Template"),
        ("Roundcube", "Webmail"),
        ("Elegant Themes", "Azulejo Theme"),
        ("Brainstorm Force", "Aljibe Backup Addon"),
        ("Atlassian", "Confluence Data Center 12"),
        ("Grafana Labs", "Grafana OSS 14"),
        ("Adobe", "Magento Open Source 3"),
    ],
)
def test_familia_instalable(vendor, product):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[product], explain=True)
    assert tipo == "web_app"
    assert motivo.startswith("family:")


@pytest.mark.parametrize("cms", ["wordpress", "drupal", "joomla!", "magento"])
def test_extension_inedita_por_plataforma(cms):
    cpe = f"cpe:2.3:a:azulejo:iris:1:*:*:*:*:{cms}:*:*"
    assert TABLA.classify(products=["Iris Backup"], cpes=[cpe], explain=True) == (
        "web_app",
        f"target_sw:{cms}",
    )


@pytest.mark.parametrize("coleccion", ["plugins", "themes"])
def test_extension_sin_nombre_descriptivo_por_purl(coleccion):
    prefijo = f"pkg:wordpress/{coleccion}"
    assert TABLA.classify(purls=[f"{prefijo}/azulejo@2"], explain=True) == (
        "web_app",
        f"purl:{prefijo}",
    )


@pytest.mark.parametrize(
    ("vendor", "product", "tipo"),
    [
        ("Azulejo", "Iris for WooCommerce", "web_app"),
        ("weDevs", "Aljibe", "web_app"),
        ("F5", "NGINX Open Source", "server"),
        ("Automattic", "WordPress.com Hosting", "cloud"),
        ("Atlassian", "Confluence Cloud", "cloud"),
        ("Azulejo", "Iris Plugin", "unknown"),
        ("Azulejo", "Iris Theme", "unknown"),
    ],
)
def test_limites_del_ecosistema(vendor, product, tipo):
    assert TABLA.classify(vendors=[vendor], products=[product]) == tipo
