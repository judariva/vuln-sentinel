"""Índice de cambios 1.1.0 (VS-API-5): `types[]` por entrada, compatibilidad con 1.0.0, horas ya
selladas con sus bytes, firma, y cómo se guarda en `feed_change` (`type` + `types`, migración
0005, VS-API-5B).

Contrato: `docs/feed/changes-1.x.md`. CVE ficticias (CVE-2099-*), con el montaje de
`tests/test_feed.py`: C a T1, B a T2 (exploit), A a T3 (KEV).
"""

from __future__ import annotations

import copy
import json
from datetime import timedelta
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker

from tests.test_feed import CONFIG, CVE_EXPOSED, SCHEMA, T1, T2, T3, epss, make, run_day
from vs.feed.changes import ChangeEntry
from vs.feed.config import CHANGES_SCHEMA_VERSION, FEED_SCHEMA_VERSION
from vs.feed.osv import CHANGE_TYPES, alert_id, canonical_bytes
from vs.feed.publish import FeedPublisher, changes_page_version
from vs.feed.sign import SignatureError, verify_detached
from vs.rules.levels import Level
from vs.store import change_columns, decode_change

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_1_1 = json.loads((ROOT / "schema" / "changes-1.1.0.json").read_text("utf-8"))
STRICT_1_1 = Draft202012Validator(SCHEMA_1_1, format_checker=FormatChecker())
STRICT_1_0 = Draft202012Validator(
    {"$ref": "#/$defs/changes_page", "$defs": SCHEMA["$defs"]}, format_checker=FormatChecker()
)
EXPOSED = alert_id(CVE_EXPOSED)
SHA = "0" * 64
LATER = T3 + timedelta(hours=3)  # las horas de T1, T2 y T3 ya están cerradas


def tolerant_1_0_reader() -> Draft202012Validator:
    """`changes_page` 1.0.0 como lo lee un cliente 1.0.0 real: acepta `1.x` e ignora lo que no
    conoce (el portal solo mira `entries[].id`, `type`, `level` y `modified`). Lo demás de 1.0.0
    (obligatorios, tipos, patrones, enumeraciones) se mantiene."""
    defs = copy.deepcopy(SCHEMA["$defs"])
    defs["changes_page"]["properties"]["schema_version"] = {
        "type": "string",
        "pattern": r"^1\.\d+\.\d+$",
    }
    del defs["changes_page"]["additionalProperties"]
    del defs["change_entry"]["additionalProperties"]
    return Draft202012Validator({"$ref": "#/$defs/changes_page", "$defs": defs})


def head(pub: FeedPublisher, feed: str = "alerts") -> dict:
    return json.loads(pub.changes_head(feed, None, LATER).body)


def entries_of(doc: dict, ident: str) -> list[dict]:
    return [e for e in doc["entries"] if e["id"] == ident]


# -- types[] --------------------------------------------------------------------------------------


def test_kev_and_level_up_in_one_change_carry_both_types():
    """El caso del brief: entra en KEV y sube a A. `type` sigue siendo `level_up` (1.0.0) y
    `types` lleva los dos, en el orden de prioridad."""
    _engine, pub = run_day()
    doc = head(pub)
    assert doc["schema_version"] == CHANGES_SCHEMA_VERSION == "1.1.0"
    by_time = {e["modified"]: e for e in entries_of(doc, EXPOSED)}
    t3 = by_time["2099-03-01T16:05:00Z"]
    assert t3["level"] == "A" and t3["type"] == "level_up"
    assert t3["types"] == ["level_up", "kev_added"]
    t2 = by_time["2099-03-01T15:05:00Z"]
    assert t2["type"] == "level_up" and t2["types"] == ["level_up", "poc_added"]
    assert by_time["2099-03-01T13:05:00Z"]["types"] == ["new"]
    assert not list(STRICT_1_1.iter_errors(doc))


