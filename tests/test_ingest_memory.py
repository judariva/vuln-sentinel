"""Ingesta con memoria acotada (FIX-VS-2).

Incidente 2026-12-22: el job `ingest` (0,5 GiB) moría con 137 al leer EPSS, con más de 430.000
filas: el CSV entero en varias copias y los registros materializados dos veces.
"""

from __future__ import annotations

import gzip
import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from tests.fakes import FakeTransport, ok
from tests.test_jobs import execute, fresh_db_url, rows, scalar  # noqa: F401 - fixture
from vs.feed.rights import PUBLIC
from vs.instance import load_instance
from vs.sources import epss
from vs.sources.base import Entity, LicenseClass, Record
from vs.sources.http import SourceError, iter_lines
from vs.sources.run import RecordSpool, RunStatus, SourceRunResult, run_source
from vs.store import VULN_COLUMNS, Ingestor, connect, ingest_batches, source_state

ROOT = Path(__file__).resolve().parent.parent
NOW = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
HEADER = "#model_version:v2026.06.15,score_date:2026-12-22T00:00:00Z\ncve,epss,percentile\n"
MAX_DELTA_MB = 150

# En un proceso aparte: VmHWM es el pico del proceso entero y aquí lo ensuciarían los demás tests.
CHILD = """
import gzip, re, sys
from datetime import UTC, datetime
from pathlib import Path
import vs.store
from vs.sources.epss import EpssConnector
from vs.sources.http import Response
from vs.sources.run import run_source

def status(field):
    return int(re.search(field + r":\\s+(\\d+) kB", Path("/proc/self/status").read_text())[1])

class T:
    def get(self, url, *, headers=None, timeout=30):
        return Response(200, Path(sys.argv[1]).read_bytes())

before = status("VmRSS")
res = run_source(EpssConnector(transport=T()), clock=lambda: datetime(2026, 12, 22, 9, tzinfo=UTC))
batches = sum(1 for _ in vs.store.ingest_batches(res.records, whole_cves=False))
print(res.status.value, res.items_seen, batches, (status("VmHWM") - before) // 1024)
"""


@pytest.mark.skipif(not Path("/proc/self/status").exists(), reason="mide con /proc (Linux)")
def test_epss_400k_rows_stay_under_the_memory_ceiling(tmp_path):
    n = 400_000
    path = tmp_path / "epss.csv.gz"
    with gzip.open(path, "wt", encoding="utf-8", compresslevel=1) as f:
        f.write(HEADER)
        for i in range(n):
            p = (i * 7919 % 100_000) / 100_000
            f.write(f"CVE-{1999 + i % 28}-{10_000 + i},{p:.5f},{1 - p:.5f}\n")
    out = subprocess.run(  # noqa: S603 - este mismo intérprete y un guion fijo
        [sys.executable, "-c", CHILD, str(path)],
        capture_output=True,
        text=True,
        check=True,
        timeout=120,
        env={**os.environ, "PYTHONPATH": str(ROOT / "src")},
    ).stdout.split()
    assert out[:3] == ["ok", str(n), "80"]
    assert int(out[3]) < MAX_DELTA_MB, f"pico de {out[3]} MB sobre la base"


def epss_run(body: bytes) -> SourceRunResult:
    conn = epss.EpssConnector(transport=FakeTransport({epss.DEFAULT_URL: ok(body)}))
    return run_source(conn, clock=lambda: NOW)


@pytest.mark.parametrize("bad", ["CVE-2099-99999,2,0.5\n", "no-es-cve,0.1,0.5\n"])
def test_a_bad_last_row_discards_everything_already_read(bad):
    good = "".join(f"CVE-2099-{10_000 + i},0.1,0.5\n" for i in range(12_000))
    assert epss_run((HEADER + good).encode()).items_seen == 12_000
    res = epss_run((HEADER + good + bad).encode())
    assert res.status is RunStatus.UNKNOWN
    assert res.records == () and res.items_seen == 0


def test_truncated_gzip_is_unknown():
    text = HEADER + "".join(f"CVE-2099-{10_000 + i},0.1,0.5\n" for i in range(12_000))
    res = epss_run(gzip.compress(text.encode())[:-2000])
    assert res.status is RunStatus.UNKNOWN and res.records == ()


def test_iter_lines_keeps_the_size_cap_and_the_line_endings():
    body = gzip.compress("uno\r\ndós\n".encode())
    assert list(iter_lines(body, "u")) == ["uno\r\n", "dós\n"]
    with pytest.raises(SourceError, match="más de 5 bytes"):
        list(iter_lines(body, "u", max_bytes=5))
    with pytest.raises(SourceError, match="más de 1000 bytes"):  # una sola línea enorme
        list(iter_lines(gzip.compress(b"x" * 1_000_000), "u", max_bytes=1000))
    with pytest.raises(SourceError, match="UTF-8"):
        list(iter_lines(b"ok\n\xff\n", "u"))


# -- lotes -----------------------------------------------------------------------------------------


def signal(cve: str, n: int = 0) -> Record:
    return Record("epss", cve, "epss", LicenseClass.OPEN, value={"n": n}, observed_at=NOW)


def test_spool_is_a_sequence():
    items = [signal(f"CVE-2099-{10_000 + i}", i) for i in range(7)]
    spool = RecordSpool(chunk=3)
    for r in items:
        spool.append(r)
    assert len(spool) == 7
    assert list(spool) == list(spool) == items
    assert [spool[i] for i in range(7)] == items
    assert spool[-1] == items[-1] and list(spool[2:5]) == items[2:5]
    with pytest.raises(IndexError):
        spool[7]


