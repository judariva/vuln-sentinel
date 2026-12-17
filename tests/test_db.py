"""Migraciones y consultas de métricas contra PostgreSQL real (marca `db`).

Se ejecutan si existe `VS_TEST_DATABASE_URL` y se saltan si no. Nunca tocan la base de datos de
esa URL: crean una base de datos desechable al lado, trabajan en ella y la borran al terminar.

En local:
    docker run -d --rm --name vs-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:17
    VS_TEST_DATABASE_URL=postgresql://postgres:test@localhost:55432/postgres uv run pytest -m db
    docker stop vs-pg-test
"""

import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

from tests.test_metrics_sql import queries
from vs.model import metadata
from vs.model.migrate import downgrade, normalize_url, upgrade
from vs.sources.base import Entity

URL = os.environ.get("VS_TEST_DATABASE_URL")

pytestmark = [
    pytest.mark.db,
    pytest.mark.skipif(not URL, reason="sin VS_TEST_DATABASE_URL"),
]

ENUM_TYPES = {"alert_level", "impact_class", "run_status", "license_class"}
DAY = date(2026, 11, 18)
ROOT = Path(__file__).resolve().parents[1]


def _at(hour: int, minute: int = 0, day: date = DAY) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC)


@pytest.fixture(scope="module")
def db_url():
    admin_url = make_url(normalize_url(URL))
    name = f"vs_test_{uuid.uuid4().hex[:12]}"
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = admin_url.set(database=name).render_as_string(hide_password=False)
    try:
        yield url
    finally:
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


@pytest.fixture
def migrated(db_url):
    upgrade(db_url)
    engine = create_engine(db_url)
    try:
        yield engine
    finally:
        engine.dispose()
        downgrade(db_url)


def _enum_types(conn) -> set[str]:
    rows = conn.execute(text("SELECT typname FROM pg_type WHERE typtype = 'e'"))
    return {r[0] for r in rows}


def _user_tables(conn) -> set[str]:
    return set(inspect(conn).get_table_names()) - {"alembic_version"}


def test_upgrade_and_downgrade(db_url):
    upgrade(db_url)
    engine = create_engine(db_url)
    try:
        with engine.connect() as conn:
            assert _user_tables(conn) == set(metadata.tables)
            assert _enum_types(conn) >= ENUM_TYPES
        downgrade(db_url)
        with engine.connect() as conn:
            assert _user_tables(conn) == set()
            assert not (ENUM_TYPES & _enum_types(conn))
        # Y se puede volver a subir sobre una base limpia.
        upgrade(db_url)
        downgrade(db_url)
    finally:
        engine.dispose()


def test_migration_matches_model(migrated):
    """La migración y el modelo no divergen: autogenerate no encuentra diferencias."""
    with migrated.connect() as conn:
        ctx = MigrationContext.configure(conn, opts={"compare_type": True})
        diff = compare_metadata(ctx, metadata)
    assert diff == [], diff


def test_migration_0005_adds_types_without_touching_old_rows(db_url):
    """0005 (VS-API-5B) es aditiva: una fila de 0004 se queda con su `type` y `types` NULL; sin la
    columna, la consulta de una API anterior sigue funcionando; y la vuelta atrás no pierde `type`.
    """
    upgrade(db_url, "0004")
    engine = create_engine(db_url)
    old_read = "SELECT feed, modified, id, level, type, sha256 FROM feed_change ORDER BY modified"
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO feed_change (feed, modified, id, level, type, sha256)"
                    " VALUES ('all', :m, 'VS-CVE-2099-0001', 'C', 'new', :s)"
                ),
                {"m": _at(9), "s": "0" * 64},
            )
        upgrade(db_url)
        with engine.begin() as conn:
            assert conn.execute(text("SELECT type, types FROM feed_change")).one() == ("new", None)
            conn.execute(
                text(
                    "INSERT INTO feed_change (feed, modified, id, level, type, types, sha256)"
                    " VALUES ('all', :m, 'VS-CVE-2099-0001', 'A', 'level_up', :t, :s)"
                ),
                {"m": _at(10), "t": ["level_up", "kev_added"], "s": "0" * 64},
            )
            assert [r.type for r in conn.execute(text(old_read))] == ["new", "level_up"]
        downgrade(db_url, "0004")
        with engine.begin() as conn:
            assert [r.type for r in conn.execute(text(old_read))] == ["new", "level_up"]
    finally:
        engine.dispose()
        downgrade(db_url)


def _seed_source(conn) -> None:
    conn.execute(
        text(
            "INSERT INTO source (name, freshness_threshold, license_class)"
            " VALUES ('cvelist', interval '1 hour', 'open'), ('kev', interval '1 hour', 'open')"
        )
    )


