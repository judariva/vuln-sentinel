"""La API lee de la base de datos solo lo que sirve cada petición (VS-API-MEM).

El 2026-12-30 la primera lectura del feed acababa con el proceso: cargaba en memoria todos los
registros publicados. Aquí se comprueba que da los mismos bytes que el feed en memoria y que cada
ruta pide a la base una cantidad de filas que no depende del tamaño del feed.
"""

from __future__ import annotations

import json
import tracemalloc
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from tests.test_db import db_url, migrated  # noqa: F401 - fixtures
from tests.test_feed import CONFIG
from vs.api.digest import build_digest
from vs.api.serve import DbChangeLog, DbFeed
from vs.feed.changes import ChangeEntry, CursorError, Gone, NotSealedError
from vs.feed.osv import sha256_hex
from vs.feed.publish import FeedPublisher, StoredSignature
from vs.feed.rights import PUBLIC
from vs.feed.sign import LocalDevSigner
from vs.rules.levels import Level
from vs.store import save_feed, save_signatures

pytestmark = pytest.mark.db

DAY = datetime(2026, 11, 26, tzinfo=UTC)
NOW = DAY + timedelta(days=1, hours=2)
PADDING = "x" * 4000


def ident(i: int) -> str:
    return f"VS-CVE-2099-{i:05d}"


def body(i: int) -> bytes:
    stamp = (DAY + timedelta(minutes=i)).isoformat().replace("+00:00", "Z")
    return json.dumps({"id": ident(i), "modified": stamp, "details": PADDING}).encode()


def entry(i: int) -> ChangeEntry:
    level = Level.A if i % 50 == 0 else Level.NONE
    return ChangeEntry(
        ident(i), DAY + timedelta(minutes=i), level, "new", sha256_hex(body(i)), ("new",)
    )


def fill(engine, start: int, stop: int) -> None:
    items = [entry(i) for i in range(start, stop)]
    with Session(engine) as session, session.begin():
        records = {ident(i): (body(i), sha256_hex(body(i)), Level.NONE) for i in range(start, stop)}
        save_feed(session, records, {"all": items}, DAY - timedelta(days=1))
        rows = [
            (StoredSignature(f"/v1/vulns/{k}.json", sha, f"jws-{k}", "kid"), None)
            for k, (_, sha, _lv) in records.items()
        ]
        save_signatures(session, rows, NOW)


@pytest.fixture
def feeds(migrated):  # noqa: F811
    """El mismo feed de 600 cambios, en memoria y en la base de datos."""
    fill(migrated, 0, 600)
    signer = LocalDevSigner.generate(CONFIG.key_id)
    memory = FeedPublisher(PUBLIC, CONFIG, signer)
    memory.restore(
        [(ident(i), body(i), Level.NONE) for i in range(600)], {"all": map(entry, range(600))}
    )
    return memory, DbFeed(migrated, PUBLIC, CONFIG, signer, memory.lists)


def test_pages_have_the_same_bytes_as_the_feed_in_memory(feeds):
    memory, db = feeds
    cursor, pages = None, 0
    while True:
        want = memory.changes_head("all", cursor, NOW, 250)
        assert db.changes_head("all", cursor, NOW, 250).body == want.body
        doc, pages = json.loads(want.body), pages + 1
        cursor = doc["next"]
        if not doc["has_more"]:
            break
    assert pages == 3
    for hour in ("2026-11-26T00", "2026-11-26T09", "2026-11-26T23"):
        assert db.sealed_page("all", hour, NOW).body == memory.sealed_page("all", hour, NOW).body
    day = DAY.date()
    assert build_digest(db.logs["all"], day, NOW) == build_digest(memory.logs["all"], day, NOW)
    assert (
        db.vuln(ident(7)).body == body(7)
        and db.vuln(ident(7)).headers == memory.vuln(ident(7)).headers
    )


def test_errors_are_the_same_as_in_memory(feeds):
    _, db = feeds
    with pytest.raises(KeyError):
        db.vuln("VS-CVE-2099-99999")
    with pytest.raises(CursorError):
        db.changes_head("all", "roto", NOW)
    with pytest.raises(Gone):
        db.changes_head("all", entry(0).cursor, NOW + timedelta(days=60))
    with pytest.raises(NotSealedError):
        db.sealed_page("all", "2026-11-27T02", NOW)
    with pytest.raises(TypeError):
        db.logs["all"].entries()


def test_a_new_publication_is_visible_at_once(feeds, migrated):  # noqa: F811
    _, db = feeds
    fill(migrated, 600, 601)
    assert db.vuln(ident(600)).body == body(600)
    head = json.loads(db.changes_head("all", entry(599).cursor, NOW).body)
    assert [e["id"] for e in head["entries"]] == [ident(600)]


def test_signature_is_only_served_for_its_own_bytes(feeds):
    _, db = feeds
    doc = db.vuln(ident(3))
    assert db.signature(doc).body == f"jws-{ident(3)}".encode()


def test_rows_and_memory_do_not_grow_with_the_feed(feeds, migrated):  # noqa: F811
    _, db = feeds
    fetched: list[int] = []

    @event.listens_for(migrated, "after_cursor_execute")
    def count(_conn, cursor, statement, *_rest):
        if "feed_" in statement:
            fetched.append(cursor.rowcount)

    def cost() -> tuple[int, int]:
        fetched.clear()
        tracemalloc.start()
        db.vuln(ident(1))
        db.signature(db.vuln(ident(1)))
        db.stored_document("/v1/today/flow.json")
        db.changes_head("all", None, NOW, 100)
        db.sealed_page("all", "2026-11-26T05", NOW)
        db.alerts_latest(NOW)
        peak = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
        return sum(fetched), peak

    cost()  # la primera vez SQLAlchemy compila las consultas
    rows, peak = cost()
    fill(migrated, 600, 3000)
    rows_after, peak_after = cost()
    assert rows_after == rows < 200
    assert peak_after < peak * 1.5
    assert isinstance(db.logs["all"], DbChangeLog)
