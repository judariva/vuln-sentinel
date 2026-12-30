"""Contrato §6: versión de esquema del publicador (feed 1.2.0 y alertas 1.2.0).

`device_type` se amplía de 8 a 12 tipos como versión menor compatible. Lo que se prueba aquí es
el lado del publicador (`src/vs/feed/config.py`): los documentos **nuevos** llevan la versión
1.2.0 y validan con el esquema 1.2.0, y los documentos **antiguos ya firmados** siguen validando
con su propio esquema y con su propia firma.

El montaje es el mismo de `tests/test_feed.py` (CVE `CVE-2099-*` ficticias, hosts ficticios).
"""

from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker

from tests.test_api import NOW, make_app
from tests.test_feed import CHANGES_1_1, CONFIG, run_day
from vs.feed.config import (
    ALERTS_LATEST_SCHEMA_VERSION,
    CHANGES_SCHEMA_VERSION,
    FEED_SCHEMA_VERSION,
)
from vs.feed.osv import canonical_bytes, sha256_hex
from vs.feed.publish import LATEST_PATH, Document, StoredSignature
from vs.feed.sign import UnavailableSigner, verify_detached
from vs.jobs.publish import keys_row, presign, signable_documents

ROOT = Path(__file__).resolve().parents[1]
LATER = NOW + timedelta(days=1)


def schema(name: str) -> dict:
    return json.loads((ROOT / "schema" / f"{name}.json").read_text(encoding="utf-8"))


FEED_1_0 = schema("feed-1.0.0")
FEED_1_1 = schema("feed-1.1.0")
FEED_1_2 = schema("feed-1.2.0")
LATEST_1_1 = schema("alerts-latest-1.1.0")
LATEST_1_2 = schema("alerts-latest-1.2.0")

TIPOS_DE_ANTES = (
    None,
    "unknown",
    "server",
    "endpoint",
    "mobile",
    "router",
    "firewall_vpn",
    "database",
    "cloud",
)
TIPOS_NUEVOS = ("web_app", "library", "iot_ot", "os")


def embedded(feed_schema: dict, name: str) -> dict:
    """Un `$defs` del feed como esquema suelto."""
    return {"$defs": feed_schema["$defs"], "$ref": f"#/$defs/{name}"}


def errors(doc, sch: dict) -> list[str]:
    if "$defs" not in sch:
        sch = {"$defs": FEED_1_2["$defs"], **sch}  # referencias internas del feed 1.2.0
    v = Draft202012Validator(sch, format_checker=FormatChecker())
    return [f"{list(e.path)}: {e.message}" for e in v.iter_errors(doc)]


def assert_valid(doc, sch: dict) -> None:
    found = errors(doc, sch)
    assert not found, "\n".join(found)


# -- versión por defecto ------------------------------------------------------------------------


def test_versiones_del_publicador():
    assert FEED_SCHEMA_VERSION == "1.2.0"
    assert ALERTS_LATEST_SCHEMA_VERSION == "1.2.0"
    # El índice de cambios no se toca en este encargo: `device_type` no vive ahí.
    assert CHANGES_SCHEMA_VERSION == "1.1.0"


def test_el_esquema_1_2_0_de_alertas_declara_la_misma_version_que_el_publicador():
    assert LATEST_1_2["properties"]["schema_version"]["const"] == (ALERTS_LATEST_SCHEMA_VERSION)
    # Dentro del feed, `$defs.alerts_latest` sigue fijando 1.0.0: esa versión es la del documento
    # embebido en las horas, que no cambia aquí.
    assert FEED_1_2["$defs"]["alerts_latest"]["properties"]["schema_version"]["const"] == "1.0.0"


# -- documentos nuevos --------------------------------------------------------------------------


