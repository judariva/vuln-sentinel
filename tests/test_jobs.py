"""Prueba de humo de los puntos de entrada (T13): ingest → publish → daily → API, con fixtures.

Necesita PostgreSQL (`VS_TEST_DATABASE_URL`, como `tests/test_db.py`): crea una base de datos
desechable, aplica las migraciones y ejecuta los jobs de verdad, con un transporte falso que sirve
los fixtures de cvelistV5 y CISA KEV. Sin red.

Escenario:
1. Carga inicial: dos CVE de cvelistV5 y el KEV del fixture (una CVE conocida y dos desconocidas).
   No alerta nada.
2. Repetir la misma ingesta no guarda nada (idempotencia).
3. Segundo ciclo: cvelistV5 trae una CVE que ya estaba en KEV desde la carga inicial (no alerta) y
   KEV añade dos CVE: una conocida y otra que no está en la base de datos y se pide a cvelistV5.
   Las dos salen en A.
"""

import copy
import json
import os
import uuid
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import jsonschema
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from tests.fakes import FakeTransport, fixture_bytes, ok
from tests.test_feed import CONFIG, LISTS, kev, make, vuln
from vs.api.serve import DbFeed
from vs.feed.osv import alert_id
from vs.feed.rights import PUBLIC
from vs.feed.sign import LocalDevSigner, UnavailableSigner, jwks, verify_detached
from vs.heartbeat import FakeHeartbeatClient
from vs.instance import load_instance
from vs.jobs import daily, ingest, investigate, publish
from vs.jobs.settings import ROOT, Settings, run_main
from vs.model.migrate import normalize_url, upgrade
from vs.rules.engine import LevelChange
from vs.rules.levels import Level
from vs.sources import cisa_kev, cvelistv5
from vs.sources.base import LicenseClass
from vs.sources.run import RunStatus, SourceRunResult
from vs.store import Ingestor, IngestStats, ensure_sources, save_feed

URL = os.environ.get("VS_TEST_DATABASE_URL")

T1 = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
T2 = T1 + timedelta(minutes=5)
T3 = T2 + timedelta(minutes=5)
BASE = cvelistv5.DEFAULT_RECORD_BASE_URL
KNOWN_IN_KEV = "CVE-2026-103406"  # en cvelistV5 y en el KEV de la carga inicial
LATE_KEV = "CVE-2026-133469"  # en el KEV de la carga inicial; llega a cvelistV5 después
NEW_KEV_KNOWN = "CVE-2026-131916"  # en cvelistV5; entra en KEV en el segundo ciclo
NEW_KEV_UNKNOWN = "CVE-2026-140001"  # no está en la base de datos; se pide a cvelistV5


@pytest.fixture(scope="module")
def db_url():
    if not URL:
        pytest.skip("sin VS_TEST_DATABASE_URL")
    admin_url = make_url(normalize_url(URL))
    name = f"vs_test_{uuid.uuid4().hex[:12]}"
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = admin_url.set(database=name).render_as_string(hide_password=False)
    try:
        upgrade(url)
        yield url
    finally:
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


@pytest.fixture
def fresh_db_url():
    """Base de datos desechable para un solo test (la de `db_url` la comparte el módulo)."""
    if not URL:
        pytest.skip("sin VS_TEST_DATABASE_URL")
    admin_url = make_url(normalize_url(URL))
    name = f"vs_test_{uuid.uuid4().hex[:12]}"
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = admin_url.set(database=name).render_as_string(hide_password=False)
    try:
        upgrade(url)
        yield url
    finally:
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


def settings(tmp: Path, url: str | None, dist: Path | None = None) -> Settings:
    instance = tmp / "instance.yaml"
    instance.write_text(
        "instance:\n  name: public\n  kind: public\n  allowed_license_classes: [open]\n"
        "  connectors:\n    - name: cvelistv5\n    - name: cisa_kev\n",
        encoding="utf-8",
    )
    return Settings(
        database_url=url,
        config_dir=ROOT / "config",
        instance_path=instance,
        brand_path=ROOT / "config" / "brand.example.yaml",
        signing_key=tmp / "signing" / "dev.pem",
        feed_dir=tmp / "feed",
        web_dist=dist,
        connectors=None,
        agent_enabled=False,
    )


def cve_url(cve: str) -> str:
    return ingest.cve_record_url(BASE, cve)


def cve_body(cve: str) -> bytes:
    """Registro de cvelistV5 del fixture con otro identificador."""
    doc = json.loads(fixture_bytes("cvelistv5", "CVE-2026-131916.json"))
    doc["cveMetadata"]["cveId"] = cve
    return json.dumps(doc).encode()


def kev_body(extra: list[str]) -> bytes:
    doc = json.loads(fixture_bytes("cisa-kev", "kev.json"))
    template = doc["vulnerabilities"][0]
    for cve in extra:
        item = copy.deepcopy(template)
        item.update(cveID=cve, dateAdded="2026-11-26")
        doc["vulnerabilities"].append(item)
    doc["dateReleased"] = "2026-11-26T09:01:00.000Z"
    doc["catalogVersion"] = "2026.11.26"
    doc["count"] = len(doc["vulnerabilities"])
    return json.dumps(doc).encode()


def delta_body(when: str, updated: list[str]) -> bytes:
    log = json.loads(fixture_bytes("cvelistv5", "deltaLog.json"))
    items = [{"cveId": c, "githubLink": cve_url(c)} for c in updated]
    log.insert(0, {"fetchTime": when, "new": [], "updated": items})
    return json.dumps(log).encode()


