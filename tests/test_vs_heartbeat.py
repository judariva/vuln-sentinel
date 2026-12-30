"""Salud que emite el latido de ingesta a partir del historial persistido."""

from datetime import timedelta

from sqlalchemy.orm import Session

from tests.fakes import FakeTransport
from tests.test_jobs import T1, fresh_db_url, settings, transport  # noqa: F401 - fixture
from vs.heartbeat import FakeHeartbeatClient
from vs.jobs import ingest
from vs.jobs.settings import run_main
from vs.model.schema import Source, SourceRun
from vs.store import connect, set_state


def latido(cfg, ahora, job):
    cliente = FakeHeartbeatClient()
    assert (
        run_main(
            job,
            ingest.JOB,
            unknown=ingest.health_now,
            clock=lambda: ahora,
            heartbeat=cliente,
            env={"VS_DATABASE_URL": cfg.database_url, "VS_INSTANCE": str(cfg.instance_path)},
        )
        == 0
    )
    (fila,) = cliente.rows
    return fila


def test_salto_por_cadencia_no_es_caida(fresh_db_url, tmp_path):  # noqa: F811
    cfg = settings(tmp_path, fresh_db_url)
    assert ingest.run(cfg, transport=transport(1), clock=lambda: T1) == 0
    ahora = T1 + timedelta(minutes=1)
    sin_lecturas = FakeTransport()
    fila = latido(cfg, ahora, lambda s: ingest.run(s, transport=sin_lecturas, clock=lambda: ahora))
    assert sin_lecturas.calls == []
    assert fila["UnknownSources"] == []
    assert fila["Outcome"] == "ok"


def test_racha_real_y_vencimiento_del_aplazamiento(fresh_db_url, tmp_path):  # noqa: F811
    cfg = settings(tmp_path, fresh_db_url)
    umbral = timedelta(hours=3)
    engine = connect(fresh_db_url)
    try:
        with Session(engine) as session, session.begin():
            for nombre in ("cvelistv5", "cisa_kev"):
                session.add(Source(name=nombre, freshness_threshold=umbral, license_class="open"))
            session.flush()
            for minutos in (-10, -5):
                inicio = T1 + timedelta(minutes=minutos)
                session.add(
                    SourceRun(
                        source="cvelistv5", started_at=inicio, finished_at=inicio, status="unknown"
                    )
                )
            marca = {"deferred_since": T1.isoformat(), "threshold_s": umbral.total_seconds()}
            set_state(session, "ingest:deferred", {"cisa_kev": marca, "cvelistv5": marca}, T1)
    finally:
        engine.dispose()

    # El aplazamiento no reinicia una racha real de más de dos horas.
    fallo = {"source": "cvelistv5", "since": "2026-11-26T08:50:00Z"}
    vence = T1 + umbral
    assert latido(cfg, vence, lambda _: 0)["UnknownSources"] == [fallo]
    assert latido(cfg, vence + timedelta(seconds=1), lambda _: 0)["UnknownSources"] == [
        {"source": "cisa_kev", "since": "2026-11-26T12:00:00Z"},
        fallo,
    ]
