"""Ejemplos de la referencia del portal (VS-DOCREF-1): una respuesta real por ruta del OpenAPI.

    uv run python -m scripts.gen_api_examples            # reescribe web/reference/examples.json

Cada ejemplo es lo que responde la API de verdad (`create_app`) sobre el montaje local
(`tests/portal_fixture.py`: CVE ficticias `CVE-2099-*`, reloj fijo). Nada se escribe a mano. Para
que quepan en la página, las listas se recortan a su primer elemento y el ejemplo lo dice
(`truncated`). `tests/test_api_reference.py` falla si el fichero no coincide con lo que responde la
API.

Las firmas y las claves salen de una clave de desarrollo que se genera en cada ejecución: cambian, y
el test las compara por forma.
"""

from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from tests import portal_fixture as fx
from vs.api import ApiConfig, create_app
from vs.api.access import AccessConfig, AccessVerifier
from vs.feed.snapshot import unpack
from vs.jobs.publish import presign
from vs.metrics.store import MemoryMetricsReader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "reference" / "examples.json"
CVE = "VS-CVE-2099-1001"


def clients() -> tuple[TestClient, TestClient, str]:
    """(hoy, mañana, hora sellada). El resumen de un día solo existe cerrado: se pide «mañana»."""
    pub = fx.publisher(flow=True)
    # Snapshot índice del día del montaje, como lo deja publish al cerrarlo (VS-SNAPSHOT-2).
    snapshot = pub.snapshot_document(fx.NOW.date(), pub.index_rows())
    pub.load_signatures([row for _d, _j, row, _e in presign(pub, [(snapshot, None)], {})])

    def client(now):
        cfg = ApiConfig(
            instance=fx.INSTANCE,
            publisher=pub,
            metrics=MemoryMetricsReader(fx.metric_rows()),
            access=AccessVerifier(AccessConfig()),
            donations_enabled=False,
            clock=lambda: now,
        )
        return TestClient(create_app(cfg))

    hour = pub.logs["all"].sealed_hours(fx.NOW)[0]
    return client(fx.NOW), client(fx.NOW + timedelta(days=1)), hour


def urls(hour: str) -> dict[str, tuple[str, str]]:
    """operationId → (cliente, URL)."""
    today, day = fx.NOW.date().isoformat(), "today"
    yesterday = (fx.NOW.date() - timedelta(days=1)).isoformat()
    month = yesterday[:7]
    base = {
        "getChanges": "/v1/feed/all/changes",
        "getSealedHour": f"/v1/feed/all/changes/{hour}.json",
        "getAlertsLatest": "/v1/feed/alerts/latest.json",
        "getVuln": f"/v1/vulns/{CVE}.json",
        "getTodayFlow": "/v1/today/flow.json",
        "getDayFlow": f"/v1/days/{today}/flow.json",
        "getKeys": "/.well-known/vuln-sentinel/keys.json",
        "getMetricsDaily": (
            f"/v1/metrics/daily.json?from={yesterday}&to={yesterday}&metric=funnel.alerted"
        ),
        "getMetricsCost": f"/v1/metrics/cost.json?from={month}&to={month}",
    }
    out = {op: (day, url) for op, url in base.items()}
    out["getDigest"] = ("tomorrow", f"/v1/digest/{today}.json")
    for op, url in base.items():
        if op in ("getKeys", "getMetricsDaily", "getMetricsCost"):
            continue
        out[f"{op}Signature"] = (day, f"{url}.jws")
    out["getDigestSignature"] = ("tomorrow", f"/v1/digest/{today}.json.jws")
    # El snapshot índice, como el resumen, solo existe con el día cerrado.
    out["getSnapshot"] = ("tomorrow", f"/v1/feed/all/snapshot/{today}.zip")
    out["getSnapshotSignature"] = ("tomorrow", f"/v1/feed/all/snapshot/{today}.zip.jws")
    # La cabeza del índice se firma con `changes.jws`, no con `changes.json.jws`.
    out["getChangesSignature"] = (day, "/v1/feed/all/changes.jws")
    return out


def trim(node: Any) -> tuple[Any, bool]:
    """Recorta cada lista a su primer elemento; dice si ha quitado algo."""
    if isinstance(node, dict):
        pairs = {k: trim(v) for k, v in node.items()}
        return {k: v for k, (v, _) in pairs.items()}, any(c for _, c in pairs.values())
    if isinstance(node, list):
        if not node:
            return [], False
        head, cut = trim(node[0])
        return [head], cut or len(node) > 1
    return node, False


def build() -> dict[str, Any]:
    today, tomorrow, hour = clients()
    out: dict[str, Any] = {}
    for op, (which, url) in sorted(urls(hour).items()):
        client = today if which == "today" else tomorrow
        resp = client.get(url)
        if resp.status_code != 200:
            raise RuntimeError(f"{url}: {resp.status_code} {resp.text}")
        media = resp.headers["content-type"].split(";")[0]
        item: dict[str, Any] = {"request": url, "contentType": media}
        if media == "application/json":
            item["body"], item["truncated"] = trim(json.loads(resp.content))
        elif media == "application/zip":
            # El zip no se enseña: su `manifest.json` (el OpenAPI lo dice en la descripción).
            item["body"], item["truncated"] = trim(unpack(resp.content))
        else:
            item["body"], item["truncated"] = resp.text, False
        out[op] = item
    return out


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(build(), indent=1, ensure_ascii=False, sort_keys=True)
    OUT.write_text(text + "\n", encoding="utf-8")
    print(f"escrito {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
