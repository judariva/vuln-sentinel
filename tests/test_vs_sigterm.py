"""Parada de la ingesta a mitad (VS-5).

Una parada no pierde lo ya guardado de las otras fuentes, y al recibir SIGTERM el job no empieza
otra fuente:

- El manejador de SIGTERM es temporal: mientras dura la ejecución solo marca la parada y, al salir,
  se restituye el de antes.
- La marca se comprueba antes de empezar cada lectura, así que la fuente en curso se termina y se
  guarda, y ninguna otra arranca.
- Cada fuente va en su propia transacción: lo guardado se ve desde otra conexión de PostgreSQL.
- Una parada no deja una ejecución OK parcial: de la fuente que no se leyó no hay `source_run`, la
  que se leyó queda `ok` (no `partial`) y la ejecución acaba con código 1.

Reloj inyectado: nada de la hora real.
"""

from __future__ import annotations

import os
import signal
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from tests.fakes import FakeTransport, fixture_bytes, ok
from vs.jobs import ingest
from vs.jobs.settings import ROOT, Settings
from vs.model.migrate import normalize_url, upgrade
from vs.sources import cisa_kev, epss
from vs.sources.run import RunStatus
from vs.store import Ingestor

URL = os.environ.get("VS_TEST_DATABASE_URL")
# El catálogo del fixture es del 2026-11-25: con este reloj está dentro del umbral de 7 días.
NOW = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
KEV_CVES = ["CVE-2026-103406", "CVE-2026-133469", "CVE-2026-140001"]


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


def kev_transport() -> FakeTransport:
    return FakeTransport({cisa_kev.DEFAULT_URL: ok(fixture_bytes("cisa-kev", "kev.json"))})


def otra_sesion(url: str, sql: str, **params) -> list:
    """Lee con un motor y una conexión nuevos: solo ve lo confirmado."""
    engine = create_engine(normalize_url(url))
    try:
        with engine.connect() as conn:
            return list(conn.execute(text(sql), params).all())
    finally:
        engine.dispose()


def scalar(url: str, sql: str, **params):
    found = otra_sesion(url, sql, **params)
    return found[0][0] if found else None


def lineas_log(monkeypatch) -> list[dict[str, Any]]:
    """Recoge el log del job: la parada se declara en él y no cuenta como fallo de la fuente."""
    dichas: list[dict[str, Any]] = []

    def vistos(event: str, **campos: Any) -> None:
        dichas.append({"event": event, **campos})

    monkeypatch.setattr(ingest, "log", vistos)
    return dichas


# -- el manejador temporal ---------------------------------------------------------------------


def test_the_handler_is_put_in_and_restored_on_exit(monkeypatch):
    visto: list[tuple[int, Any]] = []
    el_de_antes = object()

    def cambia(sig: int, fn: Any) -> Any:
        visto.append((sig, fn))
        return el_de_antes

    monkeypatch.setattr(ingest.signal, "signal", cambia)
    with ingest._sigterm_marca_parada():
        pass
    assert [sig for sig, _ in visto] == [signal.SIGTERM, signal.SIGTERM]
    assert visto[0][1] is ingest._pedir_parada
    assert visto[1][1] is el_de_antes  # al salir, el de antes
    assert not ingest._parada_pedida()


def test_sigterm_only_marks_the_stop():
    previo = signal.getsignal(signal.SIGTERM)
    try:
        with ingest._sigterm_marca_parada():
            os.kill(os.getpid(), signal.SIGTERM)  # se entrega ya y el proceso sigue vivo
            assert ingest._parada_pedida()
        assert not ingest._parada_pedida()  # la marca no sobrevive a la ejecución
        assert signal.getsignal(signal.SIGTERM) is previo
    finally:
        signal.signal(signal.SIGTERM, previo)
        ingest._parada = False  # noqa: SLF001 - el proceso de las pruebas sigue vivo


# -- parada con una fuente en curso (PostgreSQL) ------------------------------------------------


def test_signal_while_the_first_source_is_read_saves_it_and_starts_nothing_more(
    db_url, tmp_path, monkeypatch
):
    """La señal llega con KEV en curso: EPSS es la siguiente y no se empieza."""
    s = settings(tmp_path, db_url, "cisa_kev", "epss")
    antes = signal.getsignal(signal.SIGTERM)
    leidas: list[str] = []
    original = cisa_kev.CisaKevConnector.fetch

    def fetch(self):
        leidas.append(self.name)
        os.kill(os.getpid(), signal.SIGTERM)  # a mitad de la primera fuente
        return original(self)

    monkeypatch.setattr(cisa_kev.CisaKevConnector, "fetch", fetch)
    monkeypatch.setattr(epss.EpssConnector, "fetch", lambda self: leidas.append(self.name) or [])
    dichas = lineas_log(monkeypatch)

    assert ingest.run(s, transport=kev_transport(), clock=lambda: NOW) == 1
    assert leidas == ["cisa_kev"]  # la siguiente no se empezó
    assert [d["source"] for d in dichas if d["event"] == "source_run_skipped"] == ["epss"]
    assert scalar(db_url, "SELECT count(*) FROM source_run WHERE source = 'epss'") == 0
    # El manejador se restituye también cuando la ejecución acaba con parada.
    assert signal.getsignal(signal.SIGTERM) is antes
    assert not ingest._parada_pedida()