def transport(cycle: int) -> FakeTransport:
    routes = {
        cvelistv5.DEFAULT_DELTA_LOG_URL: ok(fixture_bytes("cvelistv5", "deltaLog.json")),
        cve_url("CVE-2026-131916"): ok(fixture_bytes("cvelistv5", "CVE-2026-131916.json")),
        cve_url(KNOWN_IN_KEV): ok(fixture_bytes("cvelistv5", "CVE-2026-103406.json")),
        cisa_kev.DEFAULT_URL: ok(fixture_bytes("cisa-kev", "kev.json")),
    }
    if cycle >= 2:
        routes[cvelistv5.DEFAULT_DELTA_LOG_URL] = ok(
            delta_body("2026-11-26T09:03:00.000Z", [LATE_KEV])
        )
        routes[cve_url(LATE_KEV)] = ok(cve_body(LATE_KEV))
        routes[cve_url(NEW_KEV_UNKNOWN)] = ok(cve_body(NEW_KEV_UNKNOWN))
        routes[cisa_kev.DEFAULT_URL] = ok(kev_body([NEW_KEV_KNOWN, NEW_KEV_UNKNOWN]))
    return FakeTransport(routes)


def rows(url: str, sql: str, **params) -> list:
    engine = create_engine(normalize_url(url))
    try:
        with engine.connect() as conn:
            return list(conn.execute(text(sql), params).all())
    finally:
        engine.dispose()


def scalar(url: str, sql: str, **params):
    found = rows(url, sql, **params)
    return found[0][0] if found else None


def execute(url: str, sql: str, **params) -> None:
    engine = create_engine(normalize_url(url))
    try:
        with engine.begin() as conn:
            conn.execute(text(sql), params)
    finally:
        engine.dispose()


@pytest.mark.db
def test_kev_no_crea_fila_minima_con_licencia_no_open(fresh_db_url):
    engine = create_engine(normalize_url(fresh_db_url))
    cve = "CVE-2099-1908"
    record = replace(
        kev(cve, T1),
        source="cisa_kev",
        license_class=LicenseClass.RESTRICTED,
        licensee="example-license",
    )
    run = SourceRunResult("cisa_kev", T1, T1, RunStatus.OK, records=(record,))
    ingestor = Ingestor(engine, load_instance(ROOT / "config/instance.public.yaml"), PUBLIC)
    try:
        with Session(engine) as session, session.begin():
            ensure_sources(session, [cisa_kev.CisaKevConnector()])
            run_id = ingestor._insert_run(session, run)
            ingestor._ingest(session, run, run_id, [record], IngestStats())
        assert (
            scalar(fresh_db_url, "SELECT count(*) FROM vulnerability WHERE cve_id = :cve", cve=cve)
            == 0
        )
    finally:
        engine.dispose()


@pytest.mark.db
def test_disputed_llega_del_cna_al_registro_firmado(fresh_db_url, tmp_path):
    s = settings(tmp_path, fresh_db_url)
    fake = transport(1)
    disputed = json.loads(fixture_bytes("cvelistv5", "CVE-2026-103406.json"))
    disputed["containers"]["cna"]["tags"] = ["disputed"]
    plain = json.loads(fixture_bytes("cvelistv5", "CVE-2026-131916.json"))
    plain["containers"]["cna"].pop("tags", None)
    fake.routes[cve_url(KNOWN_IN_KEV)] = ok(json.dumps(disputed).encode())
    fake.routes[cve_url("CVE-2026-131916")] = ok(json.dumps(plain).encode())
    assert ingest.run(s, transport=fake, clock=lambda: T1) == 0
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=1)) == 0
    feed = tmp_path / "feed"
    keys = json.loads((feed / ".well-known/vuln-sentinel/keys.json").read_bytes())
    for cve, expected in [(KNOWN_IN_KEV, True), ("CVE-2026-131916", False)]:
        path = feed / f"v1/vulns/VS-{cve}.json"
        body = path.read_bytes()
        jws = path.with_suffix(".json.jws").read_text()
        assert verify_detached(jws, body, keys)
        ext = json.loads(body)["database_specific"]["vuln_sentinel"]
        if expected:
            assert ext["disputed"] is True
        else:
            assert "disputed" not in ext


@pytest.mark.db
def test_restauracion_api_separa_nivel_inicial_de_alerta(fresh_db_url):
    initial, alerted = "CVE-2099-1905", "CVE-2099-1906"
    _, pub = make()
    pub.publish(initial, [vuln(initial), kev(initial, T1)], Level.NONE, [], T1, alerting=False)
    history = [
        LevelChange(alerted, PUBLIC.name, Level.NONE, Level.B, ("revision_humana",), "analista", T1)
    ]
    pub.publish(alerted, [vuln(alerted)], Level.B, history, T1, alerting=True)
    engine = create_engine(normalize_url(fresh_db_url))
    try:
        with Session(engine) as session, session.begin():
            session.execute(
                text(
                    "INSERT INTO source (name, freshness_threshold, license_class) "
                    "VALUES ('cvelistv5', interval '1 day', 'open')"
                )
            )
            session.execute(
                text(
                    "INSERT INTO vulnerability "
                    "(cve_id, source_published_at, observed_at, source, license_class) "
                    "VALUES (:cve, :at, :at, 'cvelistv5', 'open')"
                ),
                {"cve": alerted, "at": T1},
            )
            session.execute(
                text(
                    "INSERT INTO alert "
                    "(alert_id, cve_id, level, reason, status, first_published_at, modified_at) "
                    "VALUES (:id, :cve, 'B', ARRAY['revision_humana'], 'active', :at, :at)"
                ),
                {"id": alert_id(alerted), "cve": alerted, "at": T1},
            )
            save_feed(
                session,
                pub.published_records(),
                {k: v.entries() for k, v in pub.logs.items()},
                T1 - timedelta(days=1),
            )
        db_feed = DbFeed(
            engine, PUBLIC, CONFIG, LocalDevSigner.generate(CONFIG.key_id), LISTS, clock=lambda: T1
        )
        with Session(engine) as session:
            restored = db_feed._load(session, {})
        latest = json.loads(restored.alerts_latest(T1).body)
        assert [a["id"] for a in latest["alerts"]] == [alert_id(alerted)]
        assert latest["alerts"][0]["level"] == "B"
        assert (
            restored.record(alert_id(initial))["database_specific"]["vuln_sentinel"]["level"] == "A"
        )
    finally:
        engine.dispose()


