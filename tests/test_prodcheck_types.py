"""Contrato §6 · `vs.prodcheck` con la taxonomía de doce tipos (ESPEC punto 6).

Los documentos firmados que ya están en producción (1.1.0 y 1.2.0) siguen validando sin cambios:
`device_type` lleva sus ocho tipos y `device_type_counts` sus ocho claves. Desde 1.3.0 entran
`web_app`, `library`, `iot_ot` y `os` detrás de los ocho y delante de `unknown`, y el documento los
exige en cada CVE y como clave de su recuento. `alerts/latest.json` 1.2.0 y la hora cerrada de
`changes` 1.2.0 los admiten igual.

Todo sin red ni base de datos: los documentos se construyen aquí.
"""

from __future__ import annotations

import copy
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from vs import prodcheck
from vs.feed.config import (
    ALERTS_LATEST_SCHEMA_VERSION,
    CHANGES_SCHEMA_VERSION,
)
from vs.prodcheck import FAIL, OK, Options, check_cves, check_flow, check_latest

ROOT = Path(__file__).resolve().parents[1]
FLOW_FIXTURE = ROOT / "tests" / "fixtures" / "today-flow" / "today-flow-1.2.0.json"

# Taxonomía cerrada del contrato: los ocho de 1.1.0/1.2.0 y los cuatro nuevos delante de `unknown`.
TIPOS = (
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
)  # fmt: skip
NUEVOS = ("web_app", "library", "iot_ot", "os")
OPTS = Options(allow_example_day=True, sources_expected=2)


def by_name(checks: list[prodcheck.Check]) -> dict[str, prodcheck.Check]:
    return {c.name: c for c in checks}


def expanded(doc: dict[str, Any]) -> dict[str, Any]:
    """El documento 1.2.0 del fixture pasado a 1.3.0: los cuatro recuentos nuevos a 0 y cada CVE con
    un tipo de los nuevos, repartido, sin cambiar la suma ni los niveles."""
    doc = copy.deepcopy(doc)
    doc["schema_version"] = "1.3.0"
    counts = doc["device_type_counts"]
    doc["device_type_counts"] = {t: counts.get(t, 0) for t in TIPOS}
    for i, cve in enumerate(doc["cves"]):
        if cve["device_type"] not in NUEVOS:
            cve["device_type"] = NUEVOS[i % len(NUEVOS)]
    return doc


def _fresh(doc: dict[str, Any]) -> datetime:
    return datetime.fromisoformat(doc["generated_at"].replace("Z", "+00:00")).astimezone(UTC)


# -- la taxonomía de Python -------------------------------------------------------------


def test_device_types_are_the_twelve_in_order():
    assert prodcheck.DEVICE_TYPES == TIPOS
    assert len(prodcheck.DEVICE_TYPES) == len(set(prodcheck.DEVICE_TYPES))
    # Antes de `unknown` y detrás de los ocho que ya había.
    assert prodcheck.DEVICE_TYPES[-len(NUEVOS) - 1 :] == (*NUEVOS, "unknown")


def test_flow_schema_versions():
    assert prodcheck.FLOW_SCHEMA == "1.3.0"
    assert prodcheck.FLOW_SCHEMAS == ("1.1.0", "1.2.0", "1.3.0")
    # La emisión 1.3.0 es la de `vs.feed.today` (otra tarjeta); aquí, lo que comprueba prodcheck.
    assert CHANGES_SCHEMA_VERSION == "1.1.0"  # changes sigue igual


def test_latest_and_changes_versions_are_the_signed_ones():
    # alerts/latest.json: lo que emite publish, además del 1.1.0 ya firmado en los orígenes.
    assert prodcheck.SCHEMA == ALERTS_LATEST_SCHEMA_VERSION
    assert prodcheck.LATEST_SCHEMAS[0] == "1.1.0" and prodcheck.SCHEMA in prodcheck.LATEST_SCHEMAS
    # changes no cambia: la hora cerrada sigue en lo que emite publish.
    assert prodcheck.CHANGES_SCHEMA == CHANGES_SCHEMA_VERSION
    assert prodcheck.CHANGES_SCHEMAS[0] == "1.0.0"


