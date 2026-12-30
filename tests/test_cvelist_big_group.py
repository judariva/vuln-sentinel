"""cvelistV5: una entrada del deltaLog que no cabe en una ejecución se termina en varias.

Incidente 2026-12-22 a 2026-12-30: entradas de hasta 6.103 CVE con el mismo `fetchTime`. El cursor
solo avanzaba por entradas enteras, así que cada ejecución empezaba de cero y no guardaba nada.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

from tests.fakes import FakeTransport, ok
from tests.test_cvelist_budget import NOW, SINCE, limited, record, url
from vs.sources import cvelistv5
from vs.sources.run import RunStatus, run_source

T0 = datetime(2026, 11, 26, 8, 0, tzinfo=UTC)
GROUP = [f"CVE-2026-100{i:03d}" for i in range(100, 150)]


def entry(t: datetime, cves: list[str]) -> dict:
    items = [{"cveId": c, "githubLink": url(c)} for c in cves]
    return {"fetchTime": t.isoformat(), "new": items[::2], "updated": items[1::2]}


def log(*entries: dict) -> list[dict]:
    return [entry(SINCE - timedelta(hours=1), []), *entries]


def run(entries: list[dict], since: datetime, config=None, broken=()):
    cves = {i["cveId"] for e in entries for i in [*e["new"], *e["updated"]]}
    routes = {url(c): limited() if c in broken else ok(record(c)) for c in cves}
    routes[cvelistv5.DEFAULT_DELTA_LOG_URL] = ok(json.dumps(entries).encode())
    t = FakeTransport(routes)
    conn = cvelistv5.CveListV5Connector(config, transport=t)
    res = run_source(
        conn, since=since, baseline_completed_at=NOW - timedelta(days=1), clock=lambda: NOW
    )
    return res, [u for u in t.urls() if u != cvelistv5.DEFAULT_DELTA_LOG_URL]


def test_a_group_bigger_than_a_run_ends_in_several_and_reads_each_cve_once():
    entries, since, asked, runs = log(entry(T0, GROUP)), SINCE, [], 0
    while True:
        res, urls = run(entries, since, {"max_fetch_per_run": 15})
        asked += urls
        runs += 1
        assert res.data_as_of > since  # siempre avanza
        since = res.data_as_of
        if res.status is RunStatus.OK:
            break
        assert res.status is RunStatus.PARTIAL
        assert T0 - timedelta(milliseconds=10) < since < T0
    assert runs == 4 and since == T0
    assert sorted(asked) == [url(c) for c in GROUP]


def test_a_cve_moved_to_a_later_entry_does_not_shift_the_rest():
    first, _ = run(log(entry(T0, GROUP)), SINCE, {"max_fetch_per_run": 10})
    # Antes de la segunda ejecución se actualizan una ya leída y una pendiente.
    again = [GROUP[3], GROUP[30]]
    later = T0 + timedelta(minutes=7)
    res, urls = run(log(entry(T0, GROUP), entry(later, again)), first.data_as_of)
    assert res.status is RunStatus.OK and res.data_as_of == later
    assert urls == [url(c) for c in GROUP[10:] if c not in again] + [url(c) for c in again]


def test_a_429_inside_the_group_keeps_what_was_read():
    entries = log(entry(T0, GROUP))
    res, _ = run(entries, SINCE, broken={GROUP[20]})
    assert res.status is RunStatus.PARTIAL
    assert {r.cve_id for r in res.records} == set(GROUP[:20])
    rest, urls = run(entries, res.data_as_of)
    assert rest.status is RunStatus.OK and urls == [url(c) for c in GROUP[20:]]


def test_a_cursor_from_before_this_change_still_means_the_whole_entry():
    entries = log(entry(T0, GROUP), entry(T0 + timedelta(minutes=7), ["CVE-2026-100900"]))
    res, urls = run(entries, T0)
    assert res.status is RunStatus.OK and urls == [url("CVE-2026-100900")]
