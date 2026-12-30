"""El fabricante solo basta cuando su catálogo tiene un único tipo de producto."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types


@pytest.fixture(scope="module")
def tabla():
    return load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize("producto", [None, "Multiple Products", "Modelo 7B"])
@pytest.mark.parametrize(
    ("fabricante", "tipo"),
    [
        ("VillaTheme", "web_app"),
        ("pluginsGLPI", "web_app"),
        ("Roundcube", "web_app"),
        ("ProFTPD Project", "server"),
        ("FreshTomato", "router"),
        ("DB Elettronica Telecomunicazioni SpA", "iot_ot"),
        ("PostGIS", "database"),
        ("dompdf", "library"),
    ],
)
def test_fabricante_especializado_sin_producto_reconocible(tabla, fabricante, producto, tipo):
    item = {"vendor": fabricante, "product": producto}
    assert tabla.classify(None, items=[item], explain=True) == (
        tipo,
        f"vendor:{fabricante.lower()}",
    )


@pytest.mark.parametrize("producto", [None, "Modelo 7B"])
@pytest.mark.parametrize(
    "fabricante",
    [
        "Apple",
        "Qualcomm",
        "Cisco",
        "Fortinet",
        "D-Link",
        "GL.iNet",
        "Oracle",
        "Apache",
        "Microsoft",
    ],
)
def test_fabricante_multigama_sin_producto_reconocible(tabla, fabricante, producto):
    item = {"vendor": fabricante, "product": producto}
    assert tabla.classify(None, items=[item], explain=True) == ("unknown", "unknown")
