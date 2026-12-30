"""El mismo día de PostgreSQL, visto desde los cuatro consumidores públicos."""

import json
from collections import Counter
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from tests.fakes import ok
from tests.test_jobs import T1, T2, T3, cve_body, cve_url, kev_body, settings, transport
from tests.test_jobs import fresh_db_url as fresh_db_url
from vs.api.serve import build_app
from vs.feed.devices import DEVICE_TYPES
from vs.jobs import daily, ingest, publish
from vs.prodcheck import FAIL, Options, check_flow, check_latest, check_metrics
from vs.sources import cisa_kev

SCHEMAS = Path(__file__).resolve().parents[1] / "schema"
CASES = {
    "CVE-2099-6201": ("Drupal", "Drupal", "web_app"),
    "CVE-2099-6202": ("OpenSSL", "OpenSSL", "library"),
    "CVE-2099-6203": ("D-Link", "DCS-930L", "iot_ot"),
    "CVE-2099-6204": ("Linux", "Linux kernel", "os"),
}


def validate(name, doc):
    schema = json.loads((SCHEMAS / f"{name}.json").read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(doc)


@pytest.mark.db
def test_new_device_types_across_published_documents(fresh_db_url, tmp_path):
    cfg = settings(tmp_path, fresh_db_url)
    assert ingest.run(cfg, transport=transport(1), clock=lambda: T1) == 0
    second = transport(2)
    second.routes[cisa_kev.DEFAULT_URL] = ok(kev_body(list(CASES)))
    for cve, (vendor, product, _) in CASES.items():
        doc = json.loads(cve_body(cve))
        doc["containers"]["cna"]["affected"][0].update(vendor=vendor, product=product)
        second.routes[cve_url(cve)] = ok(json.dumps(doc).encode())
    assert ingest.run(cfg, transport=second, clock=lambda: T2) == 0
    assert publish.run(cfg, clock=lambda: T3) == 0
    day = T3.date().isoformat()
    assert daily.run(cfg, [day]) == 0

    with TestClient(build_app(cfg, clock=lambda: T3)) as client:

        def get(path):
            response = client.get(path)
            assert response.status_code == 200, path
            return response.json()

        flow = get("/v1/today/flow.json")
        latest = get("/v1/feed/alerts/latest.json")
        metrics = get(f"/v1/metrics/daily.json?from={day}&to={day}")
        validate("today-flow-1.3.0", flow)
        validate("alerts-latest-1.2.0", latest)
        entries = {item["id"]: item for item in flow["cves"]}
        alerts = {item["id"]: item for item in latest["alerts"]}
        assert set(alerts) == {f"VS-{cve}" for cve in CASES}
        for cve, (vendor, product, expected) in CASES.items():
            ident = f"VS-{cve}"
            record = get(f"/v1/vulns/{ident}.json")
            validate("feed-1.2.0", record)
            ext = record["database_specific"]["vuln_sentinel"]
            entry, alert = entries[ident], alerts[ident]
            assert ext["device_type"] == entry["device_type"] == alert["device_type"] == expected
            assert (
                ext["level"]
                == entry["level_final"]
                == entry["rules"]["level"]
                == alert["level"]
                == "A"
            )
            # La explicación opcional del clasificador no es un motivo de alerta ni un dato público.
            _, reason = cfg.device_types().classify(None, [vendor], [product], explain=True)
            assert reason not in json.dumps([record, entry, alert, metrics])

    counts = flow["device_type_counts"]
    assert set(counts) == set(DEVICE_TYPES)
    assert sum(counts.values()) == flow["counts"]["ingested"] == len(entries)
    nonzero = {key: n for key, n in counts.items() if n}
    assert nonzero == Counter(entry["device_type"] for entry in entries.values())

    def dimensions(metric):
        return {r["dimension"]: r["value"] for r in metrics["rows"] if r["metric"] == metric}

    assert dimensions("ingested.by_device_type") == nonzero
    assert dimensions("alerts.by_device_type") == Counter(
        f"A:{kind}" for _, _, kind in CASES.values()
    )
    checks = (
        check_flow(flow, T3, Options(sources_expected=2))
        + check_latest(latest)
        + check_metrics(metrics)
    )
    assert [str(check) for check in checks if check.status == FAIL] == []
