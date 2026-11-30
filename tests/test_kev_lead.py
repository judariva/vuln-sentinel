"""Métrica V6, ventaja sobre KEV, con su número de casos (`kev_lead.n`, VS-API-5).

Sin base de datos: la parte pura (`kev_lead`) y la salida por `/v1/metrics/daily.json`. La consulta
`lead_over_kev` se ejecuta contra PostgreSQL en `tests/test_db.py`. Contrato:
`docs/feed/changes-1.x.md`, «Métrica V6».
"""

from __future__ import annotations

from datetime import UTC, date, datetime

from hypothesis import given
from hypothesis import strategies as st

from tests.test_api import make_app
from vs.metrics.daily import KEV_LEAD_CASES, KEV_LEAD_P50_MINUTES, kev_lead
from vs.metrics.store import METRIC_RE, MemoryMetricsReader

DAY = date(2099, 1, 15)


def table(rows) -> dict[tuple[str, str], float]:
    out = {(r.metric, r.dimension): r.value for r in rows}
    assert len(out) == len(rows), "fila repetida"
    assert all(r.day == DAY for r in rows)
    return out


def test_names_are_stable_and_valid_for_the_api():
    assert KEV_LEAD_P50_MINUTES == "kev_lead.p50_minutes"
    assert KEV_LEAD_CASES == "kev_lead.n"
    assert METRIC_RE.fullmatch(KEV_LEAD_CASES) and METRIC_RE.fullmatch(KEV_LEAD_P50_MINUTES)


def test_cases_and_median():
    """Horas de ventaja de `lead_over_kev` → mediana en minutos y número de casos."""
    assert table(kev_lead(DAY, [2.0, -1.0, 10.0])) == {
        (KEV_LEAD_CASES, ""): 3.0,
        (KEV_LEAD_P50_MINUTES, ""): 120.0,
    }


def test_empty_day_gives_zero_cases_and_no_median():
    """Sin casos, `n` sale a 0 y la mediana no sale: nunca un 0 inventado."""
    assert table(kev_lead(DAY, [])) == {(KEV_LEAD_CASES, ""): 0.0}


@given(st.lists(st.floats(-1000, 1000, allow_nan=False), max_size=40))
def test_n_is_always_there_and_counts_the_cases(leads):
    got = table(kev_lead(DAY, leads))
    assert got[(KEV_LEAD_CASES, "")] == len(leads)
    assert ((KEV_LEAD_P50_MINUTES, "") in got) == bool(leads)


def test_served_by_metrics_daily_json():
    rows = kev_lead(DAY, [1.5])
    client, _ = make_app(metrics=MemoryMetricsReader(rows), now=datetime(2099, 1, 16, tzinfo=UTC))
    params = [("from", str(DAY)), ("to", str(DAY)), ("metric", "kev_lead.n")]
    doc = client.get("/v1/metrics/daily.json", params=params).json()
    assert doc["rows"] == [{"day": str(DAY), "metric": "kev_lead.n", "dimension": "", "value": 1.0}]
