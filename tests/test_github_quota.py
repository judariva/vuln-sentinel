"""Cuota de la API de GitHub compartida por GHSA, nomi-sec, la inspección de PoC y la búsqueda.

Reproduce lo medido en producción el 2026-11-30 (VS-DATA-1): un commit de nomi-sec con repositorios
nuevos ponía a inspeccionar sus PoC; la inspección agotaba la cuota (60/h sin token) y GHSA y
nomi-sec quedaban en UNKNOWN (`rate_limited`) hasta el reinicio de la ventana.
"""

from __future__ import annotations

import json
import urllib.request
from datetime import UTC, datetime

import pytest

from tests.fakes import FakeTransport, ok
from tests.test_exploit_sources import repo_routes
from tests.test_sources import (
    GHSA_PAGE1,
    NOMI_COMMITS,
    SEARCH_DATE,
    SEARCH_URL,
    ghsa_setup,
    nomi_setup,
    run,
    search_items,
    search_setup,
)
from vs.feed.today import error_class
from vs.sources import github
from vs.sources.github import GithubQuota, RateLimited, github_get, is_rate_limited, quota_for
from vs.sources.http import Response, SourceError
from vs.sources.poc import PocInspector
from vs.sources.run import RunStatus

API = "https://api.github.com"
T0 = 1_796_000_000.0  # segundos epoch del reloj simulado
RESET = int(T0 + 1800)


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError("llamada de red real en un test")

    monkeypatch.setattr(urllib.request, "urlopen", boom)


class Clock:
    def __init__(self, now: float = T0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


def limits(remaining: int, *, limit: int = 60, reset: int = RESET) -> dict[str, str]:
    return {
        "X-RateLimit-Limit": str(limit),
        "X-RateLimit-Remaining": str(remaining),
        "X-RateLimit-Reset": str(reset),
        "X-RateLimit-Resource": "core",
    }


EXHAUSTED_403 = Response(403, b'{"message": "API rate limit exceeded for 203.0.113.7."}', limits(0))


def shared_quota(clock: Clock | None = None) -> GithubQuota:
    """Instala la cuota «sin token» del proceso con un reloj simulado."""
    q = GithubQuota(clock=clock or Clock())
    github.QUOTAS[github._ANON] = q
    return q


# -- detección del corte -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("resp", "limited"),
    [
        (Response(429, b"{}", {}), True),
        (EXHAUSTED_403, True),
        (Response(403, b"{}", {"Retry-After": "60"}), True),  # límite secundario
        (Response(403, b'{"message":"You have exceeded a secondary rate limit"}', {}), True),
        (Response(403, b'{"message":"Resource not accessible"}', limits(40)), False),
        (Response(200, b"[]", limits(0)), False),
    ],
)
def test_is_rate_limited(resp, limited):
    assert is_rate_limited(resp) is limited


def test_exhausted_quota_fails_fast_until_reset():
    clock = Clock()
    q = GithubQuota(clock=clock)
    url = API + "/advisories"
    t = FakeTransport({url: EXHAUSTED_403})
    with pytest.raises(RateLimited, match="HTTP 403"):
        github_get(t, url, headers={}, quota=q)
    assert q.exhausted_until("core") == RESET
    # Agotada: no se vuelve a llamar.
    with pytest.raises(RateLimited, match="evitado"):
        github_get(t, url, headers={}, quota=q)
    assert len(t.calls) == 1
    # Pasado el reinicio, se vuelve a pedir.
    clock.now = RESET + 1
    t.routes[url] = ok(b"[]", headers=limits(59, reset=RESET + 3600))
    assert github_get(t, url, headers={}, quota=q).status == 200
    assert len(t.calls) == 2


def test_secondary_limit_uses_retry_after():
    clock = Clock()
    q = GithubQuota(clock=clock)
    url = API + "/advisories"
    t = FakeTransport({url: Response(429, b"{}", {"Retry-After": "120"})})
    with pytest.raises(RateLimited):
        github_get(t, url, headers={}, quota=q)
    assert q.exhausted_until("core") == T0 + 120


