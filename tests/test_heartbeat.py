"""Latido (PLAN §11, G-7, CMP-033) con cliente simulado y transporte falso. Sin red ni Azure."""

from __future__ import annotations

import json
import re
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml

from vs.azure_identity import IdentityError
from vs.feed.sign import LocalDevSigner
from vs.heartbeat import (
    FakeHeartbeatClient,
    Heartbeat,
    HeartbeatConfigError,
    HeartbeatError,
    LogsIngestionClient,
    ManagedIdentityTokenProvider,
    Outcome,
    client_from_env,
    emit,
)
from vs.heartbeat.beat import outcome_for
from vs.heartbeat.client import MONITOR_SCOPE
from vs.jobs import daily, ingest, investigate, publish
from vs.jobs.settings import ROOT as JOBS_ROOT
from vs.jobs.settings import Settings, expected_sources, run_main
from vs.sources.health import HEALTH_WINDOW, SourceHealth, source_health, unknown_sources
from vs.sources.run import RunStatus, SourceRunResult

ROOT = Path(__file__).resolve().parents[1]
# Copia del contrato de columnas v1 de la plataforma, que crea y nombra la tabla (ADR-0025).
CONTRACT = ROOT / "tests" / "fixtures" / "heartbeat" / "contract-v1.yaml"
T0 = datetime(2099, 3, 1, 12, 0, tzinfo=UTC)
ENDPOINT = "https://dce.example.invalid"
DCR = "dcr-" + "0" * 31 + "1"
STREAM = "Custom-ExampleHeartbeat_CL"  # ficticio: el nombre real lo da la plataforma


def run(source: str, minutes: int, status: RunStatus) -> SourceRunResult:
    at = T0 + timedelta(minutes=minutes)
    return SourceRunResult(source, at, at + timedelta(seconds=3), status)


def beat(**kw) -> Heartbeat:
    args = {
        "job": "ingest",
        "run_id": "run-1",
        "outcome": Outcome.OK,
        "started_at": T0,
        "finished_at": T0 + timedelta(seconds=42, milliseconds=5),
    }
    args.update(kw)
    return Heartbeat(**args)


# -- salud de las fuentes -------------------------------------------------------------------------


def test_source_health_tracks_current_streak():
    runs = [
        run("epss", 0, RunStatus.OK),
        run("epss", 5, RunStatus.UNKNOWN),
        run("epss", 10, RunStatus.OK),
        run("epss", 15, RunStatus.UNKNOWN),
        run("epss", 20, RunStatus.UNKNOWN),
        run("cisa-kev", 20, RunStatus.OK),
        run("cisa-kev", 0, RunStatus.OK),  # desordenado a propósito
        run("ghsa", 3, RunStatus.UNKNOWN),
    ]
    health = {h.source: h for h in source_health(runs)}
    assert list(health) == ["cisa-kev", "epss", "ghsa"]
    assert health["epss"].status is RunStatus.UNKNOWN
    assert health["epss"].since == T0 + timedelta(minutes=15)  # racha final, no el primer fallo
    assert health["epss"].last_ok_at == T0 + timedelta(minutes=10, seconds=3)
    assert health["cisa-kev"].since == T0 and not health["cisa-kev"].unknown
    assert health["ghsa"].last_ok_at is None
    assert [h.source for h in unknown_sources(health.values())] == ["epss", "ghsa"]


