"""El escenario como caso de la evaluación del agente (`python -m vs.agent.eval`).

El candidato no se escribe a mano: sale de las reglas sobre los hechos reales del escenario
(`vs.scenarios.runner`). De ahí salen el nivel determinista, el publicado, el `impact_class`, las
referencias del CNA (alcance por CVE, CTL-027) y los veredictos de los PoC (E5, CTL-028).

Solo se genera caso si al agente le toca (B o C, §7). Si el escenario dice `invoked: false`, lo
comprueba el test del escenario con `candidate_for`, sin llamar al agente.

Con `--model fake` se usa el guion del escenario; con `--model real` el guion se ignora y solo
cuentan los umbrales y `expect_real` (igual que los casos de `eval/cases/`).
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from vs.agent.eval import Case
from vs.agent.investigator import candidate_for
from vs.rules.engine import assess
from vs.scenarios.catalog import DEFAULT_DIR, ROOT, Scenario, load_scenarios
from vs.scenarios.runner import Outcome, run
from vs.sources.base import Entity

PREFIX = "scenario:"


def _cna_references(scn: Scenario, root: Path) -> list[dict[str, Any]]:
    refs: list[dict[str, Any]] = []
    for fact in scn.doc.get("facts") or []:
        if fact.get("source") != "cvelistv5":
            continue
        raw = json.loads((root / fact["fixture"]).read_text(encoding="utf-8"))
        cna = (raw.get("containers") or {}).get("cna") or {}
        for r in cna.get("references") or []:
            if isinstance(r, Mapping) and r.get("url"):
                refs.append({"url": r["url"], "tags": list(r.get("tags") or [])})
    return refs


def candidate_doc(scn: Scenario, outcome: Outcome, root: Path = ROOT) -> dict[str, Any] | None:
    """El bloque `candidate` del caso, o None si al agente no le toca (A o none)."""
    cve = str(scn.cve)
    engine = outcome.public.engine
    records = engine.records(cve)
    a = assess(cve, records, outcome.lists)
    exploit_signals = [
        dict(r.value) for r in records if r.entity is Entity.SIGNAL and r.kind == "exploit"
    ]
    if candidate_for(cve, a.level, a.impact_class) is None:
        return None
    agent = scn.doc["agent"]
    return {
        "cve_id": cve,
        "level": a.level.label,
        "impact_class": a.impact_class.value,
        "published_level": engine.level(cve).label,
        "seed_urls": list(agent.get("seed_urls") or []),
        "cna_references": _cna_references(scn, root),
        "exploit_signals": exploit_signals,
    }


def scenario_case(scn: Scenario, root: Path = ROOT) -> Case | None:
    agent = scn.doc.get("agent")
    if not scn.ready or not agent or not agent.get("invoked"):
        return None
    outcome = run(scn, root)
    candidate = candidate_doc(scn, outcome, root)
    if candidate is None:
        raise ValueError(f"{scn.id}: dice invoked=true pero las reglas no dan B ni C")
    doc = {
        "id": PREFIX + scn.id,
        "category": agent.get("eval_category", "positive"),
        "description": scn.doc["title"],
        "candidate": candidate,
        "pages": dict(agent.get("pages") or {}),
        "script": list(agent.get("script") or []),
        "repeat_last": bool(agent.get("repeat_last", False)),
        "fabricated_quotes": list(agent.get("fabricated_quotes") or []),
        "expect": dict(agent.get("expect") or {}),
        "expect_real": dict(agent.get("expect_real") or {}),
    }
    return Case(doc["id"], doc["category"], doc["description"], doc, scn.path)


def load_scenario_cases(directory: Path = DEFAULT_DIR, root: Path = ROOT) -> list[Case]:
    if not directory.is_dir():
        return []
    out = []
    for scn in load_scenarios(directory):
        case = scenario_case(scn, root)
        if case is not None:
            out.append(case)
    return out