@pytest.mark.db
def test_entrypoints_end_to_end(db_url, tmp_path, monkeypatch):
    s = settings(tmp_path, db_url)

    # 1. Carga inicial: nada alerta.
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    # Las dos CVE del KEV sin registro CVE entran con la fila mínima de KEV (ADR-0038, Q-2).
    assert scalar(db_url, "SELECT count(*) FROM vulnerability") == 4
    assert scalar(db_url, "SELECT count(*) FROM vulnerability WHERE source = 'cisa_kev'") == 2
    minimal = rows(
        db_url,
        "SELECT source_published_at, vendor, product, cwe FROM vulnerability WHERE cve_id = :cve",
        cve=LATE_KEV,
    )[0]
    assert minimal[0] == datetime(2026, 11, 25, tzinfo=UTC)
    assert minimal[1:] == ("Vates", "Xen Orchestra", ["CWE-287", "CWE-1287"])
    assert scalar(db_url, "SELECT count(*) FROM alert") == 0
    assert scalar(db_url, "SELECT count(*) FROM source WHERE baseline_completed_at IS NULL") == 0
    assert scalar(db_url, "SELECT count(*) FROM fact_seen WHERE NOT stored") == 0
    assert scalar(db_url, "SELECT count(*) FROM signal WHERE kind = 'kev_cisa'") == 3

    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=1)) == 0
    assert scalar(db_url, "SELECT count(*) FROM feed_record") == 4
    # El feed `all` publica el nivel calculado (Q-1); `alerts` sigue vacío.
    assert scalar(db_url, "SELECT count(*) FROM feed_record WHERE level <> 'none'") == 3
    latest = json.loads((tmp_path / "feed" / "v1/feed/alerts/latest.json").read_bytes())
    assert latest["alerts"] == []

    # 2. Idempotente: la misma ingesta no guarda nada nuevo.
    counts = scalar(
        db_url, "SELECT (SELECT count(*) FROM signal) + (SELECT count(*) FROM fact_seen)"
    )
    assert ingest.run(s, transport=transport(1), clock=lambda: T1 + timedelta(minutes=2)) == 0
    assert (
        scalar(db_url, "SELECT (SELECT count(*) FROM signal) + (SELECT count(*) FROM fact_seen)")
        == counts
    )
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=3)) == 0

    # 3. Segundo ciclo.
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0
    alerts = dict(rows(db_url, "SELECT cve_id, level FROM alert"))
    assert alerts == {NEW_KEV_KNOWN: "A", NEW_KEV_UNKNOWN: "A"}
    # Un catálogo KEV nuevo no vuelve a guardar las entradas que ya tenía.
    assert (
        scalar(
            db_url,
            "SELECT count(*) FROM signal WHERE kind = 'kev_cisa' AND cve_id = :cve",
            cve=KNOWN_IN_KEV,
        )
        == 1
    )
    # La señal KEV de la carga inicial conserva su marca, y su registro CVE sustituye a la fila
    # mínima sin alertar (ya estaba en la lista de arriba: no hay alerta de LATE_KEV).
    late = rows(db_url, "SELECT kind, baseline FROM signal WHERE cve_id = :cve", cve=LATE_KEV)
    assert ("kev_cisa", True) in [tuple(r) for r in late]
    assert rows(db_url, "SELECT source FROM vulnerability WHERE cve_id = :cve", cve=LATE_KEV) == [
        ("cvelistv5",)
    ]

    assert publish.run(s, clock=lambda: T3) == 0
    feed = tmp_path / "feed"
    latest = json.loads((feed / "v1/feed/alerts/latest.json").read_bytes())
    assert {a["id"] for a in latest["alerts"]} == {
        f"VS-{NEW_KEV_KNOWN}",
        f"VS-{NEW_KEV_UNKNOWN}",
    }
    # Firma detached válida con el JWKS publicado.
    keys = json.loads((feed / ".well-known/vuln-sentinel/keys.json").read_bytes())
    body = (feed / f"v1/vulns/VS-{NEW_KEV_KNOWN}.json").read_bytes()
    jws = (feed / f"v1/vulns/VS-{NEW_KEV_KNOWN}.json.jws").read_text()
    assert verify_detached(jws, body, keys) == keys["keys"][0]["kid"]

    # Métricas del día.
    assert daily.run(s, ["2026-11-26"]) == 0
    assert (
        scalar(
            db_url,
            "SELECT value FROM metric_daily WHERE day = '2026-11-26'"
            " AND metric = 'funnel.alerted' AND dimension = 'A'",
        )
        == 2
    )
    # VS-API-2: las mismas dos A, por fabricante y por tipo de equipo (gráficos Q y P).
    breakdown = dict(
        rows(
            db_url,
            "SELECT metric || '|' || dimension, value FROM metric_daily"
            " WHERE day = '2026-11-26' AND metric LIKE 'alerts.by_%'",
        )
    )
    assert breakdown == {
        "alerts.by_vendor|A:digital agency": 2,
        "alerts.by_device_type|A:server": 2,
    }

    # Investigación: apagada por defecto.
    assert investigate.run(s) == 0

    # API sobre PostgreSQL, con el portal en el mismo origen.
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>portal</title>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    from vs.api.serve import build_app

    with TestClient(build_app(settings(tmp_path, db_url, dist))) as client:
        r = client.get("/v1/feed/alerts/latest.json")
        assert r.status_code == 200
        assert len(r.json()["alerts"]) == 2
        assert f"VS-{LATE_KEV}" not in {a["id"] for a in r.json()["alerts"]}
        r = client.get(f"/v1/vulns/VS-{NEW_KEV_KNOWN}.json")
        assert r.status_code == 200 and r.content == body
        jws_api = client.get(f"/v1/vulns/VS-{NEW_KEV_KNOWN}.json.jws").text
        api_keys = client.get("/.well-known/vuln-sentinel/keys.json").json()
        assert verify_detached(jws_api, r.content, api_keys)
        head = client.get("/v1/feed/all/changes").json()
        assert {s["name"] for s in head["sources"]} == {"cvelistv5", "cisa_kev"}
        assert len(head["entries"]) >= 4
        metrics = client.get("/v1/metrics/daily.json?from=2026-11-26&to=2026-11-26").json()
        assert any(m["metric"] == "funnel.alerted" for m in metrics["rows"])
        assert client.get("/").text.startswith("<!doctype html>")
        assert client.get("/alertas/VS-CVE-2026-131916").text.startswith("<!doctype html>")
        assert client.get("/assets/app.js").headers["cache-control"].startswith("public")
        assert client.get("/v1/no-existe").status_code == 404
        assert client.post("/v1/feed/alerts/latest.json").status_code == 405

    # ADR-0026: publish deja firmado todo registro publicado (y el JWKS y latest con su cuerpo).
    n_records = scalar(db_url, "SELECT count(*) FROM feed_record")
    assert (
        scalar(db_url, "SELECT count(*) FROM feed_signature WHERE path LIKE '/v1/vulns/%'")
        == n_records
    )
    stored_bodies = {
        r[0] for r in rows(db_url, "SELECT path FROM feed_signature WHERE body IS NOT NULL")
    }
    assert stored_bodies == {
        "/v1/feed/alerts/latest.json",
        "/.well-known/vuln-sentinel/keys.json",
        # ADR-0029: el documento del día (hoy, y el cierre de ayer de la primera ejecución).
        "/v1/today/flow.json",
        "/v1/days/2026-11-26/flow.json",
        "/v1/days/2026-11-25/flow.json",
    }
    flow = json.loads((feed / "v1/today/flow.json").read_bytes())
    jsonschema.Draft202012Validator(
        json.loads((ROOT / "schema" / "today-flow-1.1.0.json").read_text(encoding="utf-8"))
    ).validate(flow)
    assert flow["day"] == "2026-11-26" and flow["schema_version"] == "1.1.0"
    levels = {c["id"]: c["level_final"] for c in flow["cves"]}
    assert levels[f"VS-{NEW_KEV_KNOWN}"] == "A" and levels[f"VS-{NEW_KEV_UNKNOWN}"] == "A"
    # 1.1.0 de punta a punta desde PostgreSQL: motivo, CVSS desde el vector guardado.
    by_id = {c["id"]: c for c in flow["cves"]}
    for ident, c in by_id.items():
        assert (c["discard_reason"] == "alerted") == (levels[ident] != "none"), ident
    old = by_id[f"VS-{KNOWN_IN_KEV}"]
    assert old["discard_reason"] == "not_eligible_baseline"
    assert (old["cvss_version"], old["cvss_score"]) == ("3.1", 9.8)
    assert (old["vendor"], old["product"], old["device_type"]) == (
        "juniper networks",
        "session smart conductor",
        "router",
    )
    known = by_id[f"VS-{NEW_KEV_KNOWN}"]
    assert (known["cvss_version"], known["cvss_score"]) == ("4.0", 5.1)
    assert (known["vendor"], known["product"], known["device_type"]) == (
        "digital agency",
        "genai web",
        "server",
    )
    assert all(c["epss"] is None and c["epss_date"] is None for c in flow["cves"])  # sin EPSS
    assert sum(flow["discard_counts"].values()) == flow["counts"]["ingested"]
    assert sum(flow["device_type_counts"].values()) == flow["counts"]["ingested"]
    # VS-API-3: la métrica diaria por tipo sale de lo mismo que `counts.ingested` (radar P).
    ingested = dict(
        rows(
            db_url,
            "SELECT dimension, value FROM metric_daily"
            " WHERE day = '2026-11-26' AND metric = 'ingested.by_device_type'",
        )
    )
    assert ingested == {k: v for k, v in flow["device_type_counts"].items() if v}
    assert sum(ingested.values()) == flow["counts"]["ingested"]
    # Lecturas de fuente del día, con hora y volumen, sin el texto del error.
    runs_of_day = flow["source_runs"]
    assert {r["source"] for r in runs_of_day} == {"cvelistv5", "cisa_kev"}
    assert len(runs_of_day) == scalar(db_url, "SELECT count(*) FROM source_run")
    assert all(r["status"] == "ok" and r["error_class"] is None for r in runs_of_day)
    assert all(r["finished_at"] and r["finished_at"] >= r["started_at"] for r in runs_of_day)
    assert sum(r["items_seen"] for r in runs_of_day) == scalar(
        db_url, "SELECT sum(items_seen) FROM source_run"
    )
    # El registro OSV que firmó publish lleva el mismo tipo de equipo.
    record = json.loads(body)
    assert record["database_specific"]["vuln_sentinel"]["device_type"] == "server"
    # dueDate de KEV de punta a punta: catálogo → conector → signal (JSONB) → registro firmado.
    template_due = json.loads(fixture_bytes("cisa-kev", "kev.json"))["vulnerabilities"][0][
        "dueDate"
    ]
    kev_signal = record["database_specific"]["vuln_sentinel"]["signals"]["kev"]
    assert kev_signal["cisa"] is True and kev_signal["due_date"] == template_due
    assert all(c["agent"] is None for c in flow["cves"])  # IA apagada
    assert {s["name"] for s in flow["sources"]} == {"cvelistv5", "cisa_kev"}
    states = {c["id"]: c["state"] for c in flow["controls"]}
    assert states["CTL-012"] in ("active", "blocked") and states["CTL-014"] == "active"
    assert states["CTL-001"] == "planned" and states["CTL-023"] == "planned"
    assert len(flow["publish_runs"]) == 3  # una por ejecución de publish del día
    flow_jws = (feed / "v1/today/flow.json.jws").read_text()
    assert verify_detached(flow_jws, (feed / "v1/today/flow.json").read_bytes(), keys)

    # Relleno: un registro sin firma guardada (p. ej. publicado antes de 0003) se firma en la
    # siguiente ejecución aunque no haya cambiado.
    execute(db_url, "DELETE FROM feed_signature WHERE path LIKE '/v1/vulns/%'")
    assert publish.run(s, clock=lambda: T3 + timedelta(minutes=1)) == 0
    assert (
        scalar(db_url, "SELECT count(*) FROM feed_signature WHERE path LIKE '/v1/vulns/%'")
        == n_records
    )

    # VS-OBS-1: latido en cada ejecución. publish sin nada nuevo que publicar late igual (ok).
    hb = FakeHeartbeatClient()
    t4 = T3 + timedelta(minutes=2)
    assert (
        run_main(
            lambda _st: publish.run(s, clock=lambda: t4),
            publish.JOB,
            env={"VS_DATABASE_URL": db_url},
            heartbeat=hb,
            clock=lambda: t4,
        )
        == 0
    )
    (row,) = hb.rows
    assert (row["Job"], row["Outcome"], row["UnknownSources"]) == ("publish", "ok", [])

    # ingest rellena UnknownSources: con CISA KEV caída (404), sale `partial` y la fuente con
    # su `since`. La salud sale de la base de datos, igual que la del feed.
    down = transport(2)
    down.routes.pop(cisa_kev.DEFAULT_URL)
    hb = FakeHeartbeatClient()
    t5 = t4 + timedelta(minutes=5)
    assert (
        run_main(
            lambda _st: ingest.run(s, transport=down, clock=lambda: t5),
            ingest.JOB,
            unknown=ingest.health_now,
            env={"VS_DATABASE_URL": db_url},
            heartbeat=hb,
            clock=lambda: t5,
        )
        == 0
    )
    (row,) = hb.rows
    assert (row["Job"], row["Outcome"]) == ("ingest", "partial")
    assert [u["source"] for u in row["UnknownSources"]] == ["cisa_kev"]
    health = {h.source: h for h in ingest.health_now(s, t5)}
    assert health["cisa_kev"].unknown and not health["cvelistv5"].unknown

    # La API como en Azure: sin clave. Sirve las firmas de publish y verifican con su JWKS.
    monkeypatch.setattr(
        Settings,
        "signer",
        lambda self, feed, required=True: UnavailableSigner(feed.key_id),
    )
    # Reloj fijo: la API solo sirve hoy y ayer (ADR-0029) y el escenario es del 2026-11-26.
    api = build_app(settings(tmp_path, db_url), clock=lambda: T3 + timedelta(minutes=2))
    with TestClient(api) as client:
        keys_api = client.get("/.well-known/vuln-sentinel/keys.json")
        assert keys_api.status_code == 200
        for path in (
            f"/v1/vulns/VS-{NEW_KEV_KNOWN}.json",
            "/v1/feed/alerts/latest.json",
            "/v1/today/flow.json",
            "/v1/days/2026-11-26/flow.json",
        ):
            doc = client.get(path)
            jws_resp = client.get(path + ".jws")
            assert doc.status_code == 200 and jws_resp.status_code == 200, path
            assert verify_detached(jws_resp.text, doc.content, keys_api.json()), path
        assert client.get("/v1/feed/all/changes.jws").status_code == 503