def test_publish_marks_stale_and_never_run_sources_unknown(job_settings, tmp_path, monkeypatch):
    """El estado del feed nunca omite ni da por sana una fuente configurada sin un OK reciente."""
    instance_path = tmp_path / "instance.yaml"
    instance_path.write_text(
        """instance:
  name: public
  kind: public
  allowed_license_classes: [open]
  licenses: []
  connectors:
    - name: cvelistv5
    - name: cisa_kev
    - name: osv
    - name: github_search
""",
        encoding="utf-8",
    )
    settings = replace(
        job_settings,
        database_url="postgresql://example.invalid/vs",
        instance_path=instance_path,
    )
    stale_start = T0 - HEALTH_WINDOW - timedelta(hours=1)
    runs = [
        run("cvelistv5", -10, RunStatus.OK),
        SourceRunResult("cisa_kev", stale_start, stale_start + timedelta(seconds=3), RunStatus.OK),
    ]

    class FakeSession:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def begin(self):
            return self

    empty = lambda *_args, **_kw: []  # noqa: E731
    empty_dict = lambda *_args, **_kw: {}  # noqa: E731
    nothing = lambda *_args, **_kw: None  # noqa: E731
    monkeypatch.setattr(publish, "connect", lambda _url: object())
    monkeypatch.setattr(publish, "Session", lambda _engine: FakeSession())
    for name, fake in {
        "get_state": empty_dict,
        "max_ids": lambda *_args: (0, 0),
        "touched_since": lambda *_args, **_kw: (set(), None),
        "alerting_ids": lambda *_args: set(),
        "unsigned_record_ids": empty,
        "load_feed_records": lambda *_args: iter(()),
        "load_feed_entries": empty,
        "last_feed_modified": nothing,
        "load_records": empty_dict,
        "load_levels": empty_dict,
        "load_history": empty_dict,
        "recent_runs": lambda *_args: runs,
        "signature_hashes": empty_dict,
    }.items():
        monkeypatch.setattr(publish, name, fake)
    for name in ("save_feed", "save_signatures", "set_state"):
        monkeypatch.setattr(publish, name, nothing)
    monkeypatch.setattr(publish, "signable_documents", empty)
    monkeypatch.setattr(publish, "keys_row", nothing)
    monkeypatch.setattr(publish, "flow_documents", empty)
    captured = {}

    def capture(_writer, pub, _signed, _now):
        captured["status"] = pub.status
        return 0

    monkeypatch.setattr(publish, "write_documents", capture)
    assert (
        publish.run(
            settings,
            writer=object(),
            signer=LocalDevSigner.generate("example-2026-01"),
            clock=lambda: T0,
        )
        == 0
    )

    health = {source.source: source for source in captured["status"].sources}
    # `github_search` no es de ingesta (NOT_INGEST): nunca escribe `source_run`, no se espera.
    assert set(health) == {"cvelistv5", "cisa_kev", "osv"}
    assert health["cvelistv5"].status is RunStatus.OK
    assert health["cisa_kev"].status is RunStatus.UNKNOWN
    assert health["cisa_kev"].since == stale_start
    assert health["osv"].status is RunStatus.UNKNOWN
    assert health["osv"].since == T0
    assert health["osv"].last_ok_at is None


# -- contenido del latido -------------------------------------------------------------------------


def _contract() -> dict:
    return yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))


ISO_Z = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z")


def _matches(value, kind: str) -> bool:
    if kind == "datetime":
        return isinstance(value, str) and ISO_Z.fullmatch(value) is not None
    if kind == "string":
        return isinstance(value, str)
    if kind == "long":
        return isinstance(value, int) and not isinstance(value, bool)
    if kind == "real":
        return isinstance(value, int | float) and not isinstance(value, bool)
    if kind == "dynamic":
        return isinstance(value, list | dict)
    raise AssertionError(f"tipo del contrato desconocido: {kind}")


def test_row_matches_platform_contract():
    """La fila del latido es el contrato v1: mismas columnas, mismo orden, mismo tipo."""
    contract = _contract()
    assert contract["version"] == 1
    columns = [(c["name"], c["type"]) for c in contract["columns"]]
    for row in (beat().to_row(), beat(unknown_sources=(unknown("epss"),)).to_row()):
        assert list(row) == [name for name, _ in columns]
        for name, kind in columns:
            assert _matches(row[name], kind), (name, kind, row[name])


def test_contract_copy_has_no_resource_names():
    """La copia del contrato no lleva nombres de tabla, stream ni recursos (repo público)."""
    text = CONTRACT.read_text(encoding="utf-8")
    assert set(_contract()) == {"version", "columns"}
    assert not re.search(r"_CL\b|Custom-|dcr-|law-|rg-|workspace:", text)


def unknown(source: str) -> SourceHealth:
    return SourceHealth(source, RunStatus.UNKNOWN, T0 - timedelta(hours=1))


def test_row_content():
    health = source_health(
        [
            run("epss", 0, RunStatus.UNKNOWN),
            run("osv", 0, RunStatus.UNKNOWN),
            run("ghsa", 0, RunStatus.OK),
        ]
    )
    row = Heartbeat.from_health(
        health,
        job="publish",
        run_id="run-7",
        outcome=Outcome.PARTIAL,
        started_at=T0,
        finished_at=T0 + timedelta(seconds=1, milliseconds=250),
        ai_cost_usd_today=1.2345678,
        version="sha256:" + "a" * 64,
    ).to_row()
    assert row == {
        "TimeGenerated": "2099-03-01T12:00:01.250000Z",
        "Job": "publish",
        "RunId": "run-7",
        "Outcome": "partial",
        "StartedAt": "2099-03-01T12:00:00Z",
        "DurationMs": 1250,
        "UnknownSources": [
            {"source": "epss", "since": "2099-03-01T12:00:00Z"},
            {"source": "osv", "since": "2099-03-01T12:00:00Z"},
        ],
        "AiCostUsdToday": 1.234568,
        "Version": "sha256:" + "a" * 64,
    }
    json.dumps(row)  # serializable tal cual


