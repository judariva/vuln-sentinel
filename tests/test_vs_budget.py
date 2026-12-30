"""Presupuesto del job con reloj controlado y estado persistente en PostgreSQL."""

from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.orm import Session

from tests.test_vs_due import (
    T0,
    ejecuta,
    lineas_log,
    settings,
    source_runs,
    transporte,
)
from tests.test_vs_due import (
    db_url as db_url,
)
from vs.jobs import ingest
from vs.sources.cisa_kev import CisaKevConnector
from vs.store import connect, get_state, set_state


class Clock:
    def __init__(self):
        self.at = T0.astimezone(timezone(timedelta(hours=1)))

    def __call__(self):
        return self.at

    def advance(self, seconds):
        self.at += timedelta(seconds=seconds)


def estado(url, key, value=None):
    engine = connect(url)
    try:
        with Session(engine) as session, session.begin():
            if value is not None:
                set_state(session, key, value, T0)
            return get_state(session, key)
    finally:
        engine.dispose()


def demora(monkeypatch, owner, attr, clock, seconds):
    original = getattr(owner, attr)

    def delayed(*args, **kwargs):
        result = original(*args, **kwargs)
        clock.advance(seconds)
        return result

    monkeypatch.setattr(owner, attr, delayed)


def test_coste_completo_reinicio_y_limpieza_selectiva(db_url, tmp_path, monkeypatch):
    s = replace(settings(tmp_path, db_url, "cisa_kev"), ingest_budget_seconds=20)
    clock = Clock()
    demora(monkeypatch, ingest, "ensure_sources", clock, 8)
    demora(monkeypatch, ingest.Ingestor, "save", clock, 9)
    original = CisaKevConnector.records

    def records(self):
        clock.advance(4)
        yield from original(self)

    monkeypatch.setattr(CisaKevConnector, "records", records)
    # Sin muestra previa basta con que quede tiempo, aunque la primera vuelta se pase.
    assert ingest.run(s, transport=transporte(), clock=clock) == 0
    assert estado(db_url, "ingest:durations") == {"cisa_kev": 13}
    other = {"deferred_since": T0.isoformat(), "threshold_s": None}
    estado(db_url, "ingest:deferred", {"otra": other})
    logs = lineas_log(monkeypatch)
    first = None
    for _ in range(2):
        clock.advance(300)
        t = transporte()
        assert ingest.run(s, transport=t, clock=clock) == 0
        assert t.urls() == []  # los 4 s de lectura cabrían; los 13 s completos, no
        pending = estado(db_url, "ingest:deferred")
        first = first or clock().astimezone(T0.tzinfo)
        at = datetime.fromisoformat(pending["cisa_kev"]["deferred_since"])
        assert at == first and at.utcoffset() == timedelta(0)
        assert pending["cisa_kev"]["threshold_s"] == CisaKevConnector().threshold().total_seconds()
        assert pending["otra"] == other
    assert [(r["event"], r["source"]) for r in logs] == [("source_deferred", "cisa_kev")] * 2
    assert [r[1] for r in source_runs(db_url)] == ["ok"]

    # 8 de preparación + 13 de lectura y guardado: cabe justo.
    clock.advance(300)
    assert (
        ingest.run(replace(s, ingest_budget_seconds=21), transport=transporte(), clock=clock) == 0
    )
    assert [r[1] for r in source_runs(db_url)] == ["ok", "ok"]
    assert estado(db_url, "ingest:deferred") == {"otra": other}


@pytest.mark.parametrize("restante,espera", [(0, True), (0.001, False)])
def test_sin_historial_hace_falta_tiempo_positivo(db_url, tmp_path, monkeypatch, restante, espera):
    s = replace(settings(tmp_path, db_url, "cisa_kev"), ingest_budget_seconds=10)
    clock = Clock()
    demora(monkeypatch, ingest, "ensure_sources", clock, 10 - restante)
    monkeypatch.setattr(CisaKevConnector, "threshold", lambda self: None)
    t = transporte()
    assert ingest.run(s, transport=t, clock=clock) == 0
    assert bool(t.urls()) is not espera
    if espera:
        assert estado(db_url, "ingest:deferred")["cisa_kev"]["threshold_s"] is None
        assert not source_runs(db_url)


def test_respaldo_ultima_lectura_no_impide_ejecutar_la_siguiente(db_url, tmp_path, monkeypatch):
    s = replace(settings(tmp_path, db_url, "cisa_kev", "epss"), ingest_budget_seconds=30)
    clock = Clock()
    demora(monkeypatch, ingest, "ensure_sources", clock, 10)
    ejecuta(
        db_url,
        "INSERT INTO source (name, license_class, freshness_threshold)"
        " VALUES ('cisa_kev', 'open', interval '7 days')",
    )
    for days, duration in [(5, 2), (4, 21)]:
        at = T0 - timedelta(days=days)
        ejecuta(
            db_url,
            "INSERT INTO source_run (source, started_at, finished_at, status) "
            "VALUES ('cisa_kev', :at, :fin, 'ok')",
            at=at,
            fin=at + timedelta(seconds=duration),
        )
    # Otra conexión ya ve la decisión antes de empezar la siguiente fuente.
    original = ingest.run_source
    observed = []

    def read(conn, **kwargs):
        observed.append((conn.name, set(estado(db_url, "ingest:deferred"))))
        return original(conn, **kwargs)

    monkeypatch.setattr(ingest, "run_source", read)
    assert ingest.run(s, transport=transporte(), clock=clock) == 0
    assert observed == [("epss", {"cisa_kev"})]
    assert [r[0] for r in source_runs(db_url)] == ["cisa_kev", "cisa_kev", "epss"]
