"""Snapshot índice del feed `all` (enmienda de ADR-0019 §5, VS-SNAPSHOT-2).

Sin base de datos: el montaje de `tests/test_feed.py` (CVE ficticias, día 2099-03-01 cerrado), el
job firma (`presign`) y la API recibe esas filas y un `UnavailableSigner`, como en Azure. Lo que
pasa por PostgreSQL (generación en `publish.run`, lectura bajo demanda, retención) está en
`tests/test_jobs.py`.
"""

from __future__ import annotations

import hashlib
import json
import zipfile
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from jsonschema import Draft202012Validator

from tests.test_api import DAY, NOW, make_app
from tests.test_feed import CONFIG, run_day
from vs.feed.changes import decode_cursor
from vs.feed.publish import KEYS_PATH
from vs.feed.sign import UnavailableSigner, verify_detached
from vs.feed.snapshot import (
    MANIFEST,
    RETENTION_DAYS,
    IndexRow,
    build_manifest,
    day_end,
    expires_at,
    pack,
    path_day,
    snapshot_path,
    unpack,
)
from vs.jobs.publish import closing_day, keys_row, presign, signable_documents, stores_body
from vs.rules.levels import Level

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "schema" / "snapshot-index-1.0.0.json").read_text(encoding="utf-8"))
CLOSED = date.fromisoformat(DAY)  # NOW es el 2099-03-02 a las 10:00: el 2099-03-01 está cerrado
OLD_CURSOR = "2099-01-01T00:00:00Z,VS-CVE-2099-0001"  # más antiguo que la retención de 30 días


def closed_api(snapshot_days=(CLOSED,), now=NOW):
    """API sin clave con lo que dejó el job, incluido el snapshot de cada día de `snapshot_days`."""
    _, pub = run_day()
    docs = signable_documents(pub, pub.published_records(), now)
    for day in snapshot_days:
        docs.append((pub.snapshot_document(day, pub.index_rows()), expires_at(day)))
    signed = presign(pub, docs, {})
    keys = keys_row(pub, {})
    assert keys is not None
    pub.signer = UnavailableSigner(CONFIG.key_id)
    pub.load_signatures([row for _d, _j, row, _e in signed] + [keys[1]])
    client, _ = make_app(publisher=pub, now=now)
    return client, pub


def local(url: str) -> str:
    return urlsplit(url).path


# -- Hecho: del 410 al índice firmado y a cada registro -------------------------------------------


def test_the_410_link_leads_to_a_signed_index_of_what_vulns_serves():
    client, pub = closed_api()
    gone = client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}")
    assert gone.status_code == 410
    link = local(gone.json()["snapshot"])
    assert link == snapshot_path(CLOSED)

    resp = client.get(link)
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"] == "application/zip"
    assert resp.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert resp.headers["x-vs-schema"] == "1.1.0"
    assert resp.headers["etag"] == f'"{hashlib.sha256(resp.content).hexdigest()}"'

    jws = client.get(link + ".jws")
    assert jws.status_code == 200 and jws.headers["content-type"].startswith("application/jose")
    keys = client.get(KEYS_PATH).json()
    assert verify_detached(jws.text, resp.content, keys) == CONFIG.key_id

    manifest = unpack(resp.content)
    assert not list(Draft202012Validator(SCHEMA).iter_errors(manifest))
    assert manifest["day"] == DAY and manifest["count"] == len(manifest["records"])
    assert {r["id"] for r in manifest["records"]} == set(pub.published_records())
    for rec in manifest["records"]:
        vuln = client.get(f"/v1/vulns/{rec['id']}.json")
        assert vuln.status_code == 200, rec["id"]
        assert hashlib.sha256(vuln.content).hexdigest() == rec["sha256"], rec["id"]
        assert json.loads(vuln.content)["modified"] == rec["modified"], rec["id"]
        assert Level.parse(rec["level"]) == pub.published_records()[rec["id"]][2]