@pytest.mark.parametrize(
    "kw",
    [
        {"job": "otro"},
        {"run_id": ""},
        {"started_at": datetime(2099, 3, 1, 12, 0)},
        {"finished_at": T0 - timedelta(seconds=1)},
        {"ai_cost_usd_today": -0.1},
        {"ai_cost_usd_today": float("nan")},
        {"unknown_sources": (SourceHealth("epss", RunStatus.OK, T0),)},
        {"version": ""},
    ],
)
def test_invalid_heartbeat_rejected(kw):
    with pytest.raises(ValueError):
        beat(**kw)


# -- envío con el cliente simulado -----------------------------------------------------------------


def test_emit_with_fake_client():
    client = FakeHeartbeatClient()
    assert emit(client, beat()) is True
    assert client.rows == [beat().to_row()]


def test_emit_failure_does_not_crash_job(caplog):
    assert emit(FakeHeartbeatClient(fail=True), beat()) is False
    assert "latido de ingest no enviado" in caplog.text


# -- cliente de la Logs Ingestion API con transporte falso -----------------------------------------


class FakeTokens:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.scopes: list[str] = []

    def token(self, scope: str) -> str:
        self.scopes.append(scope)
        if self.fail:
            raise RuntimeError("detalle interno de la identidad")
        return "token-de-prueba"


class FakePost:
    def __init__(self, status: int = 204, error: Exception | None = None) -> None:
        self.status = status
        self.error = error
        self.calls: list[dict] = []

    def post(self, url, *, headers, body, timeout):
        self.calls.append({"url": url, "headers": headers, "body": body, "timeout": timeout})
        if self.error:
            raise self.error
        return self.status


def client(transport=None, tokens=None) -> LogsIngestionClient:
    return LogsIngestionClient(ENDPOINT + "/", DCR, STREAM, tokens or FakeTokens(), transport)


def test_logs_ingestion_request():
    tokens, transport = FakeTokens(), FakePost()
    c = client(transport, tokens)
    assert emit(c, beat()) is True
    (call,) = transport.calls
    assert call["url"] == (
        f"{ENDPOINT}/dataCollectionRules/{DCR}/streams/{STREAM}?api-version=2023-01-01"
    )
    assert call["headers"] == {
        "Authorization": "Bearer token-de-prueba",
        "Content-Type": "application/json",
    }
    assert json.loads(call["body"]) == [beat().to_row()]  # array JSON, como pide la API
    assert tokens.scopes == [MONITOR_SCOPE] == ["https://monitor.azure.com/.default"]


def test_logs_ingestion_empty_batch_sends_nothing():
    transport = FakePost()
    client(transport).send([])
    assert transport.calls == []


@pytest.mark.parametrize(
    ("transport", "tokens", "message"),
    [
        (FakePost(status=403), FakeTokens(), "HTTP 403"),
        (FakePost(status=500), FakeTokens(), "HTTP 500"),
        (FakePost(error=TimeoutError("lento")), FakeTokens(), "TimeoutError"),
        (FakePost(), FakeTokens(fail=True), "RuntimeError"),
    ],
)
def test_logs_ingestion_errors(transport, tokens, message):
    with pytest.raises(HeartbeatError, match=message) as exc:
        client(transport, tokens).send([beat().to_row()])
    assert "detalle interno" not in str(exc.value)
    assert "token-de-prueba" not in str(exc.value)
    assert emit(client(transport, tokens), beat()) is False


@pytest.mark.parametrize(
    ("endpoint", "dcr", "stream"),
    [
        ("http://dce.example.invalid", DCR, STREAM),
        ("https://dce.example.invalid?x=1", DCR, STREAM),
        (ENDPOINT, "dcr-123", STREAM),
        (ENDPOINT, DCR, "ExampleHeartbeat_CL"),  # sin Custom-
        (ENDPOINT, DCR, "Custom-ExampleHeartbeat"),  # sin _CL
        (ENDPOINT, DCR, "Custom-_CL"),
        (ENDPOINT, DCR, "Custom-Vs/../x_CL"),
        (ENDPOINT, DCR, ""),
    ],
)
def test_logs_ingestion_config_validated(endpoint, dcr, stream):
    with pytest.raises(ValueError):
        LogsIngestionClient(endpoint, dcr, stream, FakeTokens(), FakePost())


