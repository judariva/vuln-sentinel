"""Métrica V10, coherencia de A con CISA KEV (VS-API-4), para Transparencia.

Sin base de datos: la parte pura (`kev_coherence`) y la salida por `/v1/metrics/daily.json`. Las
consultas (`kev_coherence_a`, `kev_coherence_kev`) se ejecutan contra PostgreSQL en
`tests/test_db.py`. Contrato: `docs/feed/alerts-latest-1.x.md`, «Métrica V10». CVE ficticias.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

from hypothesis import given
from hypothesis import strategies as st

from tests.test_api import make_app
from vs.metrics.daily import (
    KEV_A_IN_KEV,
    KEV_A_TOTAL,
    KEV_COHERENCE,
    KEV_LEAD_DAYS,
    KEV_LEAD_N,
    KEV_LEAD_P50,
    KEV_NOT_A,
    KEV_NOT_A_CVE,
    KEV_TOTAL,
    kev_coherence,
)
from vs.metrics.store import METRIC_RE, MemoryMetricsReader

DAY = date(2099, 1, 15)


def at(day: int, hour: int = 10) -> datetime:
    return datetime(2099, 1, day, hour, tzinfo=UTC)


def table(rows) -> dict[tuple[str, str], float]:
    out = {(r.metric, r.dimension): r.value for r in rows}
    assert len(out) == len(rows), "fila repetida"
    assert all(r.day == DAY for r in rows)
    return out


def test_names_are_stable_and_valid_for_the_api():
    assert KEV_COHERENCE == (
        "kev_coherence.a_total",
        "kev_coherence.a_in_kev",
        "kev_coherence.kev_total",
        "kev_coherence.kev_not_a",
        "kev_coherence.kev_not_a_cve",
        "kev_coherence.lead_days",
        "kev_coherence.lead_days_p50",
        "kev_coherence.lead_days_n",
    )
    assert all(METRIC_RE.fullmatch(m) for m in KEV_COHERENCE)


def test_counts_list_and_lead():
    rows = kev_coherence(
        DAY,
        a_total=4,
        a_in_kev=3,
        kev_rows=[
            ("CVE-2099-0001", "2099-01-15", at(10)),  # A cinco días antes que KEV
            ("CVE-2099-0002", "2099-01-15", at(15, 9)),  # A el mismo día
            ("CVE-2099-0003", "2099-01-13", at(15, 9)),  # KEV dos días antes que la A
            ("CVE-2099-0004", "2099-01-15", None),  # KEV del día que no salió A
            ("CVE-2099-0005", None, None),  # sin fecha de alta y sin A
            ("CVE-2099-0006", "no-es-fecha", at(14)),  # A, pero sin fecha legible: sin ventaja
        ],
    )
    assert table(rows) == {
        (KEV_A_TOTAL, ""): 4.0,
        (KEV_A_IN_KEV, ""): 3.0,
        (KEV_TOTAL, ""): 6.0,
        (KEV_NOT_A, ""): 2.0,
        (KEV_NOT_A_CVE, "CVE-2099-0004"): 1.0,
        (KEV_NOT_A_CVE, "CVE-2099-0005"): 1.0,
        (KEV_LEAD_DAYS, "CVE-2099-0001"): 5.0,
        (KEV_LEAD_DAYS, "CVE-2099-0002"): 0.0,
        (KEV_LEAD_DAYS, "CVE-2099-0003"): -2.0,
        (KEV_LEAD_N, ""): 3.0,
        (KEV_LEAD_P50, ""): 0.0,
    }


def test_empty_day_still_gives_the_number_of_cases():
    """Sin casos, los recuentos salen a 0 y la mediana no sale: nunca un 0 inventado."""
    got = table(kev_coherence(DAY, 0, 0, []))
    assert got == {
        (KEV_A_TOTAL, ""): 0.0,
        (KEV_A_IN_KEV, ""): 0.0,
        (KEV_TOTAL, ""): 0.0,
        (KEV_NOT_A, ""): 0.0,
        (KEV_LEAD_N, ""): 0.0,
    }


def test_lead_uses_the_utc_day_of_the_first_a():
    """23:30 en UTC-5 es el día siguiente en UTC: cuenta el día UTC, como el resto del producto."""
    late = datetime(2099, 1, 14, 23, 30, tzinfo=timezone(timedelta(hours=-5)))
    rows = kev_coherence(DAY, 0, 0, [("CVE-2099-0007", "2099-01-15", late)])
    assert table(rows)[(KEV_LEAD_DAYS, "CVE-2099-0007")] == 0.0


@given(
    st.lists(
        st.tuples(
            st.integers(1000, 9999).map(lambda n: f"CVE-2099-{n}"),
            st.one_of(st.none(), st.dates(date(2098, 1, 1), date(2100, 1, 1)).map(str)),
            st.one_of(st.none(), st.integers(1, 28).map(at)),
        ),
        max_size=30,
        unique_by=lambda r: r[0],
    )
)
def test_the_parts_add_up(kev_rows):
    got = table(kev_coherence(DAY, 0, 0, kev_rows))
    total = got[(KEV_TOTAL, "")]
    assert total == len(kev_rows)
    listed = [d for (m, d) in got if m == KEV_NOT_A_CVE]
    assert got[(KEV_NOT_A, "")] == len(listed) == sum(1 for r in kev_rows if r[2] is None)
    leads = [v for (m, _d), v in got.items() if m == KEV_LEAD_DAYS]
    assert got[(KEV_LEAD_N, "")] == len(leads) <= total - len(listed)
    assert ((KEV_LEAD_P50, "") in got) == bool(leads)


def test_served_by_metrics_daily_json():
    """Por la API con su nombre estable, filtrable con `?metric=` como el resto."""
    rows = kev_coherence(DAY, 2, 1, [("CVE-2099-0001", "2099-01-15", at(12))])
    client, _ = make_app(metrics=MemoryMetricsReader(rows), now=at(16))
    params = [("from", str(DAY)), ("to", str(DAY)), *(("metric", m) for m in KEV_COHERENCE)]
    resp = client.get("/v1/metrics/daily.json", params=params)
    assert resp.status_code == 200
    doc = resp.json()
    assert {r["metric"] for r in doc["rows"]} <= set(KEV_COHERENCE)
    got = {(r["metric"], r["dimension"]): r["value"] for r in doc["rows"]}
    assert got[(KEV_A_IN_KEV, "")] == 1.0 and got[(KEV_A_TOTAL, "")] == 2.0
    assert got[(KEV_LEAD_DAYS, "CVE-2099-0001")] == 3.0
    assert got[(KEV_LEAD_P50, "")] == 3.0 and got[(KEV_LEAD_N, "")] == 1.0
