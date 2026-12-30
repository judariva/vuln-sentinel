"""Cadencia por fuente y publicación diaria de EPSS (VS 1b).

Antes de leer una fuente se mira si toca:

- La que tiene un OK posterior a «inicio del ciclo menos su cadencia» no se lee; los ciclos se
  comparan con el inicio del ciclo, así que lo que tardó la vuelta anterior no se suma y un ciclo de
  5 minutos se lee en cada vuelta, aunque haya costado segundos.
- Un OK anterior a esa marca es su propia vuelta con más de una cadencia de retraso: se lee ya.
- Sin carga inicial terminada, o con la última ejecución en `partial` o `unknown`, se lee ya.
- EPSS se lee una vez por publicación nueva (fecha UTC) y, si la de hoy no ha salido, se reintenta
  como mucho cada hora. Una publicación ya guardada no se vuelve a guardar ni tapa un error.
- La fuente saltada no deja `source_run` ni cambia el código de salida, y no impide que las demás se
  guarden. Una parada pedida a mitad sigue mandando sobre la cadencia.

Reloj inyectado: nada de la hora real. Sin red: el transporte sirve los fixtures.
"""

from __future__ import annotations

import gzip
import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from tests.fakes import FakeTransport, fixture_bytes, ok
from vs.jobs import ingest
from vs.jobs.settings import ROOT, Settings
from vs.model.migrate import normalize_url, upgrade
from vs.sources import cisa_kev, cvelistv5, epss
from vs.sources.run import RunStatus, SourceRunResult
from vs.store import connect, recent_runs, source_state

URL = os.environ.get("VS_TEST_DATABASE_URL")
T0 = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
BASE = cvelistv5.DEFAULT_RECORD_BASE_URL
CVE = "CVE-2026-131916"
# CVE de EPSS en las que el fixture y la copia del día siguiente van a coincidir.
EPSS_FIXTURE_DAY = date(2026, 11, 25)
EPSS_PREV_DAY = date(2026, 11, 24)


@pytest.fixture
def db_url():
    """Base de datos desechable y migrada para un solo test."""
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


def settings(tmp_path: Path, url: str, *names: str) -> Settings:
    instance = tmp_path / "instance.yaml"
    body = "".join(f"    - name: {n}\n" for n in names)
    instance.write_text(
        "instance:\n  name: public\n  kind: public\n  allowed_license_classes: [open]\n"
        f"  connectors:\n{body}",
        encoding="utf-8",
    )
    return Settings(
        database_url=url,
        config_dir=ROOT / "config",
        instance_path=instance,
        brand_path=ROOT / "config" / "brand.example.yaml",
        signing_key=tmp_path / "_sin_clave.pem",
        feed_dir=tmp_path / "feed",
        web_dist=None,
        connectors=None,
        agent_enabled=False,
    )


def rows(url: str, sql: str, **params) -> list[tuple]:
    engine = create_engine(normalize_url(url))
    try:
        with engine.connect() as conn:
            return [tuple(r) for r in conn.execute(text(sql), params).all()]
    finally:
        engine.dispose()


def scalar(url: str, sql: str, **params):
    found = rows(url, sql, **params)
    return found[0][0] if found else None


def ejecuta(url: str, sql: str, **params) -> None:
    """Escribe el escenario (ejecuciones previas, cursos) fuera del job."""
    engine = create_engine(normalize_url(url))
    try:
        with engine.begin() as conn:
            conn.execute(text(sql), params)
    finally:
        engine.dispose()


def source_runs(url: str) -> list[tuple[str, str, datetime, datetime]]:
    """Ejecuciones guardadas, con los instantes en UTC (el driver puede devolver otra zona)."""
    return [
        (source, status, started.astimezone(UTC), finished.astimezone(UTC))
        for source, status, started, finished in rows(
            url, "SELECT source, status, started_at, finished_at FROM source_run ORDER BY id"
        )
    ]


def previa(url: str, source: str, at: datetime, *, status: str = "ok", data_as_of=None) -> None:
    ejecuta(
        url,
        "INSERT INTO source_run (source, started_at, finished_at, status, data_as_of)"
        " VALUES (:s, :at, :at, :st, :asof)",
        s=source,
        at=at,
        st=status,
        asof=data_as_of,
    )


