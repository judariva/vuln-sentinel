"""Contrato de lectura EPSS: la última fila decide si se puede usar el CSV entero."""

import gzip
from datetime import UTC, datetime

import pytest

from tests.fakes import FakeTransport, ok
from vs.jobs.ingest import only_known
from vs.sources.base import Entity, LicenseClass, Record
from vs.sources.epss import DEFAULT_URL, EPSS_PAGE, EpssConnector
from vs.sources.run import RunStatus, run_source

NOW = datetime(2026, 12, 22, 9, tzinfo=UTC)
DATE = NOW.replace(hour=0)
META = b"#model_version:v1,score_date:2026-12-22T00:00:00Z\r\n"
HEADER = META + b"cve,epss,percentile\r\n"
KNOWN = "CVE-2026-1234"
ROW = b"CVE-2026-1234,0.125,1\r\n"


def connector(body):
    return EpssConnector(transport=FakeTransport({DEFAULT_URL: ok(body)}))


def read(body):
    conn = connector(body)
    only_known(conn, {KNOWN})
    return run_source(conn, clock=lambda: NOW)


@pytest.mark.parametrize("pack", [bytes, gzip.compress])
def test_records_and_raw_rows(pack):
    body = pack(HEADER + ROW + b'\r\nCVE-2026-9999,0.5,0\r\n"CVE-2026-1234","1e-2",0')
    raw = next(connector(body).fetch())
    assert raw == dict(cve=KNOWN, epss="0.125", percentile="1", _model="v1", _score_date=DATE)
    result = read(body)
    assert result.status is RunStatus.OK
    assert result.data_as_of == DATE
    assert result.stats == {"unknown_cve_skipped": 1}
    assert list(result.records) == [
        Record(
            source="epss",
            cve_id=KNOWN,
            kind="epss",
            license_class=LicenseClass.OPEN,
            value=dict(epss=e, percentile=p, model_version="v1", score_date="2026-12-22"),
            entity=Entity.SIGNAL,
            source_published_at=DATE,
            observed_at=NOW,
            baseline=True,
            url=EPSS_PAGE,
        )
        for e, p in [(0.125, 1.0), (0.01, 0.0)]
    ]


def test_fetch_preserves_short_and_long_rows():
    short, long = connector(HEADER + ROW.split(b",", 1)[0] + b"\n" + ROW.rstrip() + b",x,y").fetch()
    assert short["epss"] is None and short["percentile"] is None
    assert long[None] == ["x", "y"]


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        (b"", "CSV vacío"),
        (HEADER + b"\r\n", "no contiene filas"),
        (META + b"epss,cve,percentile\n", "columnas"),
        (META, "columnas"),
        (gzip.compress(HEADER + ROW)[:-1], "gzip"),
    ],
)
def test_incomplete_csv(body, reason):
    result = read(body)
    assert result.status is RunStatus.UNKNOWN
    assert reason in result.error
    assert not result.records


@pytest.mark.parametrize(
    ("invalid", "reason"),
    [
        (b"CVE-bad,1,1", "CVE no válida"),
        (b"CVE-2026-9999,NaN,1", "epss fuera"),
        (b"CVE-2026-9999,0,-0.01", "percentile fuera"),
        (b"CVE-2026-9999,1.01,0", "epss fuera"),
        (b"CVE-2026-9999,0,inf", "percentile fuera"),
        (b"CVE-2026-9999,x,0", "epss no numérico"),
        (b"CVE-2026-9999,0", "percentile no numérico"),
    ],
)
def test_invalid_unknown_cve_discards_previous_records(invalid, reason):
    result = read(HEADER + ROW * 32 + invalid)
    assert result.status is RunStatus.UNKNOWN
    assert reason in result.error
    assert result.items_seen == 0
    assert not result.records