class _BrokenWriter:
    """Destino estático que falla (disco lleno, R2 caído)."""

    def put(self, doc) -> None:
        raise OSError("destino estático no disponible")


@pytest.mark.db
def test_failed_static_write_is_retried_by_the_next_publish(fresh_db_url, tmp_path):
    """VS-REV-1: si el estático falla, la BD no da por publicado lo que no se escribió."""
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    with pytest.raises(OSError):
        publish.run(s, writer=_BrokenWriter(), clock=lambda: T1 + timedelta(minutes=1))
    # Nada confirmado: ni registros del feed ni firmas ni el estado de publish.
    assert scalar(fresh_db_url, "SELECT count(*) FROM feed_record") == 0
    assert scalar(fresh_db_url, "SELECT count(*) FROM feed_signature") == 0
    # La siguiente ejecución lo escribe todo.
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=2)) == 0
    # Las dos de cvelistV5 y las dos que solo trae KEV (ADR-0038, Q-2).
    assert scalar(fresh_db_url, "SELECT count(*) FROM feed_record") == 4
    feed = tmp_path / "feed"
    for cve in ("CVE-2026-131916", KNOWN_IN_KEV):
        assert (feed / f"v1/vulns/VS-{cve}.json").is_file()
        assert (feed / f"v1/vulns/VS-{cve}.json.jws").is_file()


