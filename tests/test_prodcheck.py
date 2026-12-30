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
from vs.api.serve import mount_portal
from vs.metrics.store import MemoryMetricsReader, MetricRow
from vs.prodcheck import (
    FAIL,
    INFO,
    OK,
    WARN,
    Options,
    check_cves,
    check_flow,
    check_latest,
    check_metrics,
    check_sources,
    sealed_hour,
)
from vs.sources.http import Response

ROOT = Path(__file__).resolve().parents[1]
FLOW_FIXTURE = ROOT / "tests" / "fixtures" / "today-flow" / "today-flow-1.2.0.json"
BASE = "https://feed.example.invalid"
FIXTURE_NOW = datetime(2099, 3, 1, 18, 0, tzinfo=UTC)  # el reloj de la API del fixture
FIXTURE_SOURCES = 6  # la API del fixture publica 6 fuentes; producción, 8
FIXTURE_OPTS = Options(allow_example_day=True, sources_expected=FIXTURE_SOURCES)
FLOW_SOURCES = 2  # el flow.json de tests/fixtures lleva 2
FLOW_OPTS = Options(allow_example_day=True, sources_expected=FLOW_SOURCES)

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


INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>'
# V10 del último día: 2 A, 1 en KEV; 3 altas de KEV, 1 sin A nunca.
V10 = {"a_total": 2, "a_in_kev": 1, "kev_total": 3, "kev_not_a": 1, "lead_days_n": 0}


@pytest.fixture(scope="module")
def client(tmp_path_factory) -> TestClient:
    end = FIXTURE_NOW.date() - timedelta(days=1)
    # El fixture del portal publica `ingested.by_device_type` (VS-API-3) desde VS-DATA-2 y V10
    # desde #53; el V10 del último día se sustituye por `V10` para fijar sus valores, con dimensión
    # "" como en `vs.metrics.daily.kev_coherence`.
    rows = [
        r for r in metric_rows() if not (r.day == end and r.metric.startswith("kev_coherence."))
    ]
    rows += [MetricRow(end, f"kev_coherence.{k}", "", float(v)) for k, v in V10.items()]
    cfg = ApiConfig(
        instance=INSTANCE,
        publisher=publisher(0, True),
        metrics=MemoryMetricsReader(rows),
        access=AccessVerifier(AccessConfig()),
        donations_enabled=False,
        clock=lambda: FIXTURE_NOW,
    )
    app = create_app(cfg)
    dist = tmp_path_factory.mktemp("dist")
    (dist / "index.html").write_text(INDEX_HTML, encoding="utf-8")
    mount_portal(app, dist)  # el portal en el mismo origen, como en producción
    return TestClient(app)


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
    # Lo que llegó con #50, #51 y #52: alertas 1.1.0/1.2.0 (contrato §6), V10, /alertas y fuentes.
    for name in (
        "alerts/latest.json es 1.1.0, 1.2.0",
        "cada alerta trae los 13 campos de 1.1.0 en adelante",
        "valores de cada alerta según el contrato 1.2.0",
        "alertas con tipo unknown ≤ 10",
        "vendor_null = 0",
        "V10: recuentos kev_coherence del último día",
        "V10: a_in_kev ≤ a_total y kev_not_a ≤ kev_total",
        "página /alertas",
        f"fuentes en el documento del día ≥ {FIXTURE_SOURCES}",
        "fuentes en ok",
    ):
        assert names[name].status == OK, name
    assert names["vendor_null = 0"].detail == {"vendor_null": 0, "ids": []}
    assert names["fuentes en ok"].detail["ok"] == f"{FIXTURE_SOURCES}/{FIXTURE_SOURCES}"


def test_example_day_fails_without_flag(client, flow_now):
    opts = Options(sources_expected=FIXTURE_SOURCES)
    checks = prodcheck.run(BASE, ClientTransport(client), flow_now, opts)
    assert [c.name for c in checks if c.status == FAIL] == ["día real, no de ejemplo"]


def test_default_expects_eight_sources(client, flow_now):
    """Por defecto se esperan 8 fuentes: el fixture tiene 6 y eso falla."""
    checks = prodcheck.run(BASE, ClientTransport(client), flow_now, Options(allow_example_day=True))
    c = by_name(checks)["fuentes en el documento del día ≥ 8"]
    assert c.status == FAIL and c.detail["fuentes"] == FIXTURE_SOURCES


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


