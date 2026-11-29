"""Fechas del registro OSV para el gráfico H (VS-API-2): `kev.due_date` y `fix.first_fixed_at`.

Las dos son opcionales: salen solo si la fuente da el dato, nunca se inventan.
"""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import timedelta

import jsonschema

from tests.test_feed import (
    CVE_EXPOSED,
    SCHEMA,
    T1,
    T2,
    cve5_affected,
    ghsa_affected,
    osv_affected,
    vuln,
)
from tests.test_sources import NOW, kev_setup, run
from vs.feed.osv import build_record, first_fix, ts
from vs.rules.levels import Level
from vs.store import _jsonable

VALIDATOR = jsonschema.Draft202012Validator(SCHEMA)


def record(cve: str, recs: list) -> dict:
    doc = build_record(
        cve,
        recs,
        level=Level.NONE,
        level_reason=[],
        impact_class="other",
        history=[],
        changes=[{"type": "new", "at": "2099-03-01T13:05:00Z"}],
        published=T1,
        modified=T1,
    )
    VALIDATOR.validate(doc)
    return doc["database_specific"]["vuln_sentinel"]["signals"]


def test_kev_due_date_end_to_end_from_the_connector():
    """dueDate del catálogo → conector → valor guardado (JSONB) → registro OSV."""
    result = run(kev_setup().connector, now=NOW)
    setup = kev_setup()
    raw = json.loads(setup.transport.routes[setup.main_url].body)
    want = {v["cveID"]: v["dueDate"] for v in raw["vulnerabilities"]}
    assert result.records
    for rec in result.records:
        assert rec.value["due_date"] == want[rec.cve_id]
        # Como lo lee `vs.store.signal_record` de JSONB.
        stored = replace(rec, value=_jsonable(rec.value), observed_at=NOW)
        base = replace(vuln(rec.cve_id), observed_at=NOW)
        kev = record(rec.cve_id, [base, stored])["kev"]
        assert kev["cisa"] is True and kev["due_date"] == want[rec.cve_id]


def test_due_date_absent_without_kev_or_with_a_bad_value():
    assert "due_date" not in record(CVE_EXPOSED, [vuln(CVE_EXPOSED)])["kev"]
    result = run(kev_setup().connector, now=NOW)
    rec = result.records[0]
    for bad in (None, "", "next week", "2026-1-1", "2099-02-30", "2099-13-01", "2099-04-31"):
        stored = replace(rec, value={**rec.value, "due_date": bad}, observed_at=NOW)
        kev = record(rec.cve_id, [replace(vuln(rec.cve_id), observed_at=NOW), stored])["kev"]
        assert "due_date" not in kev, bad


def test_due_date_on_a_leap_day_is_kept():
    result = run(kev_setup().connector, now=NOW)
    rec = result.records[0]
    stored = replace(rec, value={**rec.value, "due_date": "2096-02-29"}, observed_at=NOW)
    kev = record(rec.cve_id, [replace(vuln(rec.cve_id), observed_at=NOW), stored])["kev"]
    assert kev["due_date"] == "2096-02-29"


def test_first_fix_is_the_earliest_source_that_published_a_fixed_version():
    later_cna = replace(cve5_affected(CVE_EXPOSED), source_published_at=T2)
    earlier_ghsa = replace(ghsa_affected(CVE_EXPOSED), source_published_at=T1)
    fix = record(CVE_EXPOSED, [vuln(CVE_EXPOSED), later_cna, earlier_ghsa])["fix"]
    assert fix["first_fixed_version"] == "2.3.1"  # el `<` de GHSA es el arreglo
    assert fix["first_fixed_at"] == "2099-03-01T13:05:00Z"
    assert fix["versions"] == ["1.4.2", "1.5.3", "2.3.1"]  # lo de antes no cambia


