"""Avisos revisados del día por tipo de equipo, `ingested.by_device_type` (VS-API-3, radar P).

Sin base de datos: la parte pura (`ingested_breakdown`) contra el documento del día con las mismas
CVE. El job entero, con `vs.store.load_day` sobre PostgreSQL, en `tests/test_jobs.py`.
"""

from __future__ import annotations

from datetime import date

from fastapi.testclient import TestClient
from hypothesis import given
from hypothesis import strategies as st

from tests.portal_fixture import INSTANCE, publisher
from tests.portal_fixture import NOW as PORTAL_NOW
from tests.test_devices import DEVICES
from tests.test_today_flow import DAY, NOW, cve
from vs.api import ApiConfig, create_app
from vs.api.access import AccessConfig, AccessVerifier
from vs.feed.devices import DEVICE_TYPES
from vs.feed.today import DayInputs, build_today_flow
from vs.metrics.daily import INGESTED_BY_DEVICE_TYPE, ingested_breakdown
from vs.metrics.store import MemoryMetricsReader, MetricRow

METRIC_DAY = date(2099, 1, 15)
PRODUCTS = [
    ("Juniper Networks", "Session Smart Conductor", None),
    ("Acme", "Widget", None),
    (None, None, None),
    ("Fortinet", "FortiOS", "firewall"),
    ("Microsoft", "Windows 11", None),
    ("Oracle", "MySQL Server", None),
]


def _cves(picks: list[int]):
    return tuple(
        cve(i + 1, vendor=PRODUCTS[p][0], product=PRODUCTS[p][1], category=PRODUCTS[p][2])
        for i, p in enumerate(picks)
    )


def test_breakdown_by_device_type_matches_the_day_document():
    cves = _cves([0, 1, 2, 3, 3, 4])
    rows = ingested_breakdown(METRIC_DAY, cves, DEVICES)
    got = {(r.metric, r.dimension): r.value for r in rows}
    assert got == {
        (INGESTED_BY_DEVICE_TYPE, "router"): 1.0,
        (INGESTED_BY_DEVICE_TYPE, "unknown"): 2.0,
        (INGESTED_BY_DEVICE_TYPE, "firewall_vpn"): 2.0,
        (INGESTED_BY_DEVICE_TYPE, "endpoint"): 1.0,
    }
    assert all(r.day == METRIC_DAY for r in rows)


@given(st.lists(st.integers(0, len(PRODUCTS) - 1), max_size=30), st.booleans())
def test_sums_to_the_ingested_of_the_day(picks, with_bad_id):
    """Suma `flow.counts.ingested` y desglosa igual que `device_type_counts`, también si una CVE
    no tiene identificador válido (el documento no la cuenta)."""
    cves = _cves(picks)
    if with_bad_id:
        cves += (cve(9999, cve_id="not-a-cve"),)
    doc = build_today_flow(DayInputs(day=DAY, generated_at=NOW, cves=cves, devices=DEVICES))
    rows = ingested_breakdown(METRIC_DAY, cves, DEVICES)
    assert sum(r.value for r in rows) == doc["counts"]["ingested"]
    assert {r.dimension: r.value for r in rows} == {
        k: float(v) for k, v in doc["device_type_counts"].items() if v
    }
    assert {r.dimension for r in rows} <= set(DEVICE_TYPES)


def test_api_serves_the_new_metric():
    rows = [MetricRow(METRIC_DAY, INGESTED_BY_DEVICE_TYPE, "server", 3.0)]
    cfg = ApiConfig(
        instance=INSTANCE,
        publisher=publisher(),
        metrics=MemoryMetricsReader(rows),
        access=AccessVerifier(AccessConfig()),
        donations_enabled=False,
        clock=lambda: PORTAL_NOW,
    )
    client = TestClient(create_app(cfg))
    q = "from=2099-01-15&to=2099-01-15&metric=ingested.by_device_type"
    daily = client.get(f"/v1/metrics/daily.json?{q}").json()
    assert [(r["metric"], r["dimension"], r["value"]) for r in daily["rows"]] == [
        (INGESTED_BY_DEVICE_TYPE, "server", 3.0)
    ]