def test_replaying_from_the_cursor_gives_only_what_changed_after_the_close():
    client, _pub = closed_api()
    manifest = unpack(client.get(snapshot_path(CLOSED)).content)
    page = client.get(f"/v1/feed/all/changes?since={manifest['cursor']}").json()
    # Nada publicado después del cierre en el montaje: el índice está al día.
    assert page["entries"] == []
    assert decode_cursor(manifest["cursor"])[0] < day_end(CLOSED)


def test_the_410_points_to_the_last_snapshot_that_exists():
    # Publicación sin correr aún tras la medianoche: el último que existe es el de anteayer.
    older = CLOSED - timedelta(days=1)
    client, _ = closed_api(snapshot_days=(older,))
    link = local(client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()["snapshot"])
    assert link == snapshot_path(older)
    assert client.get(link).status_code == 200


def test_the_410_ignores_a_snapshot_of_today_or_later():
    # Un día sin cerrar no puede tener snapshot; si apareciera, el enlace no lo usa.
    older = CLOSED - timedelta(days=2)
    client, _ = closed_api(snapshot_days=(older, CLOSED + timedelta(days=1)))
    gone = client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()
    assert local(gone["snapshot"]) == snapshot_path(older)


def test_the_410_body_follows_its_schema():
    client, _ = closed_api()
    feed = json.loads((ROOT / "schema" / "feed-1.1.0.json").read_text(encoding="utf-8"))
    gone = client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()
    validator = Draft202012Validator({"$defs": feed["$defs"], "$ref": "#/$defs/gone"})
    assert not list(validator.iter_errors(gone))


def test_the_signature_is_immutable_jws():
    client, _ = closed_api()
    jws = client.get(snapshot_path(CLOSED) + ".jws")
    assert jws.status_code == 200
    assert jws.headers["content-type"].startswith("application/jose")
    assert jws.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert jws.headers["x-vs-schema"] == "1.1.0"


def test_a_snapshot_without_its_body_is_not_served():
    client, pub = closed_api(snapshot_days=())
    doc = pub.snapshot_document(CLOSED, pub.index_rows())
    from vs.feed.publish import StoredSignature

    pub.load_signatures([StoredSignature(doc.path, doc.sha256, "e30..sig", CONFIG.key_id, None)])
    assert client.get(doc.path).status_code == 404
    assert client.get(doc.path + ".jws").status_code == 404


def test_without_any_snapshot_the_410_keeps_yesterday():
    client, _ = closed_api(snapshot_days=())
    link = local(client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()["snapshot"])
    assert link == snapshot_path(CLOSED)
    assert client.get(link).status_code == 404


@pytest.mark.parametrize(
    ("path", "status"),
    [
        (snapshot_path(CLOSED - timedelta(days=3)), 404),
        (snapshot_path(CLOSED - timedelta(days=3)) + ".jws", 404),
        ("/v1/feed/all/snapshot/2099-3-1.zip", 400),
        ("/v1/feed/all/snapshot/no-es-un-dia.zip.jws", 400),
    ],
)
def test_missing_or_malformed_day(path, status):
    client, _ = closed_api()
    resp = client.get(path)
    assert resp.status_code == status
    assert resp.headers["cache-control"] == "no-store"


def test_etag_gives_304():
    client, _ = closed_api()
    first = client.get(snapshot_path(CLOSED))
    again = client.get(snapshot_path(CLOSED), headers={"If-None-Match": first.headers["etag"]})
    assert again.status_code == 304 and again.content == b""


def test_a_snapshot_without_its_signature_is_not_served():
    client, pub = closed_api(snapshot_days=())
    doc = pub.snapshot_document(CLOSED, pub.index_rows())
    from vs.feed.publish import StoredSignature

    pub.load_signatures([StoredSignature(doc.path, doc.sha256, None, CONFIG.key_id, doc.body)])
    assert client.get(doc.path).status_code == 404