def test_portal_page_missing_fails(client, flow_now):
    def no_portal(path: str, resp: Response) -> Response:
        return Response(404, b"{}") if path == "/alertas" else resp

    checks = prodcheck.run(BASE, ClientTransport(client, no_portal), flow_now, FIXTURE_OPTS)
    c = by_name(checks)["página /alertas"]
    assert c.status == FAIL and c.detail == "HTTP 404"


def test_portal_login_page_fails(client, flow_now):
    """Un 200 sin el índice de la SPA (la página de login de Access) no es el portal."""

    def login(path: str, resp: Response) -> Response:
        return Response(200, b"<html>login</html>") if path == "/alertas" else resp

    checks = prodcheck.run(BASE, ClientTransport(client, login), flow_now, FIXTURE_OPTS)
    assert by_name(checks)["página /alertas"].status == FAIL


def _metric_rows(day: str = "2099-02-28", **v10: float) -> list[dict]:
    rows = [
        {"day": day, "metric": m, "dimension": "x", "value": 1.0} for m in prodcheck.NEW_METRICS
    ]
    values = {**V10, **v10}
    rows += [
        {"day": day, "metric": f"kev_coherence.{k}", "dimension": "", "value": float(v)}
        for k, v in values.items()
    ]
    return rows


def test_metrics_pass():
    checks = check_metrics({"rows": _metric_rows()})
    assert failed(checks) == []
    assert len(checks) == 3


def test_missing_new_metric_fails():
    rows = [r for r in _metric_rows() if r["metric"] != "ingested.by_device_type"]
    c = by_name(check_metrics({"rows": rows}))["métricas nuevas publicadas"]
    assert c.status == FAIL and c.detail == {"faltan": ["ingested.by_device_type"]}


def test_v10_count_missing_on_last_day_fails():
    """Los recuentos de V10 salen siempre, también a 0: que falte uno el último día es un fallo."""
    rows = _metric_rows("2099-02-27") + [
        r for r in _metric_rows("2099-02-28") if r["metric"] != "kev_coherence.kev_not_a"
    ]
    c = by_name(check_metrics({"rows": rows}))["V10: recuentos kev_coherence del último día"]
    assert c.status == FAIL
    assert c.detail == {"dia": "2099-02-28", "faltan": ["kev_coherence.kev_not_a"]}


def test_v10_zero_counts_pass():
    zeros = {k: 0 for k in V10}
    assert failed(check_metrics({"rows": _metric_rows(**zeros)})) == []


def test_v10_incoherent_counts_fail():
    rows = _metric_rows(a_total=1, a_in_kev=2)
    c = by_name(check_metrics({"rows": rows}))["V10: a_in_kev ≤ a_total y kev_not_a ≤ kev_total"]
    assert c.status == FAIL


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
    assert failed(check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS)) == []


def test_sums_must_match_ingested(flow_doc):
    flow_doc["discard_counts"]["not_exposed"] += 1
    flow_doc["device_type_counts"]["server"] += 1
    names = [c.name for c in check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS) if c.status == FAIL]
    assert "discard_counts suma counts.ingested" in names
    assert "device_type_counts suma counts.ingested" in names


def test_wrong_schema_and_missing_fields(flow_doc):
    flow_doc["schema_version"] = "1.0.0"
    del flow_doc["cves"][0]["device_type"]
    names = [c.name for c in check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS) if c.status == FAIL]
    assert {"flow.json es 1.1.0, 1.2.0, 1.3.0", "cada CVE trae los campos de su versión"} <= set(
        names
    )


def test_flow_1_1_without_withdrawn_still_passes(flow_doc):
    """Entre la fusión y el despliegue de 1.2.0, producción sigue en 1.1.0: no es un fallo."""
    flow_doc["schema_version"] = "1.1.0"
    for c in flow_doc["cves"]:
        del c["withdrawn"]
    assert failed(check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS)) == []


@pytest.mark.parametrize("version", ["1.2.0", "1.3.0"])
def test_flow_1_2_and_1_3_require_withdrawn_as_boolean(flow_doc, version):
    """`withdrawn` entra en 1.2.0 y sigue obligatorio en 1.3.0."""
    flow_doc["schema_version"] = version
    del flow_doc["cves"][0]["withdrawn"]
    flow_doc["cves"][1]["withdrawn"] = "no"
    names = [c.name for c in check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS) if c.status == FAIL]
    assert {"cada CVE trae los campos de su versión", "withdrawn es booleano"} <= set(names)


