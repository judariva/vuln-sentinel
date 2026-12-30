"""Turnos entre ejecuciones independientes, con las decisiones y los guardados en PostgreSQL."""

import json
from dataclasses import replace
from datetime import timedelta

import pytest

from tests.fakes import ok
from tests.test_vs_budget import Clock, estado
from tests.test_vs_due import DELTA, T0, settings, source_runs, transporte
from tests.test_vs_due import db_url as db_url
from vs.jobs import ingest
from vs.sources.cvelistv5 import DEFAULT_DELTA_LOG_URL

CVE, KEV, EPSS = "cvelistv5", "cisa_kev", "epss"


@pytest.mark.parametrize(
    "delay, orden", [(1, [CVE, EPSS, KEV]), (0, [CVE, KEV, EPSS]), (None, [CVE, EPSS, KEV])]
)
def test_aplazadas_por_antiguedad_o_por_orden_configurado_si_empatan(
    db_url, tmp_path, delay, orden
):
    s = settings(tmp_path, db_url, KEV, EPSS, CVE)
    pending = {EPSS: {"deferred_since": (T0 - timedelta(hours=1)).isoformat()}}
    if delay is not None:
        pending[KEV] = {"deferred_since": (T0 - timedelta(hours=1 - delay)).isoformat()}
    estado(db_url, "ingest:deferred", pending)
    assert ingest.run(s, transport=transporte(), clock=Clock()) == 0
    assert [r[0] for r in source_runs(db_url)] == orden
    assert estado(db_url, "ingest:deferred") == {}


def test_turnos_persistentes_con_dos_fuentes_mayores_que_el_presupuesto(
    db_url, tmp_path, monkeypatch
):
    s = replace(settings(tmp_path, db_url, CVE, KEV, EPSS), ingest_budget_seconds=10)
    costes = {CVE: 1, KEV: 14, EPSS: 12}
    estado(db_url, "ingest:durations", costes)
    estado(db_url, "ingest:deferred", {EPSS: {"deferred_since": T0.isoformat()}})
    clock = Clock()
    save = ingest.Ingestor.save

    def guardar(self, result):
        saved = save(self, result)
        clock.advance(costes[result.source])
        return saved

    monkeypatch.setattr(ingest.Ingestor, "save", guardar)
    guardadas = []
    for fuente in (EPSS, CVE, KEV, CVE, EPSS, CVE, KEV):
        clock.advance(3600)  # también le toca a EPSS: sigue sin salir la publicación de hoy
        t = transporte()
        delta = json.loads(DELTA)
        delta[0]["fetchTime"] = clock().isoformat()
        t.routes[DEFAULT_DELTA_LOG_URL] = ok(json.dumps(delta).encode())
        assert ingest.run(s, transport=t, clock=clock) == 0
        guardadas.append((fuente, "ok"))
        assert [(r[0], r[1]) for r in source_runs(db_url)] == guardadas
        assert set(estado(db_url, "ingest:deferred")) == set(costes) - {fuente}