@pytest.mark.db
def test_new_record_format_republishes_untouched_alerts_once(fresh_db_url, tmp_path):
    """VS-RULES-2: una A que nadie toca recibe los campos nuevos del registro una sola vez.

    Simula lo de producción: el registro guardado es del formato 1 (sin `vendor`/`product`) y
    `job_state` no tiene `record_format`. Ninguna ingesta nueva toca la CVE.
    """
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0
    assert publish.run(s, clock=lambda: T2 + timedelta(minutes=1)) == 0
    ident = f"VS-{NEW_KEV_KNOWN}"
    assert scalar(fresh_db_url, "SELECT level FROM feed_record WHERE id = :i", i=ident) == "A"
    state = scalar(fresh_db_url, "SELECT value FROM job_state WHERE name = 'publish'")
    assert state["record_format"] == publish.RECORD_FORMAT

    def ext() -> dict:
        body = scalar(fresh_db_url, "SELECT body FROM feed_record WHERE id = :i", i=ident)
        return json.loads(bytes(body))["database_specific"]["vuln_sentinel"]

    names = (ext()["vendor"], ext()["product"])
    assert all(names)
    old = json.loads(
        bytes(scalar(fresh_db_url, "SELECT body FROM feed_record WHERE id = :i", i=ident))
    )
    for key in ("vendor", "product"):
        old["database_specific"]["vuln_sentinel"].pop(key)
    execute(
        fresh_db_url,
        "UPDATE feed_record SET body = :b WHERE id = :i",
        b=json.dumps(old, sort_keys=True, separators=(",", ":")).encode(),
        i=ident,
    )
    execute(
        fresh_db_url, "UPDATE job_state SET value = value - 'record_format' WHERE name = 'publish'"
    )
    changes = "SELECT count(*) FROM feed_change WHERE id = :i AND feed = 'alerts'"
    before = scalar(fresh_db_url, changes, i=ident)

    assert publish.run(s, clock=lambda: T3) == 0
    assert (ext()["vendor"], ext()["product"]) == names
    assert scalar(fresh_db_url, changes, i=ident) == before + 1
    latest = json.loads(
        bytes(
            scalar(
                fresh_db_url,
                "SELECT body FROM feed_signature WHERE path = :p",
                p="/v1/feed/alerts/latest.json",
            )
        )
    )
    entry = next(a for a in latest["alerts"] if a["id"] == ident)
    assert (entry["vendor"], entry["product"]) == names

    # Ya con la versión guardada: otra ejecución no republica nada.
    assert publish.run(s, clock=lambda: T3 + timedelta(minutes=1)) == 0
    assert scalar(fresh_db_url, changes, i=ident) == before + 1