def test_first_fix_absent_without_a_date_or_without_fixed():
    no_date = replace(cve5_affected(CVE_EXPOSED), source_published_at=None)
    fix = record(CVE_EXPOSED, [vuln(CVE_EXPOSED), no_date])["fix"]
    assert fix["available"] is True and fix["versions"] == ["1.4.2", "1.5.3"]
    assert "first_fixed_at" not in fix and "first_fixed_version" not in fix

    unfixed = replace(
        osv_affected(CVE_EXPOSED),
        value={**osv_affected(CVE_EXPOSED).value, "ranges": [
            {"type": "ECOSYSTEM", "events": [{"introduced": "0"}]}
        ]},
    )  # fmt: skip
    fix = record(CVE_EXPOSED, [vuln(CVE_EXPOSED), unfixed])["fix"]
    assert fix == {"available": False, "versions": []}


def test_first_fixed_at_is_the_date_of_the_advisory_not_of_its_last_edit():
    """GHSA y OSV: la fecha es la publicación del aviso, nunca `updated_at`/`modified`.

    Es la «fecha del aviso que trae el arreglo» del contrato (`docs/feed/today-flow-1.x.md`).
    """
    from tests.fakes import FakeTransport
    from vs.sources import ghsa, osv

    gh = ghsa.GhsaConnector(None, transport=FakeTransport({}))
    adv = {
        "ghsa_id": "GHSA-0000-0000-0001",
        "cve_id": "CVE-2099-0301",
        "published_at": "2099-01-01T00:00:00Z",
        "updated_at": "2099-02-01T00:00:00Z",  # el arreglo pudo llegar aquí: no se usa
        "vulnerabilities": [
            {"package": {"ecosystem": "npm", "name": "x"}, "vulnerable_version_range": "< 2",
             "first_patched_version": "2"}
        ],
    }  # fmt: skip
    (rec,) = gh.normalize(adv)
    assert ts(rec.source_published_at) == "2099-01-01T00:00:00Z"

    ov = osv.OsvConnector(None, transport=FakeTransport({}))
    entry = {
        "id": "GHSA-0000-0000-0001",
        "aliases": ["CVE-2099-0301"],
        "published": "2099-01-01T00:00:00Z",
        "modified": "2099-02-01T00:00:00Z",
        "affected": [
            {"package": {"ecosystem": "npm", "name": "x"},
             "ranges": [{"type": "SEMVER", "events": [{"introduced": "0"}, {"fixed": "2"}]}]}
        ],
        "_policy": osv.OsvPolicy.OPEN,
    }  # fmt: skip
    (rec,) = ov.normalize(entry)
    assert ts(rec.source_published_at) == "2099-01-01T00:00:00Z"
    rec = replace(rec, observed_at=T2)  # como lo deja el ejecutor
    fix = record("CVE-2099-0301", [vuln("CVE-2099-0301"), rec])["fix"]
    assert fix["first_fixed_at"] == "2099-01-01T00:00:00Z"


def test_first_fix_is_deterministic_on_ties():
    a = replace(cve5_affected(CVE_EXPOSED), source_published_at=T1)
    b = replace(osv_affected(CVE_EXPOSED), source_published_at=T1)
    assert first_fix([a, b]) == first_fix([b, a]) == ("1.4.2", T1)  # «cvelistv5» < «osv»
    c = replace(osv_affected(CVE_EXPOSED), source_published_at=T1 - timedelta(minutes=1))
    assert first_fix([a, b, c]) == ("3.1", T1 - timedelta(minutes=1))


def test_feed_schema_keeps_both_fix_fields_together():
    sig = record(CVE_EXPOSED, [vuln(CVE_EXPOSED), cve5_affected(CVE_EXPOSED)])
    assert {"first_fixed_version", "first_fixed_at"} <= set(sig["fix"])
    doc = build_record(
        CVE_EXPOSED,
        [vuln(CVE_EXPOSED), cve5_affected(CVE_EXPOSED)],
        level=Level.NONE,
        level_reason=[],
        impact_class="other",
        history=[],
        changes=[{"type": "new", "at": "2099-03-01T13:05:00Z"}],
        published=T1,
        modified=T1,
    )
    del doc["database_specific"]["vuln_sentinel"]["signals"]["fix"]["first_fixed_at"]
    assert not VALIDATOR.is_valid(doc)
