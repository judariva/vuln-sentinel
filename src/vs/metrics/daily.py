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
| `misses.count` | — | `misses` |
| `ai.blocked_downgrades` | — | `ai_blocked_downgrades` |
| `changes.by_type` | tipo de cambio | `feed_change` del feed `all` |
| `cost.eur` | proveedor | `cost_daily` |
| `donations.sats`, `donations.count` | canal | `donation_received` (la API los oculta) |
| `alerts.by_vendor` | `<nivel>:<fabricante>` | `alerted_cves` + fabricante normalizado |
| `alerts.by_device_type` | `<nivel>:<tipo>` | `alerted_cves` + `vs.feed.devices` |
| `ingested.by_device_type` | tipo | `vs.store.load_day` + `vs.feed.today.device_type_counts` |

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
"""

from __future__ import annotations

import re
import statistics
from collections import Counter
from collections.abc import Iterable
from datetime import date
from pathlib import Path

from sqlalchemy import delete, insert, text
from sqlalchemy.orm import Session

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
    items = []
    for cve, level in alerted:
        vendor, product, category, cpes = products.get(cve, (None, None, None, ()))
        items.append((level, vendor, devices.classify(category, [vendor], [product], cpes)))
    rows += alert_breakdown(day, items)
    start, end = day_bounds(day)
    rows += ingested_breakdown(day, load_day(session, start, end, lists).cves, devices)

    for r in session.execute(text(q["detection_time_by_level"]), p).mappings():
        add("detection.p50_minutes", _minutes(r["p50_seconds"]), r["level"])
        add("detection.p95_minutes", _minutes(r["p95_seconds"]), r["level"])

    leads = [
        float(r["lead_hours"]) for r in session.execute(text(q["lead_over_kev"]), p).mappings()
    ]
    if leads:
        add("kev_lead.p50_minutes", statistics.median(leads) * 60)

    add("misses.count", len(session.execute(text(q["misses"]), p).all()))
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
