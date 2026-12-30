"""Tipos del flujo público y las métricas a partir de los productos abiertos completos."""

from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from vs.feed.devices import DeviceTypes
from vs.feed.osv import records_device_type
from vs.model.schema import AffectedProduct, Signal, Vulnerability
from vs.rules.lists import RuleLists
from vs.sources.base import LicenseClass
from vs.store import product_record, signal_record, vuln_record


def open_device_types(
    session: Session, ids: Iterable[str], devices: DeviceTypes, lists: RuleLists
) -> dict[str, str]:
    records = {key: [] for key in ids}
    if not records:
        return {}
    for model, convert in (
        (Vulnerability, vuln_record),
        (AffectedProduct, product_record),
        (Signal, signal_record),
    ):
        stmt = select(model).where(
            model.cve_id.in_(records.keys()), model.license_class == LicenseClass.OPEN
        )
        if model is Signal:
            stmt = stmt.where(Signal.kind == "kev_cisa").order_by(
                Signal.observed_at.desc(), Signal.id.desc()
            )
        elif model is AffectedProduct:
            stmt = stmt.order_by(AffectedProduct.id)
        for row in session.scalars(stmt):
            records[row.cve_id].append(convert(row))
    return {key: records_device_type(rows, devices, lists) for key, rows in records.items()}
