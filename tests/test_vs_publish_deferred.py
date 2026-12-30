"""Salud visible en los índices publicados a partir de las ejecuciones y el estado de ingesta."""

import json
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from tests.test_jobs import fresh_db_url, settings  # noqa: F401 - fixture de PostgreSQL
from vs.jobs import publish
from vs.model.schema import Source, SourceRun
from vs.store import connect, set_state

INICIO = datetime(2026, 11, 26, 9, tzinfo=UTC)
UMBRAL = timedelta(hours=3)


@pytest.mark.parametrize("con_marca", [True, False], ids=["aplazada", "sin_estado"])
def test_salud_publicada_al_cruzar_el_umbral(fresh_db_url, tmp_path, con_marca):  # noqa: F811
    cfg = settings(tmp_path, fresh_db_url)
    engine = connect(fresh_db_url)
    try:
        with Session(engine) as session, session.begin():
            for nombre, resultado in [("cisa_kev", "ok"), ("cvelistv5", "unknown")]:
                session.add(Source(name=nombre, freshness_threshold=UMBRAL, license_class="open"))
                session.flush()
                session.add(
                    SourceRun(
                        source=nombre,
                        started_at=INICIO - timedelta(minutes=5),
                        finished_at=INICIO - timedelta(minutes=4),
                        status=resultado,
                    )
                )
            if con_marca:
                set_state(
                    session,
                    "ingest:deferred",
                    {
                        "cisa_kev": {"deferred_since": INICIO.isoformat(), "threshold_s": 10800},
                        "cvelistv5": {"deferred_since": INICIO.isoformat(), "threshold_s": None},
                    },
                    INICIO,
                )
    finally:
        engine.dispose()

    for desfase in [-1, 1]:
        ahora = INICIO + UMBRAL + timedelta(seconds=desfase)
        assert publish.run(cfg, clock=lambda: ahora) == 0  # noqa: B023 - llamada síncrona
        vencida = con_marca and desfase > 0
        for feed in ["all", "alerts"]:
            indice = cfg.feed_dir / "v1" / "feed" / feed / "changes" / "index.json"
            assert json.loads(indice.read_bytes())["sources"] == [
                {
                    "name": "cisa_kev",
                    "status": "unknown" if vencida else "ok",
                    "since": "2026-11-26T12:00:00Z" if vencida else "2026-11-26T08:55:00Z",
                },
                {"name": "cvelistv5", "status": "unknown", "since": "2026-11-26T08:55:00Z"},
            ]
