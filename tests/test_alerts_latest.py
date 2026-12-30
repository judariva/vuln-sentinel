"""`/v1/feed/alerts/latest.json`: emisión 1.2.0, compatibilidad histórica de 1.1.0 con 1.0.0,
CVE retiradas y firma.

Contrato: `docs/feed/alerts-latest-1.x.md`. Todos los CVE, fabricantes y productos son FICTICIOS
(CVE-2099-*), con los registros sintéticos de `tests/test_feed.py`.
"""

from __future__ import annotations

import copy
import json
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker

from tests.test_feed import (
    CONFIG,
    CVE_EXPOSED,
    SCHEMA,
    T1,
    T2,
    T3,
    cve5_affected,
    kev,
    make,
    run_day,
    ssvc,
    vuln,
)
from vs.feed.devices import load_device_types
from vs.feed.publish import FeedPublisher, latest_entry
from vs.feed.sign import SignatureError, verify_detached
from vs.rules.levels import Level

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_1_1 = json.loads((ROOT / "schema" / "alerts-latest-1.1.0.json").read_text("utf-8"))
SCHEMA_1_2 = json.loads((ROOT / "schema" / "alerts-latest-1.2.0.json").read_text("utf-8"))
STRICT_1_2 = Draft202012Validator(SCHEMA_1_2, format_checker=FormatChecker())
STRICT_1_0 = Draft202012Validator(
    {"$ref": "#/$defs/alerts_latest", "$defs": SCHEMA["$defs"]}, format_checker=FormatChecker()
)
OLD_FIELDS = ("id", "modified", "level", "sha256")
NEW_FIELDS = (
    "vendor",
    "product",
    "device_type",
    "cvss_score",
    "kev_due_date",
    "first_alerted_at",
    "level_changed_at",
    "withdrawn",
    "withdrawn_at",
)
DEVICES = load_device_types(ROOT / "config" / "device-types.yaml")


def latest(pub: FeedPublisher, now=T3) -> dict:
    return json.loads(pub.alerts_latest(now).body)


def tolerant_1_0_reader() -> Draft202012Validator:
    """`alerts_latest` 1.0.0 como lo lee un cliente 1.0.0 real: acepta `1.x` e ignora lo que no
    conoce. Es lo que hace el portal (`web/src/api/client.ts`, `isAlertsLatest`, solo mira `alerts`
    e `id`). Lo demás de 1.0.0 (obligatorios, tipos, patrones, enumeraciones) se mantiene.
    """
    defs = copy.deepcopy(SCHEMA["$defs"])
    node = defs["alerts_latest"]
    node["properties"]["schema_version"] = {"type": "string", "pattern": r"^1\.\d+\.\d+$"}
    del node["additionalProperties"]
    del node["properties"]["alerts"]["items"]["additionalProperties"]
    return Draft202012Validator({"$ref": "#/$defs/alerts_latest", "$defs": defs})


# -- el documento actual (1.2.0) ------------------------------------------------------------------


def test_entry_carries_the_new_fields_from_the_record():
    """C a T1, B a T2, A a T3 (KEV): cada campo nuevo sale del registro firmado."""
    _, pub = run_day(devices=DEVICES)
    doc = latest(pub)
    STRICT_1_2.validate(doc)
    assert doc["schema_version"] == "1.2.0" and doc["kind"] == "alerts_latest"
    [entry] = doc["alerts"]
    rec = pub.record("VS-CVE-2099-1001")
    assert entry == {
        "id": "VS-CVE-2099-1001",
        "modified": rec["modified"],
        "level": "A",
        "sha256": pub.vuln("VS-CVE-2099-1001").sha256,
        "vendor": "examplesoft",
        "product": "exampled",
        "device_type": rec["database_specific"]["vuln_sentinel"]["device_type"],
        "cvss_score": 9.8,  # CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H
        "kev_due_date": None,  # el KEV del montaje no trae plazo: null, no inventado
        "first_alerted_at": "2099-03-01T13:05:00Z",  # T1, la C
        "level_changed_at": "2099-03-01T16:05:00Z",  # T3, la A
        "withdrawn": False,
        "withdrawn_at": None,
    }
    ext = rec["database_specific"]["vuln_sentinel"]
    assert (ext["vendor"], ext["product"]) == ("examplesoft", "exampled")