# -- Determinismo ---------------------------------------------------------------------------------


def test_two_generations_give_the_same_bytes():
    _, a = run_day()
    _, b = run_day()
    first = a.snapshot_document(CLOSED, a.index_rows()).body
    second = b.snapshot_document(CLOSED, list(reversed(b.index_rows()))).body
    assert first == second


def test_the_zip_has_only_the_manifest_with_fixed_metadata():
    _, pub = run_day()
    body = pub.snapshot_document(CLOSED, pub.index_rows()).body
    with zipfile.ZipFile(BytesIO(body)) as zf:
        (info,) = zf.infolist()
        assert info.filename == MANIFEST
        assert info.date_time == (2099, 3, 1, 0, 0, 0)
        assert info.compress_type == zipfile.ZIP_DEFLATED


def test_unpack_rejects_extra_files():
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(MANIFEST, "{}")
        zf.writestr("otro.json", "{}")
    with pytest.raises(ValueError):
        unpack(buf.getvalue())


# -- Manifiesto -----------------------------------------------------------------------------------


def row(ident: str, modified: datetime, level: Level = Level.NONE) -> IndexRow:
    return IndexRow(ident, modified, level, hashlib.sha256(ident.encode()).hexdigest())


def test_only_what_was_in_force_at_the_close():
    end = day_end(CLOSED)
    rows = [
        row("VS-CVE-2099-0002", end - timedelta(microseconds=1), Level.A),
        row("VS-CVE-2099-0001", end - timedelta(hours=5)),
        row("VS-CVE-2099-0003", end),  # ya es del día siguiente
    ]
    manifest = build_manifest(CLOSED, rows)
    assert [r["id"] for r in manifest["records"]] == ["VS-CVE-2099-0001", "VS-CVE-2099-0002"]
    assert manifest["cursor"].endswith(",VS-CVE-2099-0002")
    assert manifest["closed_at"] == "2099-03-02T00:00:00Z"
    assert not list(Draft202012Validator(SCHEMA).iter_errors(manifest))


def test_empty_index_is_valid_and_has_no_cursor():
    manifest = build_manifest(CLOSED, [])
    assert manifest["cursor"] is None and manifest["count"] == 0
    assert not list(Draft202012Validator(SCHEMA).iter_errors(manifest))
    assert unpack(pack(manifest)) == manifest


def test_repeated_ids_are_rejected():
    when = day_end(CLOSED) - timedelta(hours=1)
    with pytest.raises(ValueError):
        build_manifest(CLOSED, [row("VS-CVE-2099-0001", when), row("VS-CVE-2099-0001", when)])


# -- Cuándo se genera y cuánto se guarda ----------------------------------------------------------


def test_closing_day_is_the_first_run_after_midnight():
    after = datetime(2099, 3, 2, 0, 5, tzinfo=UTC)
    assert closing_day({"modified": "2099-03-01T23:55:00Z"}, after) == CLOSED
    # Ya hubo una ejecución hoy: ese snapshot ya se hizo (o no se puede reconstruir).
    assert closing_day({"modified": "2099-03-02T00:01:00Z"}, after) is None
    # Sin ejecución anterior no hay feed que congelar.
    assert closing_day({}, after) is None
    # Publicación parada días: el índice de ayer es lo vigente, que no ha cambiado.
    assert closing_day({"modified": "2099-02-25T10:00:00Z"}, after) == CLOSED


def test_retention_is_seven_days_after_the_close():
    assert RETENTION_DAYS == 7
    assert expires_at(CLOSED) == day_end(CLOSED) + timedelta(days=7)


def test_the_job_keeps_the_body_and_the_api_does_not_load_it_with_the_feed():
    assert stores_body(snapshot_path(CLOSED))
    assert path_day(snapshot_path(CLOSED)) == CLOSED
    assert path_day("/v1/feed/all/snapshot/2099-03-01.zip.jws") is None