def _dia_utc(at: datetime) -> str:
    """Fecha UTC a partir de un instante venga con la zona que venga (el driver puede cambiarla)."""
    return at.astimezone(UTC).date().isoformat()


def _dias_utc(filas) -> list[str]:
    return [_dia_utc(f[2]) for f in filas if f[0] == "epss"]


def lineas_log(monkeypatch) -> list[dict[str, Any]]:
    dichas: list[dict[str, Any]] = []

    def vistos(event: str, **campos: Any) -> None:
        dichas.append({"event": event, **campos})

    monkeypatch.setattr(ingest, "log", vistos)
    return dichas


# -- transportes con los fixtures ----------------------------------------------------------------


def epss_csv(day: date, factor: float = 1.0) -> bytes:
    """El fixture de EPSS publicado el `day`, con las probabilidades multiplicadas por `factor`."""
    raw = fixture_bytes("epss", "epss_scores.csv").decode()
    head, _, body = raw.partition("\n")
    cabecera = head.replace("score_date:2026-11-25", f"score_date:{day.isoformat()}")
    out = [cabecera, "cve,epss,percentile"]
    for line in body.partition("\n")[2].splitlines():
        if not line.strip():
            continue
        cve, epss_v, percentile = line.split(",")
        out.append(f"{cve},{min(1.0, float(epss_v) * factor):.5f},{percentile}")
    return gzip.compress(("\n".join(out) + "\n").encode(), compresslevel=1)


DELTA = fixture_bytes("cvelistv5", "deltaLog.json")
KEV = fixture_bytes("cisa-kev", "kev.json")


def kev_body(released: str) -> bytes:
    doc = json.loads(KEV)
    doc["dateReleased"] = released
    return json.dumps(doc).encode()


def transporte(
    *, epss_day: date | None = None, factor: float = 1.0, kev_at: str = "2026-11-26T09:00:00.000Z"
) -> FakeTransport:
    """Todos los registros del deltaLog, el KEV y el CSV de EPSS del día pedido."""
    rutas: dict[str, Any] = {
        cvelistv5.DEFAULT_DELTA_LOG_URL: ok(DELTA),
        ingest.cve_record_url(BASE, "CVE-2026-103406"): ok(
            fixture_bytes("cvelistv5", "CVE-2026-103406.json")
        ),
        ingest.cve_record_url(BASE, CVE): ok(fixture_bytes("cvelistv5", f"{CVE}.json")),
        cisa_kev.DEFAULT_URL: ok(kev_body(kev_at)),
        epss.DEFAULT_URL: ok(epss_csv(epss_day or EPSS_FIXTURE_DAY, factor)),
    }
    return FakeTransport(rutas)


# -- la decisión, sin base de datos --------------------------------------------------------------


def _historia(*filas: tuple[RunStatus, datetime, datetime | None]) -> list[SourceRunResult]:
    """Una fuente cualquiera, para las decisiones que no dependen de su nombre."""
    return [
        SourceRunResult(source="sonda", started_at=a, finished_at=b, status=st, data_as_of=asof)
        for st, a, b, asof in filas
    ]


class Sonda(cisa_kev.CisaKevConnector):
    """KEV con otro nombre: decide con la cadencia de 5 min de una fuente que avisa en minutos."""

    name = "sonda"


def test_the_cycle_compares_against_its_start_and_not_against_the_previous_end():
    """Una vuelta de 60 s: a los 5 minutos del inicio toca otra vez (no 5 min + 60 s)."""
    conn = Sonda()
    inicio_previo = T0
    fin_previo = T0 + timedelta(seconds=60)
    state = ingest.SourceState(baseline_completed_at=fin_previo, cursor=None)
    history = _historia((RunStatus.OK, inicio_previo, fin_previo, None))

    assert ingest._due(conn, state, history, T0 + timedelta(minutes=2)) is not None
    assert ingest._due(conn, state, history, T0 + timedelta(minutes=5)) is None
    assert ingest._due(conn, state, history, T0 + timedelta(minutes=5, seconds=1)) is None


