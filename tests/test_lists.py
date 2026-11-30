"""Generadores de listas (F1a-0, R7): deterministas, con esquema y sin nombres fuera de la regla."""

import datetime as dt
import gzip
import io
import json
import random
import zipfile
from pathlib import Path

import pytest
import yaml

from vs.lists import build_exposed_products as bep
from vs.lists import build_trusted_authors as bta
from vs.lists import cvelist, deployment, deployment_cc, deployment_cna
from vs.lists.common import months_before, slug
from vs.lists.schema import EMAIL_RE, validate_authors, validate_exposed
from vs.rules.lists import ProductRef, parse_lists, producto_expuesto

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "tests" / "fixtures" / "lists"
CUTOFF = dt.date(2026, 11, 26)
KEV = (FIX / "kev_small.json").read_bytes()
MSF = (FIX / "msf_small.json").read_bytes()
SURVEY = (FIX / "survey_small.json").read_bytes()
# Resultado real de `vs.lists.deployment_cc` (CC-MAIN-2026-47): solo nombres y cuentas agregadas.
CC_SURVEY = (FIX / "survey_cc_main_2026_47.json").read_bytes()
RECORDS = {
    cve: json.dumps(rec, sort_keys=True).encode()
    for cve, rec in json.loads((FIX / "cvelist_small.json").read_bytes()).items()
    if cve.startswith("CVE-")
}


def _ids(items):
    return [i["id"] for i in items]


def _build(kev=KEV, records=RECORDS, survey=None):
    return bep.build(kev, CUTOFF, records, survey)


def _product(doc, pid):
    return next(p for p in doc["products"] if p["id"] == pid)


# --- determinismo -------------------------------------------------------------------------------


def test_exposed_is_deterministic():
    assert bep.render(_build()) == bep.render(_build())


def test_exposed_ignores_input_order():
    data = json.loads(KEV)
    random.Random(7).shuffle(data["vulnerabilities"])  # noqa: S311 (orden de prueba, no cripto)
    shuffled = json.dumps(data).encode()
    a, b = _build(), _build(kev=shuffled)
    for key in ("products", "needs_review", "below_threshold", "out_of_scope", "stats"):
        assert a[key] == b[key]
    assert a["canonicalization"] == b["canonicalization"]
    assert a["inputs"][0]["sha256"] != b["inputs"][0]["sha256"]


def test_authors_is_deterministic():
    assert bta.render(bta.build(MSF, CUTOFF)) == bta.render(bta.build(MSF, CUTOFF))


def test_authors_ignore_input_order():
    data = json.loads(MSF)
    shuffled = json.dumps(dict(reversed(list(data.items())))).encode()
    a, b = bta.build(MSF, CUTOFF), bta.build(shuffled, CUTOFF)
    assert a["authors"] == b["authors"]
    assert a["needs_review"] == b["needs_review"]


def test_months_before():
    assert months_before(dt.date(2026, 11, 26), 36) == dt.date(2023, 11, 26)
    assert months_before(dt.date(2026, 3, 31), 1) == dt.date(2026, 2, 28)


# --- resultado esperado con los fixtures --------------------------------------------------------


def test_exposed_expected_sections():
    doc = _build()
    assert _ids(doc["products"]) == [
        "acme--edge-firewall",
        "acme--secure-access",
        "acme--vpn-gateway",
        "vandelay--gateway-thing",
        "wonka--perimeter-firewall",
    ]
    assert _ids(doc["below_threshold"]) == ["globex--mail-relay", "umbrella--email-firewall"]
    assert _ids(doc["needs_review"]) == ["initech--multiple-products"]
    assert doc["needs_review"][0]["reason"] == "producto genérico en KEV"
    assert doc["out_of_scope"] == [
        "hooli--desktop-os",
        "initech--office-suite",
        "soylent--widget",
        "stark--multiple-ip-cameras",  # «TestEmail» en la descripción ya no casa `mail` (v3)
        "tyrell--backup-and-replication",  # R2 v3: la «and» es parte del nombre
    ]
    vpn = _product(doc, "acme--vpn-gateway")
    assert vpn["vendor"] == "Acme" and vpn["product"] == "VPN Gateway"
    # fuera de ventana (2020) y posterior al corte (2026-12-01) no cuentan
    assert vpn["evidence"]["cves"] == [
        "CVE-2024-90003",
        "CVE-2025-90002",
        "CVE-2026-90001",
        "CVE-2026-90018",
    ]
    # vpn de Acme: 4 de VPN Gateway + 2 de Secure Access (una reasignada desde Globex, R1)
    assert vpn["evidence"]["vendor_category_entries"] == 6
    assert {"vendor": "ACME", "product": "VPN gateway"} in vpn["aliases"]
    umbrella = doc["below_threshold"][1]
    assert umbrella["category"] == "firewall"  # firewall y mail por nombre: gana `precedence`