def test_without_device_table_device_type_is_null():
    _, pub = run_day()
    [entry] = latest(pub)["alerts"]
    assert entry["device_type"] is None
    STRICT_1_2.validate(latest(pub))


def test_kev_due_date_and_kev_names_as_fallback():
    """CVE antigua en A con `affected` en `n/a`: fabricante y producto salen de KEV (VS-DATA-1)."""
    engine, pub = make(devices=DEVICES)
    cve = "CVE-2099-1010"
    base = vuln(cve)
    unnamed = replace(base, value={**base.value, "vendor": "n/a", "product": "n/a"})
    k = kev(cve, T1)
    k = replace(
        k,
        value={
            **k.value,
            "vendor_project": "Examplesoft",
            "product": "Exampled Gateway",
            "due_date": "2099-03-22",
        },
    )
    engine.ingest([unnamed, k], T1)
    pub.publish_from_engine(engine, T1)
    assert engine.level(cve) is Level.A
    [entry] = latest(pub, T1)["alerts"]
    assert entry["vendor"] == "examplesoft" and entry["product"] == "exampled gateway"
    assert entry["kev_due_date"] == "2099-03-22"
    assert entry["first_alerted_at"] == entry["level_changed_at"] == "2099-03-01T13:05:00Z"
    STRICT_1_2.validate(latest(pub, T1))


def test_no_vector_gives_null_score_never_zero():
    engine, pub = make()
    cve = "CVE-2099-1011"
    base = vuln(cve)
    no_vector = replace(base, value={**base.value, "cvss_vector": None})
    engine.ingest([no_vector, kev(cve, T1)], T1)
    pub.publish_from_engine(engine, T1)
    [entry] = latest(pub, T1)["alerts"]
    assert entry["cvss_score"] is None
    STRICT_1_2.validate(latest(pub, T1))


def test_entries_are_the_same_after_restore():
    """El job de publicación carga lo publicado de la BD (`restore`): mismas entradas, mismos bytes.

    Por eso cada campo sale del registro y no de los hechos que solo tiene quien lo publicó.
    """
    _, pub = run_day(devices=DEVICES)
    fresh = FeedPublisher(pub.audience, CONFIG, pub.signer, pub.lists, devices=DEVICES)
    fresh.restore(
        [(i, body, level) for i, (body, _sha, level) in pub.published_records().items()],
        {f: log.entries() for f, log in pub.logs.items()},
    )
    assert fresh.alerts_latest(T3).body == pub.alerts_latest(T3).body


def test_level_changed_at_is_the_last_change_to_the_current_level():
    rec = {
        "modified": "2099-03-02T10:00:00Z",
        "database_specific": {
            "vuln_sentinel": {
                "level_history": [
                    {"level": "B", "from": "none", "at": "2099-03-01T10:00:00Z"},
                    {"level": "A", "from": "B", "at": "2099-03-01T11:00:00Z"},
                    {"level": "B", "from": "A", "at": "2099-03-01T12:00:00Z"},  # bajada manual
                ],
                "signals": {"kev": {"cisa": False}},
            }
        },
    }
    entry = latest_entry("VS-CVE-2099-1012", rec, Level.B, "0" * 64)
    assert entry["first_alerted_at"] == "2099-03-01T10:00:00Z"
    assert entry["level_changed_at"] == "2099-03-01T12:00:00Z"
    # Sin historial (no debería pasar): null, nunca una fecha inventada.
    rec["database_specific"]["vuln_sentinel"]["level_history"] = []
    entry = latest_entry("VS-CVE-2099-1012", rec, Level.B, "0" * 64)
    assert entry["first_alerted_at"] is None and entry["level_changed_at"] is None


# -- CVE retiradas (VS-DATA-1, decisión 2, opción b) ----------------------------------------------


def test_withdrawn_cve_keeps_its_level_and_is_marked():
    """La A pasa a REJECTED: sigue en A, con `withdrawn: true` y `withdrawn_at`. Nadie la baja."""
    engine, pub = make()
    cve = "CVE-2099-1013"
    engine.ingest([vuln(cve), cve5_affected(cve), ssvc(cve), kev(cve, T1)], T1)
    pub.publish_from_engine(engine, T1)
    assert engine.level(cve) is Level.A
    engine.ingest([vuln(cve, observed=T2, withdrawn=T2)], T2)
    pub.publish_from_engine(engine, T2)
    assert engine.level(cve) is Level.A
    doc = latest(pub, T2)
    STRICT_1_2.validate(doc)
    [entry] = doc["alerts"]
    assert entry["level"] == "A"
    assert entry["withdrawn"] is True
    assert entry["withdrawn_at"] == pub.record(entry["id"])["withdrawn"] == "2099-03-01T15:05:00Z"
    # Sigue en el índice de alertas: el consumidor ve el cambio.
    assert pub.logs["alerts"].entries()[-1].type == "withdrawn"


