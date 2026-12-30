"""Clasificación de herramientas y paquetes por familia o ecosistema de distribución."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("prefijo", "paquete"),
    [
        ("pkg:npm", "%40aljibe/iris-mail@2"),
        ("pkg:pypi", "iris-web@3.2?arch=any"),
        ("pkg:nuget", "Iris.Compiler@2"),
        ("pkg:maven", "org.aljibe/iris@1"),
        ("pkg:githubactions", "aljibe/archivar@v4"),
    ],
)
def test_paquete_inedito_por_ecosistema(prefijo, paquete):
    purl = f"{prefijo}/{paquete}"
    resultado = TABLA.classify(products=["Iris Server"], purls=[purl], explain=True)
    assert resultado == ("library", f"purl:{prefijo}")


@pytest.mark.parametrize(
    ("vendor", "producto"),
    [
        ("Microsoft", ".NET 10.0 installed on Linux"),
        ("Oracle", "Java SE 28"),
        ("Oracle Corporation", "JDK 29 for Windows"),
        ("OpenSSL", "OpenSSL FIPS Provider"),
        ("GNU", "GNU Compiler Collection 18"),
        ("LLVM", "clang-tidy 24"),
        ("actions", "setup-aljibe"),
        ("Apache Software Foundation", "Apache Commons Example"),
        ("PHP Group", "PHP"),
        ("rails", "Action Pack 10"),
        ("nodejs", "Node.js 30"),
    ],
)
def test_familia_de_desarrollo(vendor, producto):
    tipo, motivo = TABLA.classify(vendors=[vendor], products=[producto], explain=True)
    assert tipo == "library"
    assert motivo.startswith("family:")


@pytest.mark.parametrize(
    ("vendor", "producto", "purl", "tipo"),
    [
        ("Aljibe", "Iris GitHub Action", None, "library"),
        ("Jenkins", "Jenkins Server", None, "server"),
        ("Drupal", "Iris Module", None, "web_app"),
        ("xwiki", "Iris", "pkg:maven/org.xwiki.platform/iris@2", "web_app"),
        ("Aljibe", "Iris", "pkg:npmx/iris@2", "unknown"),
        ("GitHub", "Iris", "pkg:github/aljibe/iris", "unknown"),
        ("Apache", "Tomcat 15", None, "server"),
    ],
)
def test_limites_de_desarrollo(vendor, producto, purl, tipo):
    assert TABLA.classify(vendors=[vendor], products=[producto], purls=[purl]) == tipo