def test_threshold_by_family():
    """Criterio v3: umbral 2 en firewall, vpn, load-balancer y remote-access; 3 en el resto."""
    assert bep.THRESHOLDS["firewall"] == bep.THRESHOLDS["vpn"] == 2
    assert bep.THRESHOLDS["load-balancer"] == bep.THRESHOLDS["remote-access"] == 2
    assert {bep.THRESHOLDS[c] for c in ("mail", "web-proxy", "identity", "cicd")} == {3}
    doc = _build()
    assert doc["threshold"] == bep.THRESHOLDS
    wonka = _product(doc, "wonka--perimeter-firewall")
    assert wonka["evidence"]["vendor_category_entries"] == 2
    relay = next(b for b in doc["below_threshold"] if b["id"] == "globex--mail-relay")
    assert relay["vendor_category_entries"] == 2 and relay["threshold"] == 3
    # el esquema rechaza un producto por debajo del umbral de su familia
    bad = yaml.safe_load(bep.render(doc))
    bad["threshold"]["firewall"] = 3
    assert any("por debajo del umbral" in e for e in validate_exposed(bad))


def test_description_words_do_not_use_name_only_rules():
    assert bep.classify("SmarterMail") == ["mail"]
    assert bep.classify('use the "TestEmail" functionality', brand=False) == []
    assert bep.classify("contains a flaw in the email gateway", brand=False) == ["mail"]
    assert bep.classify("Acme PAN-OS", brand=False) == []  # marcas: solo en nombres


def test_category_from_descriptions():
    thing = _product(_build(), "vandelay--gateway-thing")
    assert thing["category"] == "web-proxy"
    assert thing["category_source"] == "descriptions"
    assert thing["matched"] == ["descriptions:web-proxy:2/3"]


# --- canonicalización ---------------------------------------------------------------------------


def test_canonicalization_merges_variants_into_one_product():
    doc = _build()
    efw = _product(doc, "acme--edge-firewall")
    assert {(a["vendor"], a["product"]) for a in efw["aliases"]} == {
        ("Acme", "Edge Firewall (EFW) and VPN Gateway"),
        ("Acme", "EFW Software"),
        ("Acme", "Secure Edge Firewall"),
        ("Acme", "Edge Firewall"),
    }
    assert efw["abbreviations"] == ["EFW"]
    assert efw["evidence"]["cves"] == [
        "CVE-2026-90018",
        "CVE-2026-90019",
        "CVE-2026-90020",
        "CVE-2026-90027",
    ]
    merges = {m["id"]: m for m in doc["canonicalization"]["merges"]}
    assert merges["acme--edge-firewall"]["merged"] == [
        "edge-firewall",
        "efw",
        "secure-edge-firewall",
    ]
    # ningún id aparece dos veces entre las secciones
    all_ids = [
        *_ids(doc["products"]),
        *_ids(doc["needs_review"]),
        *_ids(doc["below_threshold"]),
        *doc["out_of_scope"],
    ]
    assert len(all_ids) == len(set(all_ids))


def test_canonicalization_vendor_reassignment_and_generic_resolution():
    doc = _build()
    log = doc["canonicalization"]
    assert [r["cve"] for r in log["vendor_reassignments"]] == ["CVE-2026-90021"]
    assert log["vendor_reassignments"][0]["to_vendor"] == "Acme"
    access = _product(doc, "acme--secure-access")
    assert {"vendor": "Globex", "product": "Acme Secure Access"} in access["aliases"]
    assert [r["to"] for r in log["resolved_generic"]] == ["hooli--desktop-os"]


@pytest.mark.parametrize(
    ("product", "known", "expected"),
    [
        ("Edge Firewall (EFW) and VPN Gateway", (), ["Edge Firewall (EFW)", "VPN Gateway"]),
        ("NetScaler ADC and Gateway", (), ["NetScaler ADC", "NetScaler Gateway"]),
        (
            "Catalyst SD-WAN Controller and Manager",
            (),
            ["Catalyst SD-WAN Controller", "Catalyst SD-WAN Manager"],
        ),
        ("ESXi, Workstation, and Fusion", ("esxi",), ["ESXi", "Workstation", "Fusion"]),
        ("Jira Server and Data Center", (), ["Jira Server"]),
        ("Acrobat and Reader", ("reader",), ["Acrobat", "Reader"]),
        # v3: partes de una palabra que el fabricante no tiene solas → la «and» es del nombre
        ("ESXi, Workstation, and Fusion", (), ["ESXi, Workstation, and Fusion"]),
        ("Backup and Replication", (), ["Backup and Replication"]),
        (
            "Utah, Vancouver, and Washington DC Now Platform",
            (),
            ["Utah, Vancouver, and Washington DC Now Platform"],
        ),
    ],
)
def test_split_product(product, known, expected):
    assert bep.split_product(product, frozenset(known)) == expected


@pytest.mark.parametrize(
    ("name", "vendor", "expected"),
    [
        ("WordPress Core", "WordPress", "Core"),
        ("Community Edition", "GitLab", "GitLab"),
        ("GitLab CE/EE", "GitLab", "GitLab"),
        ("MongoDB Server", "MongoDB", "MongoDB Server"),
        ("Wing FTP Server", "Wing FTP Server", "Wing FTP Server"),
    ],
)
def test_strip_vendor(name, vendor, expected):
    assert bep.strip_vendor(name, [vendor], vendor) == expected


