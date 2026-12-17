"""Transporte HTTP sin red: reintentos, redirecciones, gzip acotado y fechas."""

import gzip
import io
import urllib.request
from datetime import UTC
from email.message import Message

import pytest

from vs.sources.http import (
    NetworkError,
    Response,
    SourceError,
    UrllibTransport,
    get_ok,
    maybe_gunzip,
    parse_ts,
)


def transport(statuses: list[int]) -> tuple[UrllibTransport, list[float], list[str]]:
    sleeps: list[float] = []
    calls: list[str] = []
    t = UrllibTransport(sleep=sleeps.append)

    def once(url, *, headers=None, timeout=None):
        calls.append(url)
        return Response(statuses.pop(0), b"")

    t._get_once = once  # type: ignore[method-assign]
    return t, sleeps, calls


def test_transient_503_is_retried():
    t, sleeps, calls = transport([503, 200])
    assert t.get("https://example.invalid/x").status == 200
    assert len(calls) == 2 and sleeps == [1.0]


def test_persistent_5xx_gives_up_and_returns_the_error():
    t, sleeps, calls = transport([503, 502, 504])
    assert t.get("https://example.invalid/x").status == 504
    assert len(calls) == 3 and sleeps == [1.0, 4.0]


def test_network_errors_are_retried_then_raised():
    sleeps: list[float] = []
    calls: list[int] = []
    t = UrllibTransport(sleep=sleeps.append)

    def once(url, *, headers=None, timeout=None):
        calls.append(1)
        raise NetworkError("error de red: handshake timed out")

    t._get_once = once  # type: ignore[method-assign]
    with pytest.raises(NetworkError):
        t.get("https://example.invalid/x")
    assert len(calls) == 3 and sleeps == [1.0, 4.0]


def test_network_error_then_ok():
    results: list = [NetworkError("timeout"), Response(200, b"ok")]
    t = UrllibTransport(sleep=lambda _s: None)

    def once(url, *, headers=None, timeout=None):
        r = results.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    t._get_once = once  # type: ignore[method-assign]
    assert t.get("https://example.invalid/x").body == b"ok"


def test_rate_limits_are_not_retried():
    for status in (403, 429, 404):
        t, sleeps, calls = transport([status])
        assert t.get("https://example.invalid/x").status == status
        assert len(calls) == 1 and not sleeps


class _FakeHttpResponse(io.BytesIO):
    def __init__(self, url, status, headers):
        super().__init__(b"" if status >= 300 else b"ok")
        self.url = url
        self.status = status
        self.code = status
        self.msg = "stub"
        self.headers = Message()
        for name, value in headers.items():
            self.headers[name] = value

    def info(self):
        return self.headers

    def close(self):
        # urllib cierra la respuesta antes de construir algunos HTTPError; el transporte aún la lee.
        pass


def _stub_http(monkeypatch, routes):
    """Simula la capa de conexión de urllib; cualquier URL no prevista hace fallar el test."""
    requests = []

    def do_open(_self, _http_class, req, **_http_conn_args):
        requests.append(req)
        status, headers = routes[req.full_url]
        return _FakeHttpResponse(req.full_url, status, headers)

    monkeypatch.setattr(urllib.request.AbstractHTTPHandler, "do_open", do_open)
    return requests


def test_https_redirect_to_same_host_is_followed(monkeypatch):
    start = "https://epss.empiricalsecurity.com/epss_scores-current.csv.gz"
    end = "https://epss.empiricalsecurity.com/epss_scores-2026-12-17.csv.gz"
    requests = _stub_http(monkeypatch, {start: (302, {"Location": end}), end: (200, {})})

    response = get_ok(UrllibTransport(), start)

    assert response.body == b"ok"
    assert [req.full_url for req in requests] == [start, end]


def test_http_redirect_to_same_host_is_rejected_after_one_request(monkeypatch):
    start = "https://example.invalid/current"
    requests = _stub_http(monkeypatch, {start: (302, {"Location": "http://example.invalid/next"})})

    with pytest.raises(SourceError, match="HTTP 302"):
        get_ok(UrllibTransport(), start)

    assert [req.full_url for req in requests] == [start]


def test_https_redirect_to_another_host_does_not_leak_authorization(monkeypatch):
    start = "https://api.example.invalid/current"
    other = "https://other.example.invalid/next"
    requests = _stub_http(monkeypatch, {start: (302, {"Location": other}), other: (200, {})})

    with pytest.raises(SourceError, match="HTTP 302"):
        get_ok(UrllibTransport(), start, headers={"Authorization": "Bearer test-token"})

    assert [(req.full_url, req.get_header("Authorization")) for req in requests] == [
        (start, "Bearer test-token")
    ]


def test_https_redirect_to_another_port_is_rejected(monkeypatch):
    start = "https://example.invalid/current"
    other = "https://example.invalid:8443/next"
    requests = _stub_http(monkeypatch, {start: (302, {"Location": other}), other: (200, {})})

    with pytest.raises(SourceError, match="HTTP 302"):
        get_ok(UrllibTransport(), start)

    assert [req.full_url for req in requests] == [start]


def test_four_same_host_https_redirects_are_rejected(monkeypatch):
    urls = [f"https://example.invalid/{n}" for n in range(5)]
    routes = {url: (302, {"Location": urls[n + 1]}) for n, url in enumerate(urls[:-1])}
    routes[urls[-1]] = (200, {})
    requests = _stub_http(monkeypatch, routes)

    with pytest.raises(SourceError, match="HTTP 302"):
        get_ok(UrllibTransport(), urls[0])

    assert [req.full_url for req in requests] == urls[:-1]


def test_valid_gzip_exactly_at_decompressed_limit_is_returned():
    body = b"x" * 64
    assert maybe_gunzip(gzip.compress(body), "https://example.invalid/x", max_bytes=64) == body


def test_gzip_one_byte_over_decompressed_limit_raises_source_error():
    body = b"x" * 65
    with pytest.raises(SourceError, match="64 bytes"):
        maybe_gunzip(gzip.compress(body), "https://example.invalid/x", max_bytes=64)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # VS-REV-1: la zona no se toma como fracción.
        ("2026-11-30T10:20:30.123+02:00", "2026-11-30T08:20:30.123000+00:00"),
        ("2026-11-30T10:20:30.123-05:30", "2026-11-30T15:50:30.123000+00:00"),
        # OSV da nanosegundos: se recortan a microsegundos sin perder la zona.
        ("2026-11-30T10:20:30.123456789Z", "2026-11-30T10:20:30.123456+00:00"),
        ("2026-11-30T10:20:30.5+01:00", "2026-11-30T09:20:30.500000+00:00"),
        ("2026-11-30T10:20:30+02:00", "2026-11-30T08:20:30+00:00"),
        ("2026-11-30T10:20:30.123", "2026-11-30T10:20:30.123000+00:00"),  # sin zona: UTC
    ],
)
def test_parse_ts_keeps_the_offset_with_fractions(raw, expected):
    assert parse_ts(raw, "t").astimezone(UTC).isoformat() == expected


def test_parse_ts_rejects_garbage():
    with pytest.raises(SourceError):
        parse_ts("2026-11-30T10:20:30.123+zz", "t")
