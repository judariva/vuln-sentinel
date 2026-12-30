"""OSV: lectura de sus registros en paralelo y presupuesto de tiempo."""

from __future__ import annotations

import json
import threading
import time
from datetime import UTC, datetime, timedelta

import pytest

from tests.test_sources import FakeTransport, ok
from vs.sources import osv
from vs.sources.http import PARALLEL_FROM, SourceError, read_in_order
from vs.sources.run import RunStatus, run_source

NOW = datetime(2026, 11, 26, 18, 0, tzinfo=UTC)
SINCE = NOW - timedelta(hours=3)


def test_results_keep_the_order_and_run_at_the_same_time():
    lock, busy, peak = threading.Lock(), 0, 0

    def read(n: int) -> int:
        nonlocal busy, peak
        with lock:
            busy += 1
            peak = max(peak, busy)
        time.sleep(0.02 if n % 3 else 0.05)  # terminan desordenados
        with lock:
            busy -= 1
        return n * 10

    items = list(range(PARALLEL_FROM * 2))
    assert list(read_in_order(items, read, workers=8)) == [n * 10 for n in items]
    assert 2 <= peak <= 8


def test_a_short_queue_goes_one_by_one():
    threads = set()
    items = list(range(PARALLEL_FROM - 1))
    assert (
        list(read_in_order(items, lambda n: threads.add(threading.get_ident()) or n, workers=8))
        == items
    )
    assert threads == {threading.get_ident()}


def test_an_error_comes_out_in_its_place_and_stops_the_queue():
    asked = []

    def read(n: int) -> int:
        asked.append(n)
        if n == 5:
            raise SourceError("roto")
        return n

    got = []
    with pytest.raises(SourceError, match="roto"):
        for n in read_in_order(range(1000), read, workers=8):
            got.append(n)
    assert got == [0, 1, 2, 3, 4]
    assert len(asked) <= 5 + 1 + 8


@pytest.mark.parametrize("size", [PARALLEL_FROM - 1, PARALLEL_FROM * 4])
def test_nothing_new_is_asked_once_admission_closes(size):
    asked = []
    out = list(
        read_in_order(
            range(size), lambda n: asked.append(n) or n, workers=8, admit=lambda: len(asked) < 10
        )
    )
    # Lo pedido se entrega entero y sin huecos; lo que no se pidió, no.
    assert out == list(range(len(out))) and len(out) == len(asked)
    assert 10 <= len(out) < 10 + 8


def osv_run(n: int, config=None, *, clock=None, broken: int | None = None, since=SINCE):
    """`n` avisos, el 0 el más antiguo; `modified_id.csv` va del más reciente al más antiguo."""
    ids = [f"GHSA-0000-0000-{i:04d}" for i in range(n)]
    times = [SINCE + timedelta(seconds=10 * (i + 1)) for i in range(n)]
    csv = "".join(
        f"{t.isoformat()},npm/{i}\n" for t, i in reversed(list(zip(times, ids, strict=True)))
    )
    routes = {osv.DEFAULT_MODIFIED_URL: ok(csv.encode())}
    for k, i in enumerate(ids):
        rec = {
            "id": i if k != broken else "GHSA-otro",
            "aliases": [f"CVE-2099-{1000 + k}"],
            "modified": times[k].isoformat(),
            "published": times[k].isoformat(),
            "affected": [{"package": {"ecosystem": "npm", "name": f"p{k}"}, "ranges": []}],
        }
        routes[f"{osv.DEFAULT_RECORD_BASE_URL}npm/{i}.json"] = ok(json.dumps(rec).encode())
    t = FakeTransport(routes)
    conn = osv.OsvConnector(config, transport=t)
    if clock is not None:
        conn._clock = clock(t)
    res = run_source(
        conn, since=since, baseline_completed_at=NOW - timedelta(days=1), clock=lambda: NOW
    )
    return res, times, t


@pytest.mark.parametrize("n", [3, 200])
def test_osv_reads_everything_and_the_cursor_reaches_the_end(n):
    res, times, _ = osv_run(n)
    assert res.status is RunStatus.OK, res.error
    assert [r.cve_id for r in res.records] == [f"CVE-2099-{1000 + k}" for k in range(n)]
    assert res.data_as_of == times[-1]


@pytest.mark.parametrize("n", [20, 200])
def test_osv_out_of_time_keeps_the_oldest_and_the_next_run_goes_on(n):
    # El reloj son las peticiones hechas: con 10 s de presupuesto caben unas diez.
    res, times, _ = osv_run(n, {"time_budget_s": 10}, clock=lambda t: lambda: float(len(t.calls)))
    assert res.status is RunStatus.PARTIAL
    k = len(res.records)
    assert 1 <= k < n
    assert [r.cve_id for r in res.records] == [f"CVE-2099-{1000 + i}" for i in range(k)]
    # Ni pierde ni salta: el cursor queda justo antes del primero sin leer.
    assert res.data_as_of == times[k - 1]
    assert res.stats["pending_records"] == n - k
    rest, _, _ = osv_run(n, since=res.data_as_of)
    assert rest.status is RunStatus.OK
    assert [r.cve_id for r in rest.records] == [f"CVE-2099-{1000 + i}" for i in range(k, n)]


def test_osv_a_long_queue_moves_on_instead_of_failing_for_ever():
    res, times, _ = osv_run(100, {"max_records": 40})
    assert res.status is RunStatus.PARTIAL
    assert len(res.records) == 40 and res.data_as_of == times[39]


def test_osv_without_progress_is_unknown():
    res, _, _ = osv_run(5, {"time_budget_s": 0})
    assert res.status is RunStatus.UNKNOWN and "sin avance" in res.error


def test_osv_a_record_that_is_not_the_asked_one_discards_the_run():
    res, _, _ = osv_run(100, broken=60)
    assert res.status is RunStatus.UNKNOWN and res.records == ()