def test_fixture_is_the_1_2_document_and_has_only_the_old_eight():
    doc = json.loads(FLOW_FIXTURE.read_text(encoding="utf-8"))
    assert doc["schema_version"] == "1.2.0"
    assert set(doc["device_type_counts"]) == set(prodcheck.DEVICE_TYPES) - set(NUEVOS)


# -- documentos antiguos ya firmados: validan sin cambios -------------------------------


@pytest.mark.parametrize("version", ["1.1.0", "1.2.0"])
def test_signed_old_documents_still_validate(version):
    doc = json.loads(FLOW_FIXTURE.read_text(encoding="utf-8"))
    doc["schema_version"] = version
    if version == "1.1.0":
        for cve in doc["cves"]:
            del cve["withdrawn"]
    checks = check_flow(doc, _fresh(doc), OPTS)
    assert [str(c) for c in checks if c.status == FAIL] == []
    assert by_name(checks)[f"flow.json es {', '.join(prodcheck.FLOW_SCHEMAS)}"].status == OK


def test_old_eight_types_are_still_valid_in_1_3():
    """Un 1.3.0 puede seguir trayendo los ocho de siempre: la taxonomía es más ancha, no otra."""
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    for cve in doc["cves"]:
        cve["device_type"] = "server"
    doc["device_type_counts"] = dict.fromkeys(TIPOS, 0) | {
        "server": doc["counts"]["ingested"],
    }
    assert [str(c) for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL] == []


# -- documento 1.3.0: tipos nuevos, suma y claves --------------------------------------


def test_1_3_document_with_new_types_passes():
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    checks = check_flow(doc, _fresh(doc), OPTS)
    assert [str(c) for c in checks if c.status == FAIL] == []
    assert by_name(checks)[f"flow.json es {', '.join(prodcheck.FLOW_SCHEMAS)}"].status == OK
    assert by_name(checks)["cada CVE trae los campos de su versión"].status == OK


def test_1_3_counts_need_all_twelve_keys():
    """Una clave que falta rompe la suma (y el esquema 1.3.0 la exige): se nota."""
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    del doc["device_type_counts"]["library"]
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert {
        "device_type_counts suma counts.ingested",
        "device_type_counts con los 12 tipos",
    } <= names


def test_1_2_counts_with_a_new_key_fail():
    """Un documento 1.2.0 no lleva los cuatro nuevos: su recuento es exactamente el de sus ocho."""
    doc = json.loads(FLOW_FIXTURE.read_text(encoding="utf-8"))
    doc["device_type_counts"]["os"] = 0
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert "device_type_counts suma counts.ingested" in names


def test_counts_with_unknown_keys_fail():
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    doc["device_type_counts"]["toaster"] = 0
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert "device_type_counts sin claves fuera de la taxonomía" in names


@pytest.mark.parametrize("tipo", TIPOS)
def test_each_new_type_moves_the_sum(tipo):
    """Mover una CVE de `unknown` a un tipo nuevo no cambia la suma; quitarla del recuento, sí."""
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    ingested = doc["counts"]["ingested"]
    doc["device_type_counts"] = dict.fromkeys(TIPOS, 0) | {tipo: ingested}
    assert [str(c) for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL] == []
    doc["device_type_counts"][tipo] = ingested - 1
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert "device_type_counts suma counts.ingested" in names


def test_new_type_in_a_cve_must_match_the_count():
    """Un 1.3.0 con `iot_ot` en la CVE y `unknown` en el recuento sigue cuadrando: el recuento es
    del día entero y viene aparte. Lo que no cuadra es la suma."""
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    doc["cves"][0]["device_type"] = "iot_ot"
    assert [str(c) for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL] == []
    doc["device_type_counts"]["iot_ot"] += 1
    doc["device_type_counts"]["unknown"] -= 0
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert "device_type_counts suma counts.ingested" in names


# -- tipo inválido --------------------------------------------------------------------


@pytest.mark.parametrize("invalid", ["toaster", "Web_App", "web-app", "", "os_kernel"])
def test_invalid_type_in_a_cve_fails(invalid):
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    doc["cves"][0]["device_type"] = invalid
    names = {c.name for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL}
    assert "cada CVE trae un device_type de la taxonomía" in names


def test_valid_types_in_every_cve():
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    checks = by_name(check_flow(doc, _fresh(doc), OPTS))
    assert checks["cada CVE trae un device_type de la taxonomía"].status == OK


