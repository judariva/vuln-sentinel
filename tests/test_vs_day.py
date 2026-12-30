"""Un día de cron contra PostgreSQL, con entradas locales y duraciones simuladas."""

import gzip
import json
from collections import Counter
from datetime import timedelta

from tests.fakes import fixture_bytes, ok
from tests.test_vs_budget import Clock, estado
from tests.test_vs_due import DELTA, T0, lineas_log, scalar, settings, source_runs, transporte
from tests.test_vs_due import db_url as db_url
from vs.jobs import ingest
from vs.sources import cvelistv5, epss, ghsa
from vs.sources.base import Connector

# Segundos de lectura y de guardado. Las cuatro fuentes juntas no caben ni en 280 s.
COSTES = {"cvelistv5": (18, 12), "cisa_kev": (14, 6), "epss": (45, 105), "ghsa": (40, 76)}
PASO = timedelta(minutes=5)


def test_dia_completo_de_ingesta(db_url, tmp_path, monkeypatch):
    config = settings(tmp_path, db_url, *COSTES)
    dia = (T0 + timedelta(days=1)).replace(hour=0)
    reloj = Clock()
    http = transporte()
    csv = fixture_bytes("epss", "epss_scores.csv").splitlines(keepends=True)
    csv[0] = f"#model_version:v1,score_date:{dia.isoformat()}\n".encode()
    http.routes[epss.DEFAULT_URL] = ok(gzip.compress(b"".join(csv)))
    pagina = json.loads(fixture_bytes("ghsa", "page1.json"))
    for aviso in pagina:
        aviso["updated_at"] = dia.isoformat()
    ghsa_url = f"{ghsa.DEFAULT_API_URL}?type=reviewed&sort=updated&direction=desc&per_page=100"
    http.routes[ghsa_url] = ok(json.dumps(pagina).encode())
    delta = json.loads(DELTA)
    # Coste conocido de GHSA: cuando coincide con la publicación de EPSS toca aplazarla.
    estado(db_url, "ingest:durations", {"ghsa": sum(COSTES["ghsa"])})
    leer = Connector.records
    guardar = ingest.Ingestor.save

    def lectura(self):
        reloj.advance(COSTES[self.name][0])
        yield from leer(self)

    def guardado(self, result):
        saved = guardar(self, result)
        reloj.advance(COSTES[result.source][1])
        return saved

    monkeypatch.setattr(Connector, "records", lectura)
    monkeypatch.setattr(ingest.Ingestor, "save", guardado)
    logs = lineas_log(monkeypatch)
    duraciones = []
    for ciclo in range(288):
        inicio = dia + ciclo * PASO
        reloj.at = inicio
        delta[0]["fetchTime"] = inicio.isoformat()
        http.routes[cvelistv5.DEFAULT_DELTA_LOG_URL] = ok(json.dumps(delta).encode())
        assert ingest.run(config, transport=http, clock=reloj) == 0, ciclo
        duraciones.append((reloj() - inicio).total_seconds())

    por_ciclo = [Counter() for _ in duraciones]
    for fuente, estado_run, inicio, fin in source_runs(db_url):
        ciclo = (inicio - dia) // PASO
        assert 0 <= ciclo < len(por_ciclo)
        assert estado_run == "ok", (ciclo, fuente, estado_run)
        assert fin - inicio == timedelta(seconds=COSTES[fuente][0]), (ciclo, fuente)
        por_ciclo[ciclo][fuente] += 1
    for ciclo, (duracion, fuentes) in enumerate(zip(duraciones, por_ciclo, strict=True)):
        assert duracion == sum(n * sum(COSTES[f]) for f, n in fuentes.items()), ciclo
        assert duracion <= 280, (ciclo, duracion)

    assert any(log["event"] == "source_deferred" and log["source"] == "ghsa" for log in logs)
    assert any(f["ghsa"] for f in por_ciclo[1:])
    assert sum(f["epss"] for f in por_ciclo) == 1
    assert scalar(db_url, "SELECT count(*) FROM signal WHERE source = 'epss'") > 0
    for fuente in ("cvelistv5", "cisa_kev"):
        faltas = [i for i, fuentes in enumerate(por_ciclo) if fuentes[fuente] != 1]
        assert not faltas, (fuente, len(faltas), faltas[:10])