def test_types_match_the_record_changes():
    """`types` son exactamente los `changes` del registro en ese `modified`: nada se calcula
    aparte."""
    _engine, pub = run_day()
    record = pub.record(EXPOSED)
    for e in entries_of(head(pub, "all"), EXPOSED):
        from_record = [
            c["type"]
            for c in record["database_specific"]["vuln_sentinel"]["changes"]
            if c["at"] == e["modified"]
        ]
        assert e["types"] == from_record


def test_every_entry_published_from_1_1_has_types():
    _engine, pub = run_day()
    for feed in ("all", "alerts"):
        for e in head(pub, feed)["entries"]:
            assert e["types"][0] == e["type"]
            assert e["types"] == sorted(set(e["types"]), key=CHANGE_TYPES.index)


@pytest.mark.parametrize(
    "types",
    [
        ("kev_added", "level_up"),  # fuera de orden
        ("level_up", "level_up"),  # repetido
        ("level_up", "no_such"),  # desconocido
        (),  # vacío
        ("new",),  # type no es el primero
    ],
)
def test_entry_rejects_inconsistent_types(types):
    with pytest.raises(ValueError):
        ChangeEntry(EXPOSED, T1, Level.A, "level_up", SHA, types)


# -- compatibilidad con 1.0.0 ---------------------------------------------------------------------


def test_1_0_client_still_validates_1_1_pages():
    """Un cliente 1.0.0 tolerante valida la cabeza y las horas selladas 1.1.0 tal cual, y sigue
    exigiendo lo de 1.0.0. Proyectada a 1.0.0 (sin `types`), valida con el 1.0.0 estricto."""
    _engine, pub = run_day()
    reader = tolerant_1_0_reader()
    docs = [head(pub, f) for f in ("all", "alerts")]
    docs += [json.loads(d.body) for f in ("all", "alerts") for d in pub.sealed_pages(f, LATER)]
    assert any(any("types" in e for e in d["entries"]) for d in docs)
    for doc in docs:
        assert doc["schema_version"] == "1.1.0"
        assert not list(reader.iter_errors(doc))
        projected = copy.deepcopy(doc)
        projected["schema_version"] = "1.0.0"
        for e in projected["entries"]:
            e.pop("types", None)
        assert not list(STRICT_1_0.iter_errors(projected))
    broken = copy.deepcopy(docs[0])
    del broken["entries"][0]["type"]
    assert list(reader.iter_errors(broken)), "el lector 1.0.0 sigue exigiendo `type`"


def test_strict_1_0_rejects_1_1_as_expected():
    """El 1.0.0 estricto fija la versión y cierra los objetos: no vale un 1.1.0. Documentado."""
    _engine, pub = run_day()
    errors = list(STRICT_1_0.iter_errors(head(pub)))
    assert errors


def test_1_1_only_adds_types_to_1_0():
    """Mismas propiedades de página y mismas definiciones de los cinco campos de 1.0.0."""
    old_page = SCHEMA["$defs"]["changes_page"]["properties"]
    assert set(SCHEMA_1_1["properties"]) == set(old_page)
    old_entry = SCHEMA["$defs"]["change_entry"]
    new_entry = SCHEMA_1_1["$defs"]["change_entry"]
    assert set(new_entry["properties"]) - set(old_entry["properties"]) == {"types"}
    assert new_entry["required"] == old_entry["required"]
    assert SCHEMA_1_1["$defs"]["change_type"] == SCHEMA["$defs"]["change_type"]
    assert list(SCHEMA_1_1["$defs"]["change_type"]["enum"]) == list(CHANGE_TYPES)


# -- horas ya selladas: mismos bytes ---------------------------------------------------------------


