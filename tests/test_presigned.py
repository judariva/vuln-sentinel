"""ADR-0026: la API sin clave sirve lo que firmó el job de publicación, y nada más.

Sin base de datos: el job (`signable_documents`, `presign`, `keys_row`) firma con la clave de
desarrollo, la API recibe esas filas (`StoredSignature`) y un `UnavailableSigner`.
"""

import json
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import jsonschema
import pytest
from fastapi.testclient import TestClient

from tests.test_api import INSTANCE, NOW, make_app
from tests.test_feed import CONFIG, run_day
from vs.api import ApiConfig, create_app
from vs.feed.publish import KEYS_PATH, LATEST_PATH, StoredSignature
from vs.feed.sign import (
    LocalDevSigner,
    RetiredKey,
    SignatureError,
    SigningUnavailable,
    UnavailableSigner,
    verify_detached,
)
from vs.jobs.publish import closed_days, keys_row, presign, signable_documents
from vs.metrics.store import MemoryMetricsReader

_FEED_SCHEMA = json.loads(
    (Path(__file__).resolve().parents[1] / "schema" / "feed-1.1.0.json").read_text("utf-8")
)
JWKS_SCHEMA = {**_FEED_SCHEMA, "$ref": "#/$defs/jwks"}


def presigned(now=NOW):
    """Publicador como el de la API en Azure: sin clave y con lo que dejó el job."""
    _, pub = run_day()
    signed = presign(pub, signable_documents(pub, pub.published_records(), now), {})
    keys = keys_row(pub, {})
    assert keys is not None
    pub.signer = UnavailableSigner(CONFIG.key_id)
    pub.load_signatures([row for _doc, _jws, row, _exp in signed] + [keys[1]])
    client, _ = make_app(publisher=pub, now=now)
    return client, pub, signed, keys[0]


def test_api_without_key_serves_what_publish_signed():
    client, _pub, signed, keys_doc = presigned()
    resp = client.get(KEYS_PATH)
    assert resp.status_code == 200 and resp.content == keys_doc.body
    jwks = resp.json()
    paths = [doc.path for doc, _jws, _row, _exp in signed]
    assert any(p.startswith("/v1/vulns/") for p in paths)
    assert any("/changes/" in p for p in paths)  # páginas selladas
    assert any(p.startswith("/v1/digest/") for p in paths)
    assert LATEST_PATH in paths
    for path in paths:
        body = client.get(path)
        jws = client.get(path + ".jws")
        assert body.status_code == 200 and jws.status_code == 200, path
        assert jws.headers["content-type"].startswith("application/jose")
        assert verify_detached(jws.text, body.content, jwks) == CONFIG.key_id, path


def published_once():
    """Una ejecución de publish: lo firmado y las filas que deja en `feed_signature`."""
    _, pub = run_day()
    signed = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    keys = keys_row(pub, {})
    assert keys is not None
    return pub, signed, [row for _doc, _jws, row, _exp in signed] + [keys[1]]


def key_history_from(rows):
    """Lo mismo que lee `vs.store.load_key_history`, sacado de unas filas en memoria."""
    stored = next((r.body for r in rows if r.path == KEYS_PATH), None)
    return stored, {r.kid for r in rows if r.jws}


def rotated(rows):
    """VS-KEYROT-1: publish vuelve a correr con una clave nueva sobre lo que dejó la anterior."""
    _, pub = run_day()
    new = LocalDevSigner.generate()  # kid = huella, como en producción
    pub.signer = new
    pub.load_key_history(*key_history_from(rows))
    new_keys = keys_row(pub, {r.path: r.sha256 for r in rows})
    assert new_keys is not None, "el JWKS tiene que cambiar al rotar"
    pub.signer = UnavailableSigner(new.kid)
    pub.load_signatures([*rows, new_keys[1]])
    client, _ = make_app(publisher=pub)
    return client, new


def test_rotation_keeps_verifying_what_was_signed_before():
    _pub, signed, rows = published_once()
    client, new = rotated(rows)
    jwks = client.get(KEYS_PATH).json()
    assert [k["kid"] for k in jwks["keys"]] == [new.kid, CONFIG.key_id]  # la activa, la primera
    olds = [doc for doc, _jws, _row, _exp in signed if doc.path.startswith("/v1/vulns/")]
    assert olds
    for doc in olds:
        jws = client.get(doc.path + ".jws")
        assert jws.status_code == 200, doc.path
        # Lo firmado antes de rotar verifica con el JWKS que se sirve después.
        assert verify_detached(jws.text, client.get(doc.path).content, jwks) == CONFIG.key_id