def test_alerted_iff_level(flow_doc):
    cve = next(c for c in flow_doc["cves"] if c["level_final"] == "none")
    cve["discard_reason"] = "alerted"
    names = [c.name for c in check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS) if c.status == FAIL]
    assert "alerted ⇔ nivel A/B/C" in names


def test_level_never_below_rules(flow_doc):
    cve = next(c for c in flow_doc["cves"] if c["level_final"] == "A")
    cve["rules"]["level"] = "A"
    cve["level_final"] = "B"
    names = [c.name for c in check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS) if c.status == FAIL]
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
        "withdrawn": False,
    }


def test_inherited_level_is_info_not_failure():
    """A2: A de una evaluación anterior con las reglas de hoy en none se informa."""
    checks = check_cves([_cve("VS-1", "A", "none"), _cve("VS-2", "B", "B")], 2)
    assert failed(checks) == []
    a2 = by_name(checks)["level_final heredado con rules.level = none (A2)"]
    assert a2.status == INFO and a2.detail == {"n": 1, "ids": ["VS-1"]}


def test_unknown_alerts_of_the_day_are_not_judged_on_flow():
    """A1 ya no se mide sobre las alertas del día (%), sino sobre latest.json (recuento)."""
    cves = [_cve("VS-1", "A", "A", "unknown"), _cve("VS-2", "B", "B", "unknown")]
    checks = check_cves(cves, 2)
    assert failed(checks) == []
    assert not [c for c in checks if "unknown" in c.name]


# -- fuentes del documento del día -----------------------------------------------------------------


def _sources(n: int, down: int = 0) -> list[dict]:
    return [
        {"name": f"src{i}", "status": "unknown" if i < down else "ok", "since": None}
        for i in range(n)
    ]


def test_sources_eight_of_eight_pass():
    checks = by_name(check_sources(_sources(8)))
    assert checks["fuentes en el documento del día ≥ 8"].status == OK
    assert checks["fuentes en ok"].status == OK
    assert checks["fuentes en ok"].detail["ok"] == "8/8"


def test_missing_source_fails():
    c = by_name(check_sources(_sources(7)))["fuentes en el documento del día ≥ 8"]
    assert c.status == FAIL and c.detail["fuentes"] == 7


def test_source_down_warns():
    """Fail-closed: una fuente caída sale `unknown`. Aviso, no fallo: el latido ya la lleva."""
    checks = by_name(check_sources(_sources(8, down=1)))
    c = checks["fuentes en ok"]
    assert c.status == WARN and c.detail == {"ok": "7/8", "no_ok": [["src0", "unknown"]]}
    assert checks["fuentes en el documento del día ≥ 8"].status == OK


def test_sources_not_a_list_fails():
    assert [c.status for c in check_sources(None)] == [FAIL]


def test_sources_expected_zero_disables_count():
    assert (
        by_name(check_sources([], Options(sources_expected=0)))[
            "fuentes en el documento del día ≥ 0"
        ].status
        == OK
    )


# -- alerts/latest.json 1.1.0 ----------------------------------------------------------------------


def _alert(ident: str, **over) -> dict:
    a = {
        "id": ident,
        "modified": "2099-03-01T13:05:00Z",
        "level": "A",
        "sha256": "0" * 64,
        "vendor": "examplesoft",
        "product": "exampled",
        "device_type": "server",
        "cvss_score": 9.8,
        "kev_due_date": None,
        "first_alerted_at": "2099-03-01T13:05:00Z",
        "level_changed_at": "2099-03-01T13:05:00Z",
        "withdrawn": False,
        "withdrawn_at": None,
    }
    return {**a, **over}


def _latest(*alerts: dict) -> dict:
    return {
        "schema_version": "1.1.0",
        "kind": "alerts_latest",
        "feed": "alerts",
        "generated_at": "2099-03-01T13:05:00Z",
        "alerts": list(alerts),
    }