@pytest.mark.parametrize(
    ("license_class", "licensee", "ok"),
    [
        ("open", None, True),
        ("restricted", "lic-1", True),
        ("open", "lic-1", False),
        ("restricted", None, False),
    ],
)
def test_license_check(migrated, license_class, licensee, ok):
    """ADR-0022: el CHECK de licencia vive en la base de datos, no solo en el código."""
    sql = text(
        "INSERT INTO source (name, freshness_threshold, license_class, licensee)"
        " VALUES ('x', interval '1 hour', :lc, :licensee)"
    )
    with migrated.connect() as conn:
        if ok:
            conn.execute(sql, {"lc": license_class, "licensee": licensee})
        else:
            with pytest.raises(IntegrityError, match="source_license_ck"):
                conn.execute(sql, {"lc": license_class, "licensee": licensee})
        conn.rollback()


def test_donation_amount_must_be_positive(migrated):
    with migrated.connect() as conn, pytest.raises(IntegrityError):
        conn.execute(
            text(
                "INSERT INTO donation_received"
                " (channel, amount_sats, received_at, observed_at, external_ref)"
                " VALUES ('onchain', 0, now(), now(), 'ref-0')"
            )
        )


def test_inherited_levels_sweep(migrated):
    """VS-RULES-2: A con su última evaluación en `none`, separadas por `computed_level`."""
    from sqlalchemy.orm import Session

    from vs.store import inherited_levels

    cases = [
        # cve, nivel publicado, [(hora, elegible, result_level, computed_level)]
        ("CVE-2099-0101", "A", [(8, True, "A", "A"), (9, False, "none", "A")]),  # kept
        ("CVE-2099-0102", "A", [(8, True, "A", "A"), (9, False, "none", "C")]),  # below
        ("CVE-2099-0103", "A", [(9, False, "none", None)]),  # anterior a 0004
        ("CVE-2099-0104", "A", [(8, False, "none", "A"), (9, True, "A", "A")]),  # última en A
        ("CVE-2099-0105", "B", [(9, False, "none", "B")]),  # no es A
    ]
    with migrated.begin() as conn:
        _seed_source(conn)
        for cve, level, evs in cases:
            conn.execute(
                text(
                    "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                    " observed_at, baseline, source, license_class)"
                    " VALUES (:cve, 'rce', :at, :at, false, 'cvelist', 'open')"
                ),
                {"cve": cve, "at": _at(7)},
            )
            conn.execute(
                text(
                    "INSERT INTO alert (alert_id, cve_id, level, reason, status,"
                    " first_published_at, modified_at)"
                    " VALUES (:id, :cve, :level, '{test}', 'published', :at, :at)"
                ),
                {"id": f"VS-{cve}", "cve": cve, "level": level, "at": _at(8)},
            )
            for hour, eligible, result, computed in evs:
                conn.execute(
                    text(
                        "INSERT INTO rule_evaluation (cve_id, evaluated_at, eligible, exposed,"
                        " impact_class, result_level, rules_version, computed_level)"
                        " VALUES (:cve, :at, :eligible, false, 'rce', :result, '2', :computed)"
                    ),
                    {
                        "cve": cve,
                        "at": _at(hour),
                        "eligible": eligible,
                        "result": result,
                        "computed": computed,
                    },
                )
    with Session(migrated) as session:
        found = inherited_levels(session)
        assert [(f.cve_id, f.kind) for f in found] == [
            ("CVE-2099-0101", "kept"),
            ("CVE-2099-0102", "below"),
            ("CVE-2099-0103", "unknown"),
        ]
        assert [f.cve_id for f in inherited_levels(session, ["A", "B"])][-1] == "CVE-2099-0105"