def test_the_border_of_the_cadence_is_read_again():
    conn = Sonda()
    state = ingest.SourceState(baseline_completed_at=T0, cursor=None)
    history = _historia((RunStatus.OK, T0, T0, None))
    justo = T0 + conn.cadencia() - ingest.START_JITTER
    assert ingest._due(conn, state, history, justo - timedelta(microseconds=1)) is not None
    assert ingest._due(conn, state, history, justo) is None  # leída antes: se lee ya


@pytest.mark.parametrize("status", [RunStatus.UNKNOWN, RunStatus.PARTIAL])
def test_a_failed_or_partial_last_run_does_not_wait(status):
    conn = Sonda()
    ahora = T0 + timedelta(minutes=1)
    state = ingest.SourceState(baseline_completed_at=T0 - timedelta(days=1), cursor=T0)
    history = _historia((status, ahora - timedelta(seconds=20), ahora, T0))
    assert ingest._due(conn, state, history, ahora) is None


def test_an_unfinished_initial_load_does_not_wait():
    conn = Sonda()
    state = ingest.SourceState(baseline_completed_at=None, cursor=None)
    history: list[SourceRunResult] = []
    assert ingest._due(conn, state, history, T0) is None


# -- la decisión de EPSS -------------------------------------------------------------------------


def _epss(state, history, now):
    """La decisión de EPSS: su clase no declara cadencia, se resuelve por su nombre."""
    return ingest._due(epss.EpssConnector({}), state, history, now)


def test_epss_is_read_once_per_new_publication_even_if_the_day_goes_on():
    leida = T0 + timedelta(hours=1)  # 10:00, con la publicación del día guardada
    state = ingest.SourceState(baseline_completed_at=leida, cursor=leida)
    history = _historia((RunStatus.OK, leida, leida, leida))
    # Los ciclos siguientes del mismo día no releen: la publicación de hoy ya está.
    assert _epss(state, history, leida + timedelta(minutes=5)) is not None
    assert _epss(state, history, leida + timedelta(minutes=50)) is not None
    assert _epss(state, history, leida + timedelta(minutes=59)) is not None


def test_epss_reads_as_soon_as_a_new_publication_appears():
    ayer = T0 - timedelta(days=1)
    state = ingest.SourceState(baseline_completed_at=ayer, cursor=ayer)
    history = _historia((RunStatus.OK, ayer, ayer, ayer))
    # La de hoy ya salió: se lee ya, sin esperar ni al ciclo de 5 minutos.
    assert _epss(state, history, T0 + timedelta(minutes=5)) is None


def test_epss_retries_hourly_while_todays_publication_has_not_come_out():
    """Leída a las 23:30 con la publicación de ayer: al cambiar el día UTC se reintenta, como mucho
    una vez por hora, hasta que salga la de hoy."""
    anoche = datetime(2026, 11, 25, 23, 30, tzinfo=UTC)
    state = ingest.SourceState(baseline_completed_at=anoche, cursor=anoche)
    history = _historia((RunStatus.OK, anoche, anoche, anoche))
    # A las 23:59 no: la publicación de hoy (del 25) ya está guardada.
    assert _epss(state, history, datetime(2026, 11, 25, 23, 59, tzinfo=UTC)) is not None
    # Ya de día (00:30), con más de una hora desde la lectura: toca reintentar.
    assert _epss(state, history, datetime(2026, 11, 26, 0, 30, tzinfo=UTC)) is None
    # El reintento de las 00:30 no trajo la del 26 (sigue la del 25): a la 01:00 no se repite.
    reintento = ingest.SourceState(
        baseline_completed_at=anoche, cursor=datetime(2026, 11, 26, 0, 30, tzinfo=UTC)
    )
    otra = _historia((RunStatus.OK, datetime(2026, 11, 26, 0, 30, tzinfo=UTC), anoche, anoche))
    assert _epss(reintento, otra, datetime(2026, 11, 26, 1, 0, tzinfo=UTC)) is not None
    # Pasada otra hora desde el intento, sí (01:30).
    assert _epss(reintento, otra, datetime(2026, 11, 26, 1, 30, tzinfo=UTC)) is None
    # Hoy ya salió (el reintento trajo la del 26): se lee ya, sin esperar a que pase la hora.
    hoy = ingest.SourceState(
        baseline_completed_at=anoche, cursor=datetime(2026, 11, 26, 3, tzinfo=UTC)
    )
    assert _epss(hoy, otra, datetime(2026, 11, 26, 0, 35, tzinfo=UTC)) is not None