# --- CPE ----------------------------------------------------------------------------------------


def test_cpe_from_cvelist_by_tokens():
    doc = _build()
    assert _product(doc, "acme--vpn-gateway")["cpe"] == ["cpe:2.3:o:acme:vpn_gateway"]
    efw = _product(doc, "acme--edge-firewall")
    assert efw["cpe"] == ["cpe:2.3:o:acme:edge_firewall"]
    assert efw["cpe_rule"] == "tokens"
    assert {"vendor": "Acme", "product": "VPN Gateway"} not in efw["cna"]


def test_no_product_without_cpe_or_reason():
    for doc in (_build(), _build(records=None)):
        for p in doc["products"]:
            assert p["cpe"] or p["cpe_missing_reason"], p["id"]
    doc = _build()
    assert _product(doc, "acme--secure-access")["cpe_missing_reason"] == (
        "sin registros cvelistV5 para sus CVE"
    )
    thing = _product(doc, "vandelay--gateway-thing")
    assert thing["cpe"] == [] and "no traen CPE" in thing["cpe_missing_reason"]
    assert thing["cna"] == [{"vendor": "Vandelay Industries", "product": "Gateway Thing"}]


def test_cvelist_parse_and_hash():
    parsed = cvelist.parse(RECORDS["CVE-2026-90020"])
    assert parsed == {"cna": [("Acme", "Secure Edge Firewall")], "cpe": []}
    assert cvelist.record_url("CVE-2026-90020").endswith("/cves/2026/90xxx/CVE-2026-90020.json")
    a = cvelist.records_hash(RECORDS)
    b = cvelist.records_hash(dict(reversed(list(RECORDS.items()))))
    assert a == b and a.startswith("sha256:")


# --- pata de despliegue -------------------------------------------------------------------------


def test_deployment_leg_is_deterministic_with_fixture():
    a, b = deployment.build(SURVEY), deployment.build(SURVEY)
    assert a == b
    assert a["status"] == "active" and a["n"] == deployment.N == 5
    assert [p["name"] for p in a["products"]] == [
        "Alpha Server",
        "Bravo HTTPd",
        "Charlie Web",
        "Delta Server",  # empate a 4.0 con Epsilon Proxy: decide el nombre
        "Epsilon Proxy",
    ]
    assert [p["rank"] for p in a["products"]] == [1, 2, 3, 4, 5]
    assert all(p["category"] == "web-proxy" for p in a["products"])
    assert "share" not in a["products"][0]  # solo nombres, puesto, fuente y fecha
    data = json.loads(SURVEY)
    data["ranking"].reverse()
    c = deployment.build(json.dumps(data).encode())
    assert c["products"] == a["products"]


def test_deployment_leg_pending_without_source():
    leg = deployment.build(None)
    assert leg["status"] == "pending" and leg["products"] == [] and leg["options_found"]
    doc = yaml.safe_load(bep.render(_build(survey=SURVEY)))
    assert validate_exposed(doc) == []
    assert doc["deployment_leg"]["pending_parts"][0]["category"] == "identity"


def _cve_record(cve, published, pairs=(), cpes=(), state="PUBLISHED", adp_cpes=()) -> bytes:
    rec = {
        "cveMetadata": {"cveId": cve, "state": state, "datePublished": published},
        "containers": {
            "cna": {
                "affected": [
                    {"vendor": v, "product": p, "cpes": list(cpes) if i == 0 else []}
                    for i, (v, p) in enumerate(pairs or [("n/a", "n/a")])
                ]
            },
            "adp": [{"affected": [{"cpes": list(adp_cpes)}]}] if adp_cpes else [],
        },
    }
    return json.dumps(rec, sort_keys=True).encode()


# Registros sintéticos (fabricantes de ejemplo salvo los nombres del caso de uso).
DEP_RECORDS = {
    "CVE-2026-91001": _cve_record(
        "CVE-2026-91001",
        "2026-05-01T10:00:00Z",
        [("F5", "NGINX Open Source"), ("F5", "BIG-IP")],
        ["cpe:2.3:a:f5:nginx_open_source:*:*:*:*:*:*:*:*"],
    ),
    # «nginxish» no es «nginx»: los términos tienen que casar completos.
    "CVE-2026-91002": _cve_record("CVE-2026-91002", "2026-05-02T10:00:00Z", [("Acme", "nginxish")]),
    # El fabricante del CPE no cuenta: solo el componente product.
    "CVE-2026-91003": _cve_record(
        "CVE-2026-91003",
        "2026-05-03T10:00:00Z",
        cpes=["cpe:2.3:a:nginx:unrelated_tool:*:*:*:*:*:*:*:*"],
    ),
    # Fuera de la ventana de 36 meses y rechazado: no cuentan.
    "CVE-2020-91004": _cve_record("CVE-2020-91004", "2020-01-01T00:00:00Z", [("F5", "NGINX Plus")]),
    "CVE-2026-91005": _cve_record(
        "CVE-2026-91005", "2026-05-05T10:00:00Z", [("F5", "NGINX Plus")], state="REJECTED"
    ),
    # CPE solo en un ADP y par del CNA con mayúsculas distintas.
    "CVE-2025-91006": _cve_record(
        "CVE-2025-91006",
        "2025-02-01T00:00:00Z",
        [("F5", "nginx open source")],
        adp_cpes=["cpe:2.3:a:f5:nginx:1.25.0:*:*:*:*:*:*:*"],
    ),
}
DEP_SURVEY = json.dumps(
    {
        "source": "encuesta de prueba",
        "url": "https://survey.example/2026",
        "license": "CC0-1.0",
        "survey_date": "2026-11-01",
        "category": "web-proxy",
        "ranking": [{"name": "nginx", "share": 0.5}, {"name": "microsoft-iis", "share": 0.2}],
    }
).encode()


