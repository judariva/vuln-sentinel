"""Cálculo de `metric_daily` (CMP-006, PLAN.md §9) desde la base de datos del producto.

Ejecuta las consultas de `docs/metrics/queries.sql` para un día y guarda el resultado con los
nombres que lee el portal (`web/src/api/metrics.ts`). Recalcular un día lo sustituye entero:
es idempotente.

| Métrica | Dimensión | De dónde sale |
|---|---|---|
| `funnel.ingested`, `funnel.eligible`, `funnel.candidate` | — | `funnel_daily` |
| `funnel.alerted` | nivel | `funnel_daily` |
| `detection.p50_minutes`, `detection.p95_minutes` | nivel | `detection_time_by_level` |
| `kev_lead.p50_minutes` | — | mediana de `lead_over_kev` (solo si hay casos) |
| `kev_lead.n` | — | casos de `lead_over_kev` (siempre, también 0; VS-API-5) |
| `misses.count` | — | `misses` |
| `misses.eligible` | — | `misses_eligible` (N de `misses.count`, siempre, también 0) |
| `ai.blocked_downgrades` | — | `ai_blocked_downgrades` |
| `changes.by_type` | tipo de cambio | `feed_change` del feed `all` |
| `cost.eur` | proveedor | `cost_daily` |
| `donations.sats`, `donations.count` | canal | `donation_received` (la API los oculta) |
| `alerts.by_vendor` | `<nivel>:<fabricante>` | `alerted_cves` + fabricante normalizado |
| `alerts.by_device_type` | `<nivel>:<tipo>` | `alerted_cves` + `vs.feed.devices` |
| `ingested.by_device_type` | tipo | `vs.store.load_day` + `vs.feed.today.device_type_counts` |
| `kev_coherence.a_total`, `kev_coherence.a_in_kev` | — | `kev_coherence_a` |
| `kev_coherence.kev_total`, `kev_coherence.kev_not_a` | — | `kev_coherence_kev` |
| `kev_coherence.kev_not_a_cve` | CVE (valor 1) | `kev_coherence_kev` |
| `kev_coherence.lead_days` | CVE (valor en días) | `kev_coherence_kev` |
| `kev_coherence.lead_days_p50`, `kev_coherence.lead_days_n` | — | mediana y casos de `lead_days` |

Las donaciones solo salen por la API con `donations.enabled`.

`alerts.by_vendor` y `alerts.by_device_type` (VS-API-2) desglosan las mismas CVE que
`funnel.alerted`: por nivel, la suma de cada desglose es `funnel.alerted` de ese nivel. Sin
fabricante, la dimensión es `<nivel>:unknown` (`normalize_name` nunca devuelve `unknown`, así que
no choca con un fabricante real).

`ingested.by_device_type` (VS-API-3) son los avisos revisados del día por tipo de equipo, la capa
de abajo del radar P. Sale de lo mismo que `flow.counts.ingested` del documento del día
(`vs.store.load_day` y `vs.feed.today.device_type_counts`), así que su suma es ese número, no
`funnel.ingested` (la diferencia está en `docs/feed/today-flow-1.x.md`, «Los números del día»).
Como los otros desgloses, solo lleva las dimensiones con algún aviso.

`kev_coherence.*` (V10, VS-API-4) es la coherencia de A con CISA KEV para Transparencia
(`docs/feed/alerts-latest-1.x.md`, «Métrica V10»):

- `a_in_kev` de `a_total`: de las A del día (las de `funnel.alerted:A`), cuántas están en KEV.
- `kev_not_a` de `kev_total`: de las altas de KEV del día, cuántas no han llegado a A al final del
  día; cada una sale en `kev_not_a_cve` con su CVE como dimensión.
- `lead_days`: por cada alta de KEV del día que tiene A, días entre nuestra primera A y la fecha de
  alta en KEV (`dateAdded`). Positivo = la A llegó antes. `lead_days_p50` es su mediana y
  `lead_days_n`, el número de casos. La mediana de un periodo largo se calcula con las filas
  `lead_days` de todos sus días, no con las medianas diarias.

Los recuentos salen siempre, también a 0: el número de casos se ve siempre. `lead_days_p50` solo
sale si hay algún caso. Sin fecha de alta legible, la CVE cuenta en `kev_total` pero no en
`lead_days`: no se inventa una fecha.
"""

from __future__ import annotations

import re
import statistics
from collections import Counter
from collections.abc import Iterable
from dataclasses import replace
from datetime import UTC, date, datetime
from pathlib import Path

from sqlalchemy import delete, insert, text
from sqlalchemy.orm import Session

from vs.feed.day_devices import open_device_types
from vs.feed.devices import EMPTY_DEVICE_TYPES, DeviceTypes, normalize_name
from vs.feed.today import CveOfDay, day_bounds, device_type_counts
from vs.metrics.store import COST_EUR, DONATIONS_COUNT, DONATIONS_SATS, MetricRow
from vs.model.schema import MetricDaily
from vs.rules.lists import EMPTY_LISTS, RuleLists
from vs.store import cve_products, load_day