def test_batches_never_split_a_cve():
    order = "AABCADBEFGGHAIJ"
    items = [signal(f"CVE-2099-{10_000 + ord(c)}", i) for i, c in enumerate(order)]
    batches = list(ingest_batches(items, 3))
    assert len(batches) > 2
    assert sorted((r for b in batches for r in b), key=lambda r: r.value["n"]) == items
    owners = [{r.cve_id for r in b} for b in batches]
    assert sum(map(len, owners)) == len(set.union(*owners))


def test_batches_never_split_an_advisory():
    """Un aviso une sus CVE, también en cadena: 1-2 por A y 2-3 por B van juntas."""
    pairs = [(1, "A"), (9, "Z"), (2, "A"), (8, "Y"), (2, "B"), (7, "X"), (3, "B"), (6, "W")]
    items = [_product(f"CVE-2099-1000{n}", adv, "<1") for n, adv in pairs]
    batches = list(ingest_batches(items, 2))
    assert len(batches) > 2 and sum(map(len, batches)) == len(items)
    joined = [b for b in batches if {"CVE-2099-10001", "CVE-2099-10003"} & {r.cve_id for r in b}]
    assert len(joined) == 1
    assert [r for r in joined[0] if r.value["range_source"] in ("osv:A", "osv:B")] == [
        items[0],
        items[2],
        items[4],
        items[6],
    ]


# -- guardado (PostgreSQL) -------------------------------------------------------------------------


def _vuln(cve: str) -> Record:
    return Record(
        "osv",
        cve,
        "vulnerability",
        LicenseClass.OPEN,
        entity=Entity.VULNERABILITY,
        value={**dict.fromkeys(VULN_COLUMNS), "cwe": [], "disputed": False}
        | {"vendor": "acme", "product": "router"},
        source_published_at=NOW - timedelta(days=1),
        observed_at=NOW,
    )


def _product(cve: str, advisory: str, version: str) -> Record:
    return Record(
        "osv",
        cve,
        "affected_product",
        LicenseClass.OPEN,
        entity=Entity.AFFECTED_PRODUCT,
        value={
            "product": "router",
            "ecosystem": "npm",
            "ranges": [{"type": "semver", "v": version}],
            "range_source": f"osv:{advisory}",
        },
        source_published_at=NOW - timedelta(days=1),
        observed_at=NOW,
    )


@pytest.fixture
def ingestor(fresh_db_url, tmp_path):  # noqa: F811
    path = tmp_path / "instance.yaml"
    path.write_text(
        "instance:\n  name: public\n  kind: public\n  allowed_license_classes: [open]\n"
        "  connectors:\n    - name: osv\n",
        encoding="utf-8",
    )
    execute(
        fresh_db_url,
        "INSERT INTO source (name, freshness_threshold, license_class)"
        " VALUES ('osv', interval '1 day', 'open')",
    )
    engine = connect(fresh_db_url)
    yield Ingestor(engine, load_instance(path), PUBLIC, batch_size=2)
    engine.dispose()


def _run(records, at=NOW) -> SourceRunResult:
    return SourceRunResult("osv", at, at, RunStatus.OK, records=tuple(records), data_as_of=at)


def _products(url: str) -> list[tuple[str, str]]:
    sql = "SELECT cve_id, ranges->0->>'v' FROM affected_product ORDER BY 1, 2"
    return [tuple(r) for r in rows(url, sql)]


@pytest.mark.parametrize("batch_size", [2, 5000])
def test_batches_store_the_same_as_one_run(ingestor, fresh_db_url, batch_size):  # noqa: F811
    """El producto llega antes que su CVE y un aviso (OSV-1) tiene varias."""
    ingestor.batch_size = batch_size
    cves = [f"CVE-2099-{10_001 + i}" for i in range(5)]
    advisory = dict(zip(cves, ["OSV-1", "OSV-2", "OSV-1", "OSV-3", "OSV-1"], strict=True))

    def records(version: str) -> list[Record]:
        return [_product(c, advisory[c], version) for c in cves] + [_vuln(c) for c in cves]

    _, stats = ingestor.save(_run(records("<1")))
    assert (stats.stored, stats.unknown_cve, stats.duplicates) == (10, 0, 0)
    assert _products(fresh_db_url) == [(c, "<1") for c in cves]
    assert scalar(fresh_db_url, "SELECT items_new FROM source_run") == 10

    # Nueva versión del aviso (R2): sustituye los rangos de todas, no solo los del último lote.
    _, stats = ingestor.save(_run(records("<2"), NOW + timedelta(hours=1)))
    assert (stats.stored, stats.duplicates, stats.evaluations) == (5, 5, 5)
    assert _products(fresh_db_url) == [(c, "<2") for c in cves]


def test_a_failing_batch_rolls_back_the_whole_run(ingestor, fresh_db_url):  # noqa: F811
    cves = [f"CVE-2099-{10_001 + i}" for i in range(5)]
    original, calls = ingestor._ingest, []

    def flaky(*args):
        calls.append(1)
        if len(calls) == 3:
            raise RuntimeError("corte a mitad")
        return original(*args)

    ingestor._ingest = flaky
    with pytest.raises(RuntimeError):
        ingestor.save(_run([_vuln(c) for c in cves]))
    assert len(calls) == 3
    for table in ("vulnerability", "fact_seen", "source_run", "rule_evaluation"):
        assert scalar(fresh_db_url, f"SELECT count(*) FROM {table}") == 0  # noqa: S608
    with Session(ingestor.engine) as session:
        assert source_state(session, "osv").cursor is None
