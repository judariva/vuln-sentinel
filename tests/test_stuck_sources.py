"""Fuentes que, tras unos días sin leerse, no volvían a ponerse al día por sí solas.

Casos reales del 2026-12-30: el índice de OSV creció más que la ventana que se pedía, y GitHub
empezó a dar la página siguiente de nomi-sec con el identificador del repositorio en la dirección.
Sin red: transportes falsos y datos sintéticos.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import pytest

from tests.fakes import FakeTransport, fixture_bytes, ok
from tests.test_sources import (
    NOMI_API,
    NOMI_COMMITS,
    NOMI_RAW,
    NOW,
    OSV_BASE,
    SHA_A,
    nomi_setup,
    run,
)
from vs.sources import nomisec, osv
from vs.sources.http import Response
from vs.sources.nomisec import next_page
from vs.sources.run import RunStatus

T0 = datetime(2026, 11, 26, 8, 0, tzinfo=UTC)

# -- OSV: la ventana crece hasta el cursor -------------------------------------------------------


def osv_id(i: int) -> str:
    return f"GHSA-0000-0000-{i:04d}"


def osv_index(n: int) -> list[str]:
    """`n` registros, uno por minuto, del más reciente al más antiguo."""
    return [f"{(T0 - timedelta(minutes=i)).isoformat()},npm/{osv_id(i)}\n" for i in range(n)]


def osv_conn(lines: list[str], **config) -> tuple[osv.OsvConnector, FakeTransport]:
    body = "".join(lines).encode()

    def index(headers: dict) -> Response:
        last = int(headers["Range"].rpartition("-")[2])
        return Response(206, body[: last + 1], {})

    t = FakeTransport({osv.DEFAULT_MODIFIED_URL: index})
    for i in range(len(lines)):
        rec = {"id": osv_id(i), "modified": T0.isoformat(), "aliases": [f"CVE-2099-{i:04d}"]}
        t.routes[f"{OSV_BASE}npm/{osv_id(i)}.json"] = ok(json.dumps(rec).encode())
    return osv.OsvConnector(config, transport=t), t


def ranges(t: FakeTransport) -> list[str]:
    return [h["Range"] for u, h in t.calls if u == osv.DEFAULT_MODIFIED_URL]


def read_ids(t: FakeTransport) -> set[str]:
    return {u.rpartition("/")[2].removesuffix(".json") for u in t.urls() if u.endswith(".json")}


def test_osv_window_grows_until_it_reaches_the_cursor():
    conn, t = osv_conn(osv_index(200), head_bytes=500)
    res = run(conn, since=T0 - timedelta(minutes=50))
    assert res.status is RunStatus.OK, res.error
    assert ranges(t) == ["bytes=0-499", "bytes=0-3999"]
    assert read_ids(t) == {osv_id(i) for i in range(50)}
    assert res.data_as_of == T0


def test_osv_up_to_date_asks_only_once():
    conn, t = osv_conn(osv_index(200), head_bytes=500)
    assert run(conn, since=T0 - timedelta(minutes=2)).status is RunStatus.OK
    assert ranges(t) == ["bytes=0-499"]


def test_osv_window_has_a_limit_and_reads_nothing_beyond_it():
    conn, t = osv_conn(osv_index(200), head_bytes=500, max_head_bytes=1000)
    res = run(conn, since=T0 - timedelta(minutes=150))
    assert res.status is RunStatus.UNKNOWN and "no llega al cursor" in res.error
    assert ranges(t) == ["bytes=0-499", "bytes=0-999"]
    assert res.records == () and read_ids(t) == set()


def test_osv_skipped_records_are_counted_once_when_the_window_grows():
    lines = osv_index(200)
    lines[0] = lines[0].replace("GHSA-", "DEBIAN-")
    conn, _ = osv_conn(lines, head_bytes=500)
    res = run(conn, since=T0 - timedelta(minutes=50))
    assert res.stats["sin_licencia_comprobada"] == 1


def test_osv_baseline_window_must_cover_its_hours():
    conn, t = osv_conn(osv_index(200), head_bytes=500, baseline_lookback_hours=1)
    res = run(conn)
    assert res.status is RunStatus.OK, res.error
    assert read_ids(t) == {osv_id(i) for i in range(60)}


def test_osv_catches_up_over_several_runs_without_gaps():
    conn, t = osv_conn(osv_index(200), head_bytes=500, max_records=40)
    cursor, seen = T0 - timedelta(minutes=100), []
    for _ in range(3):
        res = run(conn, since=cursor)
        assert res.data_as_of > cursor
        cursor = res.data_as_of
        seen.append(res.status)
    assert seen == [RunStatus.PARTIAL, RunStatus.PARTIAL, RunStatus.OK]
    assert cursor == T0 and read_ids(t) == {osv_id(i) for i in range(100)}


def test_osv_index_out_of_order_is_unknown():
    lines = osv_index(20)
    lines[3], lines[9] = lines[9], lines[3]
    conn, _ = osv_conn(lines)
    res = run(conn, since=T0 - timedelta(minutes=5))
    assert res.status is RunStatus.UNKNOWN and "ordenado" in res.error


def test_osv_time_budget_includes_the_index():
    conn, t = osv_conn(osv_index(20), time_budget_s=60)
    now = iter([0.0])  # al fijar el límite; después ya ha pasado
    conn._clock = lambda: next(now, 61.0)
    res = run(conn, since=T0 - timedelta(minutes=5))
    assert res.status is RunStatus.UNKNOWN and "sin avance" in res.error
    assert read_ids(t) == set()


# -- nomi-sec: página siguiente ------------------------------------------------------------------

REPO_ID = "https://api.github.com/repositories/226668668"


def link(url: str) -> str:
    return f'<{url}>; rel="next", <{url}0>; rel="last"'


def test_next_page_rebuilds_the_canonical_link_under_our_base():
    got = next_page(link(f"{REPO_ID}/commits?per_page=100&page=2"), NOMI_COMMITS, NOMI_API)
    assert got == f"{NOMI_API}/commits?per_page=100&page=2"
    assert next_page(None, NOMI_COMMITS, NOMI_API) is None


@pytest.mark.parametrize(
    "url",
    [
        "https://api.attacker-example.net/repositories/226668668/commits?page=2",
        "http://api.github.com/repositories/226668668/commits?page=2",
        "https://api.github.com:8443/repositories/226668668/commits?page=2",
        "https://api.github.com@attacker-example.net/repositories/1/commits?page=2",
        # Mismo servidor, pero otro recurso del que se pidió.
        f"{REPO_ID}/contents?page=2",
        f"{REPO_ID}/commits/../../../user?page=2",
        "https://api.github.com/user/repos?page=2",
    ],
)
def test_nomisec_does_not_follow_any_other_link(url):
    s = nomi_setup()
    body = fixture_bytes("nomisec", "commits.json")
    s.transport.routes[NOMI_COMMITS] = ok(body, headers={"Link": link(url)})
    res = run(s.connector, since=datetime(2026, 11, 1, tzinfo=UTC), baseline_completed_at=NOW)
    assert res.status is RunStatus.UNKNOWN and "enlace fuera" in res.error
    assert s.transport.urls() == [NOMI_COMMITS]


def test_nomisec_follows_canonical_pages_of_a_commit():
    s = nomi_setup()
    commit = f"{NOMI_API}/commits/{SHA_A}"
    s.transport.routes[commit] = ok(
        fixture_bytes("nomisec", "commit-a.json"),
        headers={"Link": link(f"{REPO_ID}/commits/{SHA_A}?page=2")},
    )
    extra = {"files": [{"filename": "2099/CVE-2099-0303.json", "status": "added"}]}
    s.transport.routes[f"{commit}?page=2"] = ok(json.dumps(extra).encode())
    s.transport.routes[f"{NOMI_RAW}{SHA_A}/2099/CVE-2099-0303.json"] = ok(b"[]")
    res = run(s.connector)
    assert res.status is RunStatus.OK, res.error
    assert f"{commit}?page=2" in s.transport.urls()


# -- nomi-sec: por tandas ------------------------------------------------------------------------


def nomi_conn(
    dates: list[datetime], files: int = 1, **config
) -> tuple[nomisec.NomiSecConnector, FakeTransport]:
    """Un commit por fecha (de viejo a nuevo), cada uno con `files` ficheros propios."""
    t = FakeTransport()
    commits = []
    for i, when in enumerate(dates):
        sha = f"{i:040x}"
        commits.append({"sha": sha, "commit": {"committer": {"date": when.isoformat()}}})
        paths = [f"2099/CVE-2099-{i:02d}{n:02d}.json" for n in range(files)]
        doc = {"files": [{"filename": p, "status": "modified"} for p in paths]}
        t.routes[f"{NOMI_API}/commits/{sha}"] = ok(json.dumps(doc).encode())
        for p in paths:
            t.routes[f"{NOMI_RAW}{sha}/{p}"] = ok(b"[]")
    t.routes[NOMI_COMMITS] = ok(json.dumps(commits[::-1]).encode())
    return nomisec.NomiSecConnector({"inspect": False, **config}, transport=t), t


def raw_files(t: FakeTransport) -> list[str]:
    return [u.rpartition("/")[2] for u in t.urls() if u.startswith(NOMI_RAW)]


HOURS = [T0 - timedelta(hours=5 - i) for i in range(5)]
BEFORE = HOURS[0] - timedelta(hours=1)


def test_nomisec_catches_up_over_several_runs_without_gaps():
    conn, t = nomi_conn(HOURS, max_commits=2)
    cursor, seen = BEFORE, []
    for _ in range(3):
        res = run(conn, since=cursor, baseline_completed_at=NOW)
        cursor = res.data_as_of
        seen.append((res.status, cursor, res.stats.get("pending_commits")))
    assert seen == [
        (RunStatus.PARTIAL, HOURS[1], 3),
        (RunStatus.PARTIAL, HOURS[3], 1),
        (RunStatus.OK, HOURS[4], None),
    ]
    assert sorted(raw_files(t)) == [f"CVE-2099-{i:02d}00.json" for i in range(5)]


def test_nomisec_file_limit_leaves_the_rest_for_the_next_run():
    conn, t = nomi_conn(HOURS, files=3, max_files=7)
    res = run(conn, since=BEFORE, baseline_completed_at=NOW)
    assert res.status is RunStatus.PARTIAL and "tope 7" in res.error
    assert res.data_as_of == HOURS[1] and len(raw_files(t)) == 6


def test_nomisec_cursor_never_skips_a_commit_with_the_same_date():
    conn, _ = nomi_conn([HOURS[0], HOURS[1], HOURS[1], HOURS[2]], max_commits=2)
    res = run(conn, since=BEFORE, baseline_completed_at=NOW)
    assert res.status is RunStatus.PARTIAL and res.data_as_of == HOURS[0]


def test_nomisec_without_progress_is_unknown():
    conn, t = nomi_conn([HOURS[1]] * 3, max_commits=2)
    res = run(conn, since=BEFORE, baseline_completed_at=NOW)
    assert res.status is RunStatus.UNKNOWN and "sin avance" in res.error
    assert raw_files(t) == []