@pytest.mark.db
def test_change_types_through_the_database(fresh_db_url, tmp_path, monkeypatch):
    """VS-API-5B: `types[]` en `feed_change.types` (0005), de publish a la API, y las horas ya
    selladas intactas.

    Simula lo de producción: lo publicado antes de 0005 tiene `types` NULL. La hora anterior sigue
    en 1.0.0 y la nueva lleva `types`. La API sirve los mismos bytes que firmó publish.
    """
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=1)) == 0  # hora 09
    execute(fresh_db_url, "UPDATE feed_change SET types = NULL")  # filas de antes de 0005
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0
    first_1_1 = T1 + timedelta(hours=2, minutes=5)  # hora 11
    assert publish.run(s, clock=lambda: first_1_1) == 0
    ident = f"VS-{NEW_KEV_KNOWN}"
    stored = rows(
        fresh_db_url,
        "SELECT type, types FROM feed_change WHERE id = :i AND feed = 'all' ORDER BY modified",
        i=ident,
    )
    assert stored[0][1] is None  # la de la hora 09, de antes de 0005
    main_type, last = stored[-1][0], list(stored[-1][1])
    # Entra en KEV y sube a A: `type` lleva un solo valor y `types`, todos.
    assert main_type == "level_up" == last[0] and "kev_added" in last
    singles = "SELECT count(*) FROM feed_change WHERE type LIKE '%,%'"
    assert scalar(fresh_db_url, singles) == 0

    sealer = T1 + timedelta(hours=4)  # 13:00: las horas 09 y 11 ya están cerradas
    assert publish.run(s, clock=lambda: sealer) == 0
    pages = tmp_path / "feed" / "v1/feed/all/changes"
    old = json.loads((pages / "2026-11-26T09.json").read_bytes())
    assert old["schema_version"] == "1.0.0"
    assert all("types" not in e for e in old["entries"])
    new = json.loads((pages / "2026-11-26T11.json").read_bytes())
    assert new["schema_version"] == "1.1.0"
    entry = next(e for e in new["entries"] if e["id"] == ident)
    assert entry["types"] == last and entry["type"] == "level_up"

    # `changes.by_type` cuenta cada entrada por su tipo principal (`type`).
    assert daily.run(s, ["2026-11-26"]) == 0
    by_type = dict(
        rows(
            fresh_db_url,
            "SELECT dimension, value FROM metric_daily"
            " WHERE day = '2026-11-26' AND metric = 'changes.by_type'",
        )
    )
    assert by_type and all("," not in k for k in by_type)
    assert by_type["level_up"] >= 1
    kev_lead_n = "SELECT value FROM metric_daily WHERE day = '2026-11-26' AND metric = 'kev_lead.n'"
    assert scalar(fresh_db_url, kev_lead_n) is not None

    # La API, sin clave como en Azure: mismos bytes y firma de publish en las dos horas.
    monkeypatch.setattr(
        Settings,
        "signer",
        lambda self, feed, required=True: UnavailableSigner(feed.key_id),
    )
    from vs.api.serve import build_app

    with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=lambda: sealer)) as client:
        keys = client.get("/.well-known/vuln-sentinel/keys.json").json()
        for hour in ("2026-11-26T09", "2026-11-26T11"):
            path = f"/v1/feed/all/changes/{hour}.json"
            doc = client.get(path)
            assert doc.status_code == 200, path
            assert doc.content == (pages / f"{hour}.json").read_bytes(), path
            jws = client.get(path + ".jws")
            assert jws.status_code == 200, path
            assert verify_detached(jws.text, doc.content, keys), path
        head = client.get("/v1/feed/all/changes").json()
        assert head["schema_version"] == "1.1.0"
        by_id = [e for e in head["entries"] if e["id"] == ident]
        assert "types" not in by_id[0] and by_id[-1]["types"] == last


