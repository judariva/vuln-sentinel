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

    with TestClient(build_app(settings(tmp_path, db_url, dist), clock=lambda: T3)) as client:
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
        json.loads((ROOT / "schema" / "today-flow-1.2.0.json").read_text(encoding="utf-8"))
    ).validate(flow)
    assert flow["day"] == "2026-11-26" and flow["schema_version"] == "1.2.0"
    assert all(isinstance(c["withdrawn"], bool) for c in flow["cves"])  # 1.2.0 desde PostgreSQL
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
            env={"VS_DATABASE_URL": db_url, "VS_INSTANCE": str(s.instance_path)},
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
            env={"VS_DATABASE_URL": db_url, "VS_INSTANCE": str(s.instance_path)},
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
def test_publish_works_in_bounded_batches_and_resumes(fresh_db_url, tmp_path, capsys):
    """Incidente 137 (OOM): un lote publica como mucho `batch` CVE y el siguiente sigue donde
    quedó el cursor, sin repetir ni perder ninguna. Antes, todo lo pendiente iba en una ejecución.
    """
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    # Lotes = pares (ejecución, CVE): una CVE en dos ejecuciones se repite (es idempotente).
    total = scalar(
        fresh_db_url,
        "SELECT count(*) FROM (SELECT DISTINCT run_id, cve_id FROM fact_seen WHERE stored) t",
    )
    assert total >= 4
    records = "SELECT count(*) FROM feed_record"
    seen = []
    for i in range(1, total + 1):
        more = publish.run_batch(s, batch=1, clock=lambda i=i: T1 + timedelta(minutes=i))
        seen.append(scalar(fresh_db_url, records))
        assert more == (i < total)
    assert seen[0] == 1  # el primer lote publica una sola CVE
    assert seen == sorted(seen) and seen[-1] == 4  # sin perder ninguna
    state = scalar(fresh_db_url, "SELECT value FROM job_state WHERE name = 'publish'")
    assert state["run_cve"] is None  # sin pendientes: la marca es la ejecución entera
    # Nada pendiente: otro lote no publica nada nuevo.
    assert publish.run_batch(s, batch=1, clock=lambda: T2) is False
    assert scalar(fresh_db_url, records) == 4
    assert '"event": "publish_start"' in capsys.readouterr().out  # salida desde el primer momento


@pytest.mark.db
def test_publish_main_drains_batches_within_budget(fresh_db_url, tmp_path, monkeypatch):
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    monkeypatch.setattr(publish, "PUBLISH_BATCH", 1)
    real = publish.run_batch
    monkeypatch.setattr(publish, "run_batch", lambda st, **kw: real(st, **{**kw, "batch": 1}))
    assert publish.main(s) == 0
    assert scalar(fresh_db_url, "SELECT count(*) FROM feed_record") == 4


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


@pytest.mark.db
def test_api_feed_retention_follows_the_injected_clock(fresh_db_url, tmp_path):
    """El reloj inyectado en `build_app` llega también a la carga del feed (`DbFeed`).

    Datos fijos de 2026-11-26 y tres relojes de la API: +30 min, +29 días y +39 días desde la
    publicación (26/11 a las 15:00). Dos relojes constantes separados —publicación y consulta— fijan
    qué páginas están selladas y cuáles dentro de la retención.

    A +30 min y +29 días se sirven las páginas selladas. Si la carga usa la hora real y su corte
    excluye esos cambios, las páginas devuelven 404. El 410 a +39 días comprueba la caducidad
    en HTTP, no qué reloj se usó en la carga.
    """
    from vs.api.serve import build_app

    published = T1 + timedelta(hours=6)  # 15:00 fijo: selladas la 09 y la 11
    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=1)) == 0  # hora 09
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0  # hora 11
    assert publish.run(s, clock=lambda: T1 + timedelta(hours=2, minutes=5)) == 0
    assert publish.run(s, clock=lambda: published) == 0
    pages = tmp_path / "feed" / "v1/feed/all/changes"
    sealed = {h: (pages / f"2026-11-26T{h}.json").read_bytes() for h in ("09", "11")}
    # Cursor del primer cambio de la hora 09, dentro de la retención a +30 min y +29 días.
    head09 = json.loads(sealed["09"])["entries"][0]
    first = f"{head09['modified']},{head09['id']}"

    def check(clock: datetime, *, inside: bool) -> None:
        with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=lambda: clock)) as client:
            for hour, body in sealed.items():
                path = f"/v1/feed/all/changes/2026-11-26T{hour}.json"
                doc = client.get(path)
                jws = client.get(path + ".jws")
                if inside:
                    assert doc.status_code == 200, (path, doc.text)
                    assert doc.content == body, path
                    # La firma guardada por publish, no recalculada con el reloj del proceso.
                    stored = (pages / f"2026-11-26T{hour}.json.jws").read_text(encoding="utf-8")
                    assert jws.status_code == 200 and jws.text == stored, path
                else:
                    assert doc.status_code == 410, (path, doc.text)
            head = client.get(f"/v1/feed/all/changes?since={first}")
            if inside:
                assert head.status_code == 200, head.text
                assert head.json()["entries"], head.text
            else:
                assert head.status_code == 410, head.text

    # Relojes relativos a la publicación (26/11 15:00): 15:30 del 26, 15:00 del 25/12 y del 4/1.
    check(published + timedelta(minutes=30), inside=True)
    check(published + timedelta(days=29), inside=True)
    check(published + timedelta(days=39), inside=False)