def test_epss_keeps_retrying_after_the_retry_failed_and_does_not_hide_the_failure():
    hace_hora = T0 - timedelta(hours=1)
    state = ingest.SourceState(baseline_completed_at=T0 - timedelta(days=2), cursor=hace_hora)
    history = _historia((RunStatus.UNKNOWN, hace_hora, hace_hora, None))
    assert _epss(state, history, T0) is None
    # Un día después, el error sigue ahí: no se convierte en «publicación ya guardada».
    assert _epss(state, history, T0 + timedelta(days=1)) is None


def test_epss_after_a_partial_read_keeps_retrying():
    hace_hora = T0 - timedelta(hours=1)
    state = ingest.SourceState(baseline_completed_at=T0 - timedelta(days=2), cursor=hace_hora)
    history = _historia((RunStatus.PARTIAL, hace_hora, hace_hora, hace_hora))
    assert _epss(state, history, T0) is None


def test_epss_with_a_last_read_that_saved_no_date_still_reads_after_the_retry():
    """Una lectura sin fecha de publicación no cuenta como «la de hoy ya guardada»: se reintenta."""
    leida = T0 - timedelta(hours=2)
    state = ingest.SourceState(baseline_completed_at=leida, cursor=None)
    history = _historia((RunStatus.OK, leida, leida, None))
    assert _epss(state, history, T0) is None
    # Y una lectura de hace menos de la hora sin publicación tampoco se repite en el acto.
    reciente = _historia(
        (RunStatus.OK, T0 - timedelta(minutes=10), T0 - timedelta(minutes=10), None)
    )
    assert _epss(state, reciente, T0) is not None


def test_epss_a_publication_saved_today_is_not_read_again_by_the_next_cycle():
    """La comparación es con la fecha de publicación, no con `data_as_of` (que va un día por delante
    en el reloj de la fuente): guardada la del 26 se salta, aunque el dato diga 25."""
    leida = datetime(2026, 11, 26, 10, 30, tzinfo=UTC)
    publicada = datetime(2026, 11, 26, 10, 0, tzinfo=UTC)  # la del día, guardada en esa lectura
    state = ingest.SourceState(baseline_completed_at=leida, cursor=publicada)
    history = _historia((RunStatus.OK, leida, leida, publicada))
    assert _epss(state, history, leida + timedelta(minutes=5)) is not None
    assert _epss(state, history, leida + timedelta(hours=1)) is not None
    # Pasada la cadencia (un día) sin publicación nueva, se lee otra vez: no se queda ciega.
    assert _epss(state, history, leida + timedelta(hours=23)) is None


# -- el bucle con PostgreSQL ---------------------------------------------------------------------


def test_a_source_whose_ok_is_recent_is_not_read_and_leaves_no_run(db_url, tmp_path, monkeypatch):
    """KEV leído hace 2 minutos: no se lee; cvelistV5, sin historial, sí."""
    s = settings(tmp_path, db_url, "cvelistv5", "cisa_kev")
    at = T0 - timedelta(minutes=2)
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class, baseline_completed_at)"
        " VALUES ('cisa_kev', interval '7 days', 'open', :at)",
        at=at,
    )
    previa(db_url, "cisa_kev", at)
    dichas = lineas_log(monkeypatch)
    t = transporte()

    assert ingest.run(s, transport=t, clock=lambda: T0) == 0
    assert cisa_kev.DEFAULT_URL not in t.urls()
    assert [r[0] for r in source_runs(db_url)] == ["cisa_kev", "cvelistv5"]  # la previa y la nueva
    assert source_runs(db_url)[0][3] == at  # la de KEV es la de antes: no se inventa otra
    saltos = [d for d in dichas if d["event"] == "source_due_skipped"]
    assert [(d["source"], d["reason"]) for d in saltos] == [
        ("cisa_kev", "leída hace menos de 0:05:00")
    ]


