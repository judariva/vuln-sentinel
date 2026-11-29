"""VS-RULES-1: por qué la evaluación del día salía `none` y las reglas A/B/C con CVE reales.

Causa: el resumen del día (`vs.store.load_day`, documento `flow.json`, y la consulta
`funnel_daily` de las métricas) se quedaba con la **última** evaluación de cada CVE. El EPSS diario
guarda un hecho nuevo por CVE y día (su `score_date` cambia) y una actualización de cvelistV5 vuelve
a evaluar la CVE. Para una CVE antigua esas evaluaciones no son elegibles (§5.1) y su
`result_level` es `none` por definición, así que tapaban la evaluación elegible que había subido el
nivel ese mismo día. Ahora cuenta la elegible de nivel más alto (`day_evaluation`).

Las CVE son reales y públicas, de los fixtures del repositorio (origen, recorte y licencia en
`tests/fixtures/README.md` y `tests/fixtures/nginx2root/README.md`). Las listas son las de
`config/`, las de producción. Las horas de observación son del escenario, no de producción.
"""

from __future__ import annotations

import json
import os
import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from vs.api.app import api_audience
from vs.feed.rights import PUBLIC
from vs.instance import load_instance
from vs.model.migrate import normalize_url, upgrade
from vs.rules.engine import RuleEngine, assess
from vs.rules.exploit import ExploitRule
from vs.rules.impact import ImpactClass
from vs.rules.levels import Level
from vs.rules.lists import load_lists
from vs.sources.base import Entity, LicenseClass, Record
from vs.sources.cisa_kev import CisaKevConnector
from vs.sources.cvelistv5 import CveListV5Connector
from vs.sources.epss import EpssConnector
from vs.sources.run import RunStatus, SourceRunResult
from vs.store import Ingestor, load_day

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "tests" / "fixtures"
LISTS = load_lists(
    ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
)

# CVE-2026-103406: Juniper Session Smart Conductor, CWE-78, AV:N/PR:N, CISA-ADP SSVC «active»,
# publicada el 2026-10-28 y añadida a KEV el 2026-11-25 (catálogo 2026.11.25).
KEV_CVE = "CVE-2026-103406"
KEV_DAY = datetime(2026, 11, 25, tzinfo=UTC)
KEV_SEEN = KEV_DAY + timedelta(hours=20)  # catálogo publicado a las 19:48Z
EPSS_SEEN = KEV_DAY + timedelta(hours=22)  # el EPSS del día, más tarde
BASELINE_DONE = KEV_DAY - timedelta(days=3)  # carga inicial de cada fuente, terminada antes
BASELINES = {"cvelistv5": BASELINE_DONE, "cisa_kev": BASELINE_DONE, "epss": BASELINE_DONE}

# nginx2root (prueba de aceptación): ninguna de las dos está en KEV (catálogos 2026.11.17, .18 y
# .25, comprobado al recortar los fixtures).
B_CVE = "CVE-2026-123007"  # PoC de `sfewer-r7` (lista de autores de confianza) → E4
C_CVE = "CVE-2026-123633"  # RCE sin autenticación, sin exploit el 18/11
NGINX_SEEN = datetime(2026, 11, 18, 15, 30, tzinfo=UTC)
POC_SEEN = datetime(2026, 11, 18, 20, 10, tzinfo=UTC)


def _json(*parts: str) -> dict:
    return json.loads(FIX.joinpath(*parts).read_text(encoding="utf-8"))


def _seen(records, at: datetime, baseline: bool = False) -> list[Record]:
    """Como los deja el ejecutor (`run_source`): con `observed_at` y la marca de carga inicial."""
    return [replace(r, observed_at=at, baseline=baseline) for r in records]


def cvelist(*parts: str, at: datetime, baseline: bool = False) -> list[Record]:
    return _seen(CveListV5Connector().normalize(_json(*parts)), at, baseline)


