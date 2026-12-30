"""Referencia reproducible de la ingesta diaria de EPSS (punto 4, el «antes»).

Mide dónde se va el tiempo al leer y guardar EPSS antes de tocarlo, y deja la huella de las tablas
que después tienen que salir igual (mismos hechos, evaluaciones y cambios de nivel). Lo que se mide
es el circuito real del job, sin planificador y sin preparación:

    only_known(conector, CVE conocidas) → run_source(..., clock=reloj inyectado) → Ingestor.save

Escenario: 430.000 filas de EPSS publicadas hoy para 420.000 CVE distintas, de las que 20.000 ya
están en `vulnerability` (y se les inyectan estados previos: señales, evaluaciones, alertas y
cambios de nivel, que es lo que hace que EPSS vuelva a evaluar). El CVSS de esas CVE es el de
EPSS: 20.000 evaluaciones por ejecución. Se ejecuta dos veces con el mismo CSV y el mismo reloj:
la primera guarda 20.000 hechos, la segunda es idempotente (0 guardados, 20.000 repetidos).

Medido con `time.process_time` (CPU del proceso, no reloj de pared) en todo lo que va desde que se
pide el CSV hasta que la transacción cierra. Fuera: las migraciones, el generador del CSV y la
semilla. La huella cubre solo `vulnerability`, `signal`, `affected_product`, `rule_evaluation`,
`alert` y `alert_level_history`: `fact_seen` y `source_run` dicen cuándo y por qué ejecución se
guardó, y su contenido no tiene que coincidir con el «después».

Uso (necesita PostgreSQL; `pg-pruebas` da una base desechable):

    export VS_TEST_DATABASE_URL=$(pg-pruebas)
    PYTHONPATH=src /opt/vs/bin/python -m pytest -q --tb=short -s tests/test_vs_epss_measure.py

Las cifras salen por stdout y quedan en `MEDIDA.md`. Un destino distinto para el JSON crudo de las
dos ejecuciones: `VS_MEASURE_OUT=/tmp/medida-epss.json`. Reproductor y comparador de dos medidas:

    PYTHONPATH=src: ROOT=tests/test_vs_epss_measure.py
    /opt/vs/bin/python -m tests.test_vs_epss_measure antes.json       # reproduce y escribe
    /opt/vs/bin/python -m tests.test_vs_epss_measure --contrasta antes.json despues.json

`--contrasta` falla si cambia la huella, si el «después» guarda o evalúa cosa distinta, o si no
baja al menos a la mitad el CPU total y el de leer+guardar (objetivo del punto 4).

Este fichero se salta solo si no hay `VS_TEST_DATABASE_URL` y no es el módulo que se lanza a mano
(`__main__`): lanzado a mano crea su base con `pg-pruebas` si la variable no está.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

# -- escenario -----------------------------------------------------------------------------------

ROWS = 430_000  # filas del CSV diario
KNOWN = 20_000  # de esas CVE, las que ya están en `vulnerability`
BASE = 100_000  # CVE-2026-{BASE + i}: las KNOWN primeras son las conocidas
NOW = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
SEEDED_AT = NOW - timedelta(days=3)
SCORE_DATE = NOW.replace(hour=0, minute=0, second=0, microsecond=0)
MODEL_VERSION = "v2026.12.21"
CSV_URL = "https://epss.empiricalsecurity.com/epss_scores-current.csv.gz"
MAX_DELTA_CPU_S = 60.0  # cuánto puede correr «después» respecto a «antes» sin ser un cambio
TABLES = (
    "vulnerability",
    "affected_product",
    "signal",
    "rule_evaluation",
    "alert",
    "alert_level_history",
)
PHASES = ("leer", "guardar")
# Lo que se compara entre dos medidas, además de la huella de las tablas.
FACTS = ("seen", "stored", "duplicates", "unknown_cve", "evaluations", "alerts")

# Instantánea de 4a (a30852a), no de una ejecución del código que se está probando.
REFERENCIA_4A = {
    "vulnerability": (20_000, "bf65a49bb9338280929ab083ce4d55956b1d7d4ef712350e177822bdc0cdb2bf"),
    "affected_product": (
        20_000,
        "c650343b286cde5b5eb0663181567e47ff7824b136f8a24bf8fede8a5344a33a",
    ),
    "signal": (46_667, "823e696e331a2df3afe2680fbd92d9f213b85ebd6fb3bdd9dc7a0442286cc5e7"),
    "rule_evaluation": (60_000, "333d18ff9338b1b2d7c2a514998da7920bdf43c181de4c1cf6fd0588719c5e6f"),
    "alert": (20_000, "07bd653f23dec1d7b5882da5885d6515fcff8c3ac913dddb0e9a913a847e2af2"),
    "alert_level_history": (
        20_000,
        "eb9b38a1cb6519a328bb5166d9dc1ceea1624d0fc3f7e78b477943498ad24c44",
    ),
}


def cve_ids() -> list[str]:
    """Las 420.000 CVE del CSV, en el orden en que salen: 20.000 conocidas y 400.000 no."""
    return [f"CVE-2026-{BASE + i}" for i in range(ROWS)]


def epss_value(i: int) -> tuple[float, float]:
    """`(epss, percentile)` deterministas y distintos de cero."""
    epss = round(((i * 7919) % 100_000) / 100_000, 5)
    return epss, round(1.0 - epss, 5)


def csv_bytes() -> bytes:
    """El CSV gzip como lo descarga el conector: cabecera `#…` y `cve,epss,percentile`."""
    fecha = SCORE_DATE.isoformat().replace("+00:00", "Z")
    lines = [f"#model_version:{MODEL_VERSION},score_date:{fecha}", "cve,epss,percentile"]
    values = map(epss_value, range(ROWS))
    lines += [f"{cve},{e:.5f},{p:.5f}" for cve, (e, p) in zip(cve_ids(), values, strict=True)]
    return gzip.compress(("\n".join(lines) + "\n").encode(), compresslevel=1)


class Reloj:
    """Reloj funcional inyectado: no lee la hora real y solo avanza cuando se le pide."""

    def __init__(self, start: datetime) -> None:
        self.now = start
        self.lecturas = 0

    def __call__(self) -> datetime:
        self.lecturas += 1
        return self.now

    def espera(self, seconds: float) -> float:
        """Avanza el reloj `seconds` y los devuelve (encadenar)."""
        self.now += timedelta(seconds=seconds)
        return seconds


class TransporteCSV:
    """Transporte con el CSV ya en memoria. Deja fuera la descarga real (red prohibida)."""

    def __init__(self, body: bytes) -> None:
        self.body = body
        self.llamadas: list[str] = []

    def get(self, url: str, *, headers=None, timeout: float = 0.0):
        from vs.sources.http import Response

        self.llamadas.append(url)
        return Response(200, self.body, {})


# -- PostgreSQL desechable -----------------------------------------------------------------------


def _pg_pruebas() -> str:
    """URL de una base nueva creada con `pg-pruebas` (varias sesiones no se pisan)."""
    exe = shutil.which("pg-pruebas")
    if exe is None:
        raise RuntimeError("falta `pg-pruebas` y VS_TEST_DATABASE_URL")
    out = subprocess.run(  # noqa: S603 - ruta absoluta resuelta con `which`
        [exe], capture_output=True, text=True, check=True, timeout=120
    )
    return out.stdout.strip()


def url_base() -> str | None:
    return os.environ.get("VS_TEST_DATABASE_URL") or None


def _url_admin(url: str) -> Any:
    from sqlalchemy.engine import make_url

    from vs.model.migrate import normalize_url

    return make_url(normalize_url(url))


def crea_base(admin_url: Any) -> str:
    name = f"vs_medida_{uuid.uuid4().hex[:12]}"
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{name}"'))
    finally:
        admin.dispose()
    return admin_url.set(database=name).render_as_string(hide_password=False)


def borra_base(admin_url: Any, url: str) -> None:
    from sqlalchemy.engine import make_url

    name = make_url(url).database
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
    finally:
        admin.dispose()


@pytest.fixture(scope="module")
def db() -> Iterator[str]:
    """Base desechable con el esquema migrado; se borra al terminar el módulo."""
    base = url_base()
    if not base:
        if __name__ != "__main__" and "pytest" in sys.modules:
            pytest.skip("sin VS_TEST_DATABASE_URL (usa `pg-pruebas`)")
        base = _pg_pruebas()
    from vs.model.migrate import upgrade

    admin_url = _url_admin(base)
    url = crea_base(admin_url)
    try:
        upgrade(url)
        yield url
    finally:
        borra_base(admin_url, url)


# -- semilla: una ingesta normal de cvelistV5 antes de la de EPSS ---------------------------------


def _rec(source: str, cve: str, kind: str, value: dict, entity: str, url=None):
    from vs.sources.base import Entity, LicenseClass, Record

    return Record(
        source=source,
        cve_id=cve,
        kind=kind,
        license_class=LicenseClass.OPEN,
        entity=Entity(entity),
        value=value,
        source_published_at=SEEDED_AT,
        observed_at=SEEDED_AT,
        baseline=False,
        url=url,
    )


def semilla() -> list:
    """Hechos de cvelistV5 de las 20.000 conocidas: CVE, producto y CVSS (señal `cvss`)."""
    out = []
    for i in range(KNOWN):
        cve = f"CVE-2026-{BASE + i}"
        epss, _ = epss_value(i)
        out.append(
            _rec(
                "cvelistv5",
                cve,
                "vulnerability",
                {
                    "cna": "acme",
                    "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
                    "cvss_source": "cna",
                    "cwe": ["CWE-79"],
                    "vendor": "acme",
                    "product": f"widget-{i % 97}",
                    "disputed": False,
                    "withdrawn_at": None,
                },
                "vulnerability",
            )
        )
        out.append(
            _rec(
                "cvelistv5",
                cve,
                "affected_product",
                {
                    "vendor": "acme",
                    "product": f"widget-{i % 97}",
                    "cpe": None,
                    "purl": None,
                    "ecosystem": None,
                    "ranges": [{"type": "cve5", "v": "1.0"}],
                    "range_source": "cna:acme",
                },
                "affected_product",
            )
        )
        out.append(
            _rec(
                "cvelistv5",
                cve,
                "cvss",
                {"score": round(5.0 + epss * 5.0, 1), "vector": "CVSS:3.1/AV:N/AC:L"},
                "signal",
            )
        )
    return out


def siembra(engine, connectors=None) -> dict[str, float]:
    """Carga inicial de cvelistV5 con el `Ingestor` real (fuera de la medida)."""
    from sqlalchemy.orm import Session

    from vs.feed.rights import PUBLIC
    from vs.instance import load_instance
    from vs.rules.lists import EMPTY_LISTS
    from vs.sources.run import RunStatus, SourceRunResult
    from vs.store import Ingestor, ensure_sources

    t0 = time.process_time()
    with Session(engine) as session, session.begin():
        ensure_sources(session, connectors or _conectores_reales())
    inst = load_instance(ROOT / "config" / "instance.public.yaml")
    ingestor = Ingestor(engine, inst, PUBLIC, EMPTY_LISTS)
    at = SEEDED_AT
    run = SourceRunResult(
        "cvelistv5", at, at + timedelta(seconds=1), RunStatus.OK, records=semilla(), data_as_of=at
    )
    with Session(engine) as session, session.begin():
        run_id = ingestor._insert_run(session, run)
        ingestor._ingest(session, run, run_id, list(run.records), _stats())
    return {"semilla": time.process_time() - t0}


def _conectores_reales() -> list:
    """Los conectores de la instancia pública, como los construye el job (`ensure_sources`)."""
    from vs.instance import load_instance

    return list(load_instance(ROOT / "config" / "instance.public.yaml").build_connectors())


def _stats():
    from vs.store import IngestStats

    return IngestStats()


def estado_previo(engine) -> None:
    """Señales, evaluaciones, alertas y cambios de nivel previos de las CVE conocidas.

    Es lo que tiene guardado una CVE que ya alertó antes de la ejecución de EPSS: sin ello, el
    «antes» mediría un día sin historial. Una de cada tres CVE tiene una señal `kev_cisa` previa,
    todas una evaluación no elegible del día anterior y una alerta en C con su cambio.
    """
    with engine.begin() as conn:
        sql_signal = (
            "INSERT INTO signal (cve_id, kind, value, source, source_published_at, observed_at,"
            " baseline, license_class) VALUES (:cve, 'kev_cisa', CAST(:value AS jsonb), 'cisa_kev',"
            " NULL, :at, false, 'open')"
        )
        sql_eval = (
            "INSERT INTO rule_evaluation (cve_id, evaluated_at, eligible, exposed, impact_class,"
            " exploit_rule, result_level, rules_version, computed_level)"
            " VALUES (:cve, :at, false, true, 'rce', 'E1', 'C', '2', 'C')"
        )
        sql_alert = (
            "INSERT INTO alert (alert_id, cve_id, level, reason, status, first_published_at,"
            " modified_at) VALUES (:aid, :cve, 'C', '{seed}', 'active', :at, :at)"
        )
        sql_hist = (
            "INSERT INTO alert_level_history (alert_id, level_from, level_to, reason, decided_by,"
            " at) VALUES (:aid, 'none', 'C', '{seed}', 'rules', :at)"
        )
        for i in range(KNOWN):
            cve = f"CVE-2026-{BASE + i}"
            aid = f"VS-{cve}"
            at = SEEDED_AT + timedelta(hours=1)
            if i % 3 == 0:
                conn.execute(
                    text(sql_signal),
                    {"cve": cve, "value": json.dumps({"date_added": "2026-12-19"}), "at": at},
                )
            conn.execute(text(sql_eval), {"cve": cve, "at": at})
            conn.execute(text(sql_alert), {"aid": aid, "cve": cve, "at": at})
            conn.execute(text(sql_hist), {"aid": aid, "at": at})


# -- huella de las tablas ------------------------------------------------------------------------


def huellas(engine) -> dict[str, Any]:
    """Hash de cada tabla, con sus filas en orden determinista y `id` sustituidos por su lugar.

    Los `id` son seriales: cambian con cualquier otro orden de inserción y no son el contrato. Un
    `id` que aparece dentro de otra fila (`alert_id` no: es `VS-CVE-…`) se sustituye por ese lugar,
    así que la huella compara la forma de las relaciones. Se incluyen también los recuentos.
    """
    out: dict[str, Any] = {}
    with engine.connect() as conn:
        sig_pos = {
            int(i): n
            for n, i in enumerate(conn.execute(text("SELECT id FROM signal ORDER BY id")).scalars())
        }
        out["signal"] = _huella(conn, "signal", sig_pos)
        out["alert_level_history"] = _huella(conn, "alert_level_history", sig_pos)
        for table in ("vulnerability", "affected_product", "rule_evaluation", "alert"):
            out[table] = _huella(conn, table, sig_pos)
    return out


def _huella(conn, table: str, sig_pos: dict[int, int]) -> dict[str, Any]:
    """Filas de `table` sin `id`, ordenadas por su contenido, en un sha256.

    `trigger_signal_id` (FK a `signal`) se sustituye por la posición de esa señal en el orden de
    `signal`: la relación cuenta, el número de serie no.
    """
    cols = [
        r[0]
        for r in conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns"
                " WHERE table_name = :t ORDER BY ordinal_position"
            ),
            {"t": table},
        )
    ]
    body = [c for c in cols if c != "id"]
    select = ", ".join(f'"{c}"' for c in body)
    filas = []
    for row in conn.execute(text(f"SELECT {select} FROM {table}")):  # noqa: S608 - `TABLES`
        fila = dict(zip(body, row, strict=True))
        for col, valor in fila.items():
            if isinstance(valor, datetime):  # zona explícita: el driver puede darla o no
                fila[col] = valor.astimezone(UTC).isoformat()
            elif col == "trigger_signal_id" and valor is not None:
                fila[col] = sig_pos.get(int(valor), -1)
        filas.append(json.dumps(fila, sort_keys=True, default=str, ensure_ascii=False))
    filas.sort()
    h = hashlib.sha256()
    for f in filas:
        h.update(f.encode())
        h.update(b"\n")
    return {"rows": len(filas), "sha256": h.hexdigest()}


def recuentos(engine) -> dict[str, int]:
    with engine.connect() as conn:
        return {
            t: int(conn.execute(text(f"SELECT count(*) FROM {t}")).scalar_one())  # noqa: S608
            for t in (*TABLES, "fact_seen", "source_run")
        }


# -- la medida -----------------------------------------------------------------------------------


def _connector(engine):
    """Conector EPSS real con el CSV del escenario servido por un transporte en memoria."""
    from vs.sources.epss import EpssConnector

    return EpssConnector(config={"url": CSV_URL}, transport=TransporteCSV(_CSV))


_CSV: bytes = b""


@dataclass
class Medida:
    nombre: str
    fases: dict[str, float] = field(default_factory=dict)
    total_cpu: float = 0.0
    preparacion_cpu: float = 0.0
    facts: dict[str, int] = field(default_factory=dict)
    huella: dict[str, Any] = field(default_factory=dict)
    recuentos: dict[str, int] = field(default_factory=dict)
    reloj_lecturas: int = 0

    def to_json(self) -> dict[str, Any]:
        return {
            "medida": self.nombre,
            "fases_cpu_s": self.fases,
            "total_cpu_s": round(self.total_cpu, 4),
            "preparacion_cpu_s": round(self.preparacion_cpu, 4),
            "facts": self.facts,
            "huella": self.huella,
            "recuentos": self.recuentos,
            "reloj_lecturas": self.reloj_lecturas,
        }


def ejecucion(engine, nombre: str) -> Medida:
    """El circuito del job para EPSS, una vez, con CPU por fase y reloj inyectado."""
    from sqlalchemy.orm import Session

    from vs.feed.rights import PUBLIC
    from vs.instance import load_instance
    from vs.jobs.ingest import only_known
    from vs.rules.lists import EMPTY_LISTS
    from vs.sources.run import run_source
    from vs.store import ENRICHMENT_ONLY, Ingestor, known_cves, source_state

    m = Medida(nombre)
    assert "epss" in ENRICHMENT_ONLY

    # Preparación: lo que el job hace en cada vuelta antes de leer (cada vez una sesión nueva).
    t = time.process_time()
    with Session(engine) as session:
        estado = source_state(session, "epss")
        conocidas = known_cves(session)
    conn = _connector(engine)
    only_known(conn, conocidas)
    m.preparacion_cpu = time.process_time() - t

    reloj = Reloj(NOW)
    t = time.process_time()
    res = run_source(
        conn,
        since=estado.cursor,
        baseline_completed_at=estado.baseline_completed_at,
        clock=reloj,
    )
    m.fases["leer"] = time.process_time() - t
    assert res.status.value == "ok", res.error
    # Leídas del CSV: todas. Las CVE que no conocemos no llegan al ejecutor (las filtra
    # `only_known`), así que `items_seen` cuenta las de CVE conocida.
    assert res.items_seen == KNOWN
    assert res.stats.get("unknown_cve_skipped") == ROWS - KNOWN

    ingestor = Ingestor(
        engine, load_instance(ROOT / "config" / "instance.public.yaml"), PUBLIC, EMPTY_LISTS
    )
    t = time.process_time()
    _, stats = ingestor.save(res)
    m.fases["guardar"] = time.process_time() - t

    m.total_cpu = m.fases["leer"] + m.fases["guardar"]
    m.facts = {
        "seen": res.items_seen,
        "stored": stats.stored,
        "duplicates": stats.duplicates,
        "unknown_cve": stats.unknown_cve,
        "evaluations": stats.evaluations,
        "alerts": len(stats.alerts),
    }
    m.huella = huellas(engine)
    m.recuentos = recuentos(engine)
    m.reloj_lecturas = reloj.lecturas
    return m


def _factor(antes: float, despues: float) -> str:
    return f"{antes / despues:.2f}×" if despues > 0 else "—"


def _informe(medidas: list[Medida]) -> str:
    cabeza = ["fase", *(m.nombre for m in medidas)]
    if len(medidas) == 2:
        cabeza.append("factor")
    filas = [cabeza]
    for fase in PHASES:
        vals = [m.fases[fase] for m in medidas]
        fila = [fase, *(f"{v:.2f}" for v in vals)]
        if len(medidas) == 2:
            fila.append(_factor(vals[0], vals[1]))
        filas.append(fila)
    for key, title in (("total_cpu", "total"), ("preparacion_cpu", "preparación")):
        vals = [getattr(m, key) for m in medidas]
        fila = [f"{title} (s CPU)", *(f"{v:.2f}" for v in vals)]
        if len(medidas) == 2:
            fila.append(_factor(vals[0], vals[1]))
        filas.append(fila)
    anchos = [max(len(f[i]) for f in filas) for i in range(len(filas[0]))]
    return "\n".join("  ".join(c.ljust(a) for c, a in zip(f, anchos, strict=True)) for f in filas)


def huella_texto(m: Medida) -> str:
    return "\n".join(
        f"  {t:<22} {m.huella[t]['rows']:>8} filas  {m.huella[t]['sha256']}" for t in TABLES
    )


def compara(antes: dict[str, Any], despues: dict[str, Any]) -> list[str]:
    """Diferencia de dos medidas. Lista vacía = mismo contrato y objetivo del punto 4 cumplido."""
    fallos: list[str] = []
    for t in TABLES:
        if antes["huella"][t] != despues["huella"][t]:
            fallos.append(
                f"tabla {t}: antes {antes['huella'][t]['rows']} filas "
                f"{antes['huella'][t]['sha256'][:16]}… ≠ después "
                f"{despues['huella'][t]['rows']} filas {despues['huella'][t]['sha256'][:16]}…"
            )
    for k in FACTS:
        if antes["facts"].get(k) != despues["facts"].get(k):
            fallos.append(f"{k}: antes {antes['facts'].get(k)} ≠ después {despues['facts'].get(k)}")
    for cond in ("seen", "stored", "duplicates", "unknown_cve", "evaluations"):
        if not isinstance(despues["facts"].get(cond), int):
            fallos.append(f"{cond} no es un entero: {despues['facts'].get(cond)!r}")
    if antes["huella"].get("alert", {}).get("rows") != despues["huella"].get("alert", {}).get(
        "rows"
    ):
        fallos.append("alert: no coinciden los cambios de nivel publicados")
    a_total, d_total = antes["total_cpu_s"], despues["total_cpu_s"]
    if d_total > a_total / 2:
        fallos.append(f"CPU total {d_total:.2f} s: no baja a la mitad de {a_total:.2f} s")
    a_fase = antes["fases_cpu_s"].get("leer", 0) + antes["fases_cpu_s"].get("guardar", 0)
    d_fase = despues["fases_cpu_s"].get("leer", 0) + despues["fases_cpu_s"].get("guardar", 0)
    if d_fase > a_fase / 2:
        fallos.append(f"CPU de leer+guardar {d_fase:.2f} s: no baja a la mitad de {a_fase:.2f} s")
    resta = d_total - a_total
    if abs(resta) > MAX_DELTA_CPU_S and resta > 0:
        fallos.append(f"CPU total sube {resta:.1f} s (margen {MAX_DELTA_CPU_S:.0f} s)")
    return fallos


# -- la prueba -----------------------------------------------------------------------------------


@pytest.mark.db
def test_epss_daily_reference(db: str, tmp_path: Path) -> None:
    """Mide el «antes» y deja la huella de referencia; la repetición es idempotente."""
    global _CSV
    engine = create_engine(db)
    try:
        t = time.process_time()
        _CSV = csv_bytes()
        gen_cpu = time.process_time() - t
        print(
            f"\nCSV: {ROWS:,} filas, {len(_CSV) / 1e6:.1f} MB gzip"
            f" (generado en {gen_cpu:.1f} s CPU)"
        )
        prep = siembra(engine)
        print(f"semilla cvelistV5: {KNOWN:,} CVE, {prep['semilla']:.1f} s CPU (fuera de la medida)")
        estado_previo(engine)

        primera = ejecucion(engine, "primera")
        antes = primera.to_json()
        segunda = ejecucion(engine, "repetición")
        despues = segunda.to_json()

        assert primera.facts == {
            "seen": KNOWN,
            "stored": KNOWN,
            "duplicates": 0,
            "unknown_cve": 0,
            "evaluations": KNOWN,
            "alerts": 0,  # EPSS no crea CVE ni alerta y no sube el nivel publicado
        }, primera.facts
        assert segunda.facts == {
            "seen": KNOWN,
            "stored": 0,
            "duplicates": KNOWN,
            "unknown_cve": 0,
            "evaluations": 0,
            "alerts": 0,
        }, segunda.facts
        # Idempotente: la repetición no toca ninguna tabla de hechos ni de evaluaciones. Solo
        # `source_run` crece (una fila por ejecución), y `fact_seen` no: no hay hechos nuevos.
        assert primera.huella == segunda.huella
        assert {k: v for k, v in primera.recuentos.items() if k != "source_run"} == {
            k: v for k, v in segunda.recuentos.items() if k != "source_run"
        }
        assert segunda.recuentos["source_run"] == primera.recuentos["source_run"] + 1
        assert primera.reloj_lecturas == segunda.reloj_lecturas == 2  # inicio y fin, nada más

        print("\nCPU por fase (segundos de proceso, reloj inyectado):")
        print(_informe([primera, segunda]))
        print("\nHuella de las tablas (primera ejecución):")
        print(huella_texto(primera))

        destino = os.environ.get("VS_MEASURE_OUT") or str(tmp_path / "medida-epss.json")
        Path(destino).write_text(
            json.dumps(
                {
                    "escenario": {
                        "filas": ROWS,
                        "cve_conocidas": KNOWN,
                        "plataforma": platform.platform(),
                        "python": platform.python_version(),
                        "cpu_count": os.cpu_count(),
                    },
                    "medidas": [antes, despues],
                },
                indent=2,
                ensure_ascii=False,
            )
            + "\n",
            encoding="utf-8",
        )
        print(f"\nJSON de la medida: {destino}")
        for medida, runs in ((primera, 2), (segunda, 3)):
            assert medida.huella == {
                tabla: {"rows": filas, "sha256": sha}
                for tabla, (filas, sha) in REFERENCIA_4A.items()
            }
            assert medida.recuentos["fact_seen"] == 80_000
            assert medida.recuentos["source_run"] == runs
        # Objetivo de la publicación nueva; la repetición no guarda nada.
        assert primera.total_cpu <= 27.23 / 2, f"leer+guardar: {primera.total_cpu:.4f} s de CPU"
    finally:
        engine.dispose()


# -- reproductor y comparador (fuera de pytest) --------------------------------------------------


def _reproduce(destino: Path) -> dict[str, Any]:
    """Levanta una base desechable, mide y escribe el JSON (igual que la prueba)."""
    global _CSV
    from vs.model.migrate import upgrade

    base = url_base() or _pg_pruebas()
    admin_url = _url_admin(base)
    url = crea_base(admin_url)
    engine = create_engine(url)
    try:
        upgrade(url)
        _CSV = csv_bytes()
        siembra(engine)
        estado_previo(engine)
        primera = ejecucion(engine, "primera")
        segunda = ejecucion(engine, "repetición")
        doc = {
            "escenario": {
                "filas": ROWS,
                "cve_conocidas": KNOWN,
                "plataforma": platform.platform(),
                "python": platform.python_version(),
                "cpu_count": os.cpu_count(),
            },
            "medidas": [primera.to_json(), segunda.to_json()],
        }
        destino.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        return doc
    finally:
        engine.dispose()
        borra_base(admin_url, url)


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__.split("Uso (necesita PostgreSQL")[1].split("Este fichero")[0].strip())
        return 0
    if argv[0] == "--contrasta":
        antes = json.loads(Path(argv[1]).read_text(encoding="utf-8"))["medidas"][0]
        despues = json.loads(Path(argv[2]).read_text(encoding="utf-8"))["medidas"][0]
        m = [
            Medida("antes", antes["fases_cpu_s"], antes["total_cpu_s"], antes["preparacion_cpu_s"]),
            Medida(
                "después",
                despues["fases_cpu_s"],
                despues["total_cpu_s"],
                despues["preparacion_cpu_s"],
            ),
        ]
        print(_informe(m))
        fallos = compara(antes, despues)
        for f in fallos:
            print(f"FALLO: {f}")
        print("iguales" if not fallos else f"{len(fallos)} diferencias")
        return 1 if fallos else 0
    destino = Path(argv[0])
    doc = _reproduce(destino)
    print(f"escrito {destino}")
    print(json.dumps(doc["medidas"][0]["fases_cpu_s"], indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