def test_forbidden_that_is_not_a_limit_is_a_plain_source_error():
    url = API + "/repos/o/r"
    t = FakeTransport({url: Response(403, b'{"message":"Resource not accessible"}', limits(40))})
    with pytest.raises(SourceError) as exc:
        github_get(t, url, headers={}, quota=GithubQuota(clock=Clock()))
    assert not isinstance(exc.value, RateLimited)


def test_search_and_core_are_separate_windows():
    q = GithubQuota(clock=Clock())
    q.observe(Response(403, b"", {**limits(0), "X-RateLimit-Resource": "search"}), SEARCH_URL)
    assert q.exhausted_until("search") == RESET
    assert q.exhausted_until("core") is None


def test_low_reserve_scales_with_the_limit():
    q = GithubQuota(clock=Clock())
    q.observe(ok(b"", headers=limits(31)), API + "/x")
    assert not q.low()
    q.observe(ok(b"", headers=limits(30)), API + "/x")
    assert q.low()
    # Con token (5.000/h) la reserva es el 10 %.
    q.observe(ok(b"", headers=limits(500, limit=5000)), API + "/x")
    assert q.low() and not q.low(reserve=100)


def test_quota_key_never_holds_the_token(monkeypatch):
    monkeypatch.setenv("VS_TEST_GH_TOKEN", "test-token-not-real")
    a = quota_for({"token_env": "VS_TEST_GH_TOKEN"})
    b = quota_for({})
    assert a is not b
    assert quota_for({"token_env": "VS_TEST_GH_TOKEN"}) is a
    assert all("test-token-not-real" not in k for k in github.QUOTAS)
    # Variable nombrada pero vacía: es la cuota sin token (la de la IP).
    assert quota_for({"token_env": "VS_TEST_GH_EMPTY"}) is b


# -- GHSA y nomi-sec: fail-closed y sin gastar ---------------------------------------------------


def test_ghsa_rate_limited_is_unknown_with_class_rate_limited():
    shared_quota()
    s = ghsa_setup()
    s.transport.routes[GHSA_PAGE1] = EXHAUSTED_403
    res = run(s.connector)
    assert res.status is RunStatus.UNKNOWN and res.records == ()
    assert res.error.startswith("RateLimited: HTTP 403")
    assert error_class(res.status.value, res.error) == "rate_limited"


def test_after_the_cut_nomisec_does_not_call_the_api():
    shared_quota()
    g = ghsa_setup()
    g.transport.routes[GHSA_PAGE1] = EXHAUSTED_403
    assert run(g.connector).status is RunStatus.UNKNOWN
    n = nomi_setup()
    res = run(n.connector)
    assert res.status is RunStatus.UNKNOWN
    assert error_class(res.status.value, res.error) == "rate_limited"
    assert n.transport.calls == []  # misma cuota (misma IP o token): ni una petición


def _with_limits(routes: dict[str, Response], remaining: int) -> None:
    """Pone las cabeceras de cuota en todas las respuestas de la API (no en raw)."""
    for url, resp in list(routes.items()):
        if isinstance(resp, Response) and url.startswith(API):
            routes[url] = Response(resp.status, resp.body, {**resp.headers, **limits(remaining)})


def test_inspection_stops_at_the_reserve_and_ghsa_keeps_its_quota():
    """El caso de producción: commit de nomi-sec con repos nuevos y poca cuota."""
    shared_quota()
    n = nomi_setup()
    n.transport.routes.update(repo_routes("example-research/CVE-2099-0301-poc"))
    n.transport.routes.update(repo_routes("new-account-example/CVE-2099-0301"))
    _with_limits(n.transport.routes, remaining=30)  # justo la reserva
    since = datetime(2026, 11, 26, 0, 0, tzinfo=UTC)
    res = run(n.connector, since=since, baseline_completed_at=since)
    assert res.status is RunStatus.OK, res.error
    assert res.stats.get("inspeccion_sin_cuota") == 3  # los tres repositorios nuevos del fichero
    assert not any(u.startswith(API + "/users/") for u in n.transport.urls())
    by_repo = {r.value["repo"]: r.value for r in res.records}
    # Sin inspección, nunca «limpio».
    assert by_repo["example-research/CVE-2099-0301-poc"]["suspicious"] is None
    # GHSA, en la misma ejecución, sigue leyendo.
    g = ghsa_setup()
    _with_limits(g.transport.routes, remaining=29)
    assert run(g.connector).status is RunStatus.OK