def test_latest_contract_passes():
    doc = _latest(
        _alert("VS-CVE-2099-0001"),
        _alert("VS-CVE-2099-0002", withdrawn=True, withdrawn_at="2099-03-01T15:05:00Z"),
        _alert("VS-CVE-2099-0003", device_type=None, cvss_score=None, product=None),
    )
    checks = check_latest(doc)
    assert [c for c in checks if c.status != OK] == []
    assert len(checks) == 5


def test_latest_1_0_fails():
    doc = _latest(_alert("VS-CVE-2099-0001"))
    doc["schema_version"] = "1.0.0"
    assert by_name(check_latest(doc))["alerts/latest.json es 1.1.0, 1.2.0"].status == FAIL


def test_latest_without_alerts_list_fails():
    assert [c.status for c in check_latest({"schema_version": "1.1.0"})] == [FAIL]


def test_latest_missing_field_fails():
    bad = _alert("VS-CVE-2099-0002")
    del bad["withdrawn_at"]
    c = by_name(check_latest(_latest(_alert("VS-CVE-2099-0001"), bad)))[
        "cada alerta trae los 13 campos de 1.1.0 en adelante"
    ]
    assert c.status == FAIL and c.detail == {"faltan_en": ["VS-CVE-2099-0002"]}


@pytest.mark.parametrize(
    "over",
    [
        {"level": "none"},
        {"device_type": "toaster"},
        {"withdrawn": True},  # retirada sin withdrawn_at
        {"withdrawn_at": "2099-03-01T15:05:00Z"},  # withdrawn_at sin estar retirada
        {"withdrawn": "no"},
        {"cvss_score": 0},
    ],
)
def test_latest_bad_values_fail(over):
    c = by_name(check_latest(_latest(_alert("VS-CVE-2099-0001", **over))))[
        "valores de cada alerta según el contrato 1.2.0"
    ]
    assert c.status == FAIL and c.detail == {"ids": ["VS-CVE-2099-0001"]}


def test_unknown_alerts_are_counted_against_threshold():
    """A1: 4 alertas unknown (lo medido el 30-11) pasan con el umbral por defecto; 11, avisan."""
    four = [_alert(f"VS-CVE-2099-{i:04d}", device_type="unknown") for i in range(4)]
    name = "alertas con tipo unknown ≤ 10"
    c = by_name(check_latest(_latest(*four, _alert("VS-CVE-2099-9999"))))[name]
    assert c.status == OK and c.detail["unknown"] == 4 and c.detail["alertas"] == 5

    eleven = [_alert(f"VS-CVE-2099-{i:04d}", device_type="unknown") for i in range(11)]
    c = by_name(check_latest(_latest(*eleven)))[name]
    assert c.status == WARN and c.detail["unknown"] == 11  # aviso, nunca fallo

    c = by_name(check_latest(_latest(*four), Options(max_unknown_alerts=3)))[
        "alertas con tipo unknown ≤ 3"
    ]
    assert c.status == WARN


def test_vendor_null_warns_by_default():
    doc = _latest(_alert("VS-CVE-2099-0001"), _alert("VS-CVE-2099-0002", vendor=None))
    c = by_name(check_latest(doc))["vendor_null = 0"]
    assert c.status == WARN and c.detail == {"vendor_null": 1, "ids": ["VS-CVE-2099-0002"]}


def test_vendor_null_fails_when_configured():
    doc = _latest(_alert("VS-CVE-2099-0002", vendor=None))
    c = by_name(check_latest(doc, Options(vendor_null="fail")))["vendor_null = 0"]
    assert c.status == FAIL


def test_vendor_null_zero_passes_in_fail_mode():
    c = by_name(check_latest(_latest(_alert("VS-CVE-2099-0001")), Options(vendor_null="fail")))[
        "vendor_null = 0"
    ]
    assert c.status == OK


def test_vendor_null_end_to_end(client, flow_now):
    """Contra la API del fixture: una alerta sin fabricante avisa; con `fail`, falla."""

    def no_vendor(path: str, resp: Response) -> Response:
        if path != prodcheck.LATEST_PATH:
            return resp
        doc = json.loads(resp.body)
        doc["alerts"][0]["vendor"] = None
        return Response(200, json.dumps(doc).encode(), resp.headers)

    checks = prodcheck.run(BASE, ClientTransport(client, no_vendor), flow_now, FIXTURE_OPTS)
    assert by_name(checks)["vendor_null = 0"].status == WARN
    opts = Options(allow_example_day=True, sources_expected=FIXTURE_SOURCES, vendor_null="fail")
    checks = prodcheck.run(BASE, ClientTransport(client, no_vendor), flow_now, opts)
    assert by_name(checks)["vendor_null = 0"].status == FAIL