def test_rotation_drops_a_key_nothing_uses():
    _pub, _signed, rows = published_once()
    # Nada guardado sigue firmado con la clave anterior: solo queda el JWKS.
    client, new = rotated([r for r in rows if r.path == KEYS_PATH])
    assert [k["kid"] for k in client.get(KEYS_PATH).json()["keys"]] == [new.kid]


def test_rotation_with_a_stale_alias_fails_closed():
    """Un alias (`legacy_key_ids`) de la clave nueva con el `kid` de la anterior: el job para."""
    _pub, _signed, rows = published_once()
    _, pub = run_day()
    pub.signer = LocalDevSigner.generate()
    pub.config = replace(pub.config, key_id=None, legacy_key_ids=(CONFIG.key_id,))
    pub.load_key_history(*key_history_from(rows))
    with pytest.raises(ValueError, match=CONFIG.key_id):
        keys_row(pub, {})


def test_order_is_active_then_configured_then_retained():
    """`previous` (a mano) va antes que las retenidas del historial, y ningún `kid` se repite."""
    _pub, _signed, rows = published_once()
    _, pub = run_day()
    new, manual = LocalDevSigner.generate(), LocalDevSigner.generate("example-manual")
    pub.signer = new
    pub.load_key_history(*key_history_from(rows))
    keys = json.loads(pub.keys((manual,)).body)["keys"]
    assert [k["kid"] for k in keys] == [new.kid, "example-manual", CONFIG.key_id]
    jsonschema.validate({"keys": keys}, JWKS_SCHEMA)


def test_api_with_previous_signers_also_keeps_retained_keys():
    """La API que compone el JWKS (`previous_signers`) usa la misma función que el job."""
    _pub, signed, rows = published_once()
    _, pub = run_day()
    new, manual = LocalDevSigner.generate(), LocalDevSigner.generate("example-manual")
    pub.signer = new
    pub.load_signatures(rows)  # como DbFeed: el historial sale de las firmas cargadas
    cfg = ApiConfig(
        instance=INSTANCE,
        publisher=pub,
        metrics=MemoryMetricsReader(),
        previous_signers=(manual,),
        clock=lambda: NOW,
    )
    client = TestClient(create_app(cfg))
    jwks = client.get(KEYS_PATH).json()
    assert [k["kid"] for k in jwks["keys"]] == [new.kid, "example-manual", CONFIG.key_id]
    record = next(doc for doc, _jws, _row, _exp in signed if doc.path.startswith("/v1/vulns/"))
    jws = client.get(record.path + ".jws").text
    assert verify_detached(jws, client.get(record.path).content, jwks) == CONFIG.key_id


@pytest.mark.parametrize(
    "bad",
    [
        {"kty": "EC", "crv": "P-256", "x": "AA", "y": "AA", "kid": "example-2026-01"},
        {"kty": "RSA", "n": "AQAB", "e": "AQAB", "kid": "example-2026-01"},
        {"kty": "EC", "crv": "P-256", "kid": "example-2026-01", "d": "AA"},
    ],
)
def test_a_corrupt_stored_key_in_use_stops_publish(bad):
    """Un JWKS guardado con una clave en uso que no es P-256 válida: el job para (fail-closed)."""
    _, pub = run_day()
    pub.signer = LocalDevSigner.generate()
    pub.load_key_history(json.dumps({"keys": [bad]}).encode(), {"example-2026-01"})
    with pytest.raises(SignatureError):
        pub.keys()
    # La misma entrada corrupta con un `kid` que nada usa se ignora.
    pub.load_key_history(json.dumps({"keys": [bad]}).encode(), set())
    assert [k["kid"] for k in json.loads(pub.keys().body)["keys"]] == [pub.signer.kid]


def test_retired_key_never_signs():
    old = LocalDevSigner.generate("example-old")
    retired = RetiredKey({**old.public_jwk(), "extra": "x"})
    assert retired.public_jwk() == old.public_jwk()  # sin campos de más
    with pytest.raises(SigningUnavailable):
        retired.sign(b"x")


def test_a_kid_in_use_without_key_is_logged(capsys):
    _, pub = run_day()
    pub.load_key_history(None, {CONFIG.key_id, "example-lost"})
    keys_row(pub, {})
    out = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line]
    assert {"event": "keys_missing", "kids": ["example-lost"]}.items() <= out[-1].items()