def _seed_metrics(conn) -> None:
    """Datos sintéticos (CVE ficticias) para el día DAY."""
    _seed_source(conn)
    vulns = [
        # cve_id, baseline, observed_at
        ("CVE-2099-0001", False, _at(8)),
        ("CVE-2099-0002", False, _at(8, 30)),
        ("CVE-2099-0003", True, _at(1)),  # carga inicial: no cuenta como ingerida
        ("CVE-2099-0004", False, _at(7)),
    ]
    for cve, baseline, observed in vulns:
        conn.execute(
            text(
                "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                " observed_at, baseline, source, license_class)"
                " VALUES (:cve, 'rce', :pub, :obs, :baseline, 'cvelist', 'open')"
            ),
            {
                "cve": cve,
                "pub": observed - timedelta(hours=2),
                "obs": observed,
                "baseline": baseline,
            },
        )
    for cve in ("CVE-2099-0001", "CVE-2099-0004"):
        conn.execute(
            text(
                "INSERT INTO affected_product (cve_id, vendor, product, range_source, category,"
                " source_published_at, observed_at, source, license_class)"
                " VALUES (:cve, 'acme', 'webd', 'cna', 'web_server', :at, :at, 'cvelist', 'open')"
            ),
            {"cve": cve, "at": _at(8)},
        )
    signal_ids = {}
    for key, cve, kind, published, observed in [
        ("exploit1", "CVE-2099-0001", "exploit", _at(8, 45), _at(8, 50)),
        ("kev1", "CVE-2099-0001", "kev_cisa", None, _at(12)),
        ("kev4", "CVE-2099-0004", "kev_cisa", None, _at(13)),
    ]:
        signal_ids[key] = conn.execute(
            text(
                "INSERT INTO signal (cve_id, kind, value, source, source_published_at,"
                " observed_at, license_class)"
                " VALUES (:cve, :kind, '{}', 'kev', :pub, :obs, 'open') RETURNING id"
            ),
            {"cve": cve, "kind": kind, "pub": published, "obs": observed},
        ).scalar_one()
    for cve, at, eligible, exposed, impact, level in [
        ("CVE-2099-0001", _at(8, 5), True, True, "rce", "none"),
        ("CVE-2099-0001", _at(9), True, True, "rce", "B"),  # la elegible más alta cuenta
        ("CVE-2099-0002", _at(8, 35), True, False, "other", "none"),
        ("CVE-2099-0004", _at(7, 5), False, True, "rce", "none"),
        # VS-RULES-1: la alta en KEV (13:00) la hace elegible y A; el EPSS de las 14:00 la vuelve
        # a evaluar, no es elegible y da `none`. Cuenta la de las 13:00, no la última.
        ("CVE-2099-0004", _at(13), True, True, "rce", "A"),
        ("CVE-2099-0004", _at(14), False, True, "rce", "none"),
    ]:
        conn.execute(
            text(
                "INSERT INTO rule_evaluation (cve_id, evaluated_at, eligible, exposed,"
                " impact_class, result_level, rules_version)"
                " VALUES (:cve, :at, :eligible, :exposed, :impact, :level, 'test')"
            ),
            {
                "cve": cve,
                "at": at,
                "eligible": eligible,
                "exposed": exposed,
                "impact": impact,
                "level": level,
            },
        )
    conn.execute(
        text(
            "INSERT INTO alert (alert_id, cve_id, level, reason, status, first_published_at,"
            " modified_at) VALUES ('VS-CVE-2099-0001', 'CVE-2099-0001', 'B', '{E1}',"
            " 'published', :first, :mod)"
        ),
        {"first": _at(9), "mod": _at(10)},
    )
    for level_from, level_to, signal, at in [
        ("none", "C", None, _at(9)),
        ("C", "B", signal_ids["exploit1"], _at(10)),
    ]:
        conn.execute(
            text(
                "INSERT INTO alert_level_history (alert_id, level_from, level_to, reason,"
                " trigger_signal_id, decided_by, at)"
                " VALUES ('VS-CVE-2099-0001', :f, :t, '{test}', :sig, 'rules', :at)"
            ),
            {"f": level_from, "t": level_to, "sig": signal, "at": at},
        )
    conn.execute(
        text(
            "INSERT INTO ai_call (alert_id, kind, model, proposed_level, final_level, tokens_in,"
            " tokens_out, cost_usd, blocked_downgrade, at, license_class)"
            " VALUES ('VS-CVE-2099-0001', 'agent', 'test-model', 'none', 'B', 100, 50, 0.01,"
            " true, :at, 'open')"
        ),
        {"at": _at(9, 30)},
    )
    conn.execute(
        text(
            "INSERT INTO cost_daily (day, provider, service, amount_eur, observed_at) VALUES"
            " ('2026-11-01', 'azure', 'postgres', 10.5, now()),"
            " ('2026-11-02', 'cloudflare', '', 1.25, now()),"
            " ('2026-10-31', 'azure', 'postgres', 99, now())"
        )
    )
    conn.execute(
        text(
            "INSERT INTO donation_received (channel, amount_sats, received_at, observed_at,"
            " external_ref) VALUES ('onchain', 21000, :at, :at, 'txid-ficticio')"
        ),
        {"at": _at(15)},
    )