SNAPSHOT_SQL = "SELECT path, expires_at FROM feed_signature WHERE path LIKE '%/snapshot/%'"


@pytest.mark.db
def test_snapshot_index_through_the_database(fresh_db_url, tmp_path, monkeypatch):
    """VS-SNAPSHOT-2: la primera publicación tras la medianoche congela el índice del día cerrado,
    lo firma y lo guarda en `feed_signature`; la API lo lee bajo demanda (no con el feed) y lo sirve
    desde el enlace del 410. Con el índice y el feed de cambios desde su `cursor`, un cliente
    atrasado queda igual que `/v1/vulns`. Los de más de 7 días se borran en el mismo paso.
    """
    from vs.api.serve import build_app
    from vs.feed.snapshot import snapshot_path, unpack
    from vs.store import load_signatures

    s = settings(tmp_path, fresh_db_url)
    day = T1.date()  # 2026-11-26
    first_day = day - timedelta(days=1)
    midnight = datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=UTC)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    # La primera publicación empieza 1 µs antes de la medianoche: `modified` crece 1 µs por
    # registro, así que los últimos caen ya en el 27, pero son del 26.
    assert publish.run(s, clock=lambda: midnight - timedelta(microseconds=1)) == 0
    late = "SELECT count(*) FROM feed_record WHERE modified >= :m"
    assert scalar(fresh_db_url, late, m=midnight) >= 1  # el caso existe
    # Primera ejecución: sin registros previos, el cierre del 25 es un feed vacío y ya tiene
    # snapshot; así el 410 no enlaza un 404 hasta la siguiente medianoche.
    assert rows(fresh_db_url, SNAPSHOT_SQL) == [
        (snapshot_path(first_day), midnight + timedelta(days=6))
    ]
    published_26 = dict(rows(fresh_db_url, "SELECT id, sha256 FROM feed_record"))
    assert published_26

    # Tras la medianoche llega un cambio; la publicación congela ANTES de publicarlo.
    assert ingest.run(s, transport=transport(2), clock=lambda: midnight + timedelta(minutes=3)) == 0
    assert publish.run(s, clock=lambda: midnight + timedelta(minutes=5)) == 0
    assert sorted(rows(fresh_db_url, SNAPSHOT_SQL)) == [
        (snapshot_path(first_day), midnight + timedelta(days=6)),
        (snapshot_path(day), midnight + timedelta(days=7)),
    ]
    # Una segunda ejecución del mismo día no lo rehace.
    signed_at = "SELECT signed_at FROM feed_signature WHERE path = :p"
    first = scalar(fresh_db_url, signed_at, p=snapshot_path(day))
    assert publish.run(s, clock=lambda: midnight + timedelta(minutes=10)) == 0
    assert scalar(fresh_db_url, signed_at, p=snapshot_path(day)) == first
    # Lo que `DbFeed` carga en memoria no lleva el snapshot.
    engine = create_engine(normalize_url(fresh_db_url))
    try:
        with Session(engine) as session:
            assert all("/snapshot/" not in r.path for r in load_signatures(session))
    finally:
        engine.dispose()

    monkeypatch.setattr(
        Settings, "signer", lambda self, feed, required=True: UnavailableSigner(feed.key_id)
    )
    api_now = midnight + timedelta(hours=10)
    with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=lambda: api_now)) as client:
        gone = client.get("/v1/feed/all/changes?since=2026-10-01T00:00:00Z,VS-CVE-2026-0001")
        assert gone.status_code == 410
        link = "/" + gone.json()["snapshot"].split("/", 3)[3]
        assert link == snapshot_path(day)
        zipped = client.get(link)
        assert zipped.status_code == 200
        assert zipped.headers["cache-control"] == "public, max-age=31536000, immutable"
        keys = client.get("/.well-known/vuln-sentinel/keys.json").json()
        assert verify_detached(client.get(link + ".jws").text, zipped.content, keys)
        manifest = unpack(zipped.content)
        # El índice del 26 es justo lo publicado el 26, también lo que cayó tras la medianoche
        # por la ejecución que empezó antes; lo de la ejecución de después, no.
        state = {r["id"]: r["sha256"] for r in manifest["records"]}
        assert state == published_26
        assert f"VS-{NEW_KEV_UNKNOWN}" not in state

        # El cliente atrasado: índice + cambios desde `cursor` = lo que sirve /v1/vulns.
        since = manifest["cursor"]
        while True:
            page = client.get(f"/v1/feed/all/changes?since={since}").json()
            for e in page["entries"]:
                state[e["id"]] = e["sha256"]
            if not page["has_more"]:
                break
            since = page["next"]
        current = {i for (i,) in rows(fresh_db_url, "SELECT id FROM feed_record")}
        assert set(state) == current
        for ident, sha in state.items():
            vuln = client.get(f"/v1/vulns/{ident}.json")
            assert vuln.status_code == 200, ident
            assert vuln.headers["etag"] == f'"{sha}"', ident
        first = client.get(snapshot_path(first_day))
        assert first.status_code == 200 and unpack(first.content)["count"] == 0
        assert client.get(snapshot_path(first_day - timedelta(days=1))).status_code == 404

    # Caducidad sin publish: el del 25 caduca el 3 de diciembre a las 00:00 y sigue en la BD
    # (nadie ha corrido publish), pero la API ya no lo sirve. El del 26 sí, y el 410 lo enlaza.
    stale_now = midnight + timedelta(days=6, minutes=1)
    with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=lambda: stale_now)) as client:
        assert snapshot_path(first_day) in [p for p, _ in rows(fresh_db_url, SNAPSHOT_SQL)]
        assert client.get(snapshot_path(first_day)).status_code == 404
        assert client.get(snapshot_path(first_day) + ".jws").status_code == 404
        assert client.get(snapshot_path(day)).status_code == 200
        gone = client.get("/v1/feed/all/changes?since=2026-10-01T00:00:00Z,VS-CVE-2026-0001")
        assert "/" + gone.json()["snapshot"].split("/", 3)[3] == snapshot_path(day)
    monkeypatch.undo()  # publish vuelve a tener su clave

    # Retención: a los 7 días del cierre el del 26 se borra en la misma ejecución que genera otro.
    later = midnight + timedelta(days=7, minutes=5)
    assert publish.run(s, clock=lambda: later) == 0
    paths = [p for p, _ in rows(fresh_db_url, SNAPSHOT_SQL)]
    assert paths == [snapshot_path(later.date() - timedelta(days=1))]