def test_a_later_source_is_started_normally_when_nobody_asks_to_stop(db_url, tmp_path, monkeypatch):
    """Sin señal, tras la primera va la segunda y no hay parada inventada."""
    s = settings(tmp_path, db_url, "cisa_kev", "epss")
    leidas: list[str] = []
    monkeypatch.setattr(epss.EpssConnector, "fetch", lambda self: leidas.append(self.name) or [])
    # Una fuente en UNKNOWN queda registrada como tal y no cuenta como fallo: código 0.
    assert ingest.run(s, transport=kev_transport(), clock=lambda: NOW) == 0
    assert leidas == ["epss"]
    assert [f[0] for f in otra_sesion(db_url, "SELECT source FROM source_run ORDER BY id")] == [
        "cisa_kev",
        "epss",
    ]
    assert not ingest._parada_pedida()


def test_what_was_saved_before_the_stop_is_visible_from_another_session(
    db_url, tmp_path, monkeypatch
):
    """En cuanto KEV se guarda, otra conexión ve su ejecución y sus tres señales."""
    s = settings(tmp_path, db_url, "cisa_kev", "epss")
    guardar = Ingestor.save
    vistos: list[tuple[str, int, int]] = []

    def save(self, result):
        guardado = guardar(self, result)
        vistos.append(
            (
                result.source,
                otra_sesion(db_url, "SELECT count(*) FROM signal")[0][0],
                otra_sesion(db_url, "SELECT count(*) FROM source_run")[0][0],
            )
        )
        return guardado

    monkeypatch.setattr(ingest.Ingestor, "save", save)
    monkeypatch.setattr(ingest, "_parada_pedida", lambda: bool(vistos))  # se pide al guardar KEV
    assert ingest.run(s, transport=kev_transport(), clock=lambda: NOW) == 1

    assert vistos == [("cisa_kev", len(KEV_CVES), 1)]
    assert otra_sesion(db_url, "SELECT source, status FROM source_run") == [
        ("cisa_kev", RunStatus.OK.value)
    ]


def test_a_stop_leaves_no_partial_run(db_url, tmp_path, monkeypatch):
    """La parada no se disfraza de ejecución a medias ni de fallo de la fuente."""
    s = settings(tmp_path, db_url, "cisa_kev", "epss")
    leidas: list[str] = []
    monkeypatch.setattr(epss.EpssConnector, "fetch", lambda self: leidas.append(self.name) or [])
    monkeypatch.setattr(ingest, "_parada_pedida", lambda: bool(leidas) or _ya_hay_kev(db_url))
    assert ingest.run(s, transport=kev_transport(), clock=lambda: NOW) == 1
    assert leidas == []
    assert [f[0] for f in otra_sesion(db_url, "SELECT status FROM source_run")] == [
        RunStatus.OK.value
    ]
    assert scalar(db_url, "SELECT count(*) FROM source_run WHERE status = 'partial'") == 0
    assert scalar(db_url, "SELECT count(*) FROM signal WHERE source = 'epss'") == 0


def _ya_hay_kev(url: str) -> bool:
    return bool(otra_sesion(url, "SELECT 1 FROM source_run WHERE source = 'cisa_kev'"))


def test_a_failure_while_saving_is_unknown_and_not_an_ok(db_url, tmp_path, monkeypatch):
    """Fail-closed igual con el manejador: lo que no se pudo guardar no queda como OK."""
    s = settings(tmp_path, db_url, "cisa_kev")
    guardar = Ingestor.save
    llamadas: list[str] = []

    def save(self, result):
        llamadas.append(result.status.value)
        if len(llamadas) == 1:
            raise RuntimeError("corte al guardar")
        return guardar(self, result)

    monkeypatch.setattr(ingest.Ingestor, "save", save)
    assert ingest.run(s, transport=kev_transport(), clock=lambda: NOW) == 1
    assert llamadas == [RunStatus.OK.value, RunStatus.UNKNOWN.value]
    assert [f[0] for f in otra_sesion(db_url, "SELECT status FROM source_run")] == [
        RunStatus.UNKNOWN.value
    ]
    assert scalar(db_url, "SELECT count(*) FROM signal") == 0