def kev(cve: str, at: datetime, baseline: bool = False) -> list[Record]:
    doc = _json("cisa-kev", "kev.json")
    (item,) = [v for v in doc["vulnerabilities"] if v["cveID"] == cve]
    raw = {**item, "_catalog_version": doc["catalogVersion"]}
    return _seen(CisaKevConnector().normalize(raw), at, baseline)


def epss(cve: str, at: datetime) -> list[Record]:
    raw = {
        "cve": cve,
        "epss": "0.91",
        "percentile": "0.99",
        "_score_date": at.replace(hour=0, minute=0),
        "_model": "v2025.03.14",
    }
    return _seen(EpssConnector().normalize(raw), at)


def nomisec_poc(cve: str, owner: str, at: datetime) -> list[Record]:
    """La señal `exploit` del conector de nomi-sec para un repositorio real (solo metadatos)."""
    repo = _json("nginx2root", "github", f"{owner}.{cve}.json")
    value = {
        "origin": "github",
        "owner": repo["owner"]["login"],
        "repo": repo["full_name"],
        "repo_id": repo["id"],
        "fork": repo["fork"],
        "suspicious": None,  # sin inspeccionar, como en la reconstrucción
    }
    rec = Record(
        source="nomisec",
        cve_id=cve,
        kind="exploit",
        license_class=LicenseClass.OPEN,
        entity=Entity.SIGNAL,
        value=value,
        url=repo["html_url"],
    )
    return _seen([rec], at)


def kev_cve_records(at: datetime, baseline: bool = False) -> list[Record]:
    return cvelist("cvelistv5", f"{KEV_CVE}.json", at=at, baseline=baseline)


def fetch_from_fixture(cve: str) -> list[Record]:
    """`CveFetcher` de prueba: el registro real de cvelistV5 del fixture, sin sellar."""
    return list(CveListV5Connector().normalize(_json("cvelistv5", f"{cve}.json")))


# -- causa raíz ----------------------------------------------------------------------------------


def test_epss_after_kev_hides_the_a_unless_the_day_keeps_the_eligible_one():
    """Reproducción en memoria del 28-11: la alta en KEV de una CVE antigua da A (elegible por una
    señal nueva, §5.1 b); el EPSS de ese día la vuelve a evaluar sin ser elegible y da `none`."""
    engine = RuleEngine(PUBLIC, LISTS, baselines=BASELINES)
    first = engine.ingest(kev_cve_records(KEV_SEEN) + kev(KEV_CVE, KEV_SEEN), KEV_SEEN)
    later = engine.ingest(epss(KEV_CVE, EPSS_SEEN), EPSS_SEEN)

    (a,) = first.evaluations
    (e,) = later.evaluations
    assert (a.eligible, a.result_level) == (True, Level.A)
    assert "A.kev_cisa" in a.reason
    assert [c.level_to for c in first.changes] == [Level.A]
    # El EPSS: no es elegible (CVE de hace 28 días y la señal no sube el nivel) → `none`, aunque
    # las reglas, con todo lo visto, sigan dando A. El nivel publicado no baja.
    assert (e.eligible, e.computed_level, e.result_level) == (False, Level.A, Level.NONE)
    assert later.changes == [] and engine.level(KEV_CVE) is Level.A

    day = [a, e]
    assert day[-1].result_level is Level.NONE  # lo que publicaba flow.json: la última
    from vs.rules.engine import day_evaluation  # TEMP commit de reproducción

    assert day_evaluation(day) is a  # lo que publica ahora