def test_inspection_cut_mid_run_stops_asking_and_the_run_survives():
    shared_quota()
    n = nomi_setup()
    n.transport.routes.update(repo_routes("example-research/CVE-2099-0301-poc"))
    n.transport.routes.update(repo_routes("new-account-example/CVE-2099-0301"))
    _with_limits(n.transport.routes, remaining=500)
    n.transport.routes[API + "/users/example-research"] = EXHAUSTED_403
    n.transport.routes[API + "/users/new-account-example"] = EXHAUSTED_403
    since = datetime(2026, 11, 26, 0, 0, tzinfo=UTC)
    res = run(n.connector, since=since, baseline_completed_at=since)
    assert res.status is RunStatus.OK, res.error
    api_calls = [u for u in n.transport.urls() if u.startswith(API)]
    limited = {API + "/users/example-research", API + "/users/new-account-example"}
    cut = next(i for i, u in enumerate(api_calls) if u in limited)
    assert api_calls[cut + 1 :] == []  # tras el corte, ni una petición más a la API
    assert res.stats.get("inspeccion_sin_cuota", 0) >= 1
    assert all(r.value["suspicious"] in (None, True) for r in res.records)


def test_inspector_asks_once_per_owner_and_repo():
    t = FakeTransport({**repo_routes("same-owner/one"), **repo_routes("same-owner/two")})
    insp = PocInspector(t)
    insp.inspect("same-owner/one", owner="same-owner")
    insp.inspect("same-owner/two", owner="same-owner")
    insp.inspect("same-owner/one", owner="same-owner")  # mismo repo en otro fichero de CVE
    assert t.urls().count(API + "/users/same-owner") == 1
    assert insp.used == 2


def test_nomisec_raw_files_do_not_count_against_the_quota():
    q = shared_quota()
    n = nomi_setup()
    _with_limits(n.transport.routes, remaining=10)
    assert run(n.connector).status is RunStatus.OK
    w = q.window("core")
    assert w.remaining == 10 and w.limit == 60
    assert any(u.startswith("https://raw.githubusercontent.com/") for u in n.transport.urls())
    assert NOMI_COMMITS in n.transport.urls()


# -- búsqueda: truncada = incompleta (VS-REV-1) ---------------------------------------------------


def _search_page(names: list[str], total: int) -> bytes:
    body = json.loads(search_items(*((n, False) for n in names)))
    body["total_count"] = total
    return json.dumps(body).encode()


def test_search_truncated_result_is_unknown():
    s = search_setup({"max_pages": 1})
    s.transport.routes[SEARCH_URL] = ok(
        _search_page(["example-research/CVE-2099-0401"], total=80), headers={"Date": SEARCH_DATE}
    )
    res = run(s.connector)
    assert res.status is RunStatus.UNKNOWN and "1 de 80" in res.error
    assert error_class(res.status.value, res.error) == "incomplete"


def test_search_reads_next_pages_until_complete():
    s = search_setup()
    page2 = SEARCH_URL + "&page=2"
    s.transport.routes[SEARCH_URL] = ok(
        _search_page(["example-research/CVE-2099-0401"], total=2),
        headers={"Date": SEARCH_DATE, "Link": f'<{page2}>; rel="next"'},
    )
    s.transport.routes[page2] = ok(
        _search_page(["other-research/CVE-2099-0401-b"], total=2), headers={"Date": SEARCH_DATE}
    )
    res = run(s.connector)
    assert res.status is RunStatus.OK, res.error
    assert {r.value["repo"] for r in res.records} == {
        "example-research/CVE-2099-0401",
        "other-research/CVE-2099-0401-b",
    }
    assert s.connector.limiter.calls == 2


def test_search_next_link_outside_the_api_is_refused():
    s = search_setup()
    evil = "https://api.attacker-example.net/search/repositories?page=2"
    s.transport.routes[SEARCH_URL] = ok(
        _search_page(["example-research/CVE-2099-0401"], total=2),
        headers={"Date": SEARCH_DATE, "Link": f'<{evil}>; rel="next"'},
    )
    assert run(s.connector).status is RunStatus.UNKNOWN
    assert not any("attacker" in u for u in s.transport.urls())
