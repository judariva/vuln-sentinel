"""cvelistV5 bajo límite de uso (429) y presupuesto de tiempo: lectura parcial, nunca perdida.

Incidente 2026-12-08: el job `ingest` pasaba de su límite de 280 s con cvelistV5 leyendo
registro a registro, y un fallo tardío tiraba todo lo leído; el cursor no avanzaba y la cola crecía.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import pytest

from tests.fakes import FakeTransport, fixture_bytes, ok
from tests.test_jobs import fresh_db_url  # noqa: F401 - fixture
from vs.sources import cvelistv5
from vs.sources.http import Response
from vs.sources.run import RunStatus, run_source

BASE = cvelistv5.DEFAULT_RECORD_BASE_URL
NOW = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
T = [datetime(2026, 11, 26, h, 0, tzinfo=UTC) for h in (6, 7, 8)]
CVES = ["CVE-2026-100001", "CVE-2026-100002", "CVE-2026-100003"]
SINCE = datetime(2026, 11, 26, 5, 0, tzinfo=UTC)


def url(cve: str) -> str:
    return f"{BASE}2026/100xxx/{cve}.json"


def record(cve: str) -> bytes:
    raw = json.loads(fixture_bytes("cvelistv5", "CVE-2026-103406.json"))
    raw["cveMetadata"]["cveId"] = cve
    return json.dumps(raw).encode()


def delta_log() -> bytes:
    older = {"fetchTime": "2026-11-26T04:00:00Z", "new": [], "updated": []}
    return json.dumps(
        [older]
        + [
            {
                "fetchTime": t.isoformat().replace("+00:00", "Z"),
                "new": [{"cveId": c, "githubLink": url(c)}],
                "updated": [],
            }
            for t, c in zip(T, CVES, strict=True)
        ]
    ).encode()


class Clock:
    def __init__(self) -> None:
        self.now = 0.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, s: float) -> None:
        self.slept.append(s)
        self.now += s


def make(routes=None, config=None, clock: Clock | None = None):
    clock = clock or Clock()
    r = {cvelistv5.DEFAULT_DELTA_LOG_URL: ok(delta_log())}
    r.update({url(c): ok(record(c)) for c in CVES})
    r.update(routes or {})
    t = FakeTransport(r)
    conn = cvelistv5.CveListV5Connector(config, transport=t)
    conn._clock = clock
    conn._sleep = clock.sleep
    return conn, t, clock


def run(conn):
    return run_source(
        conn, since=SINCE, baseline_completed_at=NOW - timedelta(days=1), clock=lambda: NOW
    )


def limited(retry_after: str | None = None) -> Response:
    return Response(429, b"slow down", {"Retry-After": retry_after} if retry_after else {})


def test_429_mid_run_keeps_what_was_read_and_cursor_stops_before_the_unread():
    conn, t, _ = make({url(CVES[1]): limited("3600")})
    res = run(conn)
    assert res.status is RunStatus.PARTIAL
    assert {r.cve_id for r in res.records} == {CVES[0]}
    # El cursor llega a la entrada anterior a la primera sin leer: la de CVES[1] se relee.
    assert res.data_as_of == T[0]
    assert "429" in res.error and "Retry-After 3600" in res.error
    assert url(CVES[2]) not in t.urls()  # no sigue pidiendo tras el 429
    assert t.urls().count(url(CVES[1])) == 1  # y no insiste si la espera no cabe


def test_429_on_first_record_is_unknown_without_progress():
    conn, _, _ = make({url(CVES[0]): limited()})
    res = run(conn)
    assert res.status is RunStatus.UNKNOWN
    assert res.records == ()
    assert "sin avance" in res.error


def test_429_on_delta_log_is_unknown_fast():
    conn, t, _ = make({cvelistv5.DEFAULT_DELTA_LOG_URL: limited("60")})
    res = run(conn)
    assert res.status is RunStatus.UNKNOWN and "429" in res.error
    assert len(t.calls) == 1


def test_short_retry_after_is_honoured_once():
    answers = [limited("2"), ok(record(CVES[0]))]
    conn, t, clock = make({url(CVES[0]): lambda _h: answers.pop(0)})
    res = run(conn)
    assert res.status is RunStatus.OK, res.error
    assert clock.slept == [2.0]
    assert {r.cve_id for r in res.records} == set(CVES)
    assert res.data_as_of == T[-1]


def test_repeated_429_after_waiting_stops():
    conn, t, clock = make({url(CVES[1]): lambda _h: limited("1")})
    res = run(conn)
    assert res.status is RunStatus.PARTIAL
    assert clock.slept == [1.0]
    assert t.urls().count(url(CVES[1])) == 2


def test_time_budget_stops_the_run_with_a_partial_cursor():
    clock = Clock()

    def slow(cve):
        def route(_h):
            clock.now += 60
            return ok(record(cve))

        return route

    conn, _, _ = make({url(c): slow(c) for c in CVES}, {"time_budget_s": 100}, clock)
    res = run(conn)
    assert res.status is RunStatus.PARTIAL
    assert {r.cve_id for r in res.records} == set(CVES[:2])
    assert res.data_as_of == T[1]
    assert conn.stats["pending_records"] == 1


def test_per_run_cap_stops_the_run():
    conn, _, _ = make(config={"max_fetch_per_run": 2})
    res = run(conn)
    assert res.status is RunStatus.PARTIAL
    assert len(res.records) > 0 and {r.cve_id for r in res.records} == set(CVES[:2])
    assert res.data_as_of == T[1]


def test_complete_run_is_ok_and_reaches_the_log_end():
    conn, _, _ = make()
    res = run(conn)
    assert res.status is RunStatus.OK and res.data_as_of == T[-1]


def test_baseline_partial_does_not_complete_the_baseline():
    conn, _, _ = make({url(CVES[1]): limited()})
    res = run_source(conn, since=None, baseline_completed_at=None, clock=lambda: NOW)
    assert res.status is RunStatus.PARTIAL
    assert res.baseline and not res.baseline_completed
    assert all(r.baseline for r in res.records)


def test_partial_is_not_good_health():
    from vs.sources.health import source_health

    conn, _, _ = make({url(CVES[1]): limited()})
    health = source_health([run(conn)], expected=["cvelistv5"], now=NOW)
    assert health[0].unknown


def test_token_goes_only_to_the_raw_host(monkeypatch):
    monkeypatch.setenv("VS_TEST_TOK", "secret-token")
    conn, t, _ = make(config={"token_env": "VS_TEST_TOK"})
    run(conn)
    sent = [h for u, h in t.calls if u in {url(c) for c in CVES}]
    assert sent and all(h.get("Authorization") == "Bearer secret-token" for h in sent)
    assert t.calls[0][1].get("Authorization") == "Bearer secret-token"  # también el deltaLog

    other = "https://example.invalid/cves/"
    log = json.loads(delta_log())
    for d in log[1:]:
        d["new"][0]["githubLink"] = d["new"][0]["githubLink"].replace(BASE, other)
    conn2, t2, _ = make(
        {cvelistv5.DEFAULT_DELTA_LOG_URL: ok(json.dumps(log).encode())},
        {"token_env": "VS_TEST_TOK", "record_base_url": other, "delta_log_url": other + "d.json"},
    )
    t2.routes[other + "d.json"] = ok(json.dumps(log).encode())
    for c in CVES:
        t2.routes[f"{other}2026/100xxx/{c}.json"] = ok(record(c))
    run(conn2)
    assert all("Authorization" not in h for _, h in t2.calls)


def test_no_token_env_sends_no_authorization(monkeypatch):
    monkeypatch.setenv("VS_TEST_TOK", "secret-token")
    conn, t, _ = make()
    run(conn)
    assert all("Authorization" not in h for _, h in t.calls)


@pytest.mark.parametrize("status", [500, 404])
def test_other_http_errors_stay_unknown(status):
    conn, _, _ = make({url(CVES[1]): Response(status, b"")})
    assert run(conn).status is RunStatus.UNKNOWN


def test_partial_run_is_stored_and_moves_the_cursor(fresh_db_url, tmp_path):  # noqa: F811
    from sqlalchemy.orm import Session

    from tests.test_jobs import settings
    from vs.api.app import api_audience
    from vs.store import Ingestor, connect, ensure_sources, source_state

    st = settings(tmp_path, fresh_db_url)
    instance = st.instance()
    engine = connect(fresh_db_url)
    conn, _, _ = make({url(CVES[1]): limited()})
    with Session(engine) as s, s.begin():
        ensure_sources(s, [conn])
    res = run_source(conn, since=None, baseline_completed_at=None, clock=lambda: NOW)
    assert res.status is RunStatus.PARTIAL
    Ingestor(engine, instance, api_audience(instance), st.lists()).save(res)
    with Session(engine) as s:
        state = source_state(s, "cvelistv5")
    assert state.cursor == T[0]  # no pasa de lo leído
    assert state.baseline_completed_at is None  # la carga inicial sigue abierta
    engine.dispose()