def test_day_evaluation_prefers_eligible_then_level_then_latest():
    from vs.rules.engine import day_evaluation  # TEMP commit de reproducción

    class Row:
        def __init__(self, name: str, eligible: bool, level: str) -> None:
            self.name, self.eligible, self.result_level = name, eligible, level

    rows = [
        Row("c", True, "C"),
        Row("b1", True, "B"),
        Row("none", False, "none"),
        Row("b2", True, "B"),
        Row("epss", False, "none"),
    ]
    assert day_evaluation(rows).name == "b2"  # B, la última de las B
    assert day_evaluation([Row("x", False, "none"), Row("y", False, "none")]).name == "y"
    assert day_evaluation([Row("e", True, "none"), Row("n", False, "none")]).name == "e"
    assert day_evaluation([]) is None


# -- una prueba por regla, con CVE reales (PLAN §5.2 y §5.3) --------------------------------------


def test_rule_a_kev_cisa():
    """A: `kev.cisa` (§5.2). CVE-2026-103406 entra en KEV el 2026-11-25."""
    a = assess(KEV_CVE, kev_cve_records(KEV_SEEN) + kev(KEV_CVE, KEV_SEEN), LISTS)
    assert a.level is Level.A
    assert "A.kev_cisa" in a.reason
    # KEV no es una regla de exploit (E1–E5): `exploit_rule` vacío es lo correcto.
    assert a.exploit_rule is None


def test_rule_b_public_exploit_without_kev():
    """B: producto expuesto ∧ impacto mínimo ∧ exploit funcional, sin KEV (§5.2). nginx2root,
    CVE-2026-123007, con el PoC de un autor de la lista de confianza (E4)."""
    done = NGINX_SEEN - timedelta(days=1)
    engine = RuleEngine(PUBLIC, LISTS, baselines={"cvelistv5": done, "nomisec": done})
    # Versión 07059e5c del registro (commit de las 16:15:24Z, con el SSVC de CISA).
    at = datetime(2026, 11, 18, 16, 20, tzinfo=UTC)
    engine.ingest(cvelist("nginx2root", "cvelistv5", f"{B_CVE}.07059e5c.json", at=at), at)
    res = engine.ingest(nomisec_poc(B_CVE, "sfewer-r7", POC_SEEN), POC_SEEN)

    (ev,) = res.evaluations
    assert (ev.eligible, ev.result_level, ev.exploit_rule) == (True, Level.B, ExploitRule.E4)
    assert ev.exposed and ev.impact_class is ImpactClass.RCE
    assert not any(r.kind == "kev_cisa" for r in engine.records(B_CVE))
    assert engine.level(B_CVE) is Level.B


def test_rule_c_unauthenticated_rce_without_exploit():
    """C: producto expuesto ∧ `rce_sin_auth` ∧ sin exploit (§5.2). nginx2root, CVE-2026-123633, en
    su primera versión de cvelistV5."""
    engine = RuleEngine(PUBLIC, LISTS, baselines={"cvelistv5": NGINX_SEEN - timedelta(days=1)})
    record = cvelist("nginx2root", "cvelistv5", f"{C_CVE}.590851bd.json", at=NGINX_SEEN)
    (ev,) = engine.ingest(record, NGINX_SEEN).evaluations
    assert (ev.eligible, ev.result_level, ev.exploit_rule) == (True, Level.C, None)
    assert "C.rce_unauth" in ev.reason
    assert engine.level(C_CVE) is Level.C


# -- cuándo `none` es correcto ------------------------------------------------------------------


def test_old_cve_seen_in_the_baseline_stays_none_by_adr_0012():
    """Caso de CVE-2024-21762 / CVE-2023-27997 (KEV y `exposed`): si la CVE y su entrada de KEV
    llegaron en la carga inicial, una actualización posterior del registro no la hace elegible
    (ni reciente ni señal nueva) y la evaluación da `none`. Es la regla de ADR-0012, no un fallo:
    las reglas siguen calculando A, pero la carga inicial no alerta."""
    engine = RuleEngine(PUBLIC, LISTS, baselines=BASELINES)
    at0 = BASELINE_DONE - timedelta(hours=1)
    engine.ingest(kev_cve_records(at0, baseline=True) + kev(KEV_CVE, at0, baseline=True), at0)
    assert engine.level(KEV_CVE) is Level.NONE  # la carga inicial no alerta
    old = kev_cve_records(at0)[0]
    assert old.entity is Entity.VULNERABILITY
    changed = replace(old, value={**old.value, "cvss_source": "cna-update"}, observed_at=KEV_SEEN)
    (ev,) = engine.ingest([changed], KEV_SEEN).evaluations
    assert (ev.eligible, ev.computed_level, ev.result_level) == (False, Level.A, Level.NONE)
    assert engine.level(KEV_CVE) is Level.NONE