def test_managed_identity_without_endpoint_fails_closed():
    # El token real se prueba en test_azure_runtime.py con un endpoint de identidad simulado.
    provider = ManagedIdentityTokenProvider("client-id-de-prueba", env={})
    with pytest.raises(IdentityError):
        provider.token(MONITOR_SCOPE)
    with pytest.raises(ValueError):
        ManagedIdentityTokenProvider("")


# -- configuración desde el entorno (sin nombres por defecto) --------------------------------------

HB_ENV = {
    "VS_HEARTBEAT_ENDPOINT": ENDPOINT,
    "VS_HEARTBEAT_DCR_ID": DCR,
    "VS_HEARTBEAT_STREAM": STREAM,
    "AZURE_CLIENT_ID": "client-id-de-prueba",
}


def _without(key: str) -> dict:
    return {k: v for k, v in HB_ENV.items() if k != key}


def test_client_from_env_without_config_is_none():
    assert client_from_env({}) is None
    assert client_from_env({"VS_HEARTBEAT_STREAM": " "}) is None


def test_client_from_env_uses_the_given_stream():
    c = client_from_env(HB_ENV, tokens=FakeTokens(), transport=FakePost())
    assert c is not None and c.stream_name == STREAM and c.dcr_immutable_id == DCR
    real = client_from_env(HB_ENV)
    assert real is not None and isinstance(real.tokens, ManagedIdentityTokenProvider)


@pytest.mark.parametrize(
    "env",
    [
        _without("VS_HEARTBEAT_STREAM"),  # sin stream: no se inventa ninguno
        _without("VS_HEARTBEAT_ENDPOINT"),
        _without("AZURE_CLIENT_ID"),
        {**HB_ENV, "VS_HEARTBEAT_STREAM": "Custom-ExampleHeartbeat"},
        {**HB_ENV, "VS_HEARTBEAT_DCR_ID": "dcr-1"},
    ],
)
def test_client_from_env_half_config_is_an_error(env):
    with pytest.raises(HeartbeatConfigError) as exc:
        client_from_env(env)
    for value in (ENDPOINT, DCR, "client-id-de-prueba"):
        assert value not in str(exc.value)


def test_no_platform_name_in_code():
    """El código no lleva ningún nombre de tabla ni stream: lo da la plataforma (repo público)."""
    pattern = re.compile(r"[A-Za-z0-9]*Heartbeat[A-Za-z0-9_]*_CL\b")
    paths = [*(ROOT / "src").rglob("*.py"), *(ROOT / "infra" / "terraform").rglob("*.tf")]
    found = [str(p) for p in paths if pattern.search(p.read_text(encoding="utf-8"))]
    assert found == []


# -- resultado del latido --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("code", "sources", "health_ok", "expected"),
    [
        (0, (), True, Outcome.OK),
        (0, ("epss",), True, Outcome.PARTIAL),
        (0, (), False, Outcome.PARTIAL),  # sin poder leer la salud: no se da por bueno
        (1, (), True, Outcome.FAILED),
        (2, (), True, Outcome.FAILED),
        (3, (), True, Outcome.FAILED),
    ],
)
def test_outcome_for(code, sources, health_ok, expected):
    health = [unknown(s) for s in sources]
    assert outcome_for(code, health, health_ok=health_ok) is expected


# -- cada job late en cada ejecución (vs.jobs.settings.run_main) -----------------------------------


@pytest.fixture
def job_settings(tmp_path, monkeypatch):
    s = Settings(
        database_url=None,
        config_dir=JOBS_ROOT / "config",
        instance_path=JOBS_ROOT / "config" / "instance.public.yaml",
        brand_path=JOBS_ROOT / "config" / "brand.example.yaml",
        signing_key=tmp_path / "dev.pem",
        feed_dir=tmp_path / "feed",
        web_dist=None,
        connectors=None,
        agent_enabled=False,
    )
    monkeypatch.setattr(Settings, "from_env", classmethod(lambda cls, env=None: s))
    return s


def _clock(*minutes: int):
    times = iter(T0 + timedelta(minutes=m) for m in minutes)
    return lambda: next(times)