def test_documentos_nuevos_llevan_cabecera_1_2_0():
    _, pub = run_day()
    docs = [
        pub.vuln("VS-CVE-2099-1001"),
        pub.changes_head("all", None, LATER),
        pub.changes_head("alerts", None, LATER),
        pub.alerts_latest(LATER),
        *pub.sealed_pages("all", LATER),
        *pub.sealed_pages("alerts", LATER),
        pub.keys(),
    ]
    for doc in docs:
        assert doc.headers["X-VS-Schema"] == "1.2.0", doc.path
        assert doc.headers["X-VS-Schema"] == FEED_SCHEMA_VERSION, doc.path
        assert pub.signature(doc).headers["X-VS-Schema"] == "1.2.0", doc.path


def test_documentos_nuevos_validan_con_su_esquema_1_2_0():
    _, pub = run_day()
    record = embedded(FEED_1_2, "record")
    for ident in ("VS-CVE-2099-1001", "VS-CVE-2099-1002", "VS-CVE-2099-1003"):
        assert_valid(pub.record(ident), record)
        assert_valid(json.loads(pub.vuln(ident).body), record)
    for feed in ("all", "alerts"):
        # El índice y sus horas siguen en 1.1.0: no llevan `device_type` y conservan su esquema.
        head = json.loads(pub.changes_head(feed, None, LATER).body)
        assert head["schema_version"] == "1.1.0"
        assert_valid(head, CHANGES_1_1)
        for sealed in pub.sealed_pages(feed, LATER):
            body = json.loads(sealed.body)
            assert body["schema_version"] == "1.1.0"
            assert_valid(body, CHANGES_1_1)
    latest = json.loads(pub.alerts_latest(LATER).body)
    assert latest["schema_version"] == "1.2.0"
    assert_valid(latest, LATEST_1_2)
    assert_valid(json.loads(pub.keys().body), embedded(FEED_1_2, "jwks"))


def test_el_esquema_anterior_no_admite_la_version_nueva_y_el_nuevo_si():
    """Subir la versión menor cambia la constante: un validador 1.1.0 estricto rechaza el documento
    nuevo por `schema_version` y por nada más; el 1.2.0 lo acepta entero."""
    _, pub = run_day()
    latest = json.loads(pub.alerts_latest(LATER).body)
    found = errors(latest, LATEST_1_1)
    assert len(found) == 1 and found[0].startswith("['schema_version']"), found
    assert_valid(latest, LATEST_1_2)


# -- documentos antiguos ya firmados ------------------------------------------------------------


def presigned():
    """Publicador como el de la API en Azure: sin clave y con lo que firmó el job (ADR-0026)."""
    _, pub = run_day()
    signed = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    keys = keys_row(pub, {})
    assert keys is not None
    pub.signer = UnavailableSigner(CONFIG.key_id)
    pub.load_signatures([row for _doc, _jws, row, _exp in signed] + [keys[1]])
    return pub, signed, keys[0]


def is_page(doc) -> bool:
    """Página del índice (cabeza o hora sellada): las que se publican como `changes-1.1.0`."""
    return isinstance(doc, dict) and doc.get("kind") == "changes"


def is_record(doc) -> bool:
    return isinstance(doc, dict) and doc.get("schema_version") == "1.9.2"


def is_digest(doc) -> bool:
    return isinstance(doc, dict) and doc.get("kind") == "digest"


def schema_for(path: str, doc) -> dict:
    """El esquema con el que se publicó el documento antes de 1.2.0 (el resumen del día no se
    comprueba aquí: se sirve sin esquema de contrato)."""
    if path == LATEST_PATH:
        return LATEST_1_1
    if is_page(doc):
        return CHANGES_1_1
    assert is_record(doc), f"sin esquema conocido para {path}"
    for sch in (FEED_1_1, FEED_1_0):
        if not errors(doc, embedded(sch, "record")):
            return embedded(sch, "record")
    raise AssertionError(f"el registro de {path} no valida con 1.1.0 ni 1.0.0")


def to_before(path: str, doc: dict) -> dict:
    """El documento como lo dejaba el publicador anterior: solo cambia la versión declarada."""
    if path == LATEST_PATH:
        return {**doc, "schema_version": "1.1.0"}
    return doc


