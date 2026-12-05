"""Parte determinista de un escenario: hechos → motor de reglas → feed firmado → documento del día.

Es el pipeline real con un reloj simulado:

1. Cada hecho se normaliza con su conector (`vs.scenarios.facts`) y se sella con su
   `observed_at` y su `baseline`.
2. Los hechos se ingieren en el motor del feed (`engine_for_feed`) en orden de `observed_at`,
   un lote por instante, con las fechas de fin de carga inicial (`baselines`) del escenario.
3. Las ejecuciones caídas (`source_runs`) pasan por el ejecutor real (`run_source`) con un
   transporte que responde el código HTTP del escenario: tienen que salir UNKNOWN y sin registros.
4. Se publica con `FeedPublisher.publish_from_engine` y se construye el documento del día
   (`build_today_flow`) con la misma regla que `vs.store.load_day`: la evaluación que resume el
   día es `day_evaluation` (la elegible de nivel más alto), `rules.level` es su `result_level` y
   la CVE solo sale si tiene un registro `vulnerability` abierto.

`check` compara el resultado con `expect` y devuelve la lista de diferencias (vacía = pasa).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import vs.sources  # noqa: F401 - registra los conectores
from vs.feed.config import load_feed_config
from vs.feed.osv import alert_id
from vs.feed.publish import FeedPublisher
from vs.feed.rights import PUBLIC, Audience, engine_for_feed
from vs.feed.sign import LocalDevSigner
from vs.feed.today import CveOfDay, DayInputs, RunOfDay, build_today_flow
from vs.rules.engine import (
    Evaluation,
    LevelChange,
    RuleEngine,
    RulesConfig,
    assess,
    day_evaluation,
)
from vs.rules.levels import Level
from vs.rules.lists import EMPTY_LISTS, RuleLists, load_lists
from vs.scenarios.catalog import ROOT, Scenario
from vs.scenarios.facts import load_fact
from vs.sources.base import REGISTRY, Entity, LicenseClass, Record
from vs.sources.health import source_health
from vs.sources.http import Response, parse_ts
from vs.sources.run import RunStatus, SourceRunResult, run_source

BRAND = ROOT / "config" / "brand.example.yaml"


def config_lists() -> RuleLists:
    return load_lists(
        ROOT / "config" / "exposed-products.yaml",
        ROOT / "config" / "trusted-exploit-authors.yaml",
    )


class StatusTransport:
    """Responde siempre el mismo código HTTP: una fuente caída."""

    def __init__(self, status: int) -> None:
        self.status = status

    def get(self, url: str, *, headers=None, timeout: float = 0.0) -> Response:
        return Response(self.status, b"", {})


@dataclass
class FeedView:
    """Lo que ve un feed (una audiencia) al final del escenario."""

    engine: RuleEngine
    publisher: FeedPublisher
    evaluations: list[Evaluation] = field(default_factory=list)
    changes: list[LevelChange] = field(default_factory=list)
    dropped_by_rights: int = 0


@dataclass
class Outcome:
    scenario: Scenario
    now: datetime
    lists: RuleLists
    feeds: dict[str, FeedView]
    runs: list[SourceRunResult]
    flow: dict[str, Any] | None = None

    @property
    def public(self) -> FeedView:
        return self.feeds["public"]


def _ts(value: Any) -> datetime:
    return parse_ts(str(value), "fecha del escenario")


def _audiences(doc: Mapping[str, Any]) -> dict[str, Audience]:
    out = {"public": PUBLIC}
    for name, licenses in (doc.get("licensed_feeds") or {}).items():
        out[name] = Audience(
            name, frozenset({LicenseClass.OPEN, LicenseClass.RESTRICTED}), frozenset(licenses)
        )
    return out


def lists_for(doc: Mapping[str, Any]) -> RuleLists:
    return config_lists() if doc.get("lists", "config") == "config" else EMPTY_LISTS


def scenario_records(scn: Scenario, root: Path = ROOT) -> list[Record]:
    out: list[Record] = []
    for fact in scn.doc.get("facts") or []:
        out += load_fact(fact, str(fact.get("cve") or scn.cve), root)
    return out


def _down_runs(doc: Mapping[str, Any]) -> list[SourceRunResult]:
    out = []
    for run in doc.get("source_runs") or []:
        at = _ts(run["at"])
        cls = REGISTRY.get(run["source"])
        conn = cls({}, transport=StatusTransport(int(run["http_status"])))
        out.append(run_source(conn, since=None, baseline_completed_at=at, clock=lambda at=at: at))
    return out


def _ok_runs(records: Sequence[Record]) -> list[SourceRunResult]:
    """Una ejecución `ok` por fuente e instante en que el escenario «vio» algo."""
    seen = sorted({(r.source, r.observed_at) for r in records if r.observed_at is not None})
    return [
        SourceRunResult(source=s, started_at=at, finished_at=at, status=RunStatus.OK)
        for s, at in seen
    ]


def _cve_of_day(view: FeedView, cve: str) -> CveOfDay | None:
    """La fila de «En vivo», con la regla de `vs.store.load_day` (ver docstring)."""
    evals = [e for e in view.evaluations if e.cve_id == cve]
    vulns = [
        r
        for r in view.engine.records(cve)
        if r.entity is Entity.VULNERABILITY and r.license_class is LicenseClass.OPEN
    ]
    ev = day_evaluation(evals)
    if ev is None:
        return None
    kev = next(
        (
            r
            for r in reversed(view.engine.records(cve))
            if r.kind == "kev_cisa" and r.license_class is LicenseClass.OPEN
        ),
        None,
    )
    if not vulns and kev is None:
        return None
    vuln = vulns[-1] if vulns else kev
    history = [c for c in view.engine.history if c.cve_id == cve]
    rules_reason = next((c.reason for c in reversed(history) if c.decided_by == "rules"), ())
    result = ev.result_level.label
    return CveOfDay(
        cve_id=cve,
        source=vuln.source,
        source_published_at=vuln.source_published_at,
        observed_at=vuln.observed_at,
        eligible=ev.eligible,  # la elegida es elegible si alguna del día lo fue
        exposed=ev.exposed,
        impact_class=ev.impact_class.value,
        exploit_rule=ev.exploit_rule.value if ev.exploit_rule else None,
        rules_level=result,
        rules_reason=rules_reason if result != "none" else (),
        rules_version=ev.rules_version,
        evaluated_at=ev.evaluated_at,
        level_final=view.publisher.record(alert_id(cve))["database_specific"]["vuln_sentinel"][
            "level"
        ],
        decided_by=history[-1].decided_by if history else "rules",
        baseline=bool(vuln.baseline),
        vendor=(kev.value.get("vendor_project") if kev else None),
        product=(kev.value.get("product") if kev else None),
    )


def run(scn: Scenario, root: Path = ROOT) -> Outcome:
    doc = scn.doc
    lists = lists_for(doc)
    records = scenario_records(scn, root)
    baselines = {k: (_ts(v) if v else None) for k, v in (doc.get("baselines") or {}).items()}
    now = _ts(doc["now"])
    config = load_feed_config(BRAND)
    feeds: dict[str, FeedView] = {}
    for name, audience in _audiences(doc).items():
        engine = engine_for_feed(audience, lists, RulesConfig(), baselines)
        view = FeedView(engine, FeedPublisher(audience, config, _signer(config.key_id), lists))
        for at in sorted({r.observed_at for r in records if r.observed_at is not None}):
            batch = engine.ingest([r for r in records if r.observed_at == at], at)
            view.evaluations += batch.evaluations
            view.changes += batch.changes
            view.dropped_by_rights += batch.dropped_by_rights
        view.publisher.publish_from_engine(engine, now)
        feeds[name] = view
    runs = _ok_runs(records) + _down_runs(doc)
    out = Outcome(scn, now, lists, feeds, runs)
    if scn.cve:
        row = _cve_of_day(out.public, scn.cve)
        out.flow = build_today_flow(
            DayInputs(
                day=now.date(),
                generated_at=now,
                health=source_health(runs),
                runs=[RunOfDay(r.source, r.started_at, r.status.value) for r in runs],
                cves=[row] if row else [],
            )
        )
    return out


_SIGNERS: dict[str, LocalDevSigner] = {}


def _signer(kid: str) -> LocalDevSigner:
    """Una clave efímera por proceso: generarla por escenario no prueba nada más."""
    if kid not in _SIGNERS:
        _SIGNERS[kid] = LocalDevSigner.generate(kid)
    return _SIGNERS[kid]


# -- comprobación ----------------------------------------------------------------------------------


def in_log(publisher: FeedPublisher, feed: str, ident: str) -> bool:
    return any(x.id == ident for x in publisher.logs[feed].entries())


def _diff(out: list[str], what: str, got: Any, want: Any) -> None:
    if got != want:
        out.append(f"{what}: {got!r}, esperado {want!r}")


def _check_engine(out: list[str], view: FeedView, cve: str, lists: RuleLists, e: Mapping) -> None:
    a = assess(cve, view.engine.records(cve), lists)
    evals = [x for x in view.evaluations if x.cve_id == cve]
    last = evals[-1] if evals else None
    ups = [c for c in view.changes if c.cve_id == cve and c.level_to > c.level_from]
    got = {
        "computed_level": a.level.label,
        "reason": list(a.reason),
        "impact_class": a.impact_class.value,
        "exposed": a.exposed,
        "category": a.category,
        "exploit_rule": a.exploit_rule.value if a.exploit_rule else None,
        "eligible": any(x.eligible for x in evals),
        "result_level": last.result_level.label if last else "none",
        "published_level": (
            view.publisher.record(alert_id(cve))["database_specific"]["vuln_sentinel"]["level"]
            if in_log(view.publisher, "all", alert_id(cve))
            else "none"
        ),
        "alerts": len(ups),
        "alert_levels": [c.level_to.label for c in ups],
        "dropped_by_rights": view.dropped_by_rights,
    }
    for key, want in e.items():
        if key not in got:
            out.append(f"engine.{key}: clave desconocida")
            continue
        _diff(out, f"engine.{key}", got[key], want)


def _check_feed(out: list[str], view: FeedView, cve: str, f: Mapping) -> None:
    ident = alert_id(cve)
    in_all = in_log(view.publisher, "all", ident)
    in_alerts = in_log(view.publisher, "alerts", ident)
    rec = view.publisher.record(ident) if in_all else None
    vs = rec["database_specific"]["vuln_sentinel"] if rec else {}
    sig = vs.get("signals") or {}
    got = {
        "all": in_all,
        "alerts": in_alerts,
        "level": vs.get("level"),
        "disputed": bool(vs.get("disputed")),
        "impact_class": vs.get("impact_class"),
        "level_reason": vs.get("level_reason"),
        "kev": (sig.get("kev") or {}).get("cisa"),
        "fix_versions": (sig.get("fix") or {}).get("versions"),
        "exploits": sorted(
            f"{x['origin']}:{x['rule'] or x['status'] or 'none'}" for x in sig.get("exploits") or []
        ),
        "ssvc_exploitation": (sig.get("ssvc") or {}).get("exploitation"),
        "has_affected": bool(rec and rec.get("affected")),
        "epss": (sig.get("epss") or {}).get("score"),
    }
    for key, want in f.items():
        if key == "fix_versions_include":
            missing = sorted(set(want) - set(got["fix_versions"] or []))
            if missing:
                out.append(f"feed.fix_versions sin {missing}")
            continue
        if key not in got:
            out.append(f"feed.{key}: clave desconocida")
            continue
        _diff(out, f"feed.{key}", got[key], want)


def _check_front(out: list[str], outcome: Outcome, cve: str, fr: Mapping) -> None:
    view = outcome.public
    ident = alert_id(cve)
    if "today" in fr:
        # «Hoy» lista el feed de alertas (`/v1/feed/alerts/latest.json` y su índice).
        listed = in_log(view.publisher, "alerts", ident)
        _diff(out, "front.today.listed", listed, fr["today"]["listed"])
    if "live" in fr:
        rows = [r for r in (outcome.flow or {}).get("cves") or [] if r["id"] == ident]
        want = fr["live"]
        _diff(out, "front.live.listed", bool(rows), want["listed"])
        if rows:
            row = rows[0]
            for key, got in (
                ("rules_level", row["rules"]["level"]),
                ("level_final", row["level_final"]),
                ("eligible", row["rules"]["eligible"]),
                ("exposed", row["rules"]["exposed"]),
            ):
                if key in want:
                    _diff(out, f"front.live.{key}", got, want[key])
    if "detail" in fr:
        # El detalle lee `/v1/vulns/{id}.json`: nivel e historial de niveles (línea de tiempo).
        want = fr["detail"]
        in_all = in_log(view.publisher, "all", ident)
        _diff(out, "front.detail.available", in_all, want.get("available", True))
        if in_all:
            vs = view.publisher.record(ident)["database_specific"]["vuln_sentinel"]
            if "level" in want:
                _diff(out, "front.detail.level", vs["level"], want["level"])
            if "disputed" in want:
                _diff(out, "front.detail.disputed", bool(vs.get("disputed")), want["disputed"])
            if "timeline" in want:
                _diff(
                    out,
                    "front.detail.timeline",
                    [h["level"] for h in vs["level_history"]],
                    want["timeline"],
                )


def _check_sources(out: list[str], outcome: Outcome, s: Mapping) -> None:
    health = {h.source: h.status.value for h in source_health(outcome.runs)}
    for name, want in s.items():
        _diff(out, f"sources.{name}", health.get(name), want)
    down = {r.source for r in outcome.runs if r.status is RunStatus.UNKNOWN}
    for r in outcome.runs:
        if r.source in down and r.status is RunStatus.UNKNOWN and r.records:
            out.append(f"sources.{r.source}: UNKNOWN con registros")


def check(outcome: Outcome, expect: Mapping[str, Any] | None = None) -> list[str]:
    """Diferencias entre el resultado y lo esperado. Vacía si el escenario pasa."""
    scn = outcome.scenario
    expect = scn.expect if expect is None else expect
    cve = str(scn.cve)
    out: list[str] = []
    if "engine" in expect:
        _check_engine(out, outcome.public, cve, outcome.lists, expect["engine"])
    if "feed" in expect:
        _check_feed(out, outcome.public, cve, expect["feed"])
    if "front" in expect:
        _check_front(out, outcome, cve, expect["front"])
    if "sources" in expect:
        _check_sources(out, outcome, expect["sources"])
    for name, want in (expect.get("licensed") or {}).items():
        view = outcome.feeds.get(name)
        if view is None:
            out.append(f"licensed.{name}: el escenario no define ese feed")
            continue
        sub: list[str] = []
        if "engine" in want:
            _check_engine(sub, view, cve, outcome.lists, want["engine"])
        if "feed" in want:
            _check_feed(sub, view, cve, want["feed"])
        out += [f"licensed.{name}.{x}" for x in sub]
    return out


__all__ = ["FeedView", "Level", "Outcome", "check", "config_lists", "run", "scenario_records"]