@pytest.mark.db
def test_api_keeps_a_clock_with_false_boolean_value(fresh_db_url, tmp_path):
    """`build_app` no descarta el reloj inyectado porque su valor booleano sea falso.

    Datos fijos de 2026-11-26 y un reloj de consulta en el 27/11, envuelto para que `bool(reloj)`
    sea falso y devuelva siempre el mismo instante (`__call__` delega). Si alguien descarta el reloj
    porque su valor booleano es falso y usa el del proceso, el resultado depende de la fecha real
    desde la que se lanza: en una fecha posterior a la retención la página sellada no existe (404) y
    la cabecera no puede paginar; en una dentro de la ventana la página se sirve igual, pero la
    cabecera solo trae las entradas que el horizonte real deja pasar. Con el reloj conservado, la
    página es 200 con los bytes de publish y la cabecera trae entradas desde el cursor dado.

    Reproductor del defecto en `serve.py`: `clock=clock or (lambda: datetime.now(UTC))` cuando la
    carga se construye, y la misma elección al asignar el reloj de `ApiConfig`.
    """
    from vs.api.serve import build_app

    class Clock:
        """Reloj invocable con valor booleano falso; devuelve el instante que se le da."""

        def __init__(self, at: datetime) -> None:
            self.at = at
            self.calls = 0

        def __bool__(self) -> bool:
            return False

        def __call__(self) -> datetime:
            self.calls += 1
            return self.at

    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=30)) == 0  # hora 09
    assert publish.run(s, clock=lambda: T1 + timedelta(hours=6)) == 0  # 15:00: 09 y 11 cerradas
    pages = tmp_path / "feed" / "v1/feed/all/changes"
    body = (pages / "2026-11-26T09.json").read_bytes()
    first = json.loads(body)["entries"][0]

    clock = Clock(T1 + timedelta(days=1))
    with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=clock)) as client:
        sealed = client.get("/v1/feed/all/changes/2026-11-26T09.json")
        assert sealed.status_code == 200, sealed.text
        assert sealed.content == body
        head = client.get(f"/v1/feed/all/changes?since={first['modified']},{first['id']}")
        assert head.status_code == 200, head.text
        assert head.json()["entries"], head.text
        assert clock.calls, "la API no llamó al reloj inyectado"


@pytest.mark.db
def test_api_and_feed_retention_share_the_injected_clock(fresh_db_url, tmp_path, monkeypatch):
    """Comprueba el corte de la consulta, aunque dos cortes distintos devuelvan las mismas filas."""
    from vs.api import serve

    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=30)) == 0  # hora 09
    assert publish.run(s, clock=lambda: T1 + timedelta(hours=2, minutes=5)) == 0  # hora 11
    assert publish.run(s, clock=lambda: T1 + timedelta(hours=6)) == 0  # 15:00: 09 y 11 cerradas
    pages = tmp_path / "feed" / "v1/feed/all/changes"
    published = json.loads((pages / "2026-11-26T09.json").read_bytes())

    load_entries = serve.load_feed_entries
    horizons = []

    def record_horizon(session, horizon):
        horizons.append(horizon)
        return load_entries(session, horizon)

    monkeypatch.setattr(serve, "load_feed_entries", record_horizon)

    def check(clock: datetime, *, entries: int) -> None:
        horizons.clear()
        with TestClient(serve.build_app(s, clock=lambda: clock)) as client:
            page = client.get("/v1/feed/all/changes/2026-11-26T09.json")
            assert set(horizons) == {clock - timedelta(days=s.feed_config().retention_days)}
            if entries:
                assert page.status_code == 200, (clock, page.text)
                assert json.loads(page.content) == published, clock
            else:
                assert page.status_code == 410, (clock, page.text)
            head = client.get("/v1/feed/all/changes")
            assert head.status_code == 200, (clock, head.text)
            assert len(head.json()["entries"]) == entries, (clock, head.text)

    check(T1 + timedelta(days=2), entries=5)  # 28/11: el 26 no es «hoy» ni «ayer», en los 30 días
    check(T1 + timedelta(days=29), entries=5)  # 25/12: 29 días, aún dentro de la retención


