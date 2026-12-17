"""El montaje de la prueba de humo del portal (T8a) da lo que las pantallas necesitan.

Si este test falla, la prueba de humo de Playwright también: aquí se ve antes y sin navegador.
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from urllib.parse import quote

import jsonschema
import pytest
from fastapi.testclient import TestClient

from tests.portal_fixture import (
    CVE_B,
    CVE_C,
    NOW,
    VOLUME_LEVELS,
    VOLUME_PRODUCTS,
    VOLUME_SHOTS,
    compressible,
    is_api,
    make_app,
    volume_batches,
    volume_cve,
)
from tests.test_feed import CVE_EXPOSED, CVE_OTHER
from vs.feed.osv import alert_id
from vs.feed.sign import verify_detached

ROOT = Path(__file__).resolve().parents[1]

# Partículas del día en el montaje base: 1001 (A), 1002 (none), 1003 (none en público), 1004 (C)
# y 1005 (B).
BASE_TODAY = 5


def all_changes_today(client: TestClient) -> dict[str, str]:
    """CVE con cambios hoy en el feed completo → nivel de su último cambio (como el embudo)."""
    last: dict[str, dict] = {}
    since = None
    generated = ""
    for _ in range(50):
        page = json.loads(
            client.get("/v1/feed/all/changes" + (f"?since={quote(since)}" if since else "")).content
        )
        generated = generated or page["generated_at"]
        for e in page["entries"]:
            if e["modified"].startswith(generated[:10]):
                prev = last.get(e["id"])
                if prev is None or e["modified"] >= prev["modified"]:
                    last[e["id"]] = e
        if not page["has_more"] or not page["next"]:
            break
        since = page["next"]
    else:
        raise AssertionError("el feed no termina")
    return {k: v["level"] for k, v in last.items()}


def test_fixture_has_one_alert_per_level_today():
    client = TestClient(make_app())
    latest = json.loads(client.get("/v1/feed/alerts/latest.json").content)
    levels = {a["id"]: a["level"] for a in latest["alerts"]}
    assert levels == {alert_id(CVE_EXPOSED): "A", alert_id(CVE_B): "B", alert_id(CVE_C): "C"}
    changes = json.loads(client.get("/v1/feed/alerts/changes").content)
    assert all(e["modified"].startswith("2099-03-01") for e in changes["entries"])
    assert changes["generated_at"].startswith("2099-03-01")


def test_fixture_metrics_and_cost_without_donations():
    client = TestClient(make_app())
    daily = json.loads(client.get("/v1/metrics/daily.json").content)
    names = {r["metric"] for r in daily["rows"]}
    assert {"funnel.ingested", "detection.p50_minutes", "kev_lead.p50_minutes"} <= names
    cost = client.get("/v1/metrics/cost.json")
    assert cost.status_code == 200 and b"donation" not in cost.content


def _daily(client: TestClient) -> list[dict]:
    return json.loads(client.get("/v1/metrics/daily.json").content)["rows"]


def test_fixture_metrics_are_coherent_for_the_preview():
    """VS-API-5: la vista previa enseña datos de verdad en V5, V6, V7 y V10."""
    rows = _daily(TestClient(make_app()))
    by = Counter()
    value: dict[tuple[str, str, str], float] = {}
    for r in rows:
        by[r["metric"]] += 1
        value[(r["day"], r["metric"], r["dimension"])] = r["value"]
    days = sorted({r["day"] for r in rows})
    assert len(days) == 30
    # V5: detección solo para los niveles con alertas ese día.
    for (day, metric, level), _v in value.items():
        if metric.startswith("detection."):
            assert value[(day, "funnel.alerted", level)] > 0, (day, metric, level)
    for day in days:
        for level in ("A", "B", "C"):
            has = (day, "detection.p50_minutes", level) in value
            assert has == (value[(day, "funnel.alerted", level)] > 0)
            assert has == ((day, "detection.p95_minutes", level) in value)
    # V6: `kev_lead.n` todos los días; la mediana solo con casos.
    for day in days:
        n = value[(day, "kev_lead.n", "")]
        assert ((day, "kev_lead.p50_minutes", "") in value) == (n > 0)
    assert sum(value[(d, "kev_lead.n", "")] for d in days) > 0
    # V7: todos los días, con algún día con fallos.
    assert by["misses.count"] == 30
    assert sum(value[(d, "misses.count", "")] for d in days) > 0
    # N de V7: todos los días y nunca por debajo de los fallos.
    assert by["misses.eligible"] == 30
    for day in days:
        assert value[(day, "misses.eligible", "")] >= value[(day, "misses.count", "")]
    # V10: las partes cuadran y hay casos de los dos lados.
    for day in days:
        a_total = value[(day, "kev_coherence.a_total", "")]
        assert value[(day, "kev_coherence.a_in_kev", "")] <= a_total
        assert a_total == value[(day, "funnel.alerted", "A")]
        not_a = [k for k in value if k[0] == day and k[1] == "kev_coherence.kev_not_a_cve"]
        assert value[(day, "kev_coherence.kev_not_a", "")] == len(not_a)
        leads = [k for k in value if k[0] == day and k[1] == "kev_coherence.lead_days"]
        assert value[(day, "kev_coherence.lead_days_n", "")] == len(leads)
        assert value[(day, "kev_coherence.kev_total", "")] == len(not_a) + len(leads)
    assert by["kev_coherence.kev_not_a_cve"] > 0 and by["kev_coherence.lead_days"] > 0
    assert sum(value[(d, "kev_coherence.a_in_kev", "")] for d in days) > 0


def test_fixture_changes_carry_types():
    """VS-API-5: la A del montaje entra en KEV y sube en el mismo cambio: `types` lleva los dos."""
    client = TestClient(make_app())
    head = json.loads(client.get("/v1/feed/alerts/changes").content)
    assert head["schema_version"] == "1.1.0"
    assert all(e["types"][0] == e["type"] for e in head["entries"])
    exposed = [e for e in head["entries"] if e["id"] == alert_id(CVE_EXPOSED)]
    assert exposed[-1]["level"] == "A"
    assert exposed[-1]["types"] == ["level_up", "kev_added"]


def test_fixture_admin_is_closed():
    client = TestClient(make_app())
    # Sin Access configurado, /admin cierra con 403 (T6).
    assert client.get("/admin").status_code == 403


def test_fixture_routes_api_by_segment():
    # `/admin` y `/admin/...` son de la API; las rutas del portal, aunque empiecen igual, no.
    assert is_api("/admin") and is_api("/admin/") and is_api("/admin/x?y=1")
    assert is_api("/v1/feed/alerts/latest.json") and is_api("/.well-known/x")
    assert not is_api("/administracion") and not is_api("/gestion") and not is_api("/v1x")


def test_fixture_compresses_text_like_the_edge():
    # T8b: Lighthouse mide la red; el JS, el CSS y el JSON van con gzip como en producción.
    for ctype in (
        "text/javascript",
        "application/javascript",
        "text/css",
        "text/html",
        "application/json",
    ):
        assert compressible(ctype)
    for ctype in ("image/png", "application/octet-stream", "application/jose"):
        assert not compressible(ctype)


# -- volumen (T8c): el embudo y las capturas con un día realista --------------------------------


def test_volume_batches_are_deterministic_and_inside_the_day():
    a, b = volume_batches(VOLUME_SHOTS), volume_batches(VOLUME_SHOTS)
    assert list(a) == list(b)
    assert [[(r.cve_id, r.kind) for r in a[t]] for t in a] == [
        [(r.cve_id, r.kind) for r in b[t]] for t in b
    ]
    assert all(t.date() == NOW.date() and t < NOW for t in a)
    assert len(a) > 10  # repartidas en el día, no en una sola tanda
    cves = {r.cve_id for recs in a.values() for r in recs}
    assert cves == {volume_cve(i) for i in range(VOLUME_SHOTS)}
    assert all(c.startswith("CVE-2099-") for c in cves)


def test_volume_fixture_has_hundreds_of_changes_and_few_alerts():
    client = TestClient(make_app(VOLUME_SHOTS))
    today = all_changes_today(client)
    assert len(today) == BASE_TODAY + VOLUME_SHOTS
    assert all(k.startswith("VS-CVE-2099-") for k in today)

    latest = json.loads(client.get("/v1/feed/alerts/latest.json").content)
    levels = {a["id"]: a["level"] for a in latest["alerts"]}
    want = {alert_id(volume_cve(i)): lv for i, lv in VOLUME_LEVELS.items()}
    want |= {alert_id(CVE_EXPOSED): "A", alert_id(CVE_B): "B", alert_id(CVE_C): "C"}
    assert levels == want
    assert Counter(levels.values()) == {"A": 3, "B": 5, "C": 6}
    # El resto del día no es alerta: el polvo del embudo.
    assert sum(lv == "none" for lv in today.values()) == len(today) - len(levels)


def test_volume_zero_is_the_base_fixture():
    assert len(all_changes_today(TestClient(make_app(0)))) == BASE_TODAY


# -- VS-API-2: lo que publica publish.py, también en el fixture ---------------------------------

FEED_SCHEMA = json.loads((ROOT / "schema" / "feed-1.0.0.json").read_text("utf-8"))
FLOW_SCHEMA = json.loads((ROOT / "schema" / "today-flow-1.2.0.json").read_text("utf-8"))
CHANGES_SCHEMA = json.loads((ROOT / "schema" / "changes-1.1.0.json").read_text("utf-8"))


def test_head_carries_modified_and_sources_like_publish():
    client = TestClient(make_app())
    for feed in ("all", "alerts"):
        head = json.loads(client.get(f"/v1/feed/{feed}/changes").content)
        assert head["schema_version"] == "1.1.0"  # VS-API-5: la cabeza va siempre en 1.1.0
        jsonschema.Draft202012Validator(CHANGES_SCHEMA).validate(head)
        assert head["modified"].startswith("2099-03-01")
        names = {s["name"]: s["status"] for s in head["sources"]}
        assert names == dict.fromkeys(
            ("cisa-kev", "cvelistv5", "epss", "exploits", "ghsa", "osv"), "ok"
        )  # GHSA cayó a media mañana y volvió: hoy está `ok`, sin la fuente restringida


def test_records_carry_the_new_optional_fields():
    client = TestClient(make_app())
    rec = json.loads(client.get(f"/v1/vulns/{alert_id(CVE_EXPOSED)}.json").content)
    jsonschema.Draft202012Validator(FEED_SCHEMA).validate(rec)
    ext = rec["database_specific"]["vuln_sentinel"]
    assert ext["device_type"] == "server"
    assert ext["signals"]["kev"]["due_date"] == "2099-03-22"
    assert ext["signals"]["fix"]["first_fixed_version"] == "1.4.2"
    assert ext["signals"]["fix"]["first_fixed_at"].startswith("2099-03-01")


def test_without_flow_the_day_document_is_absent_as_in_main():
    # La prueba de humo del portal en `main` comprueba «En vivo sin documento del día».
    client = TestClient(make_app())
    assert client.get("/v1/today/flow.json").status_code == 404


def test_with_flow_the_day_document_is_signed_and_matches_the_feed():
    client = TestClient(make_app(flow=True))
    body = client.get("/v1/today/flow.json")
    jws = client.get("/v1/today/flow.json.jws")
    assert body.status_code == 200 and jws.status_code == 200
    keys = client.get("/.well-known/vuln-sentinel/keys.json").json()
    assert verify_detached(jws.text, body.content, keys)
    assert client.get("/v1/days/2099-03-01/flow.json").content == body.content
    doc = body.json()
    jsonschema.Draft202012Validator(FLOW_SCHEMA).validate(doc)
    assert doc["schema_version"] == "1.2.0" and doc["day"] == "2099-03-01"
    assert not any(c["withdrawn"] for c in doc["cves"])  # sin --withdrawn, ninguna retirada

    latest = json.loads(client.get("/v1/feed/alerts/latest.json").content)
    alerts = {a["id"]: a["level"] for a in latest["alerts"]}
    levels = {c["id"]: c["level_final"] for c in doc["cves"]}
    assert {k: v for k, v in levels.items() if v != "none"} == alerts
    assert len(levels) == BASE_TODAY
    by_id = {c["id"]: c for c in doc["cves"]}
    assert by_id[alert_id(CVE_EXPOSED)]["discard_reason"] == "alerted"
    assert by_id[alert_id(CVE_EXPOSED)]["device_type"] == "server"
    assert by_id[alert_id(CVE_EXPOSED)]["cvss_score"] == 9.8
    assert by_id[alert_id(CVE_EXPOSED)]["epss"] == 0.42
    assert by_id[alert_id(CVE_OTHER)]["discard_reason"] == "not_exposed"
    assert sum(doc["device_type_counts"].values()) == doc["counts"]["ingested"]

    ghsa = [r for r in doc["source_runs"] if r["source"] == "ghsa"]
    assert [r["status"] for r in ghsa] == ["ok", "unknown", "ok"]
    assert [r["error_class"] for r in ghsa] == [None, "network", None]
    assert b"ghsa.invalid" not in body.content and b"NetworkError" not in body.content
    assert not any(r["source"] == "synthetic-restricted" for r in doc["source_runs"])


def test_withdrawn_flow_marks_the_rejected_cve_and_keeps_its_level():
    """`--withdrawn` (VS-DATA-3B): CVE_C retirada con nivel, en latest.json y en el documento 1.2.0.

    Es lo que mira el e2e de «retiradas con documento»: el portal resta las retiradas con nivel.
    """
    client = TestClient(make_app(VOLUME_SHOTS, flow=True, withdrawn=True))
    doc = client.get("/v1/today/flow.json").json()
    jsonschema.Draft202012Validator(FLOW_SCHEMA).validate(doc)
    by_id = {c["id"]: c for c in doc["cves"]}
    gone = by_id[alert_id(CVE_C)]
    assert gone["withdrawn"] is True and gone["level_final"] == "C"
    assert gone["discard_reason"] == "alerted"  # 1.2.0 no cambia el motivo ni los recuentos
    assert [c["id"] for c in doc["cves"] if c["withdrawn"]] == [alert_id(CVE_C)]
    latest = client.get("/v1/feed/alerts/latest.json").json()
    marked = {a["id"]: a.get("withdrawn") for a in latest["alerts"]}
    assert marked[alert_id(CVE_C)] is True
    assert not [k for k, v in marked.items() if v and k != alert_id(CVE_C)]


def test_volume_flow_has_a_plausible_device_map():
    client = TestClient(make_app(VOLUME_SHOTS, flow=True))
    doc = client.get("/v1/today/flow.json").json()
    jsonschema.Draft202012Validator(FLOW_SCHEMA).validate(doc)
    counts = doc["device_type_counts"]
    assert doc["counts"]["ingested"] == BASE_TODAY + VOLUME_SHOTS
    assert sum(counts.values()) == doc["counts"]["ingested"]
    assert counts["unknown"] / doc["counts"]["ingested"] <= 0.6
    assert {k for k, v in counts.items() if v} >= {"router", "server", "database", "endpoint",
                                                    "mobile", "cloud", "firewall_vpn"}  # fmt: skip
    assert {p.lower() for p in VOLUME_PRODUCTS} >= {
        c["product"]
        for c in doc["cves"]
        if c["id"] >= "VS-CVE-2099-2000" and c["level_final"] == "none"
    }


# -- VS-DOCREF-2: `--unsigned` es la API en Azure; `--no-signatures`, un origen sin firmas --------

#: Hora sellada después de la última ejecución de publish del montaje (T3 = 16:05; publish a las
#: 16:06; la hora 16 se cierra a las 17:00, antes de «ahora», las 18:00): Azure no tiene su firma.
LATE_HOUR = "/v1/feed/all/changes/2099-03-01T16.json"


def signed_urls(client: TestClient) -> list[str]:
    """Lo que publish firma y guarda: una hora sellada antes de su última ejecución, las alertas
    vigentes, un registro, un resumen cerrado y los dos documentos del día."""
    early = json.loads(client.get("/v1/feed/all/changes").content)["entries"][0]["modified"][:13]
    return [
        f"/v1/feed/all/changes/{early}.json",
        "/v1/feed/alerts/latest.json",
        f"/v1/vulns/{alert_id(CVE_EXPOSED)}.json",
        "/v1/digest/2099-02-28.json",
        "/v1/today/flow.json",
        "/v1/days/2099-03-01/flow.json",
    ]


def test_unsigned_is_the_api_in_azure():
    """Sin clave, pero con lo que guardó publish (ADR-0026): sirve sus firmas y su JWKS, y solo
    faltan la cabeza del índice y lo sellado después de la última publicación (`app.py:5-7`)."""
    client = TestClient(make_app(flow=True, unsigned=True))
    keys = client.get("/.well-known/vuln-sentinel/keys.json")
    assert keys.status_code == 200
    for url in signed_urls(client):
        body, jws = client.get(url), client.get(url + ".jws")
        assert body.status_code == 200 and jws.status_code == 200, url
        assert verify_detached(jws.text, body.content, keys.json()), url
    assert client.get(LATE_HOUR).status_code == 200
    for url in ("/v1/feed/all/changes.jws", "/v1/feed/alerts/changes.jws", LATE_HOUR + ".jws"):
        resp = client.get(url)
        assert resp.status_code == 503, url
        assert resp.json()["error"] == "signing_unavailable"


def test_unsigned_and_no_signatures_are_exclusive():
    with pytest.raises(ValueError, match="excluyentes"):
        make_app(unsigned=True, no_signatures=True)


def test_no_signatures_is_an_origin_with_nothing_stored():
    """Ni clave ni nada guardado: cada `.jws` y el JWKS dan 503."""
    client = TestClient(make_app(flow=True, no_signatures=True))
    assert client.get("/.well-known/vuln-sentinel/keys.json").status_code == 503
    for url in [*signed_urls(client), "/v1/feed/all/changes"]:
        assert client.get(url).status_code == 200, url
        assert client.get(url + ".jws").status_code == 503, url
