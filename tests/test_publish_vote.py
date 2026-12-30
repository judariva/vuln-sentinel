"""Voto por producto en el JSON que sirve el publicador."""

import json
from dataclasses import replace

import pytest

from tests.test_feed import CVE_EXPOSED, T1, cve5_affected, make, osv_affected, vuln
from vs.feed.devices import DeviceRule, DeviceTypes
from vs.feed.osv import alert_id
from vs.rules.levels import Level

DEVICES = DeviceTypes(
    categories={"web-proxy": "server"},
    rules=(DeviceRule("library", purls=("pkg:pypi",)),),
)
EXPOSED = cve5_affected(CVE_EXPOSED)
PACKAGE = osv_affected(CVE_EXPOSED)
OTHER_PACKAGE = replace(
    PACKAGE, value={**PACKAGE.value, "product": "otro", "purl": "pkg:pypi/otro"}
)


@pytest.mark.parametrize(
    ("products", "expected"),
    [
        pytest.param([EXPOSED, PACKAGE, OTHER_PACKAGE], "library", id="mayoria"),
        pytest.param([EXPOSED, PACKAGE], "server", id="empate-expuesto-primero"),
        pytest.param([PACKAGE, EXPOSED], "library", id="empate-paquete-primero"),
        pytest.param([PACKAGE], "library", id="solo-purl"),
    ],
)
def test_publica_solo_el_tipo_ganador(products, expected):
    records = [vuln(CVE_EXPOSED, product=products[0].value["product"]), *products]

    def publish(devices):
        _, pub = make(devices=devices)
        pub.publish(CVE_EXPOSED, records, Level.NONE, [], T1)
        return json.loads(pub.vuln(alert_id(CVE_EXPOSED)).body)

    doc = publish(DEVICES)
    assert doc["database_specific"]["vuln_sentinel"].pop("device_type") == expected
    # Ni explicación ni cambio de nivel: el resto del registro es idéntico al de sin tabla.
    assert doc == publish(None)