def test_deployment_pairs_follow_the_exact_product_rule():
    pairs = deployment_cna.pairs_for(["nginx", "microsoft-iis"], DEP_RECORDS, CUTOFF)
    nginx = pairs["nginx"]
    assert nginx["cna"] == [
        {"vendor": "F5", "product": "NGINX Open Source", "records": 1},
        {"vendor": "F5", "product": "nginx open source", "records": 1},
    ]
    assert nginx["cpe"] == ["cpe:2.3:a:f5:nginx", "cpe:2.3:a:f5:nginx_open_source"]
    assert nginx["records"] == 2 and "cna_missing_reason" not in nginx
    iis = pairs["microsoft-iis"]
    assert iis["cna"] == [] and iis["cpe"] == [] and iis["records"] == 0
    assert iis["cna_missing_reason"] and iis["cpe_missing_reason"]
    assert deployment_cna.contains(["ingress", "nginx"], ["nginx"])
    assert not deployment_cna.contains(["nginxish"], ["nginx"])
    assert deployment_cna.contains(["microsoft", "iis", "x"], ["microsoft", "iis"])


# VS-RULES-1: con «el producto contiene el nombre», `apache` metía toda la ASF y `litespeed` el
# plugin de caché de PrestaShop. Nombres de producto tal como los publican los CNA.
FAMILY_RECORDS = {
    "CVE-2026-92001": _cve_record(
        "CVE-2026-92001",
        "2026-05-01T10:00:00Z",
        [("Apache Software Foundation", "Apache HTTP Server")],
        ["cpe:2.3:a:apache_software_foundation:apache_http_server:*:*:*:*:*:*:*:*"],
    ),
    "CVE-2026-92002": _cve_record(
        "CVE-2026-92002",
        "2026-05-02T10:00:00Z",
        [
            ("Apache Software Foundation", "Apache Commons Codec"),
            ("Apache Software Foundation", "Apache TomEE"),
            ("Apache Software Foundation", "Apache Syncope"),
            ("Apache Software Foundation", "Apache Iggy"),
        ],
        ["cpe:2.3:a:apache_software_foundation:apache_tomee:*:*:*:*:*:*:*:*"],
    ),
    "CVE-2026-92003": _cve_record(
        "CVE-2026-92003",
        "2026-05-03T10:00:00Z",
        [
            ("LiteSpeed Technologies", "LiteSpeed Cache Plugin for Prestashop"),
            ("litespeedtech", "LiteSpeed Cache"),
            ("litespeedtech", "LiteSpeed Web Server"),
        ],
    ),
    "CVE-2026-92004": _cve_record(
        "CVE-2026-92004", "2026-05-04T10:00:00Z", [("Kubernetes", "ingress-nginx")]
    ),
}


def test_deployment_pairs_are_exact_products_not_families():
    pairs = deployment_cna.pairs_for(["apache", "litespeed", "nginx"], FAMILY_RECORDS, CUTOFF)
    assert pairs["apache"]["cna"] == [
        {"vendor": "Apache Software Foundation", "product": "Apache HTTP Server", "records": 1}
    ]
    assert pairs["apache"]["cpe"] == ["cpe:2.3:a:apache_software_foundation:apache_http_server"]
    assert pairs["litespeed"]["cna"] == [
        {"vendor": "litespeedtech", "product": "LiteSpeed Web Server", "records": 1}
    ]
    assert pairs["nginx"]["cna"] == [] and pairs["nginx"]["cna_missing_reason"]
    # El recorte de una caché del método v1 deja solo los registros con un producto exacto.
    names = ["apache", "litespeed", "nginx"]
    assert sorted(deployment_cna.select(FAMILY_RECORDS, names, CUTOFF)) == [
        "CVE-2026-92001",
        "CVE-2026-92003",
    ]
    # Un nombre sin productos exactos no casa nada y lo dice.
    other = deployment_cna.pairs_for(["caddy"], FAMILY_RECORDS, CUTOFF)["caddy"]
    assert other["cna"] == [] and other["cna_missing_reason"] == deployment_cna.NO_EXACT