QUERIES = Path(__file__).resolve().parents[3] / "docs" / "metrics" / "queries.sql"
LEVELS = ("A", "B", "C")
ALERTS_BY_VENDOR = "alerts.by_vendor"
ALERTS_BY_DEVICE_TYPE = "alerts.by_device_type"
INGESTED_BY_DEVICE_TYPE = "ingested.by_device_type"
UNKNOWN_VENDOR = "unknown"
KEV_LEAD_P50_MINUTES = "kev_lead.p50_minutes"
KEV_LEAD_CASES = "kev_lead.n"  # VS-API-5: casos de V6, como kev_coherence.lead_days_n
KEV_A_TOTAL = "kev_coherence.a_total"
KEV_A_IN_KEV = "kev_coherence.a_in_kev"
KEV_TOTAL = "kev_coherence.kev_total"
KEV_NOT_A = "kev_coherence.kev_not_a"
KEV_NOT_A_CVE = "kev_coherence.kev_not_a_cve"
KEV_LEAD_DAYS = "kev_coherence.lead_days"
KEV_LEAD_P50 = "kev_coherence.lead_days_p50"
KEV_LEAD_N = "kev_coherence.lead_days_n"
KEV_COHERENCE = (
    KEV_A_TOTAL,
    KEV_A_IN_KEV,
    KEV_TOTAL,
    KEV_NOT_A,
    KEV_NOT_A_CVE,
    KEV_LEAD_DAYS,
    KEV_LEAD_P50,
    KEV_LEAD_N,
)


def _calendar_date(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10]) if len(value) >= 10 else None
    except ValueError:
        return None


def kev_lead(day: date, lead_hours: Iterable[float]) -> list[MetricRow]:
    """Filas de V6 (ventaja sobre KEV) de las horas de `lead_over_kev`: el número de casos siempre,
    también a 0, y la mediana en minutos solo si hay algún caso (VS-API-5)."""
    leads = list(lead_hours)
    rows = [MetricRow(day, KEV_LEAD_CASES, "", float(len(leads)))]
    if leads:
        rows.append(MetricRow(day, KEV_LEAD_P50_MINUTES, "", statistics.median(leads) * 60))
    return rows


def kev_coherence(
    day: date,
    a_total: int,
    a_in_kev: int,
    kev_rows: Iterable[tuple[str, object, datetime | None]],
) -> list[MetricRow]:
    """Filas de V10: recuentos de `kev_coherence_a` y `(cve, date_added, primera A)` de
    `kev_coherence_kev`."""
    rows = [
        MetricRow(day, KEV_A_TOTAL, "", float(a_total)),
        MetricRow(day, KEV_A_IN_KEV, "", float(a_in_kev)),
    ]
    kev = sorted(set(kev_rows), key=lambda r: r[0])
    not_a = [cve for cve, _added, first_a in kev if first_a is None]
    leads: list[tuple[str, int]] = []
    for cve, added, first_a in kev:
        when = _calendar_date(added)
        if first_a is not None and when is not None:
            leads.append((cve, (when - first_a.astimezone(UTC).date()).days))
    rows.append(MetricRow(day, KEV_TOTAL, "", float(len(kev))))
    rows.append(MetricRow(day, KEV_NOT_A, "", float(len(not_a))))
    rows += [MetricRow(day, KEV_NOT_A_CVE, cve, 1.0) for cve in not_a]
    rows += [MetricRow(day, KEV_LEAD_DAYS, cve, float(d)) for cve, d in leads]
    rows.append(MetricRow(day, KEV_LEAD_N, "", float(len(leads))))
    if leads:
        p50 = statistics.median(d for _c, d in leads)
        rows.append(MetricRow(day, KEV_LEAD_P50, "", float(p50)))
    return rows


def ingested_breakdown(
    day: date, cves: Iterable[CveOfDay], devices: DeviceTypes
) -> list[MetricRow]:
    """Filas de `ingested.by_device_type`: las CVE de `flow.counts.ingested`, por tipo."""
    counts = device_type_counts(cves, devices)
    return [
        MetricRow(day, INGESTED_BY_DEVICE_TYPE, k, float(n)) for k, n in sorted(counts.items()) if n
    ]


def alert_breakdown(day: date, alerted: Iterable[tuple[str, str | None, str]]) -> list[MetricRow]:
    """Filas de `alerts.by_vendor` y `alerts.by_device_type` de `(nivel, fabricante, tipo)`."""
    by_vendor: Counter[str] = Counter()
    by_device: Counter[str] = Counter()
    for level, vendor, device in alerted:
        if level not in LEVELS:
            continue
        by_vendor[f"{level}:{normalize_name(vendor) or UNKNOWN_VENDOR}"] += 1
        by_device[f"{level}:{device}"] += 1
    return [MetricRow(day, ALERTS_BY_VENDOR, k, float(n)) for k, n in sorted(by_vendor.items())] + [
        MetricRow(day, ALERTS_BY_DEVICE_TYPE, k, float(n)) for k, n in sorted(by_device.items())
    ]