def legacy_publisher():
    """(motor, publicador con el índice de antes de 1.1.0, el mismo con `types`).

    Lo de antes se reproduce cargando las entradas sin `types`, como salen de `feed_change` las
    filas anteriores a 0005 (`types` NULL)."""
    engine, pub = run_day()
    records = [(i, body, lvl) for i, (body, _sha, lvl) in pub.published_records().items()]
    legacy = {
        f: [ChangeEntry(e.id, e.modified, e.level, e.type, e.sha256) for e in log.entries()]
        for f, log in pub.logs.items()
    }
    _e, old = make()
    old.restore(records, legacy)
    return engine, old, pub


def test_sealed_hours_before_1_1_keep_their_bytes():
    """Una hora cerrada solo con entradas de antes sigue en 1.0.0, sin `types`, con los bytes de
    1.0.0: ni cambia su ETag ni hay que volver a firmarla."""
    _engine, old, _pub = legacy_publisher()
    pages = old.sealed_pages("all", LATER)
    assert pages
    for page in pages:
        doc = json.loads(page.body)
        assert doc["schema_version"] == "1.0.0"
        assert FEED_SCHEMA_VERSION == "1.1.0"
        assert all("types" not in e for e in doc["entries"])
        assert not list(STRICT_1_0.iter_errors(doc))
        assert page.body == _as_1_0(page.body)


def _as_1_0(body: bytes) -> bytes:
    """Los bytes que daba 1.0.0 para la misma página (mismo canónico, sin `types`)."""
    doc = json.loads(body)
    doc["schema_version"] = "1.0.0"
    for e in doc["entries"]:
        e.pop("types", None)
    return canonical_bytes(doc)


def test_page_version_depends_only_on_its_entries():
    legacy = ChangeEntry(EXPOSED, T1, Level.C, "new", SHA)
    typed = ChangeEntry(EXPOSED, T2, Level.B, "level_up", SHA, ("level_up", "poc_added"))
    assert changes_page_version([]) == "1.0.0"
    assert changes_page_version([legacy]) == "1.0.0"
    assert changes_page_version([legacy, typed]) == "1.1.0"


def test_new_change_after_legacy_restore_has_types():
    """Tras cargar un índice de antes, lo siguiente que se publica ya lleva `types`; la cabeza es
    1.1.0 y mezcla entradas con y sin `types`, lo que el esquema 1.1.0 admite."""
    engine, old, _pub = legacy_publisher()
    engine.ingest([epss(CVE_EXPOSED, "2099-03-02", 0.9, LATER)], LATER)
    entry = old.publish(CVE_EXPOSED, engine.records(CVE_EXPOSED), Level.A, engine.history, LATER)
    assert entry is not None and entry.types == ("updated",)
    doc = json.loads(old.changes_head("all", None, LATER + timedelta(minutes=1)).body)
    assert {("types" in e) for e in doc["entries"]} == {True, False}
    assert not list(STRICT_1_1.iter_errors(doc))


# -- firma ----------------------------------------------------------------------------------------


def test_sealed_page_with_types_is_signed_over_its_exact_bytes():
    _engine, pub = run_day()
    keys = json.loads(pub.keys().body)
    hour = "2099-03-01T16"  # la de T3: level_up + kev_added
    doc = pub.sealed_page("alerts", hour, LATER)
    body = json.loads(doc.body)
    assert body["schema_version"] == "1.1.0"
    assert entries_of(body, EXPOSED)[0]["types"] == ["level_up", "kev_added"]
    jws = pub.signature(doc)
    assert jws.path == doc.path + ".jws"
    assert verify_detached(jws.body.decode(), doc.body, keys) == CONFIG.key_id
    tampered = doc.body.replace(b'"kev_added"', b'"poc_added"')
    assert tampered != doc.body
    with pytest.raises(SignatureError):
        verify_detached(jws.body.decode(), tampered, keys)


