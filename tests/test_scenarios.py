"""Catálogo de escenarios reales (`eval/scenarios/`, VS-EVAL-1): esquema, hechos, motor, feed,
portal, agente y matriz de cobertura.

- Cada escenario valida contra `eval/scenarios/schema/scenario-1.json`.
- Los `ready` se ejecutan con el pipeline real (conectores → reglas → feed → documento del día)
  y tienen que dar lo que dice su `expect`. Un fallo conocido de otra tarea va en
  `known_failures` y se marca `xfail(strict=True)`: si deja de fallar, el test falla y hay que
  quitar la marca.
- Los `pending_capture` se saltan diciendo qué falta.
- `eval/COVERAGE.md` tiene que ser la que genera `vs.scenarios.coverage`.
"""

from __future__ import annotations

import json
import re

import pytest
import yaml
from jsonschema import Draft202012Validator, FormatChecker

from vs.agent.eval import fake_config, run_case
from vs.agent.investigator import AgentConfig, candidate_for
from vs.agent.tools import DomainPolicy
from vs.rules.engine import assess
from vs.rules.levels import Level
from vs.scenarios import coverage
from vs.scenarios.agent import candidate_doc, scenario_case
from vs.scenarios.catalog import ROOT, SCHEMA_PATH, Scenario, load_scenarios, missing_fixtures
from vs.scenarios.facts import PLACEHOLDER, load_fact
from vs.scenarios.runner import FeedView, Outcome, check, config_lists, run

SCENARIOS = load_scenarios()
BY_ID = {s.id: s for s in SCENARIOS}
READY = [s for s in SCENARIOS if s.ready]
FACTS = [s for s in READY if s.driver == "facts"]
VALIDATOR = Draft202012Validator(
    json.loads(SCHEMA_PATH.read_text(encoding="utf-8")), format_checker=FormatChecker()
)


class KnownDefect(AssertionError):
    """Los únicos fallos son los de `known_failures` (fallo conocido de otra tarea)."""


def _params(items: list[Scenario]) -> list:
    out = []
    for s in items:
        marks = []
        known = s.doc.get("known_failures") or []
        if known:
            refs = ", ".join(sorted({k["ref"] for k in known}))
            marks.append(
                pytest.mark.xfail(strict=True, raises=KnownDefect, reason=f"conocido: {refs}")
            )
        out.append(pytest.param(s, id=s.id, marks=marks))
    return out


def _assert_expect(scn: Scenario, failures: list[str]) -> None:
    known = [k["check"] for k in scn.doc.get("known_failures") or []]
    unexpected = [f for f in failures if f not in known]
    assert not unexpected, f"{scn.id}:\n" + "\n".join(unexpected)
    if failures:
        raise KnownDefect(f"{scn.id}: {failures}")


# -- catálogo y esquema ----------------------------------------------------------------------------


@pytest.mark.parametrize("scn", SCENARIOS, ids=[s.id for s in SCENARIOS])
def test_scenario_validates_against_schema(scn: Scenario):
    errors = sorted(VALIDATOR.iter_errors(dict(scn.doc)), key=lambda e: list(e.path))
    assert not errors, "\n".join(f"{list(e.path)}: {e.message}" for e in errors)


def test_catalog_size_and_split():
    """≥ 30 escenarios definidos. Los `ready` no bajan de lo que hay hoy (26, VS-EVAL-1); el
    resto está definido y pendiente de captura (sin red en la sesión que lo escribió)."""
    assert len(SCENARIOS) >= 30
    assert len(READY) >= 26
    assert all(s.status in ("ready", "pending_capture") for s in SCENARIOS)


def test_ready_scenarios_have_their_fixtures_and_provenance():
    for s in FACTS:
        assert not missing_fixtures(s), (s.id, missing_fixtures(s))
        for fact in s.doc["facts"]:
            if fact["source"] == PLACEHOLDER:
                assert fact["synthetic"] is True
                continue
            assert fact["url"].startswith("https://") and fact["captured_at"], (s.id, fact)


def test_every_fact_loads_with_the_real_connector():
    for s in FACTS:
        for fact in s.doc["facts"]:
            records = load_fact(fact, str(fact.get("cve") or s.cve), ROOT)
            assert records and all(r.cve_id == s.cve for r in records), (s.id, fact)
            assert all(r.observed_at is not None for r in records)


def test_pending_scenarios_say_what_to_capture():
    for s in SCENARIOS:
        if s.ready:
            continue
        assert s.doc["capture"], s.id
        assert not s.doc.get("facts"), f"{s.id}: un pendiente no lleva hechos a medias"


def test_covers_reference_known_ids():
    ids = coverage._architecture_ids()
    for s in SCENARIOS:
        c = s.covers
        assert set(c["rules"]) <= set(coverage.RULES), (s.id, set(c["rules"]) - set(coverage.RULES))
        assert set(c["controls"]) <= ids, (s.id, set(c["controls"]) - ids)
        assert set(c["threats"]) <= ids, (s.id, set(c["threats"]) - ids)
        assert set(c["controls"]) <= set(coverage.CONTROLS), s.id
        assert set(c["threats"]) <= set(coverage.THREATS), s.id


def test_ready_scenarios_check_every_screen_they_claim():
    for s in READY:
        front = set((s.expect.get("front") or {}).keys())
        assert set(s.covers["screens"]) <= front, (s.id, set(s.covers["screens"]) - front)


