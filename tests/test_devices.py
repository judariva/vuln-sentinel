"""Tipo de equipo (`device_type`) y nombres normalizados (`vs.feed.devices`, VS-API-2).

Las pruebas `prioridad` cubren el motor §2 de ESPEC.md con tablas en memoria: el orden de las fases
(categoría, par, CPE/purl/target_sw, familia, palabra, fabricante), los cruces entre fases, las
palabras genéricas, los límites de los prefijos purl, las familias, el desempate estable y las
claves inválidas de la tabla. El resto mantiene la medida del brief y el cableado en el documento
del día y en el registro OSV.

Incluye la medida del brief: con los productos de los fixtures de test, `unknown` no pasa del
60 %. Si pasara, se amplía la tabla por PR con la decisión de Juan; no se baja el umbral.
"""

from __future__ import annotations

import copy
import json
from collections import Counter
from functools import cache
from pathlib import Path

import jsonschema
import pytest
import yaml
from hypothesis import given
from hypothesis import strategies as st

from tests.test_feed import CVE_EXPOSED, CVE_OTHER, LISTS, make, run_day
from vs.feed.devices import (
    DEVICE_TYPES,
    EMPTY_DEVICE_TYPES,
    GENERIC_TERMS,
    NAME_RE,
    load_device_types,
    normalize_name,
    parse_device_types,
)
from vs.feed.osv import alert_id, product_names
from vs.feed.today import CveOfDay, DayInputs, build_today_flow
from vs.model.schema import AffectedProduct, Vulnerability
from vs.rules.lists import EMPTY_LISTS, ProductRef, load_lists, producto_expuesto
from vs.sources.base import Entity, LicenseClass, Record
from vs.store import _day_product

ROOT = Path(__file__).resolve().parents[1]
TABLE_PATH = ROOT / "config" / "device-types.yaml"
MAX_UNKNOWN = 0.60


@cache
def _devices():
    return load_device_types(TABLE_PATH)


# -- motor §2: tablas en memoria ----------------------------------------------------------------

TAXONOMY = [
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
    "web_app",
    "library",
    "iot_ot",
    "os",
    "unknown",
]


def _table(rules, families=None, categories=None, **extra) -> dict:
    """Documento mínimo de `config/device-types.yaml` para el motor, sin tocar la tabla real."""
    doc = {
        "version": 1,
        "device_types": list(TAXONOMY),
        "categories": categories or {},
        "families": families or [],
        "rules": rules,
    }
    doc.update(extra)
    return doc


def _engine(rules, families=None, categories=None):
    return parse_device_types(_table(rules, families, categories))


# Cada regla de prueba toca una sola fase, para que los cruces se vean aislados.
FW = {"device_type": "firewall_vpn", "terms": ["fortigate"]}
ROUTER = {"device_type": "router", "terms": ["edge router"]}
SERVER = {"device_type": "server", "terms": ["tomcat"]}
DB = {"device_type": "database", "terms": ["postgresql"]}
EPS = {"device_type": "endpoint", "terms": ["acrobat reader"]}
GEN_SERVER = {"device_type": "server", "terms": ["server"]}
GEN_WEB = {"device_type": "server", "terms": ["web"]}
CLOUD_K8S = {"device_type": "cloud", "terms": ["kubernetes"]}


def _rule_key(rule: dict) -> tuple:
    """Clave estable de una regla de prueba (dos reglas iguales son la misma)."""
    return tuple(sorted((k, json.dumps(v, sort_keys=True)) for k, v in rule.items()))


def _with_families(rules, families, categories=None, shared=False):
    """Motor con las familias de la prueba repartidas como la tabla estricta exige.

    Una familia se declara una sola vez en `families` y se asigna una sola vez a una regla: la
    primera que la cita. Con `shared=True` la familia se queda citada en todas las reglas que la
    citan (la tabla real no lo permite; el motor sí sabe desempatar cuando pasa).
    """
    declared: list[dict] = []
    copies: dict[tuple, dict] = {}
    keyed: list[dict] = []
    for rule in rules:
        key = _rule_key(rule)
        if key not in copies:
            copies[key] = copy.deepcopy(rule)
            keyed.append(copies[key])
    cites = [list(rule.pop("families", None) or []) for rule in keyed]
    # La familia se declara en la tabla y se asigna a una regla: la primera que la cita. Si la
    # prueba declara una familia que ninguna regla cita, se queda declarada sin asignar (así la
    # tabla sigue siendo válida y la prueba ve `unknown`).
    for fam in families:
        vendor, pattern = normalize_name(fam["vendor"]), fam["pattern"]
        if any(f["vendor"] == vendor and f["pattern"] == pattern for f in declared):
            continue
        declared.append({"vendor": vendor, "pattern": pattern})
        owners = [
            rule
            for rule, fams in zip(keyed, cites, strict=True)
            if (vendor, pattern) in [(normalize_name(f["vendor"]), f["pattern"]) for f in fams]
        ]
        for owner in owners if shared else owners[:1]:
            owner.setdefault("families", []).append({"vendor": vendor, "pattern": pattern})
    return _engine(keyed, declared, categories)