def test_head_with_types_is_signed_over_its_exact_bytes():
    _engine, pub = run_day()
    keys = json.loads(pub.keys().body)
    doc = pub.changes_head("alerts", None, LATER)
    assert b'"types":["level_up","kev_added"]' in doc.body
    jws = pub.signature(doc).body.decode()
    assert verify_detached(jws, doc.body, keys) == CONFIG.key_id
    with pytest.raises(SignatureError):
        verify_detached(jws, doc.body.replace(b'"types":["level_up",', b'"types":["new",'), keys)


# -- feed_change: `type` y `types` (migración 0005, VS-API-5B) -------------------------------------


def test_types_round_trip_through_the_columns():
    typed = ChangeEntry(EXPOSED, T3, Level.A, "level_up", SHA, ("level_up", "kev_added"))
    legacy = ChangeEntry(EXPOSED, T1, Level.C, "new", SHA)
    # `type` lleva un solo valor, el de más prioridad; `types`, la lista o NULL.
    assert change_columns(typed) == {"type": "level_up", "types": ["level_up", "kev_added"]}
    assert change_columns(legacy) == {"type": "new", "types": None}
    assert decode_change(EXPOSED, T3, "A", "level_up", ["level_up", "kev_added"], SHA) == typed
    # NULL (fila anterior a 0005) se lee como `[type]`, pero sale como antes: sin `types`.
    assert decode_change(EXPOSED, T1, "C", "new", None, SHA) == legacy
    # Una sola en una fila nueva: `types` de un elemento.
    assert decode_change(EXPOSED, T3, "A", "updated", ["updated"], SHA).types == ("updated",)


def test_type_column_is_what_a_1_0_api_reads():
    """Una API anterior a 0005 solo lee `type`: tiene que ser un único tipo válido de 1.0.0 en
    todas las filas que escribe publish, para que su `ChangeEntry` (sin `types`) lo acepte."""
    _engine, pub = run_day()
    for log in pub.logs.values():
        for e in log.entries():
            cols = change_columns(e)
            assert "," not in cols["type"] and cols["type"] in CHANGE_TYPES
            old = ChangeEntry(e.id, e.modified, e.level, cols["type"], e.sha256)
            assert old.to_json() == {k: v for k, v in e.to_json().items() if k != "types"}


def test_restored_index_gives_the_same_pages():
    """Guardar y recargar (como hacen publish y la API) da los mismos bytes en cabeza y horas."""
    _engine, pub = run_day()
    rows = {f: [_saved_and_loaded(e) for e in log.entries()] for f, log in pub.logs.items()}
    records = [(i, body, lvl) for i, (body, _sha, lvl) in pub.published_records().items()]
    _e, api = make()
    api.restore(records, rows)
    for feed in ("all", "alerts"):
        assert api.changes_head(feed, None, LATER).body == pub.changes_head(feed, None, LATER).body
        assert [d.body for d in api.sealed_pages(feed, LATER)] == [
            d.body for d in pub.sealed_pages(feed, LATER)
        ]


def _saved_and_loaded(e: ChangeEntry) -> ChangeEntry:
    """Lo que hacen `save_feed` y `load_feed_entries` con una entrada, sin base de datos."""
    cols = change_columns(e)
    return decode_change(e.id, e.modified, e.level.label, cols["type"], cols["types"], e.sha256)


def test_legacy_rows_restore_to_the_same_1_0_bytes():
    """Filas de antes de 0005 (`types` NULL): recargadas, sus horas selladas salen en 1.0.0 con
    los mismos bytes que el índice de antes."""
    _engine, old, _pub = legacy_publisher()
    rows = {
        f: [
            decode_change(e.id, e.modified, e.level.label, e.type, None, e.sha256)
            for e in log.entries()
        ]
        for f, log in old.logs.items()
    }
    records = [(i, body, lvl) for i, (body, _sha, lvl) in old.published_records().items()]
    _e, api = make()
    api.restore(records, rows)
    for feed in ("all", "alerts"):
        assert [d.body for d in api.sealed_pages(feed, LATER)] == [
            d.body for d in old.sealed_pages(feed, LATER)
        ]