def test_without_rotation_the_jwks_does_not_change():
    first, _signed, rows = published_once()
    stored = next(r for r in rows if r.path == KEYS_PATH)
    _, again = run_day()
    again.signer = first.signer
    again.load_key_history(*key_history_from(rows))
    assert keys_row(again, {r.path: r.sha256 for r in rows}) is None
    assert again.keys().sha256 == stored.sha256


def test_latest_is_the_one_publish_signed():
    client, _pub, signed, _keys = presigned()
    stored = next(doc for doc, _jws, _row, _exp in signed if doc.path == LATEST_PATH)
    # La API no lo regenera con su reloj: sirve los bytes que se firmaron.
    assert client.get(LATEST_PATH).content == stored.body


def test_head_of_the_index_needs_a_key():
    client, *_ = presigned()
    assert client.get("/v1/feed/all/changes").status_code == 200
    resp = client.get("/v1/feed/all/changes.jws")
    assert resp.status_code == 503 and resp.json()["error"] == "signing_unavailable"


def test_a_signature_of_other_bytes_is_never_served():
    _, pub = run_day()
    doc = pub.vuln(sorted(pub.published_records())[0])
    jws = pub.signature(doc).body.decode("ascii")
    pub.signer = UnavailableSigner(CONFIG.key_id)
    pub.load_signatures([StoredSignature(doc.path, "0" * 64, jws, CONFIG.key_id)])
    client, _ = make_app(publisher=pub)
    assert client.get(doc.path).status_code == 200
    assert client.get(doc.path + ".jws").status_code == 503


def test_stored_body_must_match_its_hash():
    with pytest.raises(ValueError):
        StoredSignature("/v1/feed/alerts/latest.json", "0" * 64, None, CONFIG.key_id, b"{}")


def test_presign_skips_what_is_already_signed():
    _, pub = run_day()
    first = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    already = {row.path: row.sha256 for _doc, _jws, row, _exp in first}
    again = presign(pub, signable_documents(pub, pub.published_records(), NOW), already)
    assert again == []
    assert keys_row(pub, {KEYS_PATH: pub.keys().sha256}) is None


def test_bodies_only_for_what_the_api_cannot_rebuild():
    _, pub = run_day()
    rows = [row for _d, _j, row, _e in presign(pub, signable_documents(pub, [], NOW), {})]
    with_body = {r.path for r in rows if r.body is not None}
    assert with_body == {LATEST_PATH}
    assert all(r.jws for r in rows)


def test_what_expires_with_retention():
    _, pub = run_day()
    retention = timedelta(days=CONFIG.retention_days)
    signed = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    for doc, _jws, _row, expires in signed:
        if doc.path.startswith("/v1/vulns/") or doc.path == LATEST_PATH:
            assert expires is None, doc.path
        else:
            assert expires is not None and expires > NOW and expires <= NOW + retention, doc.path


def test_closed_days_are_inside_the_retention():
    days = closed_days(NOW, timedelta(days=3))
    assert days[-1] == NOW.date() - timedelta(days=1)
    assert days[0] == (NOW - timedelta(days=3)).date()


@pytest.mark.parametrize(
    ("path", "status"),
    [
        ("/v1/feed/all/changes/2099-03-02T10.json", 404),  # hora en curso: no sellada
        ("/v1/feed/all/changes/2099-3-1T1.json", 400),
        ("/v1/feed/nada/changes/2099-03-01T13.json", 404),
        ("/v1/feed/all/changes/2098-01-01T00.json", 410),
    ],
)
def test_sealed_page_errors(path, status):
    client, *_ = presigned()
    assert client.get(path).status_code == status


def test_closed_hour_without_changes_does_not_exist():
    """VS-REV-1: una hora cerrada sin cambios no se firma; antes daba 200 y su `.jws`, 503."""
    client, _pub, signed, _keys = presigned()
    empty = (NOW - timedelta(hours=2)).strftime("%Y-%m-%dT%H")  # 2099-03-02T08: sin entradas
    path = f"/v1/feed/all/changes/{empty}.json"
    assert path not in {doc.path for doc, _jws, _row, _exp in signed}
    for p in (path, path + ".jws"):
        resp = client.get(p)
        assert resp.status_code == 404, p
        assert resp.json()["error"] == "not_found"
    # Las horas con cambios siguen con su página y su firma.
    sealed = next(doc.path for doc, _j, _r, _e in signed if "/changes/" in doc.path)
    assert client.get(sealed).status_code == 200
    assert client.get(sealed + ".jws").status_code == 200