def _seed_flow_vs_funnel(conn) -> None:
    """Tres CVE del día DAY: una de carga inicial, una con el nivel B de ayer y una A de hoy."""
    _seed_source(conn)
    run_id = conn.execute(
        text(
            "INSERT INTO source_run (source, started_at, finished_at, status)"
            " VALUES ('cvelist', :at, :at, 'ok') RETURNING id"
        ),
        {"at": _at(6)},
    ).scalar_one()
    yesterday = DAY - timedelta(days=1)
    for cve, baseline, observed in [
        ("CVE-2099-0201", True, _at(6)),  # carga inicial de hoy
        ("CVE-2099-0202", False, _at(9, day=yesterday)),  # llegó ayer, ya en B
        ("CVE-2099-0203", False, _at(7)),  # nueva de hoy
    ]:
        conn.execute(
            text(
                "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                " observed_at, baseline, source, license_class)"
                " VALUES (:cve, 'rce', :obs, :obs, :baseline, 'cvelist', 'open')"
            ),
            {"cve": cve, "obs": observed, "baseline": baseline},
        )
        # Un hecho nuevo guardado hoy en cada una: eso es lo que mete la CVE en `flow`.
        conn.execute(
            text(
                "INSERT INTO fact_seen (source, fact_key, cve_id, run_id, baseline,"
                " first_observed_at, stored) VALUES ('cvelist', :key, :cve, :run, :baseline,"
                " :at, true)"
            ),
            {"key": f"k-{cve}", "cve": cve, "run": run_id, "baseline": baseline, "at": _at(6, 5)},
        )
    for cve, eligible, level in [
        ("CVE-2099-0201", False, "none"),
        ("CVE-2099-0202", False, "none"),  # el hecho de hoy no sube nada
        ("CVE-2099-0203", True, "A"),
    ]:
        conn.execute(
            text(
                "INSERT INTO rule_evaluation (cve_id, evaluated_at, eligible, exposed,"
                " impact_class, result_level, rules_version)"
                " VALUES (:cve, :at, :eligible, true, 'rce', :level, 'test')"
            ),
            {"cve": cve, "at": _at(8), "eligible": eligible, "level": level},
        )
    for cve, level, at in [
        ("CVE-2099-0202", "B", _at(10, day=yesterday)),
        ("CVE-2099-0203", "A", _at(8)),
    ]:
        conn.execute(
            text(
                "INSERT INTO alert (alert_id, cve_id, level, reason, status, first_published_at,"
                " modified_at) VALUES (:id, :cve, :level, '{test}', 'published', :at, :at)"
            ),
            {"id": f"VS-{cve}", "cve": cve, "level": level, "at": at},
        )


def test_flow_and_funnel_differ_by_baseline_and_yesterday_level(migrated):
    """`flow.json` y el embudo cuentan cosas distintas, y la diferencia es la documentada.

    `docs/feed/today-flow-1.x.md`, «Los números del día»: `counts.ingested` de `flow` cuenta las
    CVE con un hecho nuevo guardado hoy (también las de carga inicial y las que llegaron otro
    día); `funnel.ingested` solo las vulnerabilidades observadas hoy que no son de carga inicial.
    `discard_counts.alerted` usa el nivel final guardado; `funnel.alerted`, la evaluación de hoy.
    """
    from sqlalchemy.orm import Session

    from vs.feed.today import DayInputs, build_today_flow, day_bounds
    from vs.store import load_day

    with migrated.connect() as conn:
        _seed_flow_vs_funnel(conn)
        start, end = day_bounds(DAY)
        with Session(bind=conn) as session:
            rows = load_day(session, start, end)
        flow = build_today_flow(DayInputs(day=DAY, generated_at=_at(12), cves=rows.cves))
        funnel = conn.execute(text(queries()["funnel_daily"]), {"day": DAY}).mappings().one()
        conn.rollback()

    by_id = {c["id"]: c for c in flow["cves"]}
    assert by_id["VS-CVE-2099-0201"]["discard_reason"] == "not_eligible_baseline"
    assert by_id["VS-CVE-2099-0202"]["level_final"] == "B"
    assert by_id["VS-CVE-2099-0202"]["discard_reason"] == "alerted"

    # Ingeridas: flow 3, embudo 1. La diferencia es la de carga inicial (0201) y la de ayer (0202).
    assert flow["counts"]["ingested"] == 3
    assert funnel["ingested"] == 1
    # Avisos: flow 2 (A de hoy y B de ayer), embudo 1 (solo la A evaluada hoy).
    assert flow["discard_counts"]["alerted"] == 2
    assert funnel["level_a"] + funnel["level_b"] + funnel["level_c"] == 1
    # Los totales internos de flow cuadran entre sí: es lo que usa el portal.
    assert sum(flow["discard_counts"].values()) == flow["counts"]["ingested"]
    assert flow["counts"]["A"] + flow["counts"]["B"] + flow["counts"]["C"] == 2