@pytest.mark.xfail(
    strict=True,
    reason=(
        "VS-RULES-1, decisión pendiente: el motor exige que la señal nueva suba el nivel "
        "calculado; si el SSVC «active» de CISA llegó en la carga inicial, la alta posterior en "
        "KEV no lo sube y la CVE no alerta, aunque ADR-0012 diga que una CVE antigua que entra "
        "hoy en KEV alerta."
    ),
)
def test_kev_after_a_baseline_ssvc_active_alerts():
    engine = RuleEngine(PUBLIC, LISTS, baselines=BASELINES)
    at0 = BASELINE_DONE - timedelta(hours=1)
    engine.ingest(kev_cve_records(at0, baseline=True), at0)  # SSVC «active», en la carga inicial
    res = engine.ingest(kev(KEV_CVE, KEV_SEEN), KEV_SEEN)  # KEV, después
    assert engine.level(KEV_CVE) is Level.A, res.evaluations


# -- con PostgreSQL: la ingesta real y el documento del día ---------------------------------------

URL = os.environ.get("VS_TEST_DATABASE_URL")


@pytest.fixture(scope="module")
def db_url():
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


def _run(source: str, at: datetime, records: list[Record]) -> SourceRunResult:
    return SourceRunResult(
        source=source,
        started_at=at,
        finished_at=at,
        status=RunStatus.OK,
        items_seen=len(records),
        data_as_of=at,
        records=tuple(records),
    )


@pytest.mark.db
def test_flow_of_the_day_keeps_the_kev_a_after_epss(db_url):
    """Falla antes de VS-RULES-1: `rules.level` del día salía `none` (la evaluación del EPSS)."""
    engine = create_engine(normalize_url(db_url))
    try:
        with engine.begin() as conn:
            for name in BASELINES:
                conn.execute(
                    text(
                        "INSERT INTO source (name, freshness_threshold, license_class,"
                        " baseline_completed_at) VALUES (:n, interval '1 day', 'open', :done)"
                    ),
                    {"n": name, "done": BASELINE_DONE},
                )
        instance = load_instance(ROOT / "config" / "instance.public.yaml")
        ingestor = Ingestor(
            engine,
            instance,
            api_audience(instance),
            LISTS,
            # La CVE no estaba en la base de datos: se pide a cvelistV5 al llegar la señal de KEV.
            fetch_cve=fetch_from_fixture,
        )
        _, kev_stats = ingestor.save(_run("cisa_kev", KEV_SEEN, kev(KEV_CVE, KEV_SEEN)))
        assert kev_stats.alerts == [(KEV_CVE, "none", "A")]
        _, epss_stats = ingestor.save(_run("epss", EPSS_SEEN, epss(KEV_CVE, EPSS_SEEN)))
        assert epss_stats.evaluations == 1 and epss_stats.alerts == []

        with Session(engine) as session:
            day = load_day(session, KEV_DAY, KEV_DAY + timedelta(days=1))
        (cve,) = day.cves
        assert cve.cve_id == KEV_CVE
        assert (cve.eligible, cve.rules_level, cve.level_final) == (True, "A", "A")
        assert cve.evaluated_at == KEV_SEEN
        assert "A.kev_cisa" in cve.rules_reason
    finally:
        engine.dispose()