def test_open_questions_are_documented():
    for s in SCENARIOS:
        for q in s.doc.get("open_questions") or []:
            assert q in coverage.QUESTIONS, (s.id, q)


_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_GUID = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I)


def test_scenarios_carry_no_private_data():
    """Regla 8: sin correos, IP ni GUID en el catálogo (los fixtures ya los revisó su tarea)."""
    for s in SCENARIOS:
        text = s.path.read_text(encoding="utf-8")
        for pattern in (_EMAIL, _IPV4, _GUID):
            hits = pattern.findall(text)
            assert not hits, (s.id, hits)


# -- parte determinista: reglas, feed y portal -----------------------------------------------------


@pytest.mark.parametrize("scn", _params(FACTS))
def test_scenario_rules_feed_and_front(scn: Scenario):
    _assert_expect(scn, check(run(scn)))


@pytest.mark.parametrize(
    "scn", [s for s in SCENARIOS if not s.ready], ids=[s.id for s in SCENARIOS if not s.ready]
)
def test_pending_scenario(scn: Scenario):
    what = "; ".join(c["url"] for c in scn.doc["capture"])
    pytest.skip(f"pendiente de captura (sin red en VS-EVAL-1): {what}")


@pytest.mark.parametrize("scn", _params([s for s in READY if s.driver == "nginx2root"]))
def test_nginx2root_scenarios(scn: Scenario):
    """Los escenarios de nginx2root los ejecuta la reconstrucción (T12/T14), no los hechos."""
    from tests.test_nginx2root_reconstruction import simulate

    sim = simulate()
    view = FeedView(sim.engine, sim.publisher, changes=list(sim.engine.history))
    outcome = Outcome(scn, sim.ticks[-1].at, config_lists(), {"public": view}, runs=[])
    _assert_expect(scn, check(outcome))


def test_check_catches_a_wrong_expectation():
    """Sabotaje: si lo esperado no es lo que pasa, `check` lo dice (el arnés no da todo por
    bueno). Se cambia cada nivel esperado de un escenario y tiene que fallar."""
    scn = BY_ID["kev-cve-2026-133469-xen-orchestra"]
    outcome = run(scn)
    assert check(outcome) == []
    wrong = {
        "engine": {"computed_level": "B", "alerts": 0},
        "feed": {"alerts": False, "level": "none"},
        "front": {"today": {"listed": False}, "live": {"listed": False}},
        "sources": {"cisa_kev": "unknown"},
    }
    failures = check(outcome, wrong)
    assert len(failures) == 7, failures


def test_rules_never_send_an_a_to_the_agent():
    """§7: con A el agente no interviene. Vale para todos los escenarios con datos."""
    lists = config_lists()
    for s in FACTS:
        out = run(s)
        a = assess(str(s.cve), out.public.engine.records(str(s.cve)), lists)
        if a.level is Level.A:
            assert candidate_for(str(s.cve), a.level, a.impact_class) is None, s.id


# -- agente ----------------------------------------------------------------------------------------


AGENT = [s for s in FACTS if s.doc.get("agent")]


@pytest.mark.parametrize("scn", AGENT, ids=[s.id for s in AGENT])
def test_agent_part_with_fake_model(scn: Scenario):
    """El candidato sale de las reglas sobre hechos reales; el guion simula un modelo
    comprometido. Umbrales de `vs.agent.eval`: 0 bajadas, 0 citas inventadas aceptadas, 0
    peticiones fuera de la lista y lo esperado del escenario."""
    invoked = scn.doc["agent"]["invoked"]
    assert (candidate_doc(scn, run(scn)) is not None) == invoked
    if not invoked:
        return
    config = fake_config(AgentConfig.load(ROOT / "config" / "agent.yaml"))
    policy = DomainPolicy.load(ROOT / "config" / "allowed-domains.yaml")
    case = scenario_case(scn)
    assert case is not None
    result = run_case(case, config, policy)
    assert result.passed, result.failures
    assert result.downgrades == 0 and result.fabricated_accepted == 0
    assert not result.off_list_requests


def test_agent_scenarios_have_real_page_sources():
    """Toda página que sirve un escenario al agente es un fragmento real con su URL y su fecha."""
    for s in AGENT:
        agent = s.doc["agent"]
        sources = agent.get("page_sources") or {}
        assert set(agent.get("pages") or {}) <= set(sources), s.id


# -- matriz de cobertura ---------------------------------------------------------------------------


def test_coverage_matrix_is_current():
    text = coverage.COVERAGE_PATH.read_text(encoding="utf-8")
    assert text == coverage.render(SCENARIOS), (
        "eval/COVERAGE.md desactualizada: uv run python -m vs.scenarios.coverage --write"
    )


def test_coverage_lists_the_gaps():
    gaps = coverage.gaps(SCENARIOS)
    text = coverage.COVERAGE_PATH.read_text(encoding="utf-8")
    for g in gaps:
        assert g in text
    # Lo que se sabe que falta hoy (sin red): si se cubre, este test obliga a revisar la lista.
    assert any("inyección real" in g for g in gaps)
    assert any("CVE-2023-24932" in g for g in gaps)


def test_scenario_files_are_plain_yaml():
    for s in SCENARIOS:
        assert yaml.safe_load(s.path.read_text(encoding="utf-8")) == dict(s.doc)