def _seed_kev_coherence(conn) -> None:
    """V10: cuatro CVE con alta en KEV el día DAY y una con KEV de carga inicial."""
    _seed_source(conn)
    before = DAY - timedelta(days=3)
    for cve, kev_baseline, kev_at, date_added, a_at in [
        ("CVE-2099-0301", False, _at(12), "2026-11-18", _at(9, day=before)),  # A 3 días antes
        ("CVE-2099-0302", False, _at(12), "2026-11-17", _at(13)),  # KEV con fecha de ayer
        ("CVE-2099-0303", False, _at(12), "2026-11-18", None),  # no sale A
        ("CVE-2099-0304", False, _at(12), "2026-11-18", _at(9, day=DAY + timedelta(days=1))),
        ("CVE-2099-0305", True, _at(12), "2026-11-18", _at(13)),  # carga inicial: fuera
    ]:
        conn.execute(
            text(
                "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                " observed_at, baseline, source, license_class)"
                " VALUES (:cve, 'rce', :at, :at, false, 'cvelist', 'open')"
            ),
            {"cve": cve, "at": _at(1, day=before)},
        )
        conn.execute(
            text(
                "INSERT INTO signal (cve_id, kind, value, source, source_published_at,"
                " observed_at, baseline, license_class)"
                " VALUES (:cve, 'kev_cisa', CAST(:value AS jsonb), 'kev', NULL, :at, :baseline,"
                " 'open')"
            ),
            {
                "cve": cve,
                "value": json.dumps({"date_added": date_added}),
                "at": kev_at,
                "baseline": kev_baseline,
            },
        )
        if a_at is None:
            continue
        conn.execute(
            text(
                "INSERT INTO alert (alert_id, cve_id, level, reason, status, first_published_at,"
                " modified_at) VALUES (:id, :cve, 'A', '{test}', 'published', :at, :at)"
            ),
            {"id": f"VS-{cve}", "cve": cve, "at": a_at},
        )
        conn.execute(
            text(
                "INSERT INTO alert_level_history (alert_id, level_from, level_to, reason,"
                " decided_by, at) VALUES (:id, 'none', 'A', '{test}', 'rules', :at)"
            ),
            {"id": f"VS-{cve}", "at": a_at},
        )


def test_kev_coherence_queries_and_lead(migrated):
    """V10 contra PostgreSQL: altas de KEV del día, su primera A y la ventaja en días."""
    from vs.metrics.daily import KEV_LEAD_DAYS, KEV_LEAD_P50, KEV_NOT_A_CVE, kev_coherence

    q = queries()
    with migrated.connect() as conn:
        _seed_kev_coherence(conn)
        kev = [
            (r["cve_id"], r["date_added"], r["first_a_at"])
            for r in conn.execute(text(q["kev_coherence_kev"]), {"day": DAY}).mappings()
        ]
        conn.rollback()

    assert [c for c, _d, _a in kev] == [
        "CVE-2099-0301",
        "CVE-2099-0302",
        "CVE-2099-0303",
        "CVE-2099-0304",  # su A es de mañana: hoy todavía no salió A
    ]
    rows = {(r.metric, r.dimension): r.value for r in kev_coherence(DAY, 0, 0, kev)}
    assert rows[(KEV_LEAD_DAYS, "CVE-2099-0301")] == 3.0
    assert rows[(KEV_LEAD_DAYS, "CVE-2099-0302")] == -1.0
    assert {d for (m, d) in rows if m == KEV_NOT_A_CVE} == {"CVE-2099-0303", "CVE-2099-0304"}
    assert rows[(KEV_LEAD_P50, "")] == 1.0


def test_metric_queries_run_against_migrated_schema(migrated):
    """Las consultas de docs/metrics/queries.sql se ejecutan y dan lo esperado (R5)."""
    with migrated.connect() as conn:
        _seed_metrics(conn)
        results = {
            name: conn.execute(text(sql), {"day": DAY}).mappings().all()
            for name, sql in queries().items()
        }
        conn.rollback()

    funnel = results["funnel_daily"][0]
    assert dict(funnel) == {
        "ingested": 3,
        "eligible": 3,
        "candidates": 2,
        "level_a": 1,
        "level_b": 1,
        "level_c": 0,
    }
    # Las mismas CVE que cuenta el embudo, con su nivel (desglose de VS-API-2).
    alerted = [(r["cve_id"], r["level"]) for r in results["alerted_cves"]]
    assert sorted(lv for _c, lv in alerted) == ["A", "B"]
    assert len(alerted) == funnel["level_a"] + funnel["level_b"] + funnel["level_c"]

    detection = {r["level"]: r for r in results["detection_time_by_level"]}
    assert set(detection) == {"C", "B"}
    # C: 09:00 menos la publicación de la CVE (06:00) = 3 h. B: 10:00 menos la señal (08:45).
    assert detection["C"]["p50_seconds"] == 3 * 3600
    assert detection["B"]["p50_seconds"] == 75 * 60

    lead = results["lead_over_kev"]
    assert [r["cve_id"] for r in lead] == ["CVE-2099-0001"]
    assert float(lead[0]["lead_hours"]) == 3.0  # KEV 12:00, primera B/C 09:00

    assert [r["cve_id"] for r in results["misses"]] == ["CVE-2099-0004"]
    # N de V7 (`misses.eligible`): las mismas altas de KEV, con o sin alerta B o A previa.
    assert [r["cve_id"] for r in results["misses_eligible"]] == ["CVE-2099-0001", "CVE-2099-0004"]

    # V10: la única A del día (0004) está en KEV. Las dos altas de KEV del día no tienen A en el
    # historial (0001 llegó a B) y sus señales no traen `date_added`.
    assert dict(results["kev_coherence_a"][0]) == {"a_total": 1, "a_in_kev": 1}
    kev = [(r["cve_id"], r["date_added"], r["first_a_at"]) for r in results["kev_coherence_kev"]]
    assert kev == [("CVE-2099-0001", None, None), ("CVE-2099-0004", None, None)]

    cost = results["cost_vs_donations_monthly"]
    assert len(cost) == 1
    assert float(cost[0]["cost_eur"]) == 11.75
    assert cost[0]["received_sats"] == 21000
    assert cost[0]["donations"] == 1

    assert results["ai_blocked_downgrades"][0]["blocked"] == 1


