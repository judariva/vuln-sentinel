"""Relleno del formato del registro: CVE-2016-5195 con `vendor`/`product` nulos (VS-RULES-2).

Medido en producción el 2026-11-30: `/v1/feed/alerts/latest.json` (13:10Z) da `vendor: null` y
`product: null` para CVE-2016-5195, mientras `flow.json` dice `linux` / `kernel`. `flow.json` lee
KEV de la base de datos en cada publicación (`vs.store.kev_names`); la ficha y `latest.json` salen
del registro guardado, y el job `publish` solo republica las CVE tocadas. Una A antigua que nadie
toca se quedaba con el registro anterior a VS-API-4 (sin `vendor`/`product`).

El arreglo (`vs.jobs.publish.RECORD_FORMAT`): al cambiar la versión, la primera ejecución republica
una vez las CVE con nivel. Aquí se prueba con el publicador real, partiendo de un registro guardado
en el formato 1. CVE-2016-5195 y sus nombres de KEV (`Linux` / `Kernel`) son públicos; el resto del
montaje es el sintético de `tests/test_feed.py`.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import replace
from pathlib import Path

from tests.test_feed import CONFIG, T1, T2, kev, make, vuln
from vs.feed.devices import load_device_types
from vs.feed.publish import FeedPublisher
from vs.jobs.publish import RECORD_FORMAT, device_table_digest, format_backfill
from vs.rules.levels import Level

ROOT = Path(__file__).resolve().parents[1]
DEVICES = load_device_types(ROOT / "config" / "device-types.yaml")
CVE = "CVE-2016-5195"
ID = "VS-" + CVE


def _records():
    base = vuln(CVE)
    unnamed = replace(base, value={**base.value, "vendor": "n/a", "product": "n/a"})
    k = kev(CVE, T1)
    k = replace(k, value={**k.value, "vendor_project": "Linux", "product": "Kernel"})
    return [unnamed, k]


def _as_format_1(body: bytes) -> bytes:
    """El registro tal como lo guardaba el código anterior a VS-API-4: sin `vendor`/`product`."""
    rec = json.loads(body)
    ext = rec["database_specific"]["vuln_sentinel"]
    ext.pop("vendor", None)
    ext.pop("product", None)
    return json.dumps(rec, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def _old_publisher():
    """Publica la A y devuelve un publicador restaurado con el registro en formato 1."""
    engine, pub = make(devices=DEVICES)
    records = _records()
    engine.ingest(records, T1)
    pub.publish_from_engine(engine, T1)
    assert engine.level(CVE) is Level.A
    stored = [
        (i, _as_format_1(body), level) for i, (body, _sha, level) in pub.published_records().items()
    ]
    old = FeedPublisher(pub.audience, CONFIG, pub.signer, pub.lists, devices=DEVICES)
    old.restore(stored, {f: log.entries() for f, log in pub.logs.items()})
    return engine, old, records


def _entry(pub: FeedPublisher, now) -> dict:
    [entry] = json.loads(pub.alerts_latest(now).body)["alerts"]
    return entry


def test_republish_fills_vendor_and_product_from_kev_in_record_and_latest():
    engine, pub, records = _old_publisher()
    before = _entry(pub, T2)
    assert (before["vendor"], before["product"]) == (None, None)  # lo de producción

    history = [c for c in engine.history if c.cve_id == CVE]
    entry = pub.publish(CVE, records, engine.level(CVE), history, T2)
    assert entry is not None and entry.level is Level.A and entry.type == "updated"

    ext = pub.record(ID)["database_specific"]["vuln_sentinel"]
    assert (ext["vendor"], ext["product"]) == ("linux", "kernel")  # la ficha
    after = _entry(pub, T2)
    assert (after["vendor"], after["product"]) == ("linux", "kernel")  # latest.json
    body, sha, _level = pub.published_records()[ID]
    assert after["sha256"] == sha == hashlib.sha256(body).hexdigest()
    # El nivel no se toca: la entrada `updated` no es un cambio de nivel.
    assert after["level"] == "A" and after["level_changed_at"] == before["level_changed_at"]

    # Una segunda pasada no deja otra entrada: el contenido ya es el mismo.
    assert pub.publish(CVE, records, engine.level(CVE), history, T2) is None


def test_format_backfill_runs_once_per_format_version():
    alerting = {ID, "VS-CVE-2099-1001"}
    every = {CVE, "CVE-2099-1001"}
    assert format_backfill({}, alerting, "t1") == every  # primera vez tras el despliegue
    assert format_backfill({"record_format": "1", "device_table": "t1"}, alerting, "t1") == every
    done = {"record_format": RECORD_FORMAT, "device_table": "t1"}
    assert format_backfill(done, alerting, "t1") == set()
    # Cambia la tabla de tipos de equipo: el `device_type` del registro se rehace una vez.
    assert format_backfill(done, alerting, "t2") == every
    assert format_backfill({}, set(), "t1") == set()


def test_device_table_digest_follows_the_content(tmp_path):
    table = tmp_path / "device-types.yaml"
    assert device_table_digest(table) == "none"
    table.write_text("version: 1\n", encoding="utf-8")
    first = device_table_digest(table)
    table.write_text("version: 1\n# par nuevo\n", encoding="utf-8")
    assert device_table_digest(table) != first
    assert len(first) == 16
    assert device_table_digest(ROOT / "config" / "device-types.yaml") != "none"