def test_when_the_cadence_is_up_the_source_is_read_again(db_url, tmp_path):
    s = settings(tmp_path, db_url, "cisa_kev")
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class, baseline_completed_at)"
        " VALUES ('cisa_kev', interval '7 days', 'open', :at)",
        at=T0 - timedelta(minutes=5),
    )
    previa(db_url, "cisa_kev", T0 - timedelta(minutes=5))
    t = transporte()
    assert ingest.run(s, transport=t, clock=lambda: T0) == 0
    assert cisa_kev.DEFAULT_URL in t.urls()
    assert [r[1] for r in source_runs(db_url)] == ["ok", "ok"]


def test_five_minute_cycles_with_costs_read_every_source_each_cycle(db_url, tmp_path):
    """Tres ciclos de 5 minutos con una fuente que tarda 70 s: se lee en los tres."""
    s = settings(tmp_path, db_url, "cvelistv5", "cisa_kev")
    reloj = {"t": T0}
    for _ in range(3):
        assert ingest.run(s, transport=transporte(), clock=lambda: reloj["t"]) == 0
        reloj["t"] += timedelta(minutes=5)  # lo que tarden las fuentes no se suma
    assert rows(
        db_url,
        "SELECT source, count(*) FROM source_run WHERE status = 'ok' GROUP BY 1 ORDER BY 1",
    ) == [("cisa_kev", 3), ("cvelistv5", 3)]


def test_a_skipped_source_does_not_stop_the_others_from_saving(db_url, tmp_path):
    """Con KEV saltada, cvelistV5 guarda lo suyo y el código de salida sigue siendo 0."""
    s = settings(tmp_path, db_url, "cvelistv5", "cisa_kev")
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class, baseline_completed_at)"
        " VALUES ('cisa_kev', interval '7 days', 'open', :at)",
        at=T0 - timedelta(minutes=1),
    )
    previa(db_url, "cisa_kev", T0 - timedelta(minutes=1))
    assert ingest.run(s, transport=transporte(), clock=lambda: T0) == 0
    assert scalar(db_url, "SELECT count(*) FROM signal WHERE source = 'cvelistv5'") > 0
    assert scalar(db_url, "SELECT count(*) FROM source_run WHERE source = 'cisa_kev'") == 1


def test_epss_is_saved_once_a_day_and_not_again_for_the_same_publication(db_url, tmp_path):
    """Con la publicación de hoy ya guardada, el ciclo siguiente no la relee ni la reguarda."""
    s = settings(tmp_path, db_url, "cvelistv5", "epss")
    inicio = datetime(2026, 11, 26, 10, 30, tzinfo=UTC)
    assert ingest.run(s, transport=transporte(), clock=lambda: inicio) == 0
    # La publicación de hoy quedó guardada: la de mañana no ha salido.
    assert scalar(db_url, "SELECT count(*) FROM source_run WHERE source = 'epss'") == 1
    reloj = {"t": inicio}
    for _ in range(11):  # la hora siguiente, ciclo a ciclo, con la misma publicación
        reloj["t"] += timedelta(minutes=5)
        assert ingest.run(s, transport=transporte(), clock=lambda: reloj["t"]) == 0
    # Ninguna lectura más: la publicación de hoy ya estaba y la de mañana aún no ha salido.
    assert scalar(db_url, "SELECT count(*) FROM source_run WHERE source = 'epss'") == 1


def test_epss_a_new_publication_on_the_next_day_is_read_again(db_url, tmp_path):
    s = settings(tmp_path, db_url, "cvelistv5", "epss")
    manana = T0 + timedelta(days=1)
    assert ingest.run(s, transport=transporte(), clock=lambda: T0) == 0
    assert [r[1] for r in source_runs(db_url) if r[0] == "epss"] == ["ok"]
    # Con la publicación del día siguiente servida, se guarda otra vez.
    assert (
        ingest.run(s, transport=transporte(epss_day=date(2026, 11, 26)), clock=lambda: manana) == 0
    )
    assert [r[1] for r in source_runs(db_url) if r[0] == "epss"] == ["ok", "ok"]


