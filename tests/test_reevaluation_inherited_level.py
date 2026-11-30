"""Reevaluación de una A antigua al llegar un PoC: caso real CVE-2025-21042 (VS-RULES-2).

Caso público medido en producción el 2026-11-30: Samsung Mobile Devices, CWE-787, en CISA KEV desde
2025-11-10 y SSVC `exploitation: active`. Primera evaluación (29-11 19:55Z): A por
`A.ssvc_exploitation:active`. A las 07:55:49Z del 30-11 llega un PoC de GitHub (`poc_unverified`) y
la evaluación de ese lote sale con `eligible: false`, `exposed: false`, `impact_class: rce` y
`level: none`, mientras `level_final` sigue en A con `decided_by: rules`.

Lo que fija este test (la causa, no un parche):

- La reevaluación **no pierde contexto**: con KEV y SSVC, las reglas siguen dando A.
- `exposed: false` es correcto: Samsung Mobile no está en la lista de expuestos, y la regla A no
  exige exposición (PLAN §5.2).
- `level: none` es el `result_level` del embudo: una evaluación no elegible vale `none` por
  definición (§9). No es elegible porque la CVE es antigua y el PoC no sube un nivel que ya es A.
- Lo que faltaba era guardar lo que calculan las reglas: `computed_level` (migración 0004).

El vector CVSS es uno con C:H/I:H, como el que da `impact_class: rce` en producción; la fecha de
publicación solo tiene que quedar fuera de la ventana de N días.
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from vs.feed.rights import PUBLIC, engine_for_feed
from vs.feed.today import CveOfDay, _rules, discard_reason
from vs.model.schema import RuleEvaluation
from vs.rules.engine import RulesConfig, assess, day_evaluation
from vs.rules.levels import RULES_VERSION, Level
from vs.rules.lists import load_lists
from vs.sources.base import Entity, LicenseClass, Record

ROOT = Path(__file__).resolve().parents[1]
LISTS = load_lists(
    ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
)

CVE = "CVE-2025-21042"
PUBLISHED = datetime(2025, 9, 1, tzinfo=UTC)  # fuera de la ventana de 14 días
BASELINE_DONE = datetime(2026, 11, 20, tzinfo=UTC)
FIRST = datetime(2026, 11, 29, 19, 55, tzinfo=UTC)
POC_AT = datetime(2026, 11, 30, 7, 55, 49, tzinfo=UTC)
CVSS = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H"


def _rec(entity: Entity, kind: str, value: dict, *, source: str, observed: datetime, **kw):
    return Record(
        source=source,
        cve_id=CVE,
        kind=kind,
        license_class=LicenseClass.OPEN,
        entity=entity,
        value=value,
        observed_at=observed,
        **kw,
    )


def vuln() -> Record:
    value = {
        "cna": "Samsung Mobile",
        "cvss_vector": CVSS,
        "cwe": ["CWE-787"],
        "vendor": "Samsung Mobile",
        "product": "Samsung Mobile Devices",
        "withdrawn_at": None,
    }
    return _rec(
        Entity.VULNERABILITY,
        "vulnerability",
        value,
        source="cvelistv5",
        observed=FIRST,
        source_published_at=PUBLISHED,
    )


def ssvc() -> Record:
    value = {"exploitation": "active", "automatable": "no", "technical_impact": "total"}
    return _rec(Entity.SIGNAL, "ssvc", value, source="cvelistv5", observed=FIRST)


def kev() -> Record:
    # Visto en la carga inicial de KEV (antes de que cvelistV5 trajera la CVE): conserva su marca.
    value = {"date_added": "2025-11-10", "vendor_project": "Samsung", "product": "Mobile Devices"}
    return _rec(
        Entity.SIGNAL, "kev_cisa", value, source="cisa_kev", observed=BASELINE_DONE, baseline=True
    )


def poc() -> Record:
    value = {"origin": "github", "owner": "example-unknown", "repo": "example-unknown/poc"}
    return _rec(
        Entity.SIGNAL, "exploit", {**value, "suspicious": None}, source="nomisec", observed=POC_AT
    )


def engine():
    e = engine_for_feed(PUBLIC, LISTS, RulesConfig())
    for s in ("cvelistv5", "cisa_kev", "nomisec"):
        e.complete_baseline(s, BASELINE_DONE)
    return e


def test_poc_reevaluation_keeps_kev_and_ssvc_context():
    e = engine()
    first = e.ingest([vuln(), ssvc()], now=FIRST)
    assert first.evaluations[0].eligible
    assert [c.level_to for c in first.changes] == [Level.A]
    assert first.changes[0].reason == ("A.ssvc_exploitation:active",)

    # KEV de la carga inicial, guardado al conocerse la CVE: no es señal nueva, no cambia nada.
    late_kev = e.ingest([kev()], now=FIRST)
    assert late_kev.changes == [] and not late_kev.evaluations[0].eligible

    res = e.ingest([poc()], now=POC_AT)
    (ev,) = res.evaluations
    # Lo que se vio en producción.
    assert not ev.eligible and not ev.exposed
    assert ev.impact_class.value == "rce"
    assert ev.result_level is Level.NONE
    # La causa: no elegible, pero las reglas siguen dando A con todo el contexto.
    assert ev.computed_level is Level.A
    assert ev.reason == ("A.kev_cisa", "A.ssvc_exploitation:active")
    assert res.changes == [] and e.level(CVE) is Level.A
    # La regla A no exige exposición: el mismo resultado con o sin producto expuesto.
    assert assess(CVE, e.records(CVE), LISTS).level is Level.A

    row = ev.to_row()
    assert set(row) == {c.name for c in RuleEvaluation.__table__.columns} - {"id"}
    assert row["result_level"] == "none" and row["computed_level"] == "A"
    assert row["rules_version"] == RULES_VERSION == "2"


def test_inherited_a_in_the_day_document_reads_as_kept_not_lowered():
    """`flow.json` del 30-11: la única evaluación del día es la no elegible del PoC."""
    e = engine()
    e.ingest([vuln(), ssvc()], now=FIRST)
    e.ingest([kev()], now=FIRST)
    (ev,) = e.ingest([poc()], now=POC_AT).evaluations
    chosen = day_evaluation([ev])
    assert chosen is ev
    day = CveOfDay(
        cve_id=CVE,
        source="cvelistv5",
        source_published_at=PUBLISHED,
        observed_at=FIRST,
        eligible=chosen.eligible,
        exposed=chosen.exposed,
        impact_class=chosen.impact_class.value,
        exploit_rule=None,
        rules_level=chosen.result_level.label,
        rules_reason=(),
        rules_version=chosen.rules_version,
        evaluated_at=chosen.evaluated_at,
        level_final=e.level(CVE).label,
        decided_by="rules",
    )
    rules = _rules(day)
    # Contrato 1.1.0 sin cambios: `rules` es la evaluación del día; el portal lo pinta como
    # «heredado» (`web/src/lib/live.ts`). El nivel publicado no baja y el motivo es `alerted`.
    assert rules["eligible"] is False and rules["level"] == "none" and rules["reason"] == []
    assert discard_reason(day, day.level_final) == "alerted"