# Cruces entre las seis fases, de la más concreta a la más general. Cada caso tiene una regla (o
# una familia, o una categoría) de cada fase en juego y dice cuál tiene que ganar.
PRIORITY = [
    # 1 categoría: gana a todo lo demás, también a un par de otra regla.
    {
        "why": "la categoría del producto expuesto es la primera fase",
        "categories": {"vpn": "firewall_vpn"},
        "rules": [{"device_type": "endpoint", "pairs": [{"vendor": "acme", "product": "widget"}]}],
        "call": {"category": "vpn", "vendors": ["acme"], "products": ["widget"]},
        "want": ("firewall_vpn", "category"),
    },
    {
        "why": "categoría desconocida: no decide, se sigue con las reglas",
        "categories": {"vpn": "firewall_vpn"},
        "rules": [SERVER],
        "call": {"category": "no-existe", "vendors": ["x"], "products": ["tomcat"]},
        "want": ("server", "term:tomcat"),
    },
    # 2 par exacto: gana a CPE, purl, familia, palabra y fabricante.
    {
        "why": "el par exacto gana al CPE de otra regla",
        "rules": [
            {"device_type": "database", "cpe": ["cpe:2.3:a:acme:widget"]},
            {"device_type": "endpoint", "pairs": [{"vendor": "Acme", "product": "Widget"}]},
        ],
        "call": {
            "vendors": ["acme"],
            "products": ["widget"],
            "cpes": ["cpe:2.3:a:acme:widget:1.0:*:*:*:*:*:*:*"],
        },
        "want": ("endpoint", "pair"),
    },
    {
        "why": "el par exacto gana al purl de otra regla",
        "rules": [
            {"device_type": "server", "purls": ["pkg:npm/acme-widget"]},
            {"device_type": "endpoint", "pairs": [{"vendor": "acme", "product": "widget"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["widget"], "purls": ["pkg:npm/acme-widget@1"]},
        "want": ("endpoint", "pair"),
    },
    {
        "why": "el par exacto gana a la familia de otra regla",
        "families": [{"vendor": "acme", "pattern": "^widget"}],
        "rules": [
            {"device_type": "cloud", "families": [{"vendor": "acme", "pattern": "^widget"}]},
            {"device_type": "endpoint", "pairs": [{"vendor": "acme", "product": "widget"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["widget"]},
        "want": ("endpoint", "pair"),
    },
    {
        "why": "el par exacto gana a una palabra con más palabras",
        "rules": [
            ROUTER,
            {"device_type": "endpoint", "pairs": [{"vendor": "acme", "product": "edge router x"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["Edge Router X"]},
        "want": ("endpoint", "pair"),
    },
    {
        "why": "el par exacto gana al fabricante de otra regla",
        "rules": [
            {"device_type": "router", "vendors": ["acme"]},
            {"device_type": "database", "pairs": [{"vendor": "acme", "product": "widget"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["widget"]},
        "want": ("database", "pair"),
    },
    # 3 CPE, purl o target_sw: mismo nivel, y ganan a familia, palabra y fabricante.
    {
        "why": "el CPE gana al purl de una regla anterior en la lista",
        "rules": [
            {"device_type": "server", "purls": ["pkg:npm/widget"]},
            {"device_type": "server", "cpe": ["cpe:2.3:a:acme:widget"]},
        ],
        "call": {"vendors": ["acme"], "products": ["widget"], "purls": ["pkg:npm/widget@2.0.0"]},
        "want": ("server", "purl"),  # el purl está en la regla 0: dentro de la fase, orden de tabla
    },
    {
        "why": "el purl gana a la palabra igual de concreta",
        "rules": [
            {"device_type": "server", "terms": ["widget"]},
            {"device_type": "server", "purls": ["pkg:npm/widget"]},
        ],
        "call": {"vendors": ["x"], "products": ["widget"], "purls": ["pkg:npm/widget@2.0.0"]},
        "want": ("server", "purl"),
    },
    {
        "why": "el target_sw cuenta como CPE y gana a la palabra",
        "rules": [
            {"device_type": "endpoint", "terms": ["wordpress"]},
            {"device_type": "server", "target_sw": ["wordpress"]},
        ],
        "call": {
            "vendors": ["acme"],
            "products": ["WordPress"],
            "cpes": ["cpe:2.3:a:acme:widget:1.0:*:*:*:*:wordpress:*:*"],
        },
        "want": ("server", "cpe"),
    },
    {
        "why": "el CPE gana a la familia de la misma CVE",
        "families": [{"vendor": "acme", "pattern": "^widget"}],
        "rules": [
            {"device_type": "cloud", "families": [{"vendor": "acme", "pattern": "^widget"}]},
            {"device_type": "server", "cpe": ["cpe:2.3:a:acme:widget"]},
        ],
        "call": {
            "vendors": ["acme"],
            "products": ["widget"],
            "cpes": ["cpe:2.3:a:acme:widget:1.0:*:*:*:*:*:*:*"],
        },
        "want": ("server", "cpe"),
    },
    {
        "why": "el CPE gana al fabricante de otra regla",
        "rules": [
            {"device_type": "router", "vendors": ["acme"]},
            {"device_type": "server", "cpe": ["cpe:2.3:a:acme:widget"]},
        ],
        "call": {
            "vendors": ["acme"],
            "products": ["widget"],
            "cpes": ["cpe:2.3:a:acme:widget:1.0:*:*:*:*:*:*:*"],
        },
        "want": ("server", "cpe"),
    },
    # 4 familia del fabricante: gana a la palabra (también a la específica) y al fabricante.
    {
        "why": "la familia gana a una palabra específica de otra regla",
        "families": [{"vendor": "acme", "pattern": "pix"}],
        "rules": [
            {"device_type": "server", "terms": ["pix firewall manager"]},
            {"device_type": "firewall_vpn", "families": [{"vendor": "acme", "pattern": "pix"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["PIX Firewall Manager"]},
        "want": ("firewall_vpn", "family"),
    },
    {
        "why": "la familia gana al fabricante de otra regla",
        "families": [{"vendor": "acme", "pattern": "^widget"}],
        "rules": [
            {"device_type": "router", "vendors": ["acme"]},
            {"device_type": "endpoint", "families": [{"vendor": "acme", "pattern": "^widget"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["widget cam"]},
        "want": ("endpoint", "family"),
    },
    {
        "why": "la familia es un patrón sobre el producto, no una palabra entera",
        "families": [{"vendor": "acme", "pattern": "^rtr\\d+$"}],
        "rules": [
            {"device_type": "endpoint", "terms": ["rtr"]},
            {"device_type": "router", "families": [{"vendor": "acme", "pattern": "^rtr\\d+$"}]},
        ],
        "call": {"vendors": ["acme"], "products": ["RTR42"]},
        "want": ("router", "family"),
    },
    {
        "why": "familia y palabra en la misma regla: gana la familia, que va antes",
        "families": [{"vendor": "acme", "pattern": "^widget"}],
        "rules": [
            {
                "device_type": "endpoint",
                "terms": ["widget cam"],
                "families": [{"vendor": "acme", "pattern": "^widget"}],
            }
        ],
        "call": {"vendors": ["acme"], "products": ["widget cam"]},
        "want": ("endpoint", "family"),
    },
    # 5 palabra en el nombre, la más específica primero.
    {
        "why": "entre palabras gana la de más palabras",
        "rules": [DB, {"device_type": "endpoint", "terms": ["sql server"]}, SERVER],
        "call": {"vendors": ["x"], "products": ["SQL Server Management Studio"]},
        "want": ("endpoint", "term:sql server"),
    },
    {
        "why": "entre igual número de palabras, gana la regla que va antes en la tabla",
        "rules": [ROUTER, {"device_type": "endpoint", "terms": ["edge router"]}],
        "call": {"vendors": ["x"], "products": ["edge router"]},
        "want": ("router", "term:edge router"),
    },
    {
        "why": "la palabra gana al fabricante",
        "rules": [{"device_type": "router", "vendors": ["acme"]}, SERVER],
        "call": {"vendors": ["acme"], "products": ["tomcat"]},
        "want": ("server", "term:tomcat"),
    },
    # 6 fabricante: lo último.
    {
        "why": "sin regla más concreta, decide el fabricante",
        "rules": [{"device_type": "router", "vendors": ["acme"]}],
        "call": {"vendors": ["acme"], "products": ["cualquier cosa"]},
        "want": ("router", "vendor"),
    },
    {
        "why": "ni fabricante ni producto útiles: unknown honesto",
        "rules": [ROUTER, SERVER],
        "call": {"vendors": ["n/a"], "products": [None]},
        "want": ("unknown", None),
    },
]


@pytest.mark.parametrize("case", PRIORITY, ids=lambda c: c["why"])
def test_prioridad_orden_de_fases(case):
    engine = _with_families(case["rules"], case.get("families") or [], case.get("categories"))
    call = case["call"]
    got = engine.classify_rule(
        call.get("category"),
        call.get("vendors", ()),
        call.get("products", ()),
        call.get("cpes", ()),
        call.get("purls", ()),
    )
    assert got == case["want"]
    assert (
        engine.classify(
            call.get("category"),
            call.get("vendors", ()),
            call.get("products", ()),
            call.get("cpes", ()),
            call.get("purls", ()),
        )
        == case["want"][0]
    )


def test_prioridad_categorias_de_la_tabla_real_no_las_pisa_ninguna_regla():
    # El motor con la tabla de verdad: la categoría manda incluso con todas las reglas cargadas.
    for category, want in _devices().categories.items():
        assert _devices().classify_rule(category, ["acme"], ["widget"]) == (want, "category")


@pytest.mark.parametrize("generic", sorted(GENERIC_TERMS))
def test_prioridad_generica_nunca_gana_a_una_concreta(generic):
    # La genérica está en una regla y la concreta en otra; la concreta va detrás en la tabla y
    # además su término tiene menos palabras, para que ninguna otra cosa decida.
    engine = _engine(
        [
            {"device_type": "database", "terms": [generic]},
            {"device_type": "cloud", "terms": ["widget"]},
        ]
    )
    product = f"widget {generic}"
    assert engine.classify_rule(None, ["acme"], [product]) == ("cloud", "term:widget")


@pytest.mark.parametrize("generic", sorted(GENERIC_TERMS))
def test_prioridad_generica_no_gana_a_una_regla_concreta_de_todas_las_fases(generic):
    families = [{"vendor": "acme", "pattern": "^widget"}]
    product = f"widget {generic}"
    # Una regla concreta por fase; todas casan con el producto «widget <genérica>».
    concrete = [
        (
            {"device_type": "endpoint", "pairs": [{"vendor": "acme", "product": product}]},
            {},
            "pair",
        ),
        ({"device_type": "server", "cpe": ["cpe:2.3:a:acme:widget"]}, {}, "cpe"),
        (
            {"device_type": "server", "purls": ["pkg:npm/widget"]},
            {"purls": ["pkg:npm/widget@1"]},
            "purl",
        ),
        (
            {"device_type": "endpoint", "families": [{"vendor": "acme", "pattern": "^widget"}]},
            {},
            "family",
        ),
    ]
    for rule, extra, motive in concrete:
        engine = _with_families([{"device_type": "database", "terms": [generic]}, rule], families)
        call = {
            "category": None,
            "vendors": ["acme"],
            "products": [product],
            "cpes": ["cpe:2.3:a:acme:widget:1.0:*:*:*:*:*:*:*"],
            **extra,
        }
        assert engine.classify_rule(**call) == (rule["device_type"], motive), motive


def test_prioridad_generica_decide_cuando_no_hay_nada_concreto():
    engine = _engine([GEN_SERVER, GEN_WEB, FW])
    # Dos genéricas que casan: la primera de la tabla y el motivo lo dice (desempate estable).
    assert engine.classify_rule(None, ["acme"], ["web server"]) == ("server", "term_generic:server")
    # Con una concreta que no casa, sigue decidiendo la genérica.
    assert engine.classify_rule(None, ["acme"], ["mail server"]) == (
        "server",
        "term_generic:server",
    )
    # Y si casa la concreta, la concreta.
    assert engine.classify_rule(None, ["acme"], ["web fortigate"]) == (
        "firewall_vpn",
        "term:fortigate",
    )


def test_prioridad_palabras_enteras_y_especificas():
    engine = _engine([EPS, ROUTER, CLOUD_K8S])
    # Palabra entera: «reader» no casa «readers», «edge router» sí.
    assert engine.classify_rule(None, ["x"], ["acrobat readers"]) == ("unknown", None)
    assert engine.classify_rule(None, ["x"], ["acrobat reader dc"]) == (
        "endpoint",
        "term:acrobat reader",
    )
    # La específica gana aunque la genérica tenga el mismo número de palabras y vaya antes.
    assert engine.classify_rule(None, ["x"], ["kubernetes dashboard"]) == (
        "cloud",
        "term:kubernetes",
    )
    # `unknown` también es un tipo: con un voto de cada tipo gana el primero.
    assert engine.classify_rule(None, ["x"], ["nada", "acrobat reader"]) == ("unknown", None)


@pytest.mark.parametrize(
    ("rule_terms", "product", "want"),
    [
        (["widget"], "widget", ("cloud", "term:widget")),
        (["widget"], "widegts", ("unknown", None)),
        (["widget 2"], "widget 2 pro", ("cloud", "term:widget 2")),
        (["widget 2"], "widget", ("unknown", None)),
    ],
)
def test_prioridad_limite_de_palabra(rule_terms, product, want):
    engine = _engine([{"device_type": "cloud", "terms": rule_terms}])
    assert engine.classify_rule(None, ["x"], [product]) == want


# -- purls -------------------------------------------------------------------------------------


def test_prioridad_purl_gana_a_la_palabra_y_el_prefijo_respeta_la_frontera():
    engine = _engine(
        [
            {"device_type": "server", "terms": ["widget"]},
            {"device_type": "endpoint", "purls": ["pkg:npm/acme/widget"]},
        ]
    )
    assert engine.classify_rule(None, ["x"], ["widget"], (), ["pkg:npm/acme/widget@1.2.3"]) == (
        "endpoint",
        "purl",
    )
    # Un paquete hermano no cae bajo el prefijo: `acme/widget-extra` no es `acme/widget`.
    assert engine.classify_rule(None, ["x"], ["widget"], (), ["pkg:npm/acme/widget-extra@1"]) == (
        "server",
        "term:widget",
    )
    # Una ruta por debajo sí.
    assert engine.classify_rule(None, ["x"], ["widget"], (), ["pkg:npm/acme/widget/sub@1"]) == (
        "endpoint",
        "purl",
    )


@pytest.mark.parametrize(
    "purl",
    [
        "pkg:npm/%40acme/widget@1.2.3",
        "pkg:npm/%40acme/widget",
        "PKG:NPM/%40acme/widget@1.2.3?arch=x86_64#frag",
        "pkg:npm/%40acme/widget@1.2.3?repository_url=https://registry.npmjs.org",
        "  pkg:npm/%40acme/widget@1.2.3  ",
    ],
)
def test_prioridad_purl_con_alcance_version_y_calificadores(purl):
    engine = _engine([{"device_type": "server", "purls": ["pkg:npm/%40acme/widget"]}])
    assert engine.classify_rule(None, ["x"], ["widget"], (), [purl]) == ("server", "purl")


@pytest.mark.parametrize(
    "purl",
    ["pkg:npm/acme/widget", "pkg:pypi/acme-widget", "", "npm/acme/widget", None, 42],
)
def test_prioridad_purl_que_no_casa(purl):
    engine = _engine([{"device_type": "server", "purls": ["pkg:npm/otra-cosa"]}])
    assert engine.classify_rule(None, ["x"], ["widget"], (), [purl]) == ("unknown", None)


def test_prioridad_purl_por_ecosistema_completo():
    engine = _engine(
        [
            {"device_type": "endpoint", "purls": ["pkg:wordpress/plugins"]},
            {"device_type": "server", "purls": ["pkg:npm"]},
        ]
    )
    plugins = ["pkg:composer/wordpress/contact-form-plugin@1.2.0"]
    # `composer/wordpress/...` no cae bajo `pkg:wordpress/...`: el prefijo se compara entero.
    assert engine.classify_rule(None, ["x"], ["contact form"], (), plugins) == ("unknown", None)
    assert engine.classify_rule(
        None, ["x"], ["contact form"], (), ["pkg:wordpress/plugins/contact-form@1.2.0"]
    ) == ("endpoint", "purl")
    assert engine.classify_rule(None, ["x"], ["x"], (), ["pkg:npm/left-pad@1.3.0"]) == (
        "server",
        "purl",
    )


# -- familias ----------------------------------------------------------------------------------


def test_prioridad_familia_sin_distinguir_mayusculas_y_solo_de_su_fabricante():
    families = [{"vendor": "Acme Networks", "pattern": "pix|asa"}]
    rules = [
        {
            "device_type": "firewall_vpn",
            "families": [{"vendor": "acme networks", "pattern": "pix|asa"}],
        }
    ]
    engine = _with_families(rules, families)
    assert engine.classify_rule(None, ["ACME NETWORKS"], ["PIX 515-E"]) == (
        "firewall_vpn",
        "family",
    )
    assert engine.classify_rule(None, ["acme networks"], ["ASA 5505"]) == ("firewall_vpn", "family")
    # Otro fabricante con el mismo producto: la familia no casa.
    assert engine.classify_rule(None, ["otro"], ["PIX 515-E"]) == ("unknown", None)
    # Sin producto no hay patrón que casar.
    assert engine.classify_rule(None, ["acme networks"], []) == ("unknown", None)


def test_prioridad_familia_es_regex_no_subcadena_literal():
    families = [{"vendor": "acme", "pattern": "^dcs-\\d{3}l$"}]
    rules = [
        {"device_type": "endpoint", "families": [{"vendor": "acme", "pattern": "^dcs-\\d{3}l$"}]}
    ]
    engine = _with_families(rules, families)
    assert engine.classify_rule(None, ["acme"], ["DCS-930L"]) == ("endpoint", "family")
    assert engine.classify_rule(None, ["acme"], ["DCS-930LB"]) == ("unknown", None)
    # El patrón es regex tal cual: `v1\.0` casa `panel v1.0` y no `panel v1x0`; `v1.0` casaría los
    # dos, porque el punto es «cualquier carácter». La tabla guarda la expresión, no la escapa.
    families = [{"vendor": "acme", "pattern": "v1\\.0"}]
    rules = [{"device_type": "cloud", "families": [{"vendor": "acme", "pattern": "v1\\.0"}]}]
    engine = _with_families(rules, families)
    assert engine.classify_rule(None, ["acme"], ["panel v1.0"]) == ("cloud", "family")
    assert engine.classify_rule(None, ["acme"], ["panel v1x0"]) == ("unknown", None)


def test_prioridad_familia_orden_de_la_tabla_y_regla_mas_especifica():
    families = [
        {"vendor": "acme", "pattern": "^pix"},
        {"vendor": "acme", "pattern": "^pix manager"},
    ]
    rules = [
        {"device_type": "router", "families": [{"vendor": "acme", "pattern": "^pix manager"}]},
        {"device_type": "firewall_vpn", "families": [{"vendor": "acme", "pattern": "^pix"}]},
    ]
    # La primera familia declarada manda aunque su regla vaya después en la tabla.
    engine = _with_families(rules, families)
    assert engine.classify_rule(None, ["acme"], ["pix manager"]) == ("firewall_vpn", "family")
    # Invertido el orden de las familias, gana la otra.
    engine = _with_families(rules, list(reversed(families)))
    assert engine.classify_rule(None, ["acme"], ["pix manager"]) == ("router", "family")
    assert engine.classify_rule(None, ["acme"], ["pix 515"]) == ("firewall_vpn", "family")


def test_prioridad_familia_repartida_entre_dos_reglas_gana_la_que_casa_por_termino():
    families = [{"vendor": "acme", "pattern": "^widget"}]
    rules = [
        {
            "device_type": "endpoint",
            "terms": ["widget cam"],
            "families": [{"vendor": "acme", "pattern": "^widget"}],
        },
        {
            "device_type": "firewall_vpn",
            "terms": ["widget hub"],
            "families": [{"vendor": "acme", "pattern": "^widget"}],
        },
    ]
    # La tabla asigna una familia a una sola regla; el motor, si dos la comparten, prefiere la más
    # específica. Para probar ese desempate se comparte a propósito: se declara una vez y se cita
    # en las dos reglas.
    engine = _with_families(rules, families, shared=True)
    assert engine.classify_rule(None, ["acme"], ["widget cam"]) == ("endpoint", "family")
    assert engine.classify_rule(None, ["acme"], ["widget hub"]) == ("firewall_vpn", "family")


# -- desempate estable -------------------------------------------------------------------------


def test_prioridad_desempate_estable_dentro_de_cada_fase():
    # Dos reglas que casan por par: gana la primera de la tabla, y es estable con el orden inverso.
    a = {"device_type": "database", "pairs": [{"vendor": "acme", "product": "core"}]}
    b = {"device_type": "server", "pairs": [{"vendor": "acme", "product": "core"}]}
    assert _engine([a, b]).classify_rule(None, ["acme"], ["core"]) == ("database", "pair")
    assert _engine([b, a]).classify_rule(None, ["acme"], ["core"]) == ("server", "pair")
    # Dos fabricantes que casan: el fabricante no casa con un producto vacío, así que se prueba
    # con dos reglas de fabricante y un producto que no casa con nada.
    router_name = {"device_type": "router", "vendors": ["acme"]}
    db_name = {"device_type": "database", "vendors": ["acme"]}
    assert _engine([db_name, router_name]).classify_rule(None, ["acme"], ["otro"]) == (
        "database",
        "vendor",
    )
    assert _engine([router_name, db_name]).classify_rule(None, ["acme"], ["otro"]) == (
        "router",
        "vendor",
    )
    # Dos CPE: el primero de la tabla.
    c1 = {"device_type": "mobile", "cpe": ["cpe:2.3:a:acme:app"]}
    c2 = {"device_type": "endpoint", "cpe": ["cpe:2.3:a:acme:app"]}
    cpe = ["cpe:2.3:a:acme:app:1:*:*:*:*:*:*:*"]
    assert _engine([c1, c2]).classify_rule(None, ["acme"], ["app"], cpe) == ("mobile", "cpe")
    assert _engine([c2, c1]).classify_rule(None, ["acme"], ["app"], cpe) == ("endpoint", "cpe")


def test_prioridad_desempate_estable_entre_productos_de_la_misma_cve():
    engine = _engine([ROUTER, SERVER])
    # Con dos tipos distintos y un voto cada uno, decide el primer producto.
    assert engine.classify_rule(None, ["x"], ["tomcat", "edge router"]) == ("server", "term:tomcat")
    assert engine.classify_rule(None, ["x"], ["edge router", "tomcat"]) == (
        "router",
        "term:edge router",
    )
    # Para Tomcat decide la primera regla; el otro producto no tiene regla.
    tie = {"device_type": "endpoint", "terms": ["tomcat"]}
    engine = _engine([tie, SERVER])
    assert engine.classify_rule(None, ["x"], ["edge router", "tomcat"]) == ("unknown", None)
    assert engine.classify_rule(None, ["x"], ["tomcat", "edge router"]) == (
        "endpoint",
        "term:tomcat",
    )


def test_prioridad_es_determinista_y_no_depende_del_orden_de_las_entradas():
    engine = _with_families(
        [
            FW,
            ROUTER,
            SERVER,
            DB,
            GEN_SERVER,
            {"device_type": "firewall_vpn", "families": [{"vendor": "acme", "pattern": "^asa"}]},
        ],
        [{"vendor": "acme", "pattern": "^asa"}],
    )
    call = ("acme", ["asa 5505", "widget"], ["pkg:npm/x@1"])
    first = engine.classify_rule(None, [call[0]], call[1], (), call[2])
    for _ in range(5):
        assert engine.classify_rule(None, [call[0]], call[1], (), call[2]) == first
    assert first == ("firewall_vpn", "family")


# -- la tabla: claves inválidas, purls y familias a la defensiva --------------------------------


def _base_doc() -> dict:
    """Tabla mínima válida para colgarle un error de cada tipo."""
    return _table([{"device_type": "server", "terms": ["tomcat"]}])


@pytest.mark.parametrize(
    ("bad", "why"),
    [
        (
            {"rules": [{"device_type": "server", "term": ["tomcat"]}]},
            "clave desconocida en la regla",
        ),
        ({"rules": [{"device_type": "server", "purls": "pkg:npm/x"}]}, "purls no es lista"),
        ({"rules": [{"device_type": "server", "purls": [42]}]}, "prefijo purl no es cadena"),
        ({"rules": [{"device_type": "server", "purls": [""]}]}, "prefijo purl vacío"),
        ({"rules": [{"device_type": "server", "purls": ["npm/x"]}]}, "prefijo sin pkg:"),
        ({"rules": [{"device_type": "server", "purls": ["pkg:"]}]}, "prefijo pkg: pelado"),
        ({"rules": [{"device_type": "server", "purls": ["pkg:/x"]}]}, "prefijo sin ecosistema"),
        ({"rules": [{"device_type": "server", "purls": ["pkg:npm/x@1.2"]}]}, "prefijo con versión"),
        (
            {"rules": [{"device_type": "server", "purls": ["pkg:npm/x?arch=1"]}]},
            "prefijo con calificadores",
        ),
        ({"rules": [{"device_type": "server", "purls": ["pkg:npm/x y"]}]}, "prefijo con espacios"),
        (
            {"rules": [{"device_type": "server", "families": [{"vendor": "acme"}]}]},
            "familia sin pattern",
        ),
        (
            {
                "rules": [
                    {"device_type": "server", "families": [{"vendor": "acme", "pattern": "^x"}]}
                ]
            },
            "familia no declarada",
        ),
        (
            {
                "rules": [
                    {"device_type": "server", "families": [{"vendor": "otro", "pattern": "^a"}]}
                ]
            },
            "familia de otro fabricante",
        ),
        ({"families": "acme"}, "families no es lista"),
        ({"families": [{"vendor": "acme"}]}, "familia sin pattern"),
        ({"families": [{"pattern": "^a"}]}, "familia sin vendor"),
        (
            {"families": [{"vendor": "n/a", "pattern": "^a"}]},
            "familia con fabricante no normalizable",
        ),
        ({"families": [{"vendor": "acme", "pattern": "   "}]}, "familia con pattern vacío"),
        ({"families": [{"vendor": "acme", "pattern": "("}]}, "familia con regex inválida"),
        ({"families": [{"vendor": "acme", "pattern": 7}]}, "familia con pattern que no es cadena"),
        (
            {
                "families": [
                    {"vendor": "acme", "pattern": "^a"},
                    {"vendor": "Acme", "pattern": "^a"},
                ]
            },
            "familia repetida",
        ),
        (
            {"families": [{"vendor": "acme", "pattern": "^a", "why": "x"}]},
            "familia con clave de más",
        ),
    ],
)
def test_prioridad_tabla_rechaza_lo_invalido(bad, why):
    doc = copy.deepcopy(_base_doc())
    doc.update(bad)
    with pytest.raises(ValueError, match="device-types"):
        parse_device_types(doc)


def test_prioridad_tabla_rechaza_familia_repetida_en_una_regla():
    doc = _base_doc()
    doc["families"] = [{"vendor": "acme", "pattern": "^widget"}]
    doc["rules"] = [
        {
            "device_type": "router",
            "families": [
                {"vendor": "Acme", "pattern": "^widget"},
                {"vendor": "acme", "pattern": "^widget"},
            ],
        }
    ]
    with pytest.raises(ValueError, match="repetida"):
        parse_device_types(doc)


def test_prioridad_opcionales_por_defecto():
    # Una regla de la tabla de antes (sin purls ni families) sigue siendo válida y clasifica.
    doc = _base_doc()
    del doc["families"]
    engine = parse_device_types(doc)
    assert engine.families == ()
    assert engine.rules[0].purls == () and engine.rules[0].families == ()
    assert engine.classify_rule(None, ["x"], ["tomcat"]) == ("server", "term:tomcat")
    assert engine.classify_rule(None, ["x"], ["x"], (), ["pkg:npm/x@1"]) == ("unknown", None)


def test_prioridad_tabla_valida_purls_y_familias_normalizados():
    doc = _table(
        [
            {
                "device_type": "server",
                "purls": ["PKG:WordPress/Plugins", "pkg:npm/%40acme/widget"],
                "families": [{"vendor": "Acme Networks", "pattern": "pix|ASA"}],
            }
        ],
        [{"vendor": "Acme Networks", "pattern": "pix|ASA"}],
    )
    engine = parse_device_types(doc)
    rule = engine.rules[0]
    assert rule.purls == ("pkg:wordpress/plugins", "pkg:npm/%40acme/widget")
    assert rule.families == (("acme networks", "pix|ASA"),)
    assert engine.families[0].vendor == "acme networks"
    assert engine.classify_rule(
        None, ["acme networks"], ["otro"], (), ["pkg:wordpress/plugins/contact-form@1"]
    ) == ("server", "purl")
    assert engine.classify_rule(None, ["acme networks"], ["ASA 5505"]) == ("server", "family")


# -- voto por producto -------------------------------------------------------------------------


def test_voto_mayoria_cuarenta_windows_y_un_office_android():
    engine = _engine(
        [
            {"device_type": "mobile", "terms": ["office for android"]},
            {"device_type": "endpoint", "terms": ["windows"]},
        ]
    )
    products = ["Office for Android", *(f"Windows 11 build {n}" for n in range(40))]
    assert engine.classify(items=({"product": p} for p in products)) == "endpoint"
    assert engine.classify(None, iter(["Microsoft"]), iter(products)) == "endpoint"


def test_voto_empate_primer_producto_del_tipo_ganador():
    engine = _engine([SERVER, ROUTER], categories={"proxy": "server"})
    items = [
        {"product": "tomcat"},
        {"product": "edge router"},
        {"product": "edge router 2"},
        {"category": "proxy"},
    ]
    assert engine.classify_rule(items=items) == ("server", "term:tomcat")
    assert engine.classify_rule(items=reversed(items)) == ("server", "category")
    assert engine.classify(items=items[1:] + items[:1]) == "router"


def test_voto_listas_alineadas_sin_cruces_y_fabricante_compartido():
    engine = _engine([{"device_type": "mobile", "pairs": [{"vendor": "a", "product": "b"}]}])
    assert engine.classify(None, [None, "a"], ["b", None]) == "unknown"
    assert engine.classify(None, ["a"], ["otro", "b", "b"]) == "mobile"


def test_voto_cpes_y_purls_solo_son_evidencias_de_su_producto():
    cpe = "cpe:2.3:a:acme:lector"
    engine = _engine(
        [
            SERVER,
            {"device_type": "endpoint", "cpe": [cpe]},
            {"device_type": "cloud", "purls": ["pkg:npm/x"]},
        ]
    )
    links = [f"{cpe}:{n}:*:*:*:*:*:*:*" for n in range(40)]
    assert (
        engine.classify(
            items=[{"cpes": iter(links)}, {"product": "tomcat"}, {"product": "tomcat 2"}]
        )
        == "server"
    )
    assert engine.classify_rule(cpes=iter(links)) == ("endpoint", "cpe")
    assert engine.classify_rule(items=[{"purls": iter(["pkg:npm/x@1"])}]) == ("cloud", "purl")
    assert (
        engine.classify(
            None, [], ["tomcat", None, "tomcat 2"], [None, links[0]], [None, "pkg:npm/x"]
        )
        == "server"
    )


@pytest.mark.parametrize("items", [[], [{}], [{"product": None, "cpes": None, "purls": None}]])
def test_voto_sin_datos(items):
    assert _engine([SERVER]).classify_rule(items=iter(items)) == ("unknown", None)


# -- nombres -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "want"),
    [
        ("Fortinet", "fortinet"),
        ("  Palo   Alto  Networks ", "palo alto networks"),
        ("F5, Inc.", "f5, inc."),
        ("Hewlett Packard Enterprise (HPE)", "hewlett packard enterprise (hpe)"),
        ("Électricité Générale", "electricite generale"),
        ("D-Link", "d-link"),
        ("n/a", None),
        ("N/A", None),
        ("unknown", None),
        ("", None),
        ("   ", None),
        (None, None),
        (42, None),
        ("x" * 65, None),
        ("<script>alert(1)</script>", "script alert(1) /script"),
        ("Acme: VPN", "acme vpn"),  # «:» separa nivel y fabricante en las métricas
    ],
)
def test_normalize_name(raw, want):
    assert normalize_name(raw) == want


@given(st.text(max_size=120))
def test_normalized_name_always_has_the_fixed_form(text):
    got = normalize_name(text)
    assert got is None or NAME_RE.fullmatch(got)
    assert got is None or normalize_name(got) == got  # idempotente


# -- clasificación -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("category", "vendor", "product", "cpes", "want"),
    [
        ("vpn", "Acme", "Anything", [], "firewall_vpn"),
        ("load-balancer", "F5", "BIG-IP", [], "firewall_vpn"),
        ("mail", "Microsoft", "Exchange Server", [], "server"),
        ("hypervisor", "VMware", "ESXi", [], "server"),
        (None, "Juniper Networks", "Session Smart Conductor", [], "router"),
        (None, "HPE", "Session Smart Router", [], "router"),
        (None, "Cisco", "IOS XE", [], "router"),
        (None, "Apple", "iOS", [], "mobile"),
        (None, "Google", "Android", [], "mobile"),
        (None, "Oracle", "MySQL Server", [], "database"),
        (None, "Microsoft", "SQL Server", [], "database"),
        (None, "Microsoft", "Windows Server 2022", [], "server"),
        (None, "Microsoft", "Windows 11", [], "endpoint"),
        (None, "Mozilla", "Firefox", [], "endpoint"),
        (None, "Microsoft", "Azure Monitor", [], "cloud"),
        (None, "F5", "NGINX Open Source", [], "server"),
        (
            None,
            "someone",
            "Contact Form Plugin",
            ["cpe:2.3:a:someone:cf:*:*:*:*:*:wordpress:*:*"],
            "web_app",
        ),  # fmt: skip
        (None, "Acme", "Widget", [], "unknown"),
        (None, None, None, [], "unknown"),
        (None, "Linux", "Linux", [], "os"),
    ],
)
def test_classify(category, vendor, product, cpes, want):
    assert _devices().classify(category, [vendor], [product], cpes) == want


def test_category_wins_over_rules_and_every_category_maps():
    # Un cortafuegos de la lista con «Server» en el nombre sigue siendo `firewall_vpn`.
    assert _devices().classify("firewall", ["X"], ["Management Server"]) == "firewall_vpn"
    real = yaml.safe_load((ROOT / "config" / "exposed-products.yaml").read_text("utf-8"))
    assert set(real["categories"]) <= set(_devices().categories)


def test_words_are_whole_words():
    assert _devices().classify(None, ["x"], ["Routers Hub"]) == "unknown"  # «router», no «routers»
    assert _devices().classify(None, ["x"], ["Webcam"]) == "unknown"  # «web» no casa «webcam»


@pytest.mark.parametrize(
    ("call", "expected"),
    [
        ({"category": "vpn"}, ("firewall_vpn", "category:vpn")),
        ({"vendors": ["ACME"], "products": ["Hub"]}, ("router", "pair:acme/hub")),
        ({"cpes": ["cpe:2.3:a:acme:hub:1"]}, ("router", "cpe:cpe:2.3:a:acme:hub")),
        ({"purls": ["pkg:npm/hub@1"]}, ("router", "purl:pkg:npm")),
        ({"cpes": ["cpe:2.3:a:x:y:1:*:*:*:*:android:*:*"]}, ("router", "target_sw:android")),
        ({"vendors": ["Acme"], "products": ["Hub 2"]}, ("router", "family:acme/^hub")),
        ({"products": ["Apache Tomcat"]}, ("server", "term:tomcat")),
        ({"products": ["web"]}, ("unknown", "unknown")),
        ({"vendors": ["ACME"]}, ("router", "vendor:acme")),
        ({"products": ["sin regla"]}, ("unknown", "unknown")),
        ({"items": []}, ("unknown", "unknown")),
    ],
)
def test_explain_identifica_el_criterio(call, expected):
    fam = {"vendor": "acme", "pattern": "^hub"}
    rule = {
        "device_type": "router",
        "pairs": [{"vendor": "acme", "product": "hub"}],
        "cpe": ["cpe:2.3:a:acme:hub"],
        "purls": ["pkg:npm"],
        "target_sw": ["android"],
        "families": [fam],
        "vendors": ["acme"],
    }
    engine = _engine([rule, SERVER, GEN_WEB], [fam], {"vpn": "firewall_vpn"})
    assert engine.classify(**call, explain=True) == expected
    assert engine.classify(**call) == expected[0]


def test_explain_primer_voto_del_ganador_en_mayoria_y_empate():
    engine = _engine([SERVER, ROUTER], categories={"infra": "server"})
    router = {"product": "edge router"}
    items = [router, {"category": "infra"}, {"product": "tomcat"}]
    assert engine.classify(items=iter(items), explain=True) == ("server", "category:infra")
    assert engine.classify(items=[*items, router], explain=True) == ("router", "term:edge router")


@pytest.mark.parametrize(
    "item",
    [
        {},
        {"vendor": " N/A ", "product": "unspecified"},
        {"vendor": "Acme"},
        {"vendor": "Acme", "product": "ZX-91"},
    ],
)
def test_unknown_no_infiere_tipo_de_otros_productos_del_fabricante(item):
    engine = _engine(
        [
            {"device_type": kind, "pairs": [{"vendor": "Acme", "product": product}]}
            for kind, product in [("router", "R-1"), ("mobile", "M-1")]
        ]
    )
    assert engine.classify(items=[item], explain=True) == ("unknown", "unknown")


def test_unknown_los_huecos_no_votan_pero_un_producto_irresoluble_si():
    engine = _engine([{"device_type": "router", "cpe": ["cpe:2.3:h:acme:r1"]}])
    cpe = "cpe:2.3:h:acme:r1:1:*:*:*:*:*:*:*"
    hueco = {"vendor": "unknown", "product": "n/a", "purls": ["n/a"]}
    identificado = {**hueco, "cpes": [cpe]}
    assert engine.classify(items=[{}, hueco, identificado]) == "router"
    assert engine.classify(items=[{"product": "ZX-91"}, identificado]) == "unknown"


def test_empty_table_is_always_unknown():
    assert EMPTY_DEVICE_TYPES.classify("vpn", ["Fortinet"], ["FortiOS"]) == "unknown"
    assert load_device_types(ROOT / "no-existe.yaml") is EMPTY_DEVICE_TYPES


@pytest.mark.parametrize(
    "bad",
    [
        {"device_types": ["server", "unknown"]},
        {"categories": {"vpn": "toaster"}},
        {"categories": {"vpn": "unknown"}},
        {"rules": [{"device_type": "toaster", "terms": ["x"]}]},
        {"rules": [{"device_type": "server", "regex": ".*"}]},
        {"rules": [{"device_type": "server", "cpe": ["cpe:2.3:a:x"]}]},
        {"rules": [{"device_type": "server", "pairs": [{"vendor": "n/a", "product": "x"}]}]},
        {"rules": [{"device_type": "server", "terms": ["--"]}]},
    ],
)
def test_table_is_validated(bad):
    doc = yaml.safe_load(TABLE_PATH.read_text("utf-8"))
    doc.update(bad)
    with pytest.raises(ValueError):
        parse_device_types(doc)


def test_engine_taxonomy_is_the_closed_one():
    assert tuple(TAXONOMY) == DEVICE_TYPES
    new_types = ["web_app", "library", "iot_ot", "os"]
    engine = _engine([{"device_type": kind, "terms": [kind]} for kind in new_types])
    for kind in new_types:
        assert engine.classify(products=[kind]) == kind


@pytest.mark.parametrize("invalid", [[*TAXONOMY, "extra"], TAXONOMY[:-1], TAXONOMY[::-1]])
def test_engine_taxonomy_rejects_invalid_declarations(invalid):
    with pytest.raises(ValueError, match="taxonomía"):
        parse_device_types(_table([], device_types=invalid))


def test_table_taxonomy_matches_engine():
    doc = yaml.safe_load(TABLE_PATH.read_text("utf-8"))
    assert tuple(doc["device_types"]) == DEVICE_TYPES


HISTORICAL_TYPES = (
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
    "unknown",
)


def _schema(document, version):
    return json.loads((ROOT / "schema" / f"{document}-{version}.json").read_text("utf-8"))


@pytest.mark.parametrize(
    "version, expected",
    [("1.1.0", HISTORICAL_TYPES), ("1.2.0", HISTORICAL_TYPES), ("1.3.0", DEVICE_TYPES)],
)
def test_flow_taxonomy_by_version(version, expected):
    schema = _schema("today-flow", version)
    assert tuple(schema["$defs"]["device_type"]["enum"]) == expected
    counts = schema["properties"]["device_type_counts"]
    assert set(counts["properties"]) == set(counts["required"]) == set(expected)
    assert counts["additionalProperties"] is False


@pytest.mark.parametrize(
    "version, expected",
    [("1.0.0", HISTORICAL_TYPES), ("1.1.0", HISTORICAL_TYPES), ("1.2.0", DEVICE_TYPES)],
)
def test_feed_taxonomy_by_version(version, expected):
    record = _schema("feed", version)["$defs"]["vuln_sentinel"]
    assert tuple(record["properties"]["device_type"]["enum"]) == expected


@pytest.mark.parametrize(
    "version, expected", [("1.1.0", HISTORICAL_TYPES), ("1.2.0", DEVICE_TYPES)]
)
def test_alerts_latest_taxonomy_by_version(version, expected):
    alert = _schema("alerts-latest", version)["$defs"]["alert"]
    field = alert["properties"]["device_type"]
    assert next(tuple(branch["enum"]) for branch in field["anyOf"] if "enum" in branch) == expected
    validator = jsonschema.Draft202012Validator(field)
    for value in (*DEVICE_TYPES, None, "toaster"):
        assert validator.is_valid(value) == (value in expected or value is None), value


# -- regresión con pares reales (VS-API-3) ---------------------------------------------------------

REGRESSION = yaml.safe_load(
    (ROOT / "tests" / "fixtures" / "device-types" / "regression.yaml").read_text("utf-8")
)
REAL_LISTS = load_lists(
    ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
)


DEVICES = _devices()


@pytest.mark.parametrize("case", REGRESSION["cases"], ids=lambda c: c["cve"])
def test_regression_real_pairs(case):
    vendor, product = case["vendor"], case["product"]
    found = producto_expuesto([ProductRef(vendor, product, case.get("cpe"))], REAL_LISTS)
    got, reason = DEVICES.classify(
        found.category if found else None,
        [vendor],
        [product],
        cpes=[case["cpe"]] if case.get("cpe") else [],
        purls=[case["purl"]] if case.get("purl") else [],
        explain=True,
    )
    assert got == case["want"], (
        f"{vendor} / {product}: {got} ({reason}); esperado: {case['want']}. {case.get('why', '')}"
    )


def test_regression_sample_has_150_distinct_pairs_covers_every_type_and_explains_doubts():
    cases = REGRESSION["cases"]
    pairs = {(c["vendor"].strip().casefold(), c["product"].strip().casefold()) for c in cases}
    assert len(pairs) >= 150
    assert len({c["cve"] for c in cases}) == len(cases)
    assert {c["want"] for c in cases} == set(DEVICE_TYPES)
    assert all(c.get("why") for c in cases if c["want"] == "unknown")


# -- medida del brief: <= 60 % unknown con los datos de los tests --------------------------------


def _fixture_products() -> list[tuple[str, str | None, str | None, list[str]]]:
    """(lista de reglas, fabricante, producto, CPE) de cada CVE o entrada de los fixtures."""
    fx = ROOT / "tests" / "fixtures"
    out = []
    for path in sorted(fx.rglob("kev*.json")):
        lists = "fixture" if path.parent.name == "lists" else "real"
        for v in json.loads(path.read_text("utf-8")).get("vulnerabilities", []):
            out.append((lists, v.get("vendorProject"), v.get("product"), []))
    seen = set()
    for path in sorted(fx.rglob("CVE-*.json")):
        doc = json.loads(path.read_text("utf-8"))
        if not isinstance(doc, dict) or "cveMetadata" not in doc:  # p. ej. respuestas de NVD
            continue
        if doc["cveMetadata"]["cveId"] in seen:
            continue
        seen.add(doc["cveMetadata"]["cveId"])
        affected = doc["containers"]["cna"].get("affected") or [{}]
        a = affected[0]
        out.append(("real", a.get("vendor"), a.get("product"), a.get("cpes") or []))
    small = json.loads((fx / "lists" / "cvelist_small.json").read_text("utf-8"))
    for rec in (r for r in small.values() if isinstance(r, dict)):
        a = rec["containers"]["cna"]["affected"][0]
        cpes = [c for adp in rec["containers"].get("adp", []) for x in adp["affected"]
                for c in x.get("cpes", [])]  # fmt: skip
        out.append(("fixture", a.get("vendor"), a.get("product"), cpes))
    return out


def test_unknown_share_on_test_data_is_at_most_60_percent():
    real = load_lists(
        ROOT / "config" / "exposed-products.yaml", ROOT / "config" / "trusted-exploit-authors.yaml"
    )
    counts: Counter[str] = Counter()
    for which, vendor, product, cpes in _fixture_products():
        refs = [ProductRef(vendor, product, c) for c in cpes] or [ProductRef(vendor, product)]
        found = producto_expuesto(refs, LISTS if which == "fixture" else real)
        counts[
            _devices().classify(found.category if found else None, [vendor], [product], cpes)
        ] += 1
    total = sum(counts.values())
    assert total >= 40
    share = counts["unknown"] / total
    print(f"device_type en fixtures: {dict(counts)} · unknown {share:.1%}")  # noqa: T201
    assert share <= MAX_UNKNOWN, dict(counts)


# -- documento del día y registro OSV ----------------------------------------------------------


def _cve(n: int, **kw) -> CveOfDay:
    from tests.test_today_flow import cve

    return cve(n, **kw)


def test_flow_vendor_product_and_device_type():
    from tests.test_today_flow import DAY, NOW, VALIDATOR

    cves = (
        _cve(1, vendor="  Juniper   Networks ", product="Session Smart Conductor"),
        _cve(2, vendor="Acme", product="Widget"),
        _cve(3, vendor=None, product=None),
        _cve(4, vendor="Fortinet", product="FortiOS", category="firewall"),
    )
    doc = build_today_flow(DayInputs(day=DAY, generated_at=NOW, cves=cves, devices=_devices()))
    VALIDATOR.validate(doc)
    got = {c["id"]: (c["vendor"], c["product"], c["device_type"]) for c in doc["cves"]}
    assert got == {
        "VS-CVE-2099-0001": ("juniper networks", "session smart conductor", "router"),
        "VS-CVE-2099-0002": ("acme", "widget", "unknown"),
        "VS-CVE-2099-0003": (None, None, "unknown"),
        "VS-CVE-2099-0004": ("fortinet", "fortios", "firewall_vpn"),
    }
    counts = doc["device_type_counts"]
    assert counts["unknown"] == 2 and counts["router"] == 1 and counts["firewall_vpn"] == 1
    assert sum(counts.values()) == doc["counts"]["ingested"]


def test_osv_record_has_device_type_only_with_the_table():
    _, pub = run_day()  # sin tabla: el registro de antes
    rec = pub.record(alert_id(CVE_EXPOSED))
    assert "device_type" not in rec["database_specific"]["vuln_sentinel"]

    engine, pub = make(devices=_devices())
    from tests.test_feed import T1, cve5_affected, ghsa_affected, ssvc, vuln

    engine.ingest(
        [vuln(CVE_EXPOSED), cve5_affected(CVE_EXPOSED), ssvc(CVE_EXPOSED),
         vuln(CVE_OTHER, product="example-left-pad"), ghsa_affected(CVE_OTHER)],
        T1,
    )  # fmt: skip
    pub.publish_from_engine(engine, T1)
    validator = jsonschema.Draft202012Validator(_schema("feed", "1.2.0"))
    exposed = pub.record(alert_id(CVE_EXPOSED))
    other = pub.record(alert_id(CVE_OTHER))
    validator.validate(exposed)
    validator.validate(other)
    # Exampled es `web-proxy` en la lista de fixture → server; el paquete npm, library.
    assert exposed["database_specific"]["vuln_sentinel"]["device_type"] == "server"
    assert other["database_specific"]["vuln_sentinel"]["device_type"] == "library"
    assert exposed["database_specific"]["vuln_sentinel"]["level"] == "C"  # el nivel no cambia


def test_portal_fixture_records_carry_device_type():
    from tests.portal_fixture import publisher

    pub = publisher()
    rec = pub.record(alert_id(CVE_EXPOSED))
    assert rec["database_specific"]["vuln_sentinel"]["device_type"] == "server"


# -- VS-DATA-1: respaldo de KEV para fabricante y producto ---------------------------------------


def _kev_record(cve: str, vendor: str, product: str) -> Record:
    return Record(
        source="cisa_kev",
        cve_id=cve,
        kind="kev_cisa",
        license_class=LicenseClass.OPEN,
        entity=Entity.SIGNAL,
        value={"date_added": "2018-10-24", "vendor_project": vendor, "product": product},
    )


def _cve_record(cve: str, vendor: str = "n/a", product: str = "n/a") -> Record:
    return Record(
        source="cvelistv5",
        cve_id=cve,
        kind="vulnerability",
        license_class=LicenseClass.OPEN,
        entity=Entity.VULNERABILITY,
        value={"vendor": vendor, "product": product},
    )


def test_osv_record_names_fall_back_to_kev():
    cve = "CVE-2018-19320"
    kev = _kev_record(cve, "GIGABYTE", "Multiple Products")
    vendors, products, _ = product_names([_cve_record(cve), kev])
    assert _devices().classify(None, vendors, products) == "endpoint"
    # Con nombre en la CVE, KEV no entra.
    vendors, products, _ = product_names([_cve_record(cve, "OpenBSD", "OpenSSH"), kev])
    assert vendors == ["OpenBSD"] and products == ["OpenSSH"]


def test_day_product_falls_back_to_kev_and_skips_placeholders():
    v = Vulnerability(cve_id="CVE-2016-5195", vendor="n/a", product="n/a")
    assert _day_product(v, [], EMPTY_LISTS)[:2] == (None, None)
    vendor, product, _cat, _cpes = _day_product(v, [], EMPTY_LISTS, ("Linux", "Kernel"))
    assert (vendor, product) == ("Linux", "Kernel")
    assert _devices().classify(None, [vendor], [product]) == "os"
    # El `affected_product` con nombre va antes que KEV; el marcador `n/a` de la CVE, nunca.
    p = AffectedProduct(cve_id="CVE-2016-5195", vendor="OpenBSD", product="OpenSSH")
    assert _day_product(v, [p], EMPTY_LISTS, ("Linux", "Kernel"))[:2] == ("OpenBSD", "OpenSSH")