def test_epss_retries_hourly_until_todays_publication_is_out(db_url, tmp_path):
    """Con la fuente sirviendo la publicación de ayer y el día en curso, se reintenta como mucho
    cada hora: a las 19:00 y 19:20 no, a las 19:31 sí. La publicación repetida no se guarda."""
    s = settings(tmp_path, db_url, "cvelistv5", "epss")
    tarde = datetime(2026, 11, 26, 18, 30, tzinfo=UTC)  # la del 25 ya salió: se guarda
    assert ingest.run(s, transport=transporte(), clock=lambda: tarde) == 0
    # La fuente sigue sirviendo la publicación de ayer: solo se relee cuando pasa la hora.
    for t in (
        datetime(2026, 11, 26, 19, 0, tzinfo=UTC),
        datetime(2026, 11, 26, 19, 20, tzinfo=UTC),
        datetime(2026, 11, 26, 19, 31, tzinfo=UTC),
    ):
        assert ingest.run(s, transport=transporte(), clock=lambda t=t: t) == 0
    # Un solo reintento en la hora (el de las 19:31): el de las 19:00 y el de las 19:20 no leen.
    assert all(r[1] == "ok" for r in source_runs(db_url) if r[0] == "epss")
    assert [r[2] for r in source_runs(db_url) if r[0] == "epss"] == [
        tarde,
        datetime(2026, 11, 26, 19, 31, tzinfo=UTC),
    ]
    # La publicación repetida no se vuelve a guardar: un hecho por CVE y vez.
    assert (
        rows(
            db_url,
            "SELECT cve_id FROM fact_seen WHERE source = 'epss' AND stored GROUP BY 1"
            " HAVING count(*) > 1",
        )
        == []
    )


def test_epss_a_failed_read_keeps_retrying_within_the_hour(db_url, tmp_path, monkeypatch):
    """Si el reintento de la hora falla, la vuelta siguiente del ciclo (100 s) lo reintenta."""
    s = settings(tmp_path, db_url, "cvelistv5", "epss")
    tarde = datetime(2026, 11, 26, 18, 30, tzinfo=UTC)
    assert ingest.run(s, transport=transporte(), clock=lambda: tarde) == 0
    patron = epss.EpssConnector.fetch

    def roto(self):
        raise RuntimeError("EPSS no responde")

    monkeypatch.setattr(epss.EpssConnector, "fetch", roto)
    reintento = datetime(2026, 11, 26, 19, 31, tzinfo=UTC)  # pasada la hora: toca releer
    assert ingest.run(s, transport=transporte(), clock=lambda: reintento) == 0
    # El fallo queda escrito como fallo, no como «leída».
    epss_runs = [r for r in source_runs(db_url) if r[0] == "epss"]
    assert [r[1] for r in epss_runs] == ["ok", "unknown"]
    # Y con la fuente sana, la vuelta siguiente del mismo ciclo lo reintenta (falló hace 100 s).
    monkeypatch.setattr(epss.EpssConnector, "fetch", patron)
    despues = reintento + timedelta(seconds=100)
    assert ingest.run(s, transport=transporte(), clock=lambda: despues) == 0
    epss_runs = [r for r in source_runs(db_url) if r[0] == "epss"]
    assert [r[1] for r in epss_runs] == ["ok", "unknown", "ok"]


def test_epss_a_partial_read_is_retried_in_the_next_cycle(db_url, tmp_path, monkeypatch):
    """Una lectura a medias no espera a la publicación siguiente: se reintenta."""
    s = settings(tmp_path, db_url, "cvelistv5", "epss")
    assert ingest.run(s, transport=transporte(), clock=lambda: T0) == 0
    patron = epss.EpssConnector.fetch

    def a_medias(self):
        for raw in patron(self):
            yield raw
            self.incomplete = "presupuesto agotado"
            return

    manana = T0 + timedelta(days=1)
    monkeypatch.setattr(epss.EpssConnector, "fetch", a_medias)
    assert (
        ingest.run(s, transport=transporte(epss_day=date(2026, 11, 26)), clock=lambda: manana) == 0
    )
    epss_runs = [r for r in source_runs(db_url) if r[0] == "epss"]
    assert [r[1] for r in epss_runs] == ["ok", "partial"]
    # El ciclo inmediato siguiente (5 minutos después) la vuelve a leer, publicación leída o no.
    monkeypatch.setattr(epss.EpssConnector, "fetch", patron)
    luego = manana + timedelta(minutes=5)
    assert (
        ingest.run(s, transport=transporte(epss_day=date(2026, 11, 26)), clock=lambda: luego) == 0
    )
    epss_runs = [r for r in source_runs(db_url) if r[0] == "epss"]
    assert [r[1] for r in epss_runs] == ["ok", "partial", "ok"]