def test_exact_products_contain_their_header_name():
    """El filtro barato del volcado (`_quick`) busca los términos del nombre: cada producto exacto
    tiene que contenerlos, o `scan_bulk` lo perdería."""
    for name, products in deployment_cna.EXACT_PRODUCTS.items():
        needle = deployment_cna.tokens(name)
        for p in products:
            assert deployment_cna.contains(deployment_cna.tokens(p), needle), (name, p)


def test_deployment_scan_bulk_reads_nested_zip():
    inner = io.BytesIO()
    with zipfile.ZipFile(inner, "w") as z:
        for cve, raw in DEP_RECORDS.items():
            z.writestr(f"cves/{cve[4:8]}/91xxx/{cve}.json", raw)
        z.writestr("cves/deltaLog.json", b"[]")
    outer = io.BytesIO()
    with zipfile.ZipFile(outer, "w") as z:
        z.writestr("cves.zip", inner.getvalue())
    outer.seek(0)
    found = deployment_cna.scan_bulk(outer, ["nginx", "microsoft-iis"], CUTOFF)
    assert sorted(found) == ["CVE-2025-91006", "CVE-2026-91001"]
    assert deployment_cna.pairs_for(["nginx"], found, CUTOFF) == deployment_cna.pairs_for(
        ["nginx"], DEP_RECORDS, CUTOFF
    )


def test_deployment_entry_matches_by_cna_pair_and_cpe():
    """v4: una entrada de despliegue casa por par del CNA y por CPE; una sin pares no casa."""
    leg = deployment.build(DEP_SURVEY, DEP_RECORDS, CUTOFF)
    assert [p["id"] for p in leg["products"]] == ["deployment--nginx", "deployment--microsoft-iis"]
    lists = parse_lists({"categories": list(bep.CATEGORIES), "deployment_leg": leg}, None)
    by_pair = producto_expuesto([ProductRef("F5", "NGINX Open Source")], lists)
    assert by_pair is not None and by_pair.id == "deployment--nginx"
    assert by_pair.category == "web-proxy"
    by_cpe = producto_expuesto(
        [ProductRef(cpe="cpe:2.3:a:f5:nginx_open_source:1.30.0:*:*:*:*:*:*:*")], lists
    )
    assert by_cpe is not None and by_cpe.id == "deployment--nginx"
    # BIG-IP sale del mismo registro, pero su producto no contiene «nginx».
    assert producto_expuesto([ProductRef("F5", "BIG-IP")], lists) is None
    # La entrada sin pares ni CPE está cargada pero no casa nada.
    iis = next(e for e in lists.exposed if e.id == "deployment--microsoft-iis")
    assert not iis.names and not iis.cpe_prefixes
    assert producto_expuesto([ProductRef("Microsoft", "microsoft-iis")], lists) is None
    assert (
        producto_expuesto([ProductRef("Microsoft", "Internet Information Services")], lists) is None
    )


def test_deployment_leg_not_loaded_unless_active():
    leg = deployment.build(DEP_SURVEY, DEP_RECORDS, CUTOFF)
    leg["status"] = "pending"
    assert parse_lists({"deployment_leg": leg}, None).exposed == ()
    leg = deployment.build(DEP_SURVEY, None, CUTOFF)  # sin registros: sin pares, con motivo
    assert all(p["cna"] == [] and p["cna_missing_reason"] for p in leg["products"])
    doc = yaml.safe_load(bep.render(_build(survey=DEP_SURVEY)))
    assert validate_exposed(doc) == []
    doc["deployment_leg"]["products"][0].pop("cna_missing_reason")
    assert any("sin pares del CNA y sin motivo" in e for e in validate_exposed(doc))


def test_generated_yaml_with_deployment_records_validates():
    doc = yaml.safe_load(
        bep.render(
            bep.build(
                KEV,
                CUTOFF,
                RECORDS,
                DEP_SURVEY,
                DEP_RECORDS,
                {"url": "https://x.example/b", "sha256": "sha256:" + "0" * 64},
            )
        )
    )
    assert validate_exposed(doc) == []
    dep = doc["inputs"][-1]
    assert dep["name"] == "cvelistV5-deployment" and dep["records"] == len(DEP_RECORDS)
    assert dep["sha256"] == cvelist.records_hash(DEP_RECORDS)
    assert doc["deployment_leg"]["pairs_method"] == deployment_cna.PAIRS_METHOD


def _wat_member(uri: str, server: str | None) -> bytes:
    headers = {"Content-Type": "text/html"} | ({"Server": server} if server else {})
    env = {
        "Envelope": {
            "WARC-Header-Metadata": {"WARC-Type": "response", "WARC-Target-URI": uri},
            "Payload-Metadata": {"HTTP-Response-Metadata": {"Headers": headers}},
        }
    }
    record = "WARC/1.0\r\nWARC-Type: metadata\r\n\r\n" + json.dumps(env) + "\r\n\r\n"
    return gzip.compress(record.encode(), mtime=0)