def test_cves_check_alone_accepts_the_new_types():
    """check_cves es independiente del resto del documento (lo usan las pruebas y el guion)."""
    fields = dict.fromkeys(
        ("discard_reason", "cvss_score", "epss", "vendor", "product", "withdrawn"), None
    ) | {"withdrawn": False}
    cves = [
        {"id": f"VS-CVE-2099-{i:04d}", "device_type": t, "level_final": "none", **fields}
        for i, t in enumerate(TIPOS)
    ]
    assert [c.name for c in check_cves(cves, 0, version="1.3.0") if c.status == FAIL] == []
    cves[0]["device_type"] = "toaster"
    assert "cada CVE trae un device_type de la taxonomía" in {
        c.name for c in check_cves(cves, 0, version="1.3.0") if c.status == FAIL
    }


def test_unknown_is_still_its_own_type():
    """`unknown` no desaparece: se cuenta, no se adivina."""
    assert "unknown" in prodcheck.DEVICE_TYPES
    assert "unknown" not in NUEVOS
    doc = expanded(json.loads(FLOW_FIXTURE.read_text(encoding="utf-8")))
    for cve in doc["cves"]:
        cve["device_type"] = "unknown"
    assert [str(c) for c in check_flow(doc, _fresh(doc), OPTS) if c.status == FAIL] == []


# -- alerts/latest.json 1.2.0 (compatible) -------------------------------------------


def _alert(ident: str, **over: Any) -> dict[str, Any]:
    a = {
        "id": ident,
        "modified": "2099-03-01T13:05:00Z",
        "level": "A",
        "sha256": "0" * 64,
        "vendor": "examplesoft",
        "product": "exampled",
        "device_type": "server",
        "cvss_score": 9.8,
        "kev_due_date": None,
        "first_alerted_at": "2099-03-01T13:05:00Z",
        "level_changed_at": "2099-03-01T13:05:00Z",
        "withdrawn": False,
        "withdrawn_at": None,
    }
    return {**a, **over}


def _latest(version: str, *alerts: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema_version": version,
        "kind": "alerts_latest",
        "feed": "alerts",
        "generated_at": "2099-03-01T13:05:00Z",
        "alerts": list(alerts),
    }


@pytest.mark.parametrize("version", ["1.1.0", "1.2.0"])
def test_latest_old_and_new_document_validate(version):
    doc = _latest(version, _alert("VS-CVE-2099-0001"), _alert("VS-CVE-2099-0002", device_type=None))
    assert [str(c) for c in check_latest(doc) if c.status == FAIL] == []


@pytest.mark.parametrize("tipo", NUEVOS)
def test_latest_accepts_the_new_types(tipo):
    doc = _latest("1.2.0", _alert("VS-CVE-2099-0001", device_type=tipo))
    assert by_name(check_latest(doc))["valores de cada alerta según el contrato 1.2.0"].status == OK


def test_latest_rejects_an_unknown_type_and_a_bad_version():
    bad = _latest("1.2.0", _alert("VS-CVE-2099-0001", device_type="toaster"))
    names = {c.name for c in check_latest(bad) if c.status == FAIL}
    assert "valores de cada alerta según el contrato 1.2.0" in names
    assert "alerts/latest.json es 1.1.0, 1.2.0" not in names
    names = {c.name for c in check_latest(_latest("1.0.0")) if c.status == FAIL}
    assert "alerts/latest.json es 1.1.0, 1.2.0" in names


# -- hora cerrada de changes: la versión que se acepta ---------------------------------


def _sealed(version: str) -> dict[str, Any]:
    return {"schema_version": version, "kind": "changes_page", "feed": "all", "entries": []}


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0"])
def test_sealed_hour_accepts_the_published_versions(version):
    checks = prodcheck.check_sealed(_sealed(version), "2099-03-01T17")
    assert [c.status for c in checks] == [OK]


def test_sealed_hour_rejects_an_unpublished_version():
    checks = prodcheck.check_sealed(_sealed("1.2.0"), "2099-03-01T17")
    assert [c.status for c in checks] == [FAIL]
    checks = prodcheck.check_sealed({"kind": "changes_page"}, "2099-03-01T17")
    assert [c.status for c in checks] == [FAIL]
