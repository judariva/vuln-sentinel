"""Los votos de clasificación conservan los límites de cada producto de la fuente."""

from vs.feed.osv import product_items
from vs.sources.base import Entity, LicenseClass, Record


def record(entity, **value):
    return Record(
        source="cisa_kev" if entity is Entity.SIGNAL else "cvelistv5",
        cve_id="CVE-2026-1234",
        kind="kev_cisa" if entity is Entity.SIGNAL else entity.value,
        license_class=LicenseClass.OPEN,
        entity=entity,
        value=value,
    )


def test_affected_order_and_identifiers_are_local_to_each_product():
    summary = record(Entity.VULNERABILITY, product="Zeta")
    cpes = ["cpe:2.3:a:z:zeta:1", "cpe:2.3:a:z:zeta:2"]
    first = record(Entity.AFFECTED_PRODUCT, product="Zeta", cpe=cpes)
    second = record(Entity.AFFECTED_PRODUCT, vendor="Alpha", product="SDK", purl="pkg:npm/sdk")
    kev = record(Entity.SIGNAL, vendor_project="Not Zeta", product="Other")
    assert product_items(iter([summary, kev, first, second])) == [
        {"vendor": None, "product": "Zeta", "cpes": cpes, "purls": [], "category": None},
        {
            "vendor": "Alpha",
            "product": "SDK",
            "cpes": [],
            "purls": ["pkg:npm/sdk"],
            "category": None,
        },
    ]


def test_identifier_without_names_is_a_product_not_a_reason_to_use_kev():
    cpe = "cpe:/o:acme:system"
    affected = record(Entity.AFFECTED_PRODUCT, cpe=cpe)
    kev = record(Entity.SIGNAL, vendor_project="Other", product="Box")
    assert product_items([affected, kev]) == [
        {"vendor": None, "product": None, "cpes": [cpe], "purls": [], "category": None}
    ]


def test_summary_then_kev_as_fallback_without_splicing_fields():
    empty = record(Entity.AFFECTED_PRODUCT, vendor="n/a", product="unknown")
    summary = record(Entity.VULNERABILITY, product="Solo")
    kev = record(Entity.SIGNAL, vendor_project="Backup", product="Legacy")
    assert product_items([empty, kev, summary]) == [
        {"vendor": None, "product": "Solo", "cpes": [], "purls": [], "category": None}
    ]
    assert product_items([empty, kev]) == [
        {"vendor": "Backup", "product": "Legacy", "cpes": [], "purls": [], "category": None}
    ]
    assert product_items([empty]) == []