def _wat_prefix(rows, cut_tail=True):
    data = b"".join(_wat_member(u, s) for u, s in rows)
    if cut_tail:  # el prefijo por rango corta el último miembro: se descarta
        data += _wat_member("https://cut.example/", "nginx")[:20]
    return data


def test_deployment_cc_product_and_sample():
    assert deployment_cc.product_of("Apache/2.4.58 (Ubuntu)") == "apache"
    assert deployment_cc.product_of("Microsoft-IIS/10.0") == "microsoft-iis"
    assert deployment_cc.product_of(" cloudflare ") == "cloudflare"
    assert deployment_cc.host_of("https://WWW.Example.org/a") == "example.org"
    assert deployment_cc.sample_paths([str(i) for i in range(10)], 4) == ["0", "2", "5", "7"]
    assert deployment_cc.sample_paths(["a", "b"], 4) == ["a", "b"]


def test_deployment_cc_survey_is_deterministic():
    p1 = _wat_prefix(
        [
            ("https://a.example/", "nginx/1.2"),
            ("https://a.example/x", "Apache"),  # mismo host: cuenta la primera respuesta
            ("https://b.example/", "Apache/2.4 (Debian)"),
            ("https://c.example/", "cloudflare"),
            ("https://d.example/", "cloudflare"),
            ("https://e.example/", "MysteryServer/1"),
            ("https://f.example/", None),  # sin cabecera Server: no cuenta
        ]
    )
    p2 = _wat_prefix([("https://g.example/", "nginx"), ("https://www.b.example/", "nginx")])
    doc = deployment_cc.survey([p1, p2], "CC-MAIN-TEST", ["f1", "f2"])
    assert doc == deployment_cc.survey([p1, p2], "CC-MAIN-TEST", ["f1", "f2"])
    assert doc["hosts"] == 6
    assert [(r["name"], r["hosts"]) for r in doc["ranking"]] == [("nginx", 2), ("apache", 1)]
    assert [r["name"] for r in doc["excluded"]] == ["cloudflare"]
    assert [r["name"] for r in doc["needs_review"]] == ["mysteryserver"]
    doc["survey_date"] = "2026-11-26"
    leg = deployment.build(json.dumps(doc).encode())
    assert [p["name"] for p in leg["products"]] == ["nginx", "apache"]
    # lo que no entra en el ranking y supera la cuota del último que entra se lista aparte
    assert leg["skipped_above_cut"] == [
        {"name": "cloudflare", "reason": "servicio o CDN"},
        {"name": "mysteryserver", "reason": "sin clasificar"},
    ]
    assert "files" not in leg["source"]["method"]


def test_deployment_cc_lists_are_disjoint():
    assert not deployment_cc.INSTALLABLE & deployment_cc.SERVICE


# --- autores ------------------------------------------------------------------------------------


def test_authors_expected_sections():
    doc = bta.build(MSF, CUTOFF)
    names = [a["name"] for a in doc["authors"]]
    assert names == ["Alice Example", "bob", "Carol", "Dan (dan-handle)"]
    alice = doc["authors"][0]
    assert alice["modules"] == [
        "exploit/linux/http/acme_vpn_rce",
        "exploit/multi/http/globex_mail_rce",
    ]
    reasons = sorted(r["reason"] for r in doc["needs_review"])
    assert reasons == [
        "autor identificado solo por correo",
        "módulo sin disclosure_date",
        "nombre genérico",
        "posible varias personas u organizaciones",
    ]
    assert doc["implemented_parts"] == ["i"]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Alice Example <alice@example.org>", "Alice Example"),
        ("Carol https://github.com/carol-example", "Carol"),
        ("Dan <dan-handle>", "Dan (dan-handle)"),
        ("only@example.org", ""),
        ("Zed ( <Zed (@zed)>", "Zed"),
        ("Yan [at] example [dot] org", ""),
    ],
)
def test_normalize_author(raw, expected):
    assert bta.normalize_author(raw) == expected


# --- esquema ------------------------------------------------------------------------------------


def test_generated_yaml_validates_schema():
    exposed = yaml.safe_load(bep.render(_build()))
    authors = yaml.safe_load(bta.render(bta.build(MSF, CUTOFF)))
    assert validate_exposed(exposed) == []
    assert validate_authors(authors) == []


def test_schema_rejects_bad_documents():
    exposed = yaml.safe_load(bep.render(_build()))
    exposed["inputs"][0]["sha256"] = "x"
    exposed["products"][0]["category"] = "toaster"
    exposed["products"][1]["cpe"] = []
    exposed["products"][1].pop("cpe_missing_reason", None)
    exposed["deployment_leg"]["products"] = [{"id": "deployment--x", "name": "x", "rank": 1}]
    errors = validate_exposed(exposed)
    assert any("hash" in e for e in errors) and any("categoría" in e for e in errors)
    assert any("sin CPE y sin motivo" in e for e in errors)
    assert any("deployment_leg" in e for e in errors)
    authors = yaml.safe_load(bta.render(bta.build(MSF, CUTOFF)))
    authors["authors"].append({"name": "x@example.org", "modules": []})
    assert validate_authors(authors)