def load_queries(path: Path = QUERIES) -> dict[str, str]:
    """Consultas por nombre (`-- name: <nombre>`), como las lee `tests/test_metrics_sql.py`."""
    body = path.read_text(encoding="utf-8")
    parts = re.split(r"^-- name: (\w+)\s*$", body, flags=re.MULTILINE)
    return {parts[i]: parts[i + 1].strip().rstrip(";") for i in range(1, len(parts), 2)}


_CHANGES = text(
    "SELECT type, count(*) FROM feed_change WHERE feed = 'all'"
    " AND modified >= CAST(:day AS date) AND modified < CAST(:day AS date) + 1 GROUP BY type"
)
_COST = text("SELECT provider, sum(amount_eur) FROM cost_daily WHERE day = :day GROUP BY provider")
_DONATIONS = text(
    "SELECT channel, sum(amount_sats), count(*) FROM donation_received"
    " WHERE received_at >= CAST(:day AS date) AND received_at < CAST(:day AS date) + 1"
    " GROUP BY channel"
)


def compute_day(
    session: Session,
    day: date,
    queries: dict[str, str] | None = None,
    lists: RuleLists = EMPTY_LISTS,
    devices: DeviceTypes = EMPTY_DEVICE_TYPES,
) -> list:
    """Filas de `metric_daily` de un día. No escribe nada."""
    q = queries or load_queries()
    p = {"day": day}
    rows: list[MetricRow] = []

    def add(metric: str, value: float | int | None, dimension: str = "") -> None:
        if value is not None:
            rows.append(MetricRow(day, metric, dimension, float(value)))

    f = session.execute(text(q["funnel_daily"]), p).mappings().one()
    add("funnel.ingested", f["ingested"])
    add("funnel.eligible", f["eligible"])
    add("funnel.candidate", f["candidates"])
    for lv in LEVELS:
        add("funnel.alerted", f[f"level_{lv.lower()}"], lv)

    alerted = [
        (r["cve_id"], r["level"]) for r in session.execute(text(q["alerted_cves"]), p).mappings()
    ]
    products = cve_products(session, [c for c, _lv in alerted], lists)
    start, end = day_bounds(day)
    cves = load_day(session, start, end, lists).cves
    types = open_device_types(
        session, {c for c, _ in alerted} | {c.cve_id for c in cves}, devices, lists
    )
    items = []
    for cve, level in alerted:
        vendor = products[cve][0] if cve in products else None
        items.append((level, vendor, types[cve]))
    rows += alert_breakdown(day, items)
    rows += ingested_breakdown(
        day, [replace(c, classified_type=types[c.cve_id]) for c in cves], devices
    )

    for r in session.execute(text(q["detection_time_by_level"]), p).mappings():
        add("detection.p50_minutes", _minutes(r["p50_seconds"]), r["level"])
        add("detection.p95_minutes", _minutes(r["p95_seconds"]), r["level"])

    leads = [
        float(r["lead_hours"]) for r in session.execute(text(q["lead_over_kev"]), p).mappings()
    ]
    rows += kev_lead(day, leads)

    add("misses.count", len(session.execute(text(q["misses"]), p).all()))
    add("misses.eligible", len(session.execute(text(q["misses_eligible"]), p).all()))
    a = session.execute(text(q["kev_coherence_a"]), p).mappings().one()
    kev_rows = [
        (r["cve_id"], r["date_added"], r["first_a_at"])
        for r in session.execute(text(q["kev_coherence_kev"]), p).mappings()
    ]
    rows += kev_coherence(day, a["a_total"], a["a_in_kev"], kev_rows)
    add("ai.blocked_downgrades", session.execute(text(q["ai_blocked_downgrades"]), p).scalar_one())

    for kind, n in session.execute(_CHANGES, p):
        add("changes.by_type", n, kind)
    for provider, amount in session.execute(_COST, p):
        add(COST_EUR, amount, provider)
    for channel, sats, n in session.execute(_DONATIONS, p):
        add(DONATIONS_SATS, sats, channel)
        add(DONATIONS_COUNT, n, channel)
    return rows


def _minutes(seconds) -> float | None:
    return None if seconds is None else float(seconds) / 60


def save_day(session: Session, day: date, rows: list[MetricRow]) -> int:
    """Sustituye las métricas del día por las calculadas."""
    session.execute(delete(MetricDaily).where(MetricDaily.day == day))
    if rows:
        session.execute(
            insert(MetricDaily),
            [
                {"day": r.day, "metric": r.metric, "dimension": r.dimension, "value": r.value}
                for r in rows
            ],
        )
    return len(rows)
