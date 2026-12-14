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
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from jsonschema import Draft202012Validator
from sqlalchemy import create_engine

from tests.test_api import DAY, INSTANCE, NOW, make_app
from tests.test_feed import CONFIG, CVE_OTHER, LISTS, kev, make, run_day, vuln
from vs.api import serve
from vs.api.app import api_audience
from vs.feed.changes import decode_cursor
from vs.feed.osv import alert_id, ts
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


AFTER_CLOSE = NOW - timedelta(hours=1)  # 2099-03-02 09:00: ya es del día siguiente al cierre
CLOSED_RUN = day_end(CLOSED) - timedelta(microseconds=1)  # empieza justo antes de la medianoche


def closed_api(snapshot_days=(CLOSED,), now=NOW, *, index=None, after_close=False):
    """API sin clave con lo que dejó el job, incluido el snapshot de cada día de `snapshot_days`.

    El índice se congela con lo publicado el día cerrado (o `index`, si se da). Con `after_close`,
    después del cierre se publica un cambio de `CVE_OTHER` (entra en KEV), como en producción: el
    índice no lo lleva y el feed de cambios sí.
    """
    engine, pub = run_day()
    frozen = pub.index_rows() if index is None else index
    if after_close:
        engine.ingest([kev(CVE_OTHER, AFTER_CLOSE)], AFTER_CLOSE)
        pub.publish_from_engine(engine, AFTER_CLOSE)
    docs = signable_documents(pub, pub.published_records(), now)
    for day in snapshot_days:
        docs.append((pub.snapshot_document(day, frozen), expires_at(day)))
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
    client, pub = closed_api(after_close=True)
    manifest = unpack(client.get(snapshot_path(CLOSED)).content)
    assert decode_cursor(manifest["cursor"])[0] < day_end(CLOSED)
    page = client.get(f"/v1/feed/all/changes?since={manifest['cursor']}").json()
    # Solo el cambio de después del cierre: ni lo que ya lleva el índice ni nada repetido.
    other = alert_id(CVE_OTHER)
    assert [e["id"] for e in page["entries"]] == [other]
    assert not page["has_more"]
    # Índice + cambios desde `cursor` = lo que sirve /v1/vulns, y el índice solo no basta.
    state = {r["id"]: r["sha256"] for r in manifest["records"]}
    assert state[other] != page["entries"][0]["sha256"]
    state.update({e["id"]: e["sha256"] for e in page["entries"]})
    assert state == {i: sha for i, (_b, sha, _lv) in pub.published_records().items()}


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
    client, pub = closed_api()
    path = snapshot_path(CLOSED)
    # Precondición: con su cuerpo y su firma, se sirve.
    assert client.get(path).status_code == 200
    assert client.get(path + ".jws").status_code == 200
    stored = pub._stored[path]
    pub.load_signatures([replace(stored, body=None)])
    assert client.get(path).status_code == 404
    assert client.get(path + ".jws").status_code == 404


def test_without_any_snapshot_the_410_keeps_yesterday():
    # Solo pasa si publish nunca pudo congelar un cierre (ver `test_the_first_publish_…`).
    client, _ = closed_api(snapshot_days=())
    link = local(client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()["snapshot"])
    assert link == snapshot_path(CLOSED)
    assert client.get(link).status_code == 404


def test_the_first_publish_leaves_a_snapshot_for_the_410():
    # Primera ejecución de publish: sin estado ni registros, el cierre de ayer es un feed vacío.
    assert closing_day({}, NOW) == CLOSED
    assert closing_day({}, NOW, last_record=None) == CLOSED
    client, _ = closed_api(index=[])
    link = local(client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()["snapshot"])
    assert link == snapshot_path(CLOSED)
    resp = client.get(link)
    assert resp.status_code == 200
    manifest = unpack(resp.content)
    assert manifest["count"] == 0 and manifest["cursor"] is None
    assert not list(Draft202012Validator(SCHEMA).iter_errors(manifest))


def test_an_expired_snapshot_is_neither_served_nor_linked():
    # La caducidad no depende de que corra publish: la API la aplica sola.
    expiry = expires_at(CLOSED)
    for now, alive in ((expiry - timedelta(microseconds=1), True), (expiry, False)):
        client, _ = closed_api(now=now)
        assert (client.get(snapshot_path(CLOSED)).status_code == 200) is alive, now
        assert (client.get(snapshot_path(CLOSED) + ".jws").status_code == 200) is alive, now
        gone = client.get(f"/v1/feed/all/changes?since={OLD_CURSOR}").json()
        # Lo enlazado siempre es lo que la ruta sirve en ese instante (o el 404 de «sin ninguno»).
        assert (local(gone["snapshot"]) == snapshot_path(CLOSED)) is alive, now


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
    client, pub = closed_api()
    path = snapshot_path(CLOSED)
    assert client.get(path).status_code == 200  # precondición: con firma, se sirve
    pub.load_signatures([replace(pub._stored[path], jws=None)])
    assert client.get(path).status_code == 404
    assert client.get(path + ".jws").status_code == 404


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