def test_schema_ties_withdrawn_and_withdrawn_at():
    _, pub = run_day()
    doc = latest(pub)
    STRICT_1_2.validate(doc)
    for withdrawn, at in ((True, None), (False, "2099-03-01T15:05:00Z")):
        bad = copy.deepcopy(doc)
        bad["alerts"][0].update(withdrawn=withdrawn, withdrawn_at=at)
        assert not STRICT_1_2.is_valid(bad)


# -- compatibilidad con 1.0.0 ---------------------------------------------------------------------


def test_1_1_only_adds_fields_to_1_0():
    """Cada propiedad de 1.0.0 sigue igual en 1.1.0; lo único nuevo son los campos de la entrada."""
    old = SCHEMA["$defs"]["alerts_latest"]
    new = SCHEMA_1_1
    assert set(new["properties"]) == set(old["properties"])
    assert set(new["required"]) == set(old["required"])
    for key in old["properties"]:
        if key not in ("schema_version", "alerts"):
            assert new["properties"][key] == old["properties"][key], key
    old_item = old["properties"]["alerts"]["items"]
    new_item = new["$defs"]["alert"]
    assert set(new_item["properties"]) - set(old_item["properties"]) == set(NEW_FIELDS)
    assert set(new_item["required"]) == set(old_item["required"]) | set(NEW_FIELDS)
    # Mismos tipos en lo de 1.0.0 (las referencias apuntan a definiciones idénticas).
    for key in OLD_FIELDS:
        a, b = old_item["properties"][key], new_item["properties"][key]
        if "$ref" in a:
            name = a["$ref"].rsplit("/", 1)[1]
            assert SCHEMA["$defs"][name] == new["$defs"][name], key
        else:
            assert a == b, key


def test_1_0_client_still_validates_1_1_documents():
    """Un documento 1.1.0 tal cual lo valida un lector de 1.0.0 (cambio compatible)."""
    reader = tolerant_1_0_reader()
    doc = json.loads((ROOT / "tests/fixtures/alerts-1.1.0/latest.json").read_bytes())
    assert doc["schema_version"] == "1.1.0" and doc["alerts"]
    reader.validate(doc)
    # Control: el lector sigue exigiendo lo de 1.0.0.
    broken = copy.deepcopy(doc)
    del broken["alerts"][0]["sha256"]
    assert not reader.is_valid(broken)
    # Y la proyección a 1.0.0 es un 1.0.0 estricto.
    as_1_0 = {**doc, "schema_version": "1.0.0"}
    as_1_0["alerts"] = [{k: a[k] for k in OLD_FIELDS} for a in doc["alerts"]]
    STRICT_1_0.validate(as_1_0)


def test_strict_1_0_rejects_1_1_as_expected():
    """El esquema 1.0.0 estricto (versión fija, objetos cerrados) no acepta 1.1.0: por eso el
    contrato pide a los clientes aceptar `1.x` e ignorar campos desconocidos."""
    _, pub = run_day()
    assert not STRICT_1_0.is_valid(latest(pub))


# -- firma ----------------------------------------------------------------------------------------


@pytest.mark.parametrize("devices", [None, DEVICES])
def test_new_document_is_signed_over_its_exact_bytes(devices):
    _, pub = run_day(devices=devices)
    keys = json.loads(pub.keys().body)
    now = T3 + timedelta(minutes=5)
    doc = pub.alerts_latest(now)
    jws = pub.signature(doc)
    assert jws.path == "/v1/feed/alerts/latest.json.jws"
    assert verify_detached(jws.body.decode(), doc.body, keys) == CONFIG.key_id
    # Un byte distinto no verifica.
    tampered = doc.body.replace(b'"withdrawn":false', b'"withdrawn":true')
    assert tampered != doc.body
    with pytest.raises(SignatureError):
        verify_detached(jws.body.decode(), tampered, keys)
    assert doc.headers["X-VS-Schema"] == "1.2.0"
    assert CVE_EXPOSED in doc.body.decode()