# -- CLI ------------------------------------------------------------------------------------------


def test_cli_flow_file(capsys):
    flow = ["--flow", str(FLOW_FIXTURE), "--sources-expected", str(FLOW_SOURCES)]
    assert prodcheck.main([*flow, "--allow-example-day"], env={}) == 0
    assert prodcheck.main(flow, env={}) == 1
    assert "[fail] día real, no de ejemplo" in capsys.readouterr().out


def test_cli_json_and_exit_codes(client, flow_now, capsys):
    env = {"VS_FEED_BASE_URL": BASE}
    fixture = ["--allow-example-day", "--sources-expected", str(FIXTURE_SOURCES)]
    rc = prodcheck.main(
        ["--json", *fixture],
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
        fixture,
        env=env,
        transport=ClientTransport(client, altered),
        clock=lambda: flow_now,
    )
    assert rc == 1
    assert BASE not in capsys.readouterr().out


def test_cli_vendor_null_mode(client, flow_now, capsys, monkeypatch):
    """`--vendor-null fail` cambia el código de salida; por defecto solo avisa (código 0)."""
    # El documento se reescribe sin volver a firmarlo: las firmas se prueban en otros tests.
    monkeypatch.setattr(prodcheck, "check_signatures", lambda *a: [])

    def no_vendor(path: str, resp: Response) -> Response:
        if path != prodcheck.LATEST_PATH:
            return resp
        doc = json.loads(resp.body)
        doc["alerts"][0]["vendor"] = None
        return Response(200, json.dumps(doc).encode(), resp.headers)

    env = {"VS_FEED_BASE_URL": BASE}
    fixture = ["--allow-example-day", "--sources-expected", str(FIXTURE_SOURCES)]
    for extra, rc in (([], 0), (["--vendor-null", "fail"], 1)):
        got = prodcheck.main(
            [*fixture, *extra],
            env=env,
            transport=ClientTransport(client, no_vendor),
            clock=lambda: flow_now,
        )
        assert got == rc, extra
    capsys.readouterr()


def test_cli_config_errors(capsys):
    assert prodcheck.main([], env={}) == 2
    assert prodcheck.main([], env={"VS_FEED_BASE_URL": "http://feed.example.invalid"}) == 2
    half = {"VS_FEED_BASE_URL": BASE, "VS_ACCESS_CLIENT_ID": "id"}
    assert prodcheck.main([], env=half) == 2
    env = {"VS_FEED_BASE_URL": BASE}
    assert prodcheck.main(["--unknown-ingested", "60"], env=env) == 2
    assert prodcheck.main(["--max-unknown-alerts", "-1"], env=env) == 2
    assert prodcheck.main(["--max-unknown-alerts", "0.20"], env=env) == 2  # ya no es un %
    assert prodcheck.main(["--sources-expected", "-1"], env=env) == 2
    assert prodcheck.main(["--vendor-null", "ignore"], env=env) == 2
    assert prodcheck.main(["--unknown-alerts", "0.2"], env=env) == 2  # quitada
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
    # Umbrales por variable, con los valores por defecto de la herramienta; el % de A1 ya no existe.
    assert '--max-unknown-alerts "${MAX_UNKNOWN_ALERTS:-10}"' in check["run"]
    assert '--vendor-null "${VENDOR_NULL:-warn}"' in check["run"]
    assert "--unknown-alerts" not in check["run"]
    assert prodcheck.MAX_UNKNOWN_ALERTS == 10 and Options().vendor_null == "warn"
    notify = steps[-1]
    assert notify["if"] == "failure()"
    assert notify["env"]["NTFY_TOKEN"] == "${{ secrets.VS_NTFY_TOKEN }}"  # noqa: S105 - nombre
    assert not any("${{" in s.get("run", "") for s in steps)
    for s in steps:
        if "uses" in s:
            assert len(s["uses"].split("@", 1)[1]) == 40


def test_flow_copy_is_not_mutated(flow_doc):
    before = copy.deepcopy(flow_doc)
    check_flow(flow_doc, _fresh(flow_doc), FLOW_OPTS)
    assert flow_doc == before