def test_every_job_declares_its_heartbeat():
    """El `__main__` de cada job pasa su nombre a `exit_with`: sin eso no late."""
    for module in (ingest, publish, daily, investigate):
        assert module.__name__.rsplit(".", 1)[1] == module.JOB
        text = Path(module.__file__).read_text(encoding="utf-8")
        main_block = text[text.index('if __name__ == "__main__":') :]
        assert "exit_with(main, JOB" in main_block, module.__name__
    assert "unknown=health_now" in Path(ingest.__file__).read_text(encoding="utf-8")


def test_job_beats_even_when_it_does_nothing(job_settings):
    hb = FakeHeartbeatClient()
    assert run_main(lambda _s: 0, "publish", env={}, heartbeat=hb, clock=_clock(0, 1)) == 0
    (row,) = hb.rows
    assert row["Job"] == "publish" and row["Outcome"] == "ok" and row["UnknownSources"] == []
    assert row["DurationMs"] == 60_000 and row["Version"] == "dev"


def test_job_beats_failed_when_it_fails(job_settings):
    hb = FakeHeartbeatClient()
    # Sin base de datos: 2 (configuración), y el latido sale `failed`: no se calla.
    assert run_main(publish.main, publish.JOB, env={}, heartbeat=hb, clock=_clock(0, 0)) == 2
    assert [r["Outcome"] for r in hb.rows] == ["failed"]

    def boom(_s):
        raise RuntimeError("x")

    assert run_main(boom, daily.JOB, env={}, heartbeat=hb, clock=_clock(0, 0)) == 1
    assert [r["Outcome"] for r in hb.rows] == ["failed", "failed"]


def test_ingest_fills_unknown_sources(job_settings):
    seen = []

    def health(settings, now):
        seen.append((settings, now))
        return [unknown("epss"), SourceHealth("osv", RunStatus.OK, T0)]

    hb = FakeHeartbeatClient()
    env = {"CONTAINER_APP_JOB_EXECUTION_NAME": "exec-1", "VS_VERSION": "sha256:" + "b" * 64}
    rc = run_main(
        lambda _s: 0, ingest.JOB, unknown=health, env=env, heartbeat=hb, clock=_clock(0, 2)
    )
    assert rc == 0
    (row,) = hb.rows
    assert row["Outcome"] == "partial"
    assert row["UnknownSources"] == [{"source": "epss", "since": "2099-03-01T11:00:00Z"}]
    assert row["RunId"] == "exec-1" and row["Version"] == "sha256:" + "b" * 64
    assert seen == [(job_settings, T0 + timedelta(minutes=2))]


def test_ingest_health_error_is_partial_not_ok(job_settings, capsys):
    def health(_settings, _now):
        raise OSError("base de datos caída con detalle")

    hb = FakeHeartbeatClient()
    assert run_main(lambda _s: 0, ingest.JOB, unknown=health, env={}, heartbeat=hb) == 0
    assert hb.rows[0]["Outcome"] == "partial"
    assert "detalle" not in capsys.readouterr().out


def test_heartbeat_failure_or_bad_config_never_changes_exit_code(job_settings, capsys):
    assert run_main(lambda _s: 0, "ingest", env={}, heartbeat=FakeHeartbeatClient(fail=True)) == 0

    class Unexpected(FakeHeartbeatClient):
        def send(self, rows):
            raise NotImplementedError("sin identidad")

    assert run_main(lambda _s: 1, "ingest", env={}, heartbeat=Unexpected()) == 1
    assert "heartbeat_error" in capsys.readouterr().out
    # Configuración a medias: se registra, no se envía y el job sigue con su código.
    assert run_main(lambda _s: 0, "ingest", env={"VS_HEARTBEAT_ENDPOINT": ENDPOINT}) == 0
    out = capsys.readouterr().out
    assert "heartbeat_config_error" in out and ENDPOINT not in out
    # Sin configuración (local): ni latido ni error.
    assert run_main(lambda _s: 0, "ingest", env={}) == 0
    assert "heartbeat" not in capsys.readouterr().out


def test_expected_sources_skip_non_ingest_and_respect_selection(job_settings, tmp_path):
    """Solo se esperan las fuentes que el job de ingesta de verdad lanza."""
    instance_path = tmp_path / "instance.yaml"
    instance_path.write_text(
        """instance:
  name: public
  kind: public
  allowed_license_classes: [open]
  licenses: []
  connectors:
    - name: cvelistv5
    - name: osv
    - name: github_search
""",
        encoding="utf-8",
    )
    settings = replace(job_settings, instance_path=instance_path, connectors=None)
    assert expected_sources(settings, settings.instance()) == ("cvelistv5", "osv")
    only = replace(settings, connectors=frozenset({"osv"}))
    assert expected_sources(only, only.instance()) == ("osv",)
