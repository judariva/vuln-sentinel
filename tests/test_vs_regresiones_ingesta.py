"""Regresiones del planificador con ciclos independientes, reloj controlado y PostgreSQL."""

import signal
from dataclasses import replace
from datetime import timedelta

import pytest

from tests.test_vs_budget import Clock, demora
from tests.test_vs_due import T0, settings, source_runs, transporte
from tests.test_vs_due import db_url as db_url
from vs.jobs import ingest
from vs.sources.base import Connector

CVE, KEV, GHSA, EPSS = "cvelistv5", "cisa_kev", "ghsa", "epss"


@pytest.fixture
def simulador(db_url, tmp_path, monkeypatch):
    reloj = Clock()
    costes = {}
    lecturas = []

    def leer(conn):
        lecturas.append(conn.name)
        reloj.advance(costes[conn.name])
        conn.data_as_of = reloj()
        return iter(())

    monkeypatch.setattr(Connector, "records", leer)

    def ciclo(segundos, duraciones, presupuesto=240):
        reloj.at = T0 + timedelta(seconds=segundos)
        costes.update(duraciones)
        lecturas.clear()
        s = replace(settings(tmp_path, db_url, *duraciones), ingest_budget_seconds=presupuesto)
        codigo = ingest.run(s, transport=transporte(), clock=reloj)
        return codigo, lecturas.copy()

    return ciclo, reloj


@pytest.mark.parametrize("preparacion,fuentes", [(0, {CVE: 15, KEV: 6}), (0.75, {CVE: 5})])
def test_cadencia_entre_inicios_de_ciclo(simulador, monkeypatch, preparacion, fuentes):
    ciclo, reloj = simulador
    demora(monkeypatch, ingest, "ensure_sources", reloj, preparacion)
    assert ciclo(0, fuentes) == (0, list(fuentes))
    assert ciclo(179, fuentes) == (0, [])
    assert ciclo(300, fuentes) == (0, list(fuentes))


def test_un_ciclo_que_arranca_antes_de_los_5_minutos_no_se_salta(simulador):
    """El cron es exacto, el arranque no: estas separaciones están medidas en Azure."""
    ciclo, _ = simulador
    fuentes = {CVE: 15, KEV: 6}
    segundos = 0
    assert ciclo(segundos, fuentes) == (0, list(fuentes))
    for separacion in (298.5, 328.5, 273.7, 271.0, 346.7, 250.1, 349.6, 285.4):
        segundos += separacion
        assert ciclo(segundos, fuentes) == (0, list(fuentes)), separacion


def test_cvelist_poniendose_al_dia_no_aplaza_a_las_fuentes_cortas(simulador):
    """Con cvelistV5 agotando su plazo (145 s, medido), las que cuestan segundos se leen igual."""
    ciclo, reloj = simulador
    fuentes = {CVE: 145, KEV: 1, GHSA: 1}
    for n in range(4):
        assert ciclo(300 * n, fuentes) == (0, list(fuentes)), n
        assert reloj() - T0 <= timedelta(seconds=300 * n + 280)


def test_una_primera_lectura_cortada_tiene_su_turno(simulador, monkeypatch):
    """Azure mata el proceso a mitad de GHSA sin que llegue a guardarse nada suyo."""
    ciclo, _ = simulador
    fuentes = {CVE: 145, KEV: 1, GHSA: 130}
    normal = ingest.run_source

    def corta(conn, **kwargs):
        if conn.name == GHSA:
            raise KeyboardInterrupt  # no la atrapa nadie, como un SIGKILL
        return normal(conn, **kwargs)

    monkeypatch.setattr(ingest, "run_source", corta)
    with pytest.raises(KeyboardInterrupt):
        ciclo(0, fuentes)
    monkeypatch.setattr(ingest, "run_source", normal)
    codigo, leidas = ciclo(300, fuentes)
    assert codigo == 0 and leidas[0] == GHSA


def test_en_frio_no_se_encadenan_fuentes_sin_muestra_al_final(simulador, db_url):
    ciclo, reloj = simulador
    fuentes = {CVE: 22, KEV: 12, EPSS: 135, GHSA: 118}
    codigo, leidas = ciclo(0, fuentes)
    assert codigo == 0 and reloj() - T0 <= timedelta(seconds=280)
    assert leidas[:2] == [CVE, KEV]
    codigo, siguientes = ciclo(300, fuentes)
    assert codigo == 0 and set(leidas + siguientes) == set(fuentes)
    assert all(fila[1] == "ok" for fila in source_runs(db_url))


def test_epss_en_frio_reserva_su_coste_hasta_tener_muestra(simulador):
    ciclo, reloj = simulador
    fuentes = {CVE: 85, KEV: 55, EPSS: 150}
    assert ciclo(0, fuentes) == (0, [CVE, KEV])
    assert reloj() - T0 == timedelta(seconds=140)
    assert ciclo(300, fuentes) == (0, [CVE, EPSS])
    assert reloj() - T0 == timedelta(seconds=300 + 235)


def test_aplazada_cabe_sola_pero_no_tras_cvelist(simulador):
    ciclo, _ = simulador
    costes = {CVE: 31, GHSA: 72}
    assert ciclo(0, costes) == (0, [CVE, GHSA])
    assert ciclo(300, costes, 100) == (0, [CVE])
    assert ciclo(600, costes, 100) == (0, [GHSA])
    assert ciclo(900, costes, 100) == (0, [CVE])


def test_reintento_epss_al_cumplir_la_hora_entre_lecturas(simulador, monkeypatch, db_url):
    ciclo, _ = simulador
    leer = Connector.records
    publicado = T0 - timedelta(days=1)

    def lectura(conn):
        filas = leer(conn)
        if conn.name == EPSS:
            conn.data_as_of = publicado
        return filas

    monkeypatch.setattr(Connector, "records", lectura)
    costes = {CVE: 13, KEV: 7, EPSS: 150}
    assert ciclo(0, costes) == (0, list(costes))
    for minuto in range(5, 60, 5):
        assert ciclo(minuto * 60, costes) == (0, [CVE, KEV])
    publicado = T0
    assert ciclo(3600, costes) == (0, list(costes))
    assert [r[2] for r in source_runs(db_url) if r[0] == EPSS] == [
        T0 + timedelta(seconds=s) for s in (20, 3620)
    ]


def test_sigterm_mientras_se_consulta_el_presupuesto(simulador, monkeypatch, db_url):
    ciclo, _ = simulador
    pendiente = False
    ahora = Clock.__call__

    def log(evento, **datos):
        nonlocal pendiente
        if evento == "source_run" and datos["source"] == CVE:
            pendiente = True

    def consultar(reloj):
        nonlocal pendiente
        if pendiente:
            pendiente = False
            signal.raise_signal(signal.SIGTERM)
        return ahora(reloj)

    monkeypatch.setattr(ingest, "log", log)
    monkeypatch.setattr(Clock, "__call__", consultar)
    assert ciclo(0, {CVE: 1, KEV: 2}) == (1, [CVE])
    assert [(r[0], r[1]) for r in source_runs(db_url)] == [(CVE, "ok")]
