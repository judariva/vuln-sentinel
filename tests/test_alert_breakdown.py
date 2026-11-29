"""Desglose diario de alertas por fabricante y por tipo de equipo (VS-API-2, gráficos Q y P).

Sin base de datos: la parte pura (`alert_breakdown`). La consulta (`alerted_cves`) se ejecuta contra
PostgreSQL en `tests/test_db.py` y el job entero en `tests/test_jobs.py`.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date

from fastapi.testclient import TestClient
from hypothesis import given
from hypothesis import strategies as st

from tests.portal_fixture import make_app, metric_rows
from vs.feed.devices import DEVICE_TYPES
from vs.metrics.daily import ALERTS_BY_DEVICE_TYPE, ALERTS_BY_VENDOR, alert_breakdown

DAY = date(2099, 1, 15)


def test_breakdown_by_level_vendor_and_device():
    rows = alert_breakdown(
        DAY,
        [
            ("A", "Fortinet", "firewall_vpn"),
            ("A", " fortinet ", "firewall_vpn"),
            ("B", "F5", "server"),
            ("C", None, "unknown"),
            ("C", "n/a", "unknown"),
            ("none", "Ignored", "server"),  # solo A, B y C
        ],
    )
    got = {(r.metric, r.dimension): r.value for r in rows}
    assert got == {
        (ALERTS_BY_VENDOR, "A:fortinet"): 2.0,
        (ALERTS_BY_VENDOR, "B:f5"): 1.0,
        (ALERTS_BY_VENDOR, "C:unknown"): 2.0,
        (ALERTS_BY_DEVICE_TYPE, "A:firewall_vpn"): 2.0,
        (ALERTS_BY_DEVICE_TYPE, "B:server"): 1.0,
        (ALERTS_BY_DEVICE_TYPE, "C:unknown"): 2.0,
    }
    assert all(r.day == DAY for r in rows)


@given(
    st.lists(
        st.tuples(
            st.sampled_from(["A", "B", "C"]),
            st.one_of(st.none(), st.text(max_size=30)),
            st.sampled_from(DEVICE_TYPES),
        ),
        max_size=40,
    )
)
def test_each_breakdown_sums_to_the_alerts_of_its_level(items):
    rows = alert_breakdown(DAY, items)
    for metric in (ALERTS_BY_VENDOR, ALERTS_BY_DEVICE_TYPE):
        per_level: dict[str, float] = defaultdict(float)
        for r in rows:
            if r.metric == metric:
                level, _, rest = r.dimension.partition(":")
                assert rest and ":" not in rest  # `<nivel>:<valor>`, un solo separador
                per_level[level] += r.value
        for level in ("A", "B", "C"):
            assert per_level[level] == sum(1 for lv, _v, _d in items if lv == level)


def test_portal_fixture_breakdown_matches_the_funnel():
    """Las métricas sintéticas del fixture cuadran como las reales: cada desglose suma el embudo."""
    rows = metric_rows()
    funnel = {(r.day, r.dimension): r.value for r in rows if r.metric == "funnel.alerted"}
    for metric in (ALERTS_BY_VENDOR, ALERTS_BY_DEVICE_TYPE):
        sums: dict[tuple, float] = defaultdict(float)
        for r in rows:
            if r.metric == metric:
                sums[(r.day, r.dimension.split(":", 1)[0])] += r.value
        assert {k: v for k, v in funnel.items() if v} == dict(sums), metric
    client = TestClient(make_app())
    daily = client.get("/v1/metrics/daily.json?metric=alerts.by_vendor").json()
    assert daily["rows"] and all(r["metric"] == ALERTS_BY_VENDOR for r in daily["rows"])