def test_jobs_fail_without_database(tmp_path, monkeypatch):
    """Sin VS_DATABASE_URL cada job sale con 2 (configuración), nunca con 0."""
    monkeypatch.delenv("VS_DATABASE_URL", raising=False)
    s = settings(tmp_path, None)
    monkeypatch.setattr(Settings, "from_env", classmethod(lambda cls, env=None: s))
    for job in (ingest, publish, daily):
        assert run_main(job.main) == 2, job.__name__


def test_investigate_disabled_needs_no_database(tmp_path):
    assert investigate.run(settings(tmp_path, None)) == 0


def test_settings_from_env(tmp_path):
    s = Settings.from_env(
        {
            "VS_DATABASE_URL": "postgresql://u@h/db",
            "VS_CONNECTORS": "cvelistv5, cisa_kev",
            "VS_AGENT_ENABLED": "1",
            "VS_FEED_DIR": str(tmp_path),
        }
    )
    assert s.connectors == {"cvelistv5", "cisa_kev"}
    assert s.agent_enabled and s.feed_dir == tmp_path
    assert Settings.from_env({}).connectors is None
    assert not Settings.from_env({}).agent_enabled


def test_cve_record_url():
    assert ingest.cve_record_url(BASE, "CVE-2024-21762") == BASE + "2024/21xxx/CVE-2024-21762.json"
    assert ingest.cve_record_url(BASE, "CVE-2021-0001") == BASE + "2021/0xxx/CVE-2021-0001.json"


def test_dir_writer_stays_inside(tmp_path):
    from vs.feed.publish import Document

    w = publish.DirWriter(tmp_path)
    w.put(Document("/v1/x.json", b"{}", {}))
    assert (tmp_path / "v1" / "x.json").read_bytes() == b"{}"
    with pytest.raises(ValueError):
        w.put(Document("/../fuera.json", b"{}", {}))


@pytest.mark.parametrize("head_first", [False, True])
def test_dir_writer_head_and_sealed_hour_coexist(tmp_path, head_first):
    """La cabeza `/v1/feed/all/changes` y la hora cerrada `/v1/feed/all/changes/{hora}.json` en el
    mismo directorio. Antes, cada ejecución en punto fallaba con IsADirectoryError (29-11, lab)."""
    from vs.feed.publish import Document

    w = publish.DirWriter(tmp_path)
    head = Document("/v1/feed/all/changes", b'{"head":1}', {})
    sealed = Document("/v1/feed/all/changes/2026-11-29T11.json", b'{"sealed":1}', {})
    for doc in [head, sealed] if head_first else [sealed, head]:
        w.put(doc)
    w.put(Document("/v1/feed/all/changes.jws", b"jws", {}))
    base = tmp_path / "v1" / "feed" / "all"
    assert (base / "changes" / "index.json").read_bytes() == b'{"head":1}'
    assert (base / "changes" / "2026-11-29T11.json").read_bytes() == b'{"sealed":1}'
    assert (base / "changes.jws").read_bytes() == b"jws"


def test_daily_args():
    today = date(2026, 11, 26)
    assert daily.days_from_args([], today) == [date(2026, 11, 25), today]
    assert daily.days_from_args(["2026-11-01"], today) == [date(2026, 11, 1)]


def test_keys_document_has_no_private_material(tmp_path):
    """La clave de desarrollo vive fuera del repo en el test y el JWKS no lleva parte privada."""
    s = settings(tmp_path, None)
    signer = s.signer(s.feed_config())
    doc = jwks([signer])
    assert "d" not in doc["keys"][0]