# -- R2: sustitución atómica de AffectedProduct en fuentes que emiten retiradas ------------------


_S = Entity  # alias corto


def test_withdrawn_advisory_replaces_affected_products_atomically(migrated):
    """R2: al retirar un aviso GHSA (y otro OSV), desaparecen solo sus rangos;
    repetir la retirada no crea cambio; un rango de otra fuente permanece."""
    from sqlalchemy.orm import Session

    from vs.feed.rights import PUBLIC
    from vs.instance import load_instance
    from vs.rules.lists import EMPTY_LISTS
    from vs.sources.base import LicenseClass, Record
    from vs.sources.run import RunStatus, SourceRunResult
    from vs.store import Ingestor, IngestStats

    inst = load_instance(ROOT / "config" / "instance.public.yaml")
    with migrated.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO source (name, freshness_threshold, license_class)"
                " VALUES ('cvelist', interval '1 hour', 'open'),"
                " ('ghsa', interval '1 hour', 'open'),"
                " ('osv', interval '1 hour', 'open')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                " observed_at, baseline, source, license_class)"
                " VALUES (:cve, 'rce', :at, :at, false, 'cvelist', 'open')"
            ),
            {"cve": "CVE-2099-R201", "at": _at(8)},
        )
        conn.execute(
            text(
                "INSERT INTO vulnerability (cve_id, impact_class, source_published_at,"
                " observed_at, baseline, source, license_class)"
                " VALUES (:cve, 'rce', :at, :at, false, 'cvelist', 'open')"
            ),
            {"cve": "CVE-2099-R202", "at": _at(8)},
        )
    ingestor = Ingestor(
        migrated,
        instance=inst,
        audience=PUBLIC,
        lists=EMPTY_LISTS,
    )

    def _affected(source, cve_id, range_source, ranges):
        return Record(
            source=source,
            cve_id=cve_id,
            kind="affected_product",
            license_class=LicenseClass.OPEN,
            entity=Entity.AFFECTED_PRODUCT,
            value={
                "vendor": None,
                "product": "test-pkg",
                "cpe": None,
                "purl": None,
                "ecosystem": "npm",
                "ranges": ranges,
                "range_source": range_source,
            },
            observed_at=_at(9),
            source_published_at=_at(8),
        )

    # 1. Publicar rangos de GHSA, OSV y cvelist
    ghsa_rec = _affected("ghsa", "CVE-2099-R201", "ghsa:GHSA-0001", [{"type": "ghsa", "v": "<1.0"}])
    osv_rec = _affected("osv", "CVE-2099-R202", "osv:OSV-0001", [{"type": "semver", "v": "<2.0"}])
    cve_rec = _affected("cvelist", "CVE-2099-R201", "cna:acme", [{"type": "cve5", "v": "1.0"}])

    run1 = SourceRunResult("ghsa", _at(9), _at(9), RunStatus.OK, records=(ghsa_rec,))
    run2 = SourceRunResult("osv", _at(9), _at(9), RunStatus.OK, records=(osv_rec,))
    run3 = SourceRunResult("cvelist", _at(9), _at(9), RunStatus.OK, records=(cve_rec,))

    with Session(migrated) as session, session.begin():
        for run in (run1, run2, run3):
            ingestor._ingest(
                session,
                run,
                ingestor._insert_run(session, run),
                list(run.records),
                IngestStats(),
            )

    with Session(migrated) as session:
        rows = session.execute(
            text(
                "SELECT source, range_source, ranges FROM affected_product"
                " WHERE cve_id IN ('CVE-2099-R201', 'CVE-2099-R202')"
                " ORDER BY source, range_source"
            )
        ).all()
    assert len(rows) == 3
    sources = {(r.source, r.range_source) for r in rows}
    assert sources == {("cvelist", "cna:acme"), ("ghsa", "ghsa:GHSA-0001"), ("osv", "osv:OSV-0001")}

    # 2. Retirar GHSA-0001 (ranges vacío)
    ghsa_withdrawn = _affected("ghsa", "CVE-2099-R201", "ghsa:GHSA-0001", [])
    run4 = SourceRunResult("ghsa", _at(10), _at(10), RunStatus.OK, records=(ghsa_withdrawn,))
    with Session(migrated) as session, session.begin():
        ingestor._ingest(
            session,
            run4,
            ingestor._insert_run(session, run4),
            [ghsa_withdrawn],
            IngestStats(),
        )

    with Session(migrated) as session:
        rows2 = session.execute(
            text(
                "SELECT source, range_source, ranges FROM affected_product"
                " WHERE cve_id IN ('CVE-2099-R201', 'CVE-2099-R202')"
                " ORDER BY source, range_source"
            )
        ).all()
    assert len(rows2) == 2
    sources2 = {(r.source, r.range_source) for r in rows2}
    assert sources2 == {("cvelist", "cna:acme"), ("osv", "osv:OSV-0001")}, (
        "GHSA retirado debe desaparecer; cvelist y OSV permanecen"
    )

    # 3. Repetir retirada: sin cambios
    run5 = SourceRunResult("ghsa", _at(11), _at(11), RunStatus.OK, records=(ghsa_withdrawn,))
    with Session(migrated) as session, session.begin():
        ingestor._ingest(
            session,
            run5,
            ingestor._insert_run(session, run5),
            [ghsa_withdrawn],
            IngestStats(),
        )

    with Session(migrated) as session:
        rows3 = session.execute(
            text(
                "SELECT source, range_source, ranges FROM affected_product"
                " WHERE cve_id IN ('CVE-2099-R201', 'CVE-2099-R202')"
                " ORDER BY source, range_source"
            )
        ).all()
    assert len(rows3) == 2
    sources3 = {(r.source, r.range_source) for r in rows3}
    assert sources3 == {("cvelist", "cna:acme"), ("osv", "osv:OSV-0001")}


