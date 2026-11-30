"""Comprobación de producción (B3/B4): `vs.prodcheck` contra el fixture local del portal.

El origen es la API de `tests/portal_fixture.py` con el documento del día (`flow=True`) firmado, en
proceso y sin red: un transporte que pasa cada GET al `TestClient`. Los casos de producción (cabezas
sin firma, un byte alterado, página de login, alertas sin tipo, nivel heredado) se simulan sobre
esas respuestas o sobre el documento.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Callable, Mapping
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from tests.portal_fixture import INSTANCE, metric_rows, publisher
from vs import prodcheck
from vs.api import ApiConfig, create_app
from vs.api.access import AccessConfig, AccessVerifier
from vs.metrics.store import MemoryMetricsReader, MetricRow
from vs.prodcheck import FAIL, INFO, OK, WARN, Options, check_cves, check_flow, sealed_hour
from vs.sources.http import Response

ROOT = Path(__file__).resolve().parents[1]
FLOW_FIXTURE = ROOT / "tests" / "fixtures" / "today-flow" / "today-flow-1.1.0.json"
BASE = "https://feed.example.invalid"
FIXTURE_NOW = datetime(2099, 3, 1, 18, 0, tzinfo=UTC)  # el reloj de la API del fixture
FIXTURE_OPTS = Options(allow_example_day=True)

Rewrite = Callable[[str, Response], Response]


class ClientTransport:
    """`Transport` de vs.sources.http sobre el TestClient; `rewrite` cambia respuestas por ruta."""

    def __init__(self, client: TestClient, rewrite: Rewrite | None = None) -> None:
        self.client = client
        self.rewrite = rewrite
        self.seen_headers: list[dict[str, str]] = []

    def get(self, url: str, *, headers: Mapping[str, str] | None = None, timeout: float = 0):
        assert url.startswith(BASE)
        self.seen_headers.append(dict(headers or {}))
        parts = urlsplit(url)
        r = self.client.get(parts.path + (f"?{parts.query}" if parts.query else ""))
        resp = Response(r.status_code, r.content, dict(r.headers))
        return self.rewrite(parts.path, resp) if self.rewrite else resp


@pytest.fixture(scope="module")
def client() -> TestClient:
    end = FIXTURE_NOW.date() - timedelta(days=1)
    # El fixture del portal no publica aún `ingested.by_device_type` (VS-API-3): se añade aquí.
    rows = metric_rows() + [MetricRow(end, "ingested.by_device_type", "server", 3.0)]
    cfg = ApiConfig(
        instance=INSTANCE,
        publisher=publisher(0, True),
        metrics=MemoryMetricsReader(rows),
        access=AccessVerifier(AccessConfig()),
        donations_enabled=False,
        clock=lambda: FIXTURE_NOW,
    )
    return TestClient(create_app(cfg))


@pytest.fixture(scope="module")
def flow_now(client: TestClient) -> datetime:
    """Un «ahora» cinco minutos después de generado el documento del día del fixture."""
    gen = client.get(prodcheck.FLOW_PATH).json()["generated_at"]
    return datetime.fromisoformat(gen.replace("Z", "+00:00")) + timedelta(minutes=5)


def by_name(checks: list[prodcheck.Check]) -> dict[str, prodcheck.Check]:
    return {c.name: c for c in checks}


def failed(checks: list[prodcheck.Check]) -> list[str]:
    return [str(c) for c in checks if c.status == FAIL]


# -- contra el fixture local ----------------------------------------------------------------------


def test_fixture_passes(client, flow_now):
    checks = prodcheck.run(BASE, ClientTransport(client), flow_now, FIXTURE_OPTS)
    assert failed(checks) == []
    names = by_name(checks)
    assert names["firmas verificadas con la clave publicada"].status == OK
    assert names["firmas verificadas con la clave publicada"].detail["verificadas"] >= 4
    assert names["un byte alterado no verifica (caso negativo)"].status == OK
    assert names["hora cerrada servida"].status == OK
    assert names["métricas nuevas publicadas"].status == OK
    # El fixture firma las cabezas (firmante local): se verifican.
    assert names["cabeza /v1/feed/all/changes"].status == OK


def test_example_day_fails_without_flag(client, flow_now):
    checks = prodcheck.run(BASE, ClientTransport(client), flow_now)
    assert [c.name for c in checks if c.status == FAIL] == ["día real, no de ejemplo"]


def test_stale_flow_fails(client, flow_now):
    checks = prodcheck.run(
        BASE, ClientTransport(client), flow_now + timedelta(hours=1), FIXTURE_OPTS
    )
    assert by_name(checks)["flow.json fresco"].status == FAIL


def test_heads_without_signature_are_info(client, flow_now):
    """En Azure las cabezas no llevan firma (ADR-0026): 503 signing_unavailable no es un fallo."""

    def unsigned_heads(path: str, resp: Response) -> Response:
        if path in tuple(h + ".jws" for h in prodcheck.HEAD_PATHS):
            body = json.dumps({"error": "signing_unavailable", "status": 503}).encode()
            return Response(503, body)
        return resp

    checks = prodcheck.run(BASE, ClientTransport(client, unsigned_heads), flow_now, FIXTURE_OPTS)
    assert failed(checks) == []
    for head in prodcheck.HEAD_PATHS:
        assert by_name(checks)[f"cabeza {head}"].status == INFO


def test_head_other_error_fails(client, flow_now):
    def broken(path: str, resp: Response) -> Response:
        return Response(500, b"{}") if path == "/v1/feed/all/changes.jws" else resp

    checks = prodcheck.run(BASE, ClientTransport(client, broken), flow_now, FIXTURE_OPTS)
    assert by_name(checks)["cabeza /v1/feed/all/changes"].status == FAIL


def test_one_altered_byte_fails(client, flow_now):
    def altered(path: str, resp: Response) -> Response:
        if path == prodcheck.LATEST_PATH:
            return Response(resp.status, prodcheck.tampered(resp.body), resp.headers)
        return resp

    checks = prodcheck.run(BASE, ClientTransport(client, altered), flow_now, FIXTURE_OPTS)
    sig = by_name(checks)["firmas verificadas con la clave publicada"]
    assert sig.status == FAIL
    assert [b["ruta"] for b in sig.detail["fallan"]] == [prodcheck.LATEST_PATH]


def test_verifier_that_accepts_anything_is_caught(client, flow_now, monkeypatch):
    monkeypatch.setattr(prodcheck, "verify_detached", lambda jws, body, jwks: "x")
    checks = prodcheck.run(BASE, ClientTransport(client), flow_now, FIXTURE_OPTS)
    assert by_name(checks)["un byte alterado no verifica (caso negativo)"].status == FAIL


def test_login_page_is_a_failure(client, flow_now):
    def login(path: str, resp: Response) -> Response:
        return Response(200, b"<html>login</html>") if path == prodcheck.FLOW_PATH else resp

    checks = prodcheck.run(BASE, ClientTransport(client, login), flow_now, FIXTURE_OPTS)
    c = by_name(checks)["flow.json responde"]
    assert c.status == FAIL and "login" in c.detail


def test_unsealed_hour_fails(client, flow_now):
    def gone(path: str, resp: Response) -> Response:
        return Response(404, b"{}") if "/changes/" in path else resp

    checks = prodcheck.run(BASE, ClientTransport(client, gone), flow_now, FIXTURE_OPTS)
    assert by_name(checks)["hora cerrada servida"].status == FAIL


def test_missing_new_metric_fails():
    rows = [{"metric": "alerts.by_vendor"}, {"metric": "alerts.by_device_type"}]
    [c] = prodcheck.check_metrics({"rows": rows})
    assert c.status == FAIL and c.detail == {"faltan": ["ingested.by_device_type"]}


def test_sealed_hour_grace():
    assert sealed_hour(datetime(2026, 11, 30, 9, 30, tzinfo=UTC)) == "2026-11-30T08"
    assert sealed_hour(datetime(2026, 11, 30, 9, 3, tzinfo=UTC)) == "2026-11-30T07"
    assert sealed_hour(datetime(2026, 12, 1, 0, 2, tzinfo=UTC)) == "2026-11-30T22"


# -- documento del día ---------------------------------------------------------------------------


@pytest.fixture
def flow_doc() -> dict:
    return json.loads(FLOW_FIXTURE.read_text(encoding="utf-8"))


def _fresh(doc: dict) -> datetime:
    return datetime.fromisoformat(doc["generated_at"].replace("Z", "+00:00"))


def test_flow_fixture_passes(flow_doc):
    assert failed(check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS)) == []


def test_sums_must_match_ingested(flow_doc):
    flow_doc["discard_counts"]["not_exposed"] += 1
    flow_doc["device_type_counts"]["server"] += 1
    names = [
        c.name for c in check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS) if c.status == FAIL
    ]
    assert "discard_counts suma counts.ingested" in names
    assert "device_type_counts suma counts.ingested" in names


def test_wrong_schema_and_missing_fields(flow_doc):
    flow_doc["schema_version"] = "1.0.0"
    del flow_doc["cves"][0]["device_type"]
    names = [
        c.name for c in check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS) if c.status == FAIL
    ]
    assert {"flow.json es 1.1.0", "cada CVE trae los campos 1.1.0"} <= set(names)


def test_alerted_iff_level(flow_doc):
    cve = next(c for c in flow_doc["cves"] if c["level_final"] == "none")
    cve["discard_reason"] = "alerted"
    names = [
        c.name for c in check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS) if c.status == FAIL
    ]
    assert "alerted ⇔ nivel A/B/C" in names


def test_level_never_below_rules(flow_doc):
    cve = next(c for c in flow_doc["cves"] if c["level_final"] == "A")
    cve["rules"]["level"] = "A"
    cve["level_final"] = "B"
    names = [
        c.name for c in check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS) if c.status == FAIL
    ]
    assert "level_final nunca por debajo de rules.level" in names


def _cve(ident: str, level: str, rules: str, device: str = "server") -> dict:
    return {
        "id": ident,
        "level_final": level,
        "rules": {"level": rules},
        "discard_reason": "alerted" if level != "none" else "not_exposed",
        "device_type": device,
        "cvss_score": 9.8,
        "epss": 0.1,
        "vendor": "Example",
        "product": "exampled",
    }


def test_inherited_level_is_info_not_failure():
    """A2: A de una evaluación anterior con las reglas de hoy en none se informa."""
    checks = check_cves([_cve("VS-1", "A", "none"), _cve("VS-2", "B", "B")], 2)
    assert failed(checks) == []
    a2 = by_name(checks)["level_final heredado con rules.level = none (A2)"]
    assert a2.status == INFO and a2.detail == {"n": 1, "ids": ["VS-1"]}


def test_unknown_alerts_warn_above_threshold():
    """A1: no toda alerta tiene tipo. Una de tres (33 %) supera el 20 %: aviso, no fallo."""
    cves = [_cve("VS-1", "A", "A", "unknown"), _cve("VS-2", "B", "B"), _cve("VS-3", "C", "C")]
    name = "alertas con tipo unknown ≤ 20%"
    c = by_name(check_cves(cves, 3))[name]
    assert c.status == WARN and c.detail["pct"] == 33.3
    assert (
        by_name(check_cves(cves, 3, Options(unknown_alerts=0.5)))[
            "alertas con tipo unknown ≤ 50%"
        ].status
        == OK
    )


# -- CLI ------------------------------------------------------------------------------------------


def test_cli_flow_file(capsys):
    assert prodcheck.main(["--flow", str(FLOW_FIXTURE), "--allow-example-day"], env={}) == 0
    assert prodcheck.main(["--flow", str(FLOW_FIXTURE)], env={}) == 1
    assert "[fail] día real, no de ejemplo" in capsys.readouterr().out


def test_cli_json_and_exit_codes(client, flow_now, capsys):
    env = {"VS_FEED_BASE_URL": BASE}
    rc = prodcheck.main(
        ["--json", "--allow-example-day"],
        env=env,
        transport=ClientTransport(client),
        clock=lambda: flow_now,
    )
    out = capsys.readouterr().out
    assert rc == 0
    doc = json.loads(out)
    assert doc["fail"] == 0 and doc["checks"]
    assert BASE not in out  # nunca la URL base

    def altered(path: str, resp: Response) -> Response:
        if path == prodcheck.FLOW_PATH:
            return Response(resp.status, prodcheck.tampered(resp.body), resp.headers)
        return resp

    rc = prodcheck.main(
        ["--allow-example-day"],
        env=env,
        transport=ClientTransport(client, altered),
        clock=lambda: flow_now,
    )
    assert rc == 1
    assert BASE not in capsys.readouterr().out


def test_cli_config_errors(capsys):
    assert prodcheck.main([], env={}) == 2
    assert prodcheck.main([], env={"VS_FEED_BASE_URL": "http://feed.example.invalid"}) == 2
    half = {"VS_FEED_BASE_URL": BASE, "VS_ACCESS_CLIENT_ID": "id"}
    assert prodcheck.main([], env=half) == 2
    assert prodcheck.main(["--unknown-alerts", "20"], env={"VS_FEED_BASE_URL": BASE}) == 2
    assert prodcheck.main(["--no-such-flag"], env={}) == 2
    capsys.readouterr()


def test_access_service_token_headers_are_sent_not_printed(client, flow_now, capsys):
    secret = "s3cr3t-value-never-printed"  # noqa: S105 - valor de prueba
    env = {
        "VS_FEED_BASE_URL": BASE,
        "VS_ACCESS_CLIENT_ID": "id.access",
        "VS_ACCESS_CLIENT_SECRET": secret,
    }
    transport = ClientTransport(client)
    prodcheck.main(["--allow-example-day"], env=env, transport=transport, clock=lambda: flow_now)
    assert transport.seen_headers
    assert all(h.get("CF-Access-Client-Secret") == secret for h in transport.seen_headers)
    captured = capsys.readouterr()
    assert secret not in captured.out + captured.err


def test_workflow_shape():
    import yaml

    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "prodcheck.yml").read_text("utf-8"))
    triggers = wf[True]  # YAML 1.1 lee `on` como True
    assert len(triggers["schedule"]) == 1 and "workflow_dispatch" in triggers
    assert wf["permissions"] == {"contents": "read"}
    (job,) = wf["jobs"].values()
    # Sin activar: «saltado», nunca en verde.
    assert job["if"] == "vars.VS_PRODCHECK_ENABLED == 'true'"
    steps = job["steps"]
    check = next(s for s in steps if "vs.prodcheck" in s.get("run", ""))
    # URL y service token solo como secretos (enmascarados en el log).
    for name in ("VS_FEED_BASE_URL", "VS_ACCESS_CLIENT_ID", "VS_ACCESS_CLIENT_SECRET"):
        assert check["env"][name] == f"${{{{ secrets.{name} }}}}"
    notify = steps[-1]
    assert notify["if"] == "failure()"
    assert notify["env"]["NTFY_TOKEN"] == "${{ secrets.VS_NTFY_TOKEN }}"  # noqa: S105 - nombre
    assert not any("${{" in s.get("run", "") for s in steps)
    for s in steps:
        if "uses" in s:
            assert len(s["uses"].split("@", 1)[1]) == 40


def test_flow_copy_is_not_mutated(flow_doc):
    before = copy.deepcopy(flow_doc)
    check_flow(flow_doc, _fresh(flow_doc), FIXTURE_OPTS)
    assert flow_doc == before
