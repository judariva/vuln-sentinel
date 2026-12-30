import json
from pathlib import Path

import pytest

from tests.test_prodcheck_types import FLOW_FIXTURE, _alert, _latest
from tests.test_product_items import record
from vs.feed.devices import load_device_types, normalize_name
from vs.feed.osv import records_device_type
from vs.prodcheck import FAIL, check_cves, check_latest
from vs.rules.lists import EMPTY_LISTS
from vs.sources.base import Entity

TABLE = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("name", "kind"),
    [
        ("A1 IP Camera", "iot_ot"),
        ("Network Printer B2", "iot_ot"),
        ("Industrial PLC 8", "iot_ot"),
        ("OpenSSL", "library"),
    ],
)
def test_product_before_vendor(name, kind):
    assert TABLE.classify(products=[name], vendors=["Samsung Mobile"]) == kind


@pytest.mark.parametrize("word", ["Web", "Office", "Mail", "Switch"])
def test_bare_word_and_specific_match(word):
    assert TABLE.classify(products=[word]) == "unknown"
    assert TABLE.classify(products=[word + " Office Browser"], explain=True) == (
        "endpoint",
        "term:browser",
    )


@pytest.mark.parametrize(
    ("cpe", "kind"),
    [
        (r"cpe:2.3:a:a:b\:c:*:*:*:*:*:android:*:*", "mobile"),
        ("cpe:2.3:o:linux:linux_kernel:6:*:*:*:*:*:*:*", "os"),
    ],
)
def test_cpe_before_names(cpe, kind):
    assert TABLE.classify(products=["Office Browser"], cpes=[cpe]) == kind


def test_long_name_only_for_classification():
    name = "Statistics " * 8 + "for WordPress"
    assert normalize_name(name) is None
    assert TABLE.classify(products=[name]) == "web_app"


def test_affected_versions_not_unaffected_or_duplicates():
    phone = record(Entity.AFFECTED_PRODUCT, product="Android")

    def pc(*versions):
        return record(
            Entity.AFFECTED_PRODUCT,
            product="Windows 10",
            ranges=[{"type": "cve5", "versions": [dict(version=v, status=s) for v, s in versions]}],
        )

    for expected, versions in [
        ("mobile", [("1", "affected"), ("1", "affected"), ("2", "unaffected")]),
        ("endpoint", [("1", "affected"), ("2", "affected")]),
    ]:
        assert records_device_type([phone, pc(*versions)], TABLE, EMPTY_LISTS) == expected


@pytest.mark.parametrize("kind", ["web_app", "library", "iot_ot", "os"])
def test_old_version_rejects_new_type(kind):
    row = json.loads(FLOW_FIXTURE.read_text())["cves"][0]
    row["device_type"] = kind
    assert any(c.status == FAIL for c in check_cves([row], 1, version="1.2.0"))
    alert = _alert(row["id"], device_type=kind)
    assert any(c.status == FAIL for c in check_latest(_latest("1.1.0", alert)))