# -- R3: deduplicación contra la revisión vigente ----------------------------------------------


def test_vulnerability_dedup_against_current_value_not_historical_fingerprint(migrated):
    """R3: mismo CVE sin disputed, con disputed, otra vez sin → la BD refleja la
    última; repetir la última no crea cambio."""
    from sqlalchemy.orm import Session

    from vs.feed.rights import PUBLIC
    from vs.instance import load_instance
    from vs.rules.lists import EMPTY_LISTS
    from vs.sources.base import LicenseClass, Record
    from vs.sources.run import RunStatus, SourceRunResult
    from vs.store import Ingestor, IngestStats, fact_key

    inst = load_instance(ROOT / "config" / "instance.public.yaml")
    ingestor = Ingestor(
        migrated,
        instance=inst,
        audience=PUBLIC,
        lists=EMPTY_LISTS,
    )

    with migrated.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO source (name, freshness_threshold, license_class)"
                " VALUES ('cvelist', interval '1 hour', 'open')"
            )
        )

    def _vuln(cve_id, disputed, observed_at=None):
        return Record(
            source="cvelist",
            cve_id=cve_id,
            kind="vulnerability",
            license_class=LicenseClass.OPEN,
            entity=Entity.VULNERABILITY,
            value={
                "cna": "test",
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
                "cvss_source": "cna",
                "cwe": ["CWE-123"],
                "vendor": "acme",
                "product": "test",
                "disputed": disputed,
                "withdrawn_at": None,
            },
            observed_at=_at(9),
            source_published_at=_at(8),
        )

    cve_id = "CVE-2099-R301"
    now = _at(9)

    # 1. Sin disputed
    rec_no_disp = _vuln(cve_id, False)
    run1 = SourceRunResult("cvelist", now, now, RunStatus.OK, records=(rec_no_disp,))
    with Session(migrated) as session, session.begin():
        ingestor._ingest(
            session,
            run1,
            ingestor._insert_run(session, run1),
            [rec_no_disp],
            IngestStats(),
        )

    with Session(migrated) as session:
        row = session.execute(
            text("SELECT disputed FROM vulnerability WHERE cve_id = :cve"), {"cve": cve_id}
        ).scalar()
    assert row is False

    key_no_disp = fact_key(rec_no_disp)

    # 2. Con disputed (A→B)
    rec_disp = _vuln(cve_id, True)
    run2 = SourceRunResult("cvelist", _at(10), _at(10), RunStatus.OK, records=(rec_disp,))
    with Session(migrated) as session, session.begin():
        stats2 = IngestStats()
        ingestor._ingest(session, run2, ingestor._insert_run(session, run2), [rec_disp], stats2)

    with Session(migrated) as session:
        row = session.execute(
            text("SELECT disputed FROM vulnerability WHERE cve_id = :cve"), {"cve": cve_id}
        ).scalar()
    assert row is True

    # 3. Sin disputed otra vez (B→A, misma huella que el paso 1)
    rec_no_disp2 = _vuln(cve_id, False)
    assert fact_key(rec_no_disp2) == key_no_disp  # misma huella que el paso 1
    run3 = SourceRunResult("cvelist", _at(11), _at(11), RunStatus.OK, records=(rec_no_disp2,))
    with Session(migrated) as session, session.begin():
        stats3 = IngestStats()
        ingestor._ingest(session, run3, ingestor._insert_run(session, run3), [rec_no_disp2], stats3)
        # No debe ser duplicado: el valor vigente (disputed=True) difiere de la huella.
        assert stats3.duplicates == 0
        assert stats3.stored == 1

    with Session(migrated) as session:
        row = session.execute(
            text("SELECT disputed FROM vulnerability WHERE cve_id = :cve"), {"cve": cve_id}
        ).scalar()
    assert row is False  # vuelve a sin disputed

    # 4. Repetir sin disputed: idempotente
    run4 = SourceRunResult("cvelist", _at(12), _at(12), RunStatus.OK, records=(rec_no_disp2,))
    with Session(migrated) as session, session.begin():
        stats4 = IngestStats()
        ingestor._ingest(session, run4, ingestor._insert_run(session, run4), [rec_no_disp2], stats4)
        assert stats4.duplicates == 1
        assert stats4.stored == 0