def test_a_failed_last_run_is_retried_before_its_cadence(db_url, tmp_path):
    s = settings(tmp_path, db_url, "cisa_kev")
    hace_un_minuto = T0 - timedelta(minutes=1)
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class, baseline_completed_at)"
        " VALUES ('cisa_kev', interval '7 days', 'open', :at)",
        at=T0 - timedelta(days=1),
    )
    previa(db_url, "cisa_kev", hace_un_minuto, status="unknown")
    t = transporte()
    assert ingest.run(s, transport=t, clock=lambda: T0) == 0
    assert cisa_kev.DEFAULT_URL in t.urls()
    assert [r[1] for r in source_runs(db_url)] == ["unknown", "ok"]


def test_an_unfinished_initial_load_is_read_again_right_away(db_url, tmp_path):
    s = settings(tmp_path, db_url, "cisa_kev")
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class)"
        " VALUES ('cisa_kev', interval '7 days', 'open')",
    )
    previa(db_url, "cisa_kev", T0 - timedelta(minutes=1), status="partial")
    t = transporte()
    assert ingest.run(s, transport=t, clock=lambda: T0) == 0
    assert cisa_kev.DEFAULT_URL in t.urls()


def test_a_source_without_an_ok_yet_is_read(db_url, tmp_path):
    """`partial` sin ningún OK: la carga inicial no ha terminado y se sigue leyendo."""
    s = settings(tmp_path, db_url, "cisa_kev")
    ejecuta(
        db_url,
        "INSERT INTO source (name, freshness_threshold, license_class)"
        " VALUES ('cisa_kev', interval '7 days', 'open')",
    )
    previa(db_url, "cisa_kev", T0 - timedelta(minutes=1), status="partial")
    t = transporte()
    assert ingest.run(s, transport=t, clock=lambda: T0) == 0
    assert cisa_kev.DEFAULT_URL in t.urls()


def test_a_requested_stop_still_wins_over_the_cadence(db_url, tmp_path, monkeypatch):
    """Una fuente saltada por SIGTERM no se lee aunque la cadencia la hubiera dejado pasar."""
    s = settings(tmp_path, db_url, "cisa_kev", "cvelistv5")
    monkeypatch.setattr(ingest, "_parada_pedida", lambda: True)
    t = transporte()
    dichas = lineas_log(monkeypatch)
    assert ingest.run(s, transport=t, clock=lambda: T0) == 1
    assert t.urls() == []
    assert source_runs(db_url) == []
    assert [d["event"] for d in dichas if d["event"] != "ingest_stopped"] == ["source_run_skipped"]


def test_the_decision_reads_the_state_and_the_history_from_the_store(db_url, tmp_path):
    """El estado y las ejecuciones que ve el job salen de `source_state` y `recent_runs`."""
    engine = connect(db_url)
    try:
        ejecuta(
            db_url,
            "INSERT INTO source (name, freshness_threshold, license_class, baseline_completed_at)"
            " VALUES ('cisa_kev', interval '7 days', 'open', :at)",
            at=T0 - timedelta(days=1),
        )
        previa(db_url, "cisa_kev", T0 - timedelta(minutes=2), data_as_of=T0 - timedelta(minutes=2))
        from sqlalchemy.orm import Session

        with Session(engine) as session:
            state = source_state(session, "cisa_kev")
            history = [r for r in recent_runs(session, T0 - ingest.CADENCE_WINDOW)]
        assert ingest._due(cisa_kev.CisaKevConnector({}), state, history, T0) is not None
    finally:
        engine.dispose()
