"""Persistencia EPSS: orden de señales, referencias del embudo y transacción completa."""

from dataclasses import replace
from datetime import timedelta

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError

from tests.fakes import FakeTransport, ok
from tests.test_ingest_memory import HEADER, NOW, _vuln, ingestor  # noqa: F401 - fixture
from tests.test_jobs import fresh_db_url  # noqa: F401 - fixture de ingestor
from vs.sources.base import LicenseClass, Record
from vs.sources.epss import DEFAULT_URL, EpssConnector
from vs.sources.run import RunStatus, SourceRunResult, run_source

A, B, C, OLD, UNKNOWN = [f"CVE-2026-{i}" for i in range(2000, 2005)]
SEED = NOW - timedelta(hours=1)
TABLES = (
    "vulnerability",
    "signal",
    "rule_evaluation",
    "alert",
    "alert_level_history",
    "fact_seen",
    "source_run",
)


@pytest.fixture
def scenario(ingestor):  # noqa: F811
    with ingestor.engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO source (name, freshness_threshold, license_class) "
                "VALUES ('epss', interval '1 day', 'open')"
            )
        )
    ingestor.batch_size = 3
    records = []
    for cve in (A, B, C, OLD):
        published = NOW - timedelta(days=180 if cve == OLD else 1)
        records.extend(
            (
                replace(_vuln(cve), baseline=True, observed_at=SEED, source_published_at=published),
                Record(
                    "osv",
                    cve,
                    "kev_cisa",
                    LicenseClass.OPEN,
                    value={},
                    baseline=True,
                    observed_at=SEED,
                ),
            )
        )
    seed = SourceRunResult("osv", SEED, SEED, RunStatus.OK, records=records)
    assert not ingestor.save(seed)[1].alerts
    samples = [
        (C, 0.1),
        (B, 0.2),
        (B, 0.2),
        (A, 0.3),
        (C, 0.4),
        (B, 0.2),
        (OLD, 0.5),
        (UNKNOWN, 0.6),
    ]
    body = HEADER + "".join(f"{cve},{score},0.9\n" for cve, score in samples)
    conn = EpssConnector(transport=FakeTransport({DEFAULT_URL: ok(body.encode())}))
    run = run_source(conn, baseline_completed_at=SEED, clock=lambda: NOW)
    assert run.status is RunStatus.OK
    return ingestor, run


def snapshot(engine):
    with engine.connect() as conn:
        return {
            t: conn.execute(text(f"SELECT * FROM {t} ORDER BY 1, 2")).all()  # noqa: S608
            for t in TABLES
        }


def test_epss_bulk_order_dedup_changes_and_triggers(scenario):
    store, run = scenario
    statements = []

    @event.listens_for(store.engine, "before_cursor_execute")
    def track(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    _, stats = store.save(run)
    assert (stats.stored, stats.duplicates, stats.evaluations) == (5, 1, 5)
    assert stats.alerts == [(B, "none", "A"), (C, "none", "A"), (A, "none", "A")]
    for table in ("signal", "rule_evaluation"):
        assert sum(s.startswith(f"INSERT INTO {table} ") for s in statements) == 3

    state = snapshot(store.engine)
    signals = [(r.cve_id, r.value["epss"]) for r in state["signal"] if r.source == "epss"]
    assert signals == [(C, 0.1), (B, 0.2), (A, 0.3), (C, 0.4), (OLD, 0.5)]
    signal_by_id = {s.id: (s.cve_id, s.value.get("epss")) for s in state["signal"]}
    evals = [e for e in state["rule_evaluation"] if e.evaluated_at == NOW]
    assert [(e.cve_id, signal_by_id.get(e.trigger_signal_id)) for e in evals] == [
        (B, (B, 0.2)),
        (C, (C, 0.1)),
        (A, (A, 0.3)),
        (C, (C, 0.4)),
        (OLD, None),
    ]
    assert evals[-1].trigger_signal_id is None
    assert [
        (h.alert_id, h.level_from, h.level_to, signal_by_id[h.trigger_signal_id])
        for h in state["alert_level_history"]
    ] == [(f"VS-{c}", "none", "A", (c, score)) for c, score in [(B, 0.2), (C, 0.1), (A, 0.3)]]
    assert {(a.cve_id, a.level) for a in state["alert"]} == {(c, "A") for c in (A, B, C)}

    _, again = store.save(run)
    assert (again.stored, again.duplicates, again.evaluations, again.alerts) == (0, 6, 0, [])
    after = snapshot(store.engine)
    assert after.pop("source_run")[-1].items_new == 0
    state.pop("source_run")
    assert after == state


def test_error_in_second_batch_rolls_back_earlier_changes(scenario):
    store, run = scenario
    with store.engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE rule_evaluation ADD CONSTRAINT fallo_segundo_lote "
                "CHECK (cve_id <> 'CVE-2026-2000' OR trigger_signal_id IS NULL)"
            )
        )
    before = snapshot(store.engine)
    with pytest.raises(IntegrityError, match="fallo_segundo_lote"):
        store.save(run)
    assert snapshot(store.engine) == before