def test_repeating_current_revision_is_duplicate_for_vulnerability_and_products(migrated):
    """R3: repetir el valor vigente (CVE y su producto en el mismo lote) no guarda nada."""
    from sqlalchemy.orm import Session

    from vs.feed.rights import PUBLIC
    from vs.instance import load_instance
    from vs.rules.lists import EMPTY_LISTS
    from vs.sources.base import LicenseClass, Record
    from vs.sources.run import RunStatus, SourceRunResult
    from vs.store import Ingestor, IngestStats

    ingestor = Ingestor(
        migrated,
        instance=load_instance(ROOT / "config" / "instance.public.yaml"),
        audience=PUBLIC,
        lists=EMPTY_LISTS,
    )
    with migrated.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO source (name, freshness_threshold, license_class)"
                " VALUES ('cvelist', interval '1 hour', 'open')"
            )
        )
    cve_id = "CVE-2099-R302"
    vuln = Record(
        source="cvelist",
        cve_id=cve_id,
        kind="vulnerability",
        license_class=LicenseClass.OPEN,
        entity=Entity.VULNERABILITY,
        value={
            "cna": "test",
            "cvss_vector": None,
            "cvss_source": None,
            "cwe": ["CWE-79"],
            "vendor": "acme",
            "product": "widget",
            "disputed": False,
            "withdrawn_at": None,
        },
        observed_at=_at(9),
        source_published_at=_at(8),
    )
    product = Record(
        source="cvelist",
        cve_id=cve_id,
        kind="affected_product",
        license_class=LicenseClass.OPEN,
        entity=Entity.AFFECTED_PRODUCT,
        value={
            "vendor": "acme",
            "product": "widget",
            "cpe": None,
            "purl": None,
            "ecosystem": None,
            "ranges": [{"type": "cve5", "v": "1.0"}],
            "range_source": "cna:acme",
        },
        observed_at=_at(9),
        source_published_at=_at(8),
    )

    def ingest(hour: int) -> IngestStats:
        stats = IngestStats()
        run = SourceRunResult(
            "cvelist", _at(hour), _at(hour), RunStatus.OK, records=(vuln, product)
        )
        with Session(migrated) as session, session.begin():
            ingestor._ingest(
                session, run, ingestor._insert_run(session, run), [vuln, product], stats
            )
        return stats

    first = ingest(9)
    assert first.stored == 2
    again = ingest(10)
    assert (again.stored, again.duplicates) == (0, 2)
    with migrated.connect() as conn:
        n = conn.execute(
            text("SELECT count(*) FROM affected_product WHERE cve_id = :c"), {"c": cve_id}
        ).scalar()
    assert n == 1


def test_compute_day_publishes_misses_eligible_as_denominator(migrated):
    """`misses.eligible` (N de V7) sale siempre, también a 0, y nunca baja de `misses.count`."""
    from sqlalchemy.orm import Session

    from vs.metrics.daily import compute_day

    with migrated.connect() as conn:
        _seed_metrics(conn)
        with Session(bind=conn) as session:
            rows = {(r.metric, r.dimension): r.value for r in compute_day(session, DAY)}
            empty = {
                (r.metric, r.dimension): r.value
                for r in compute_day(session, DAY + timedelta(days=30))
            }
        conn.rollback()
    assert rows[("misses.count", "")] == 1.0
    assert rows[("misses.eligible", "")] == 2.0
    assert empty[("misses.count", "")] == 0.0
    assert empty[("misses.eligible", "")] == 0.0