@pytest.mark.db
def test_api_paths_read_the_injected_clock(fresh_db_url, tmp_path):
    """Día, página y resumen con tres relojes; `latest` es el documento guardado."""
    from vs.api.serve import build_app

    s = settings(tmp_path, fresh_db_url)
    assert ingest.run(s, transport=transport(1), clock=lambda: T1) == 0
    assert ingest.run(s, transport=transport(2), clock=lambda: T2) == 0  # dos alertas A
    assert publish.run(s, clock=lambda: T1 + timedelta(minutes=30)) == 0
    assert daily.run(s, ["2026-11-26"]) == 0
    day = "/v1/days/2026-11-26/flow.json"
    sealed = "/v1/feed/all/changes/2026-11-26T09.json"
    digest = "/v1/digest/2026-11-26.json"
    latest = "/v1/feed/alerts/latest.json"
    paths = (day, sealed, digest, latest)

    def check(clock: datetime, *, served: tuple[str, ...]) -> None:
        with TestClient(build_app(settings(tmp_path, fresh_db_url), clock=lambda: clock)) as client:
            for path in paths:
                r = client.get(path)
                if path in served:
                    assert r.status_code == 200, (clock, path, r.text)
                    if path in (day, sealed):
                        assert client.get(path + ".jws").status_code == 200, (clock, path)
                else:
                    assert r.status_code == 404, (clock, path, r.status_code)
            if latest in served:
                doc = client.get(latest).json()
                assert doc["alerts"], doc
                # Es el documento que guardó `publish`, no uno recalculado al consultarlo.
                assert doc["generated_at"] == "2026-11-26T09:30:00Z", doc

    # 26/11 09:00: el 26 es «hoy». El resumen y la hora 09 aún no están cerrados.
    check(T1, served=(day, latest))
    # 27/11 09:00: el 26 es «ayer», dentro de la retención del índice, y ya está sellado.
    check(T1 + timedelta(days=1), served=(day, sealed, digest, latest))
    # 28/11 09:00: el 26 ya no es el día en curso ni el anterior, pero sigue dentro de los 30 días
    # de retención del índice, de la página sellada y del resumen del día.
    check(T1 + timedelta(days=2), served=(sealed, digest, latest))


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


def test_build_app_wires_access_config_into_the_api(tmp_path, fresh_db_url):
    """R10: la configuración de Access del entorno llega a la API real, no solo a `AccessConfig`.

    Sin este cableado el flag existía pero la API construía siempre `AccessConfig()` por defecto.
    """
    from vs.api.serve import build_app

    on = {
        "VS_ACCESS_TEAM_DOMAIN": "https://equipo.example.invalid",
        "VS_ACCESS_AUDIENCE": "aud0example",
        "VS_ACCESS_REQUIRE_ON_READ": "true",
    }
    with TestClient(build_app(settings(tmp_path, fresh_db_url), env=on)) as client:
        for path in (
            "/v1/feed/alerts/latest.json",
            "/v1/feed/alerts/changes",
            "/v1/vulns/VS-CVE-2026-0001.json",
            "/v1/metrics/daily.json",
            "/v1/metrics/cost.json",
        ):
            assert client.get(path).status_code == 401, path
        assert client.get("/healthz").status_code == 200
        assert client.get("/.well-known/vuln-sentinel/keys.json").status_code != 401
    with TestClient(build_app(settings(tmp_path, fresh_db_url), env={})) as client:
        assert client.get("/v1/feed/alerts/latest.json").status_code != 401