# --- ningún nombre entra sin pasar por la regla -------------------------------------------------


def _check_products_follow_rule(doc: dict, kev: dict) -> None:
    cutoff = dt.date.fromisoformat(doc["cutoff_date"])
    start = months_before(cutoff, doc["window"]["months"])
    entries = {
        e["cveID"]: e
        for e in kev["vulnerabilities"]
        if start < dt.date.fromisoformat(e["dateAdded"][:10]) <= cutoff
    }
    for p in doc["products"]:
        own = [entries[c] for c in p["evidence"]["cves"]]  # KeyError si sale de fuera de la ventana
        pairs = {(e["vendorProject"].strip(), e["product"].strip()) for e in own}
        assert {(a["vendor"], a["product"]) for a in p["aliases"]} == pairs, p["id"]
        if p["category_source"] == "name":
            names = [*p["names"], *p["abbreviations"]] or [p["product"]]
            text = " | ".join(f"{p['vendor']} {n}" for n in names)
            assert bep.pick(bep.classify(text)) == p["category"], p["id"]
        else:
            hits = [
                p["category"]
                in bep.classify(f"{e['vulnerabilityName']} {e.get('shortDescription', '')}", False)
                for e in own
            ]
            assert 2 * sum(hits) >= len(own), p["id"]
        ev = p["evidence"]
        limit = doc["threshold"][p["category"]]
        assert ev["vendor_category_entries"] >= max(limit, len(ev["cves"])), p["id"]


def _check_authors_follow_rule(doc: dict, meta: dict) -> None:
    cutoff = dt.date.fromisoformat(doc["cutoff_date"])
    start = months_before(cutoff, doc["window"]["months"])
    by_name = {m["fullname"]: m for m in meta.values()}
    for a in doc["authors"]:
        assert a["modules"], a["name"]
        for fullname in a["modules"]:
            mod = by_name[fullname]
            assert mod["type"] == "exploit" and fullname.startswith("exploit/")
            assert start < dt.date.fromisoformat(mod["disclosure_date"][:10]) <= cutoff
            normalized = {bta.normalize_author(r).casefold() for r in mod["author"]}
            assert a["name"].casefold() in normalized, (a["name"], fullname)


def test_fixture_products_follow_rule():
    _check_products_follow_rule(_build(), json.loads(KEV))


def test_fixture_authors_follow_rule():
    _check_authors_follow_rule(bta.build(MSF, CUTOFF), json.loads(MSF))


def test_excluded_names_never_enter():
    names = {a["name"] for a in bta.build(MSF, CUTOFF)["authors"]}
    assert not names & {"Dave Old", "Eve Aux", "Frank Nodate", "Grace Future", "Unknown"}
    ids = set(_ids(_build()["products"]))
    assert not ids & {
        "soylent--widget",
        "globex--mail-relay",
        "initech--office-suite",
        "initech--multiple-products",
        "hooli--desktop-os",
        "umbrella--email-firewall",
    }


# --- listas commiteadas -------------------------------------------------------------------------


def _committed(name: str) -> dict:
    return yaml.safe_load((ROOT / "config" / name).read_text(encoding="utf-8"))


def test_committed_lists_validate_and_carry_hash():
    exposed = _committed("exposed-products.yaml")
    authors = _committed("trusted-exploit-authors.yaml")
    assert validate_exposed(exposed) == []
    assert validate_authors(authors) == []
    assert exposed["generator_version"] == bep.GENERATOR_VERSION
    assert exposed["criterion_version"] == bep.CRITERION_VERSION == 4
    assert exposed["rules_version"] == bep.RULES_VERSION == 3
    assert exposed["rules"] == {
        c: {
            "type": list(bep.TYPE_RULES[c]),
            "name": list(bep.NAME_RULES[c]),
            "brand": list(bep.BRAND_RULES[c]),
        }
        for c in bep.CATEGORIES
    }
    assert exposed["threshold"] == bep.THRESHOLDS
    assert [i["name"] for i in exposed["inputs"]] == [
        "cisa-kev",
        "cvelistV5",
        "cvelistV5-deployment",
    ]
    bulk = exposed["inputs"][2]
    assert bulk["url"].startswith("https://github.com/CVEProject/cvelistV5/releases/download/")
    assert bulk["bulk_sha256"].startswith("sha256:") and bulk["records"] > 0
    assert authors["generator_version"] == bta.GENERATOR_VERSION


def test_committed_products_have_cpe_or_reason():
    for p in _committed("exposed-products.yaml")["products"]:
        assert p["cpe"] or p["cpe_missing_reason"], p["id"]
        assert p["cna"] or p["cna_missing_reason"], p["id"]