def test_firmados_antiguos_siguen_validando_con_su_esquema():
    """Lo que se firmó antes de 1.2.0 valida con el esquema de entonces: la ampliación es aditiva
    y no reescribe versiones."""
    _pub, signed, keys_doc = presigned()
    jwks = json.loads(keys_doc.body)
    paths = [doc.path for doc, _jws, _row, _exp in signed]
    assert any(p.startswith("/v1/vulns/") for p in paths)
    assert any("/changes/" in p for p in paths)
    assert LATEST_PATH in paths
    tipos = set()
    validados = 0
    for doc, jws, row, _exp in signed:
        body = json.loads(doc.body)
        if not is_digest(body):  # el resumen del día no es contrato de feed: sin esquema
            old = to_before(doc.path, body)
            assert_valid(old, schema_for(doc.path, old))
            validados += 1
        assert row.sha256 == doc.sha256
        assert verify_detached(jws.body.decode(), doc.body, jwks) == CONFIG.key_id, doc.path
        if doc.path == LATEST_PATH:
            tipos = {a.get("device_type") for a in body["alerts"]}
    assert validados >= 3
    # Los firmados de antes no llevan los tipos nuevos: 1.1.0 no los admite.
    assert tipos <= set(TIPOS_DE_ANTES)


def test_un_documento_antiguo_firmado_se_sirve_tal_cual():
    """Un `alerts/latest.json` 1.1.0 con su firma de entonces se sirve byte a byte; la cabecera de
    servicio es la actual y la firma antigua verifica con el JWKS."""
    pub, _signed, _keys_doc = presigned()
    signer_pub = run_day()[1]  # el firmante de desarrollo del montaje
    jwks = json.loads(signer_pub.keys().body)
    old_doc = {**json.loads(signer_pub.alerts_latest(NOW).body), "schema_version": "1.1.0"}
    old_body = canonical_bytes(old_doc)
    old_jws = signer_pub.signature(Document(LATEST_PATH, old_body, {"X-VS-Schema": "1.1.0"}))
    assert verify_detached(old_jws.body.decode(), old_body, jwks) == CONFIG.key_id
    assert_valid(old_doc, LATEST_1_1)

    row = StoredSignature(
        LATEST_PATH, sha256_hex(old_body), old_jws.body.decode(), CONFIG.key_id, old_body
    )
    pub.load_signatures([row])
    client, _ = make_app(now=NOW, publisher=pub)
    served = client.get(LATEST_PATH)
    assert served.status_code == 200 and served.content == old_body
    assert json.loads(served.content)["schema_version"] == "1.1.0"
    assert served.headers["x-vs-schema"] == "1.2.0"  # lo que declara el servidor
    # El `.jws` con `b64: false` va en JSON string: sus bytes son el contenido exacto que verifica.
    served_jws = client.get(LATEST_PATH + ".jws").content.decode("ascii")
    assert served_jws == old_jws.body.decode("ascii")
    assert verify_detached(served_jws, served.content, jwks) == CONFIG.key_id


@pytest.mark.parametrize("tipo", [*TIPOS_DE_ANTES, *TIPOS_NUEVOS])
def test_el_documento_nuevo_admite_los_12_tipos_y_lo_antiguo_no_cambia(tipo):
    """La ampliación es la del enum de `device_type`: el documento nuevo admite cualquiera de los
    12 tipos, y lo que valía antes de 1.2.0 sigue valiendo con su esquema; los tipos nuevos no."""
    _, pub = run_day()
    latest = json.loads(pub.alerts_latest(LATER).body)
    assert latest["alerts"], "el montaje tiene que dejar al menos una alerta"
    latest["alerts"][0]["device_type"] = tipo
    assert_valid(latest, LATEST_1_2)
    old = {**latest, "schema_version": "1.1.0"}
    if tipo in TIPOS_DE_ANTES:
        assert_valid(old, LATEST_1_1)  # ya existía: lo antiguo sigue validando
    else:
        assert any(e.startswith("['alerts'") for e in errors(old, LATEST_1_1))  # tipo nuevo