def test_the_manifest_is_what_was_frozen():
    # Qué entra lo decide el job al congelar (`closing_day`); el manifiesto no recorta nada.
    end = day_end(CLOSED)
    rows = [
        row("VS-CVE-2099-0002", end - timedelta(microseconds=1), Level.A),
        row("VS-CVE-2099-0001", end - timedelta(hours=5)),
        row("VS-CVE-2099-0003", end),  # publicado por una ejecución que empezó antes del cierre
    ]
    manifest = build_manifest(CLOSED, rows)
    ids = ["VS-CVE-2099-0001", "VS-CVE-2099-0002", "VS-CVE-2099-0003"]
    assert [r["id"] for r in manifest["records"]] == ids
    assert manifest["cursor"].endswith(",VS-CVE-2099-0003")
    assert manifest["closed_at"] == "2099-03-02T00:00:00Z"
    assert not list(Draft202012Validator(SCHEMA).iter_errors(manifest))


def test_a_run_started_before_midnight_is_whole_in_the_index():
    # Una ejecución que empieza 1 µs antes del cierre: `modified` crece 1 µs por registro y el
    # último cae ya en el día siguiente. Lo publicó una ejecución del día cerrado: va en su índice.
    engine, pub = make()
    cves = [f"CVE-2099-19{n:02d}" for n in range(1, 4)]
    engine.ingest([vuln(c) for c in cves], CLOSED_RUN)
    pub.publish_from_engine(engine, CLOSED_RUN)
    frozen = pub.index_rows()
    assert max(r.modified for r in frozen) >= day_end(CLOSED)  # el caso existe
    assert closing_day({"modified": ts(CLOSED_RUN)}, NOW) == CLOSED
    manifest = unpack(pub.snapshot_document(CLOSED, frozen).body)
    assert {r["id"] for r in manifest["records"]} == {alert_id(c) for c in cves}
    assert decode_cursor(manifest["cursor"])[0] >= day_end(CLOSED)  # el cursor pasa el cierre
    # Y el feed de cambios desde `cursor` no vuelve a dar ninguno de ellos.
    client, _ = make_app(publisher=pub)
    page = client.get(f"/v1/feed/all/changes?since={manifest['cursor']}").json()
    assert page["entries"] == []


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
    today = datetime(2099, 3, 2, 0, 1, tzinfo=UTC)
    assert closing_day({"modified": "2099-03-01T23:55:00Z"}, after, last_record=today) == CLOSED
    # Ya hubo una ejecución hoy que publicó algo: el cierre ya no se puede reconstruir.
    assert closing_day({"modified": "2099-03-02T00:01:00Z"}, after, last_record=today) is None
    # Ya hubo una hoy, pero sin publicar nada desde el cierre: `feed_record` sigue intacto.
    before = datetime(2099, 3, 1, 23, 0, tzinfo=UTC)
    assert closing_day({"modified": "2099-03-02T00:01:00Z"}, after, last_record=before) == CLOSED
    # Sin estado (primera ejecución) y sin registros: el cierre de ayer es un feed vacío.
    assert closing_day({}, after) == CLOSED
    # Sin estado pero con registros de hoy: no se sabe qué había al cierre.
    assert closing_day({}, after, last_record=today) is None
    # Publicación parada días: el índice de ayer es lo vigente, que no ha cambiado.
    stopped = datetime(2099, 2, 25, 10, 0, tzinfo=UTC)
    assert closing_day({"modified": ts(stopped)}, after, last_record=stopped) == CLOSED


def test_retention_is_seven_days_after_the_close():
    assert RETENTION_DAYS == 7
    assert expires_at(CLOSED) == day_end(CLOSED) + timedelta(days=7)


def test_the_api_keeps_one_snapshot_in_memory(monkeypatch):
    # Cada lectura de la BD trae el zip entero (megas): la réplica guarda el último y no lo
    # vuelve a leer ni a hashear en cada petición. Uno solo: otro día lo sustituye.
    _, pub = run_day()
    rows = {}
    for day in (CLOSED, CLOSED - timedelta(days=1)):
        ((_doc, _jws, row, _e),) = presign(
            pub, [(pub.snapshot_document(day, pub.index_rows()), None)], {}
        )
        rows[day] = row
    loads = []

    def load(session, day):
        loads.append(day)
        found = rows.get(day)
        return (
            None if found is None else replace(found, body=bytes(found.body))
        )  # copia, como la BD

    monkeypatch.setattr(serve, "load_snapshot", load)
    feed = serve.DbFeed(
        create_engine("sqlite://"),
        api_audience(INSTANCE),
        CONFIG,
        UnavailableSigner(CONFIG.key_id),
        LISTS,
    )
    first = feed.snapshot(CLOSED, NOW)
    again = feed.snapshot(CLOSED, NOW)
    assert first is not None and again is not None
    assert loads == [CLOSED] and again[0].body is first[0].body
    assert first[0].headers["ETag"] == f'"{rows[CLOSED].sha256}"'
    assert feed.snapshot(CLOSED - timedelta(days=1), NOW) is not None
    assert feed.snapshot(CLOSED, NOW) is not None
    assert loads == [CLOSED, CLOSED - timedelta(days=1), CLOSED]
    # Caducado, ni desde la memoria.
    assert feed.snapshot(CLOSED, expires_at(CLOSED)) is None
    assert loads == [CLOSED, CLOSED - timedelta(days=1), CLOSED]


def test_the_job_keeps_the_body_and_the_api_does_not_load_it_with_the_feed():
    assert stores_body(snapshot_path(CLOSED))
    assert path_day(snapshot_path(CLOSED)) == CLOSED
    assert path_day("/v1/feed/all/snapshot/2099-03-01.zip.jws") is None