def test_committed_deployment_leg_comes_from_survey():
    leg = _committed("exposed-products.yaml")["deployment_leg"]
    plain = yaml.safe_load(yaml.safe_dump(deployment.build(CC_SURVEY)))
    keys = ("id", "name", "rank", "category")
    assert [{k: p[k] for k in keys} for p in leg["products"]] == [
        {k: p[k] for k in keys} for p in plain["products"]
    ]
    assert {k: v for k, v in leg.items() if k != "products"} == {
        k: v for k, v in plain.items() if k != "products"
    }
    assert leg["status"] == "active" and len(leg["products"]) == deployment.N
    survey = json.loads(CC_SURVEY)
    assert survey["method"]["version"] == deployment_cc.METHOD_VERSION
    assert survey["method"]["sample_files"] == deployment_cc.SAMPLE_FILES
    names = {p["name"] for p in leg["products"]}
    assert names <= deployment_cc.INSTALLABLE and not names & deployment_cc.SERVICE


def test_committed_deployment_leg_is_not_the_whole_family():
    """Regresión VS-RULES-1: la entrada `apache` es Apache HTTP Server, no la ASF entera."""
    lists = parse_lists(_committed("exposed-products.yaml"), None)
    asf = "Apache Software Foundation"
    httpd = producto_expuesto([ProductRef(asf, "Apache HTTP Server")], lists)
    assert httpd is not None and httpd.id == "deployment--apache"
    for product in ("Apache Commons Codec", "Apache TomEE", "Apache Syncope", "Apache Iggy"):
        assert producto_expuesto([ProductRef(asf, product)], lists) is None, product
    prestashop = ProductRef("LiteSpeed Technologies", "LiteSpeed Cache Plugin for Prestashop")
    assert producto_expuesto([prestashop], lists) is None
    nginx = producto_expuesto([ProductRef("F5", "NGINX Open Source")], lists)
    assert nginx is not None and nginx.id == "deployment--nginx"
    leg = _committed("exposed-products.yaml")["deployment_leg"]
    exact = {n: deployment_cna.exact_slugs(n) for n in deployment_cna.EXACT_PRODUCTS}
    for p in leg["products"]:
        assert all(slug(c["product"]) in exact[p["name"]] for c in p["cna"]), p["id"]


def test_cc_survey_matches_cached_wat():
    """Si los prefijos WAT están en `.cache/`, la encuesta se regenera idéntica."""
    survey = json.loads(CC_SURVEY)
    cache = ROOT / ".cache" / "lists" / "commoncrawl" / survey["method"]["crawl"] / "wat"
    files = survey["method"]["files"]
    targets = [cache / Path(f).name for f in files]
    if not all(t.exists() for t in targets):
        pytest.skip("sin prefijos WAT en .cache")
    doc = deployment_cc.survey([t.read_bytes() for t in targets], survey["method"]["crawl"], files)
    doc["survey_date"] = survey["survey_date"]
    assert doc == survey


def test_committed_lists_have_no_emails():
    for name in ("exposed-products.yaml", "trusted-exploit-authors.yaml"):
        text = (ROOT / "config" / name).read_text(encoding="utf-8")
        assert not EMAIL_RE.search(text), name


def test_committed_lists_match_cached_inputs():
    """Si las entradas descargadas están en `.cache/`, las listas se regeneran idénticas."""
    checked = 0
    kev_path = ROOT / ".cache" / "lists" / "known_exploited_vulnerabilities.json"
    doc = _committed("exposed-products.yaml")
    if kev_path.exists():
        data = kev_path.read_bytes()
        cutoff = dt.date.fromisoformat(doc["cutoff_date"])
        records = cvelist.load_cached(bep.included_cves(data, cutoff))
        dep = deployment_cna.load_cache() or ({}, {})
        # Una caché de un método anterior trae registros de más: se recorta como en el `main`.
        names = [p["name"] for p in doc["deployment_leg"]["products"]]
        dep = (deployment_cna.select(dep[0], names, cutoff), dep[1])
        if (
            bep.sha256_bytes(data) == doc["inputs"][0]["sha256"]
            and cvelist.records_hash(records) == doc["inputs"][1]["sha256"]
            and cvelist.records_hash(dep[0]) == doc["inputs"][2]["sha256"]
        ):
            rendered = bep.render(bep.build(data, cutoff, records, CC_SURVEY, *dep))
            assert rendered == (ROOT / "config" / "exposed-products.yaml").read_text("utf-8")
            _check_products_follow_rule(doc, json.loads(data))
            checked += 1
    msf_path = ROOT / ".cache" / "lists" / "modules_metadata_base.json"
    doc = _committed("trusted-exploit-authors.yaml")
    if msf_path.exists():
        data = msf_path.read_bytes()
        if bep.sha256_bytes(data) == doc["inputs"][0]["sha256"]:
            cutoff = dt.date.fromisoformat(doc["cutoff_date"])
            rendered = bta.render(bta.build(data, cutoff))
            assert rendered == (ROOT / "config" / "trusted-exploit-authors.yaml").read_text("utf-8")
            _check_authors_follow_rule(doc, json.loads(data))
            checked += 1
    if not checked:
        pytest.skip("sin entradas en .cache/lists con el hash de las listas commiteadas")
