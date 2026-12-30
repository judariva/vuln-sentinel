"""Contrato §6 · esquema del documento del día 1.3.0 (ESPEC punto 6, segunda mitad).

La taxonomía pasa de 8 a 12 tipos (`web_app`, `library`, `iot_ot`, `os`) y eso es **versión menor
compatible**: `schema/today-flow-1.3.0.json` se construye desde `1.2.0` y solo amplía la
enumeración de `device_type` y las claves de `device_type_counts`. Todo lo demás sigue igual, y un
documento antiguo ya firmado (1.0.0, 1.1.0, 1.2.0) sigue validando con su propio esquema, que no se
toca.

Autónomo: no importa `vs` ni toca la base de datos; compara esquemas y documentos escritos aquí.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import jsonschema
import pytest

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_DIR = ROOT / "schema"


def _load(version: str) -> dict:
    return json.loads((SCHEMA_DIR / f"today-flow-{version}.json").read_text(encoding="utf-8"))


SCHEMA = _load("1.3.0")
SCHEMA_1_2 = _load("1.2.0")
SCHEMA_1_1 = _load("1.1.0")
SCHEMA_1_0 = _load("1.0.0")

VALIDATOR = jsonschema.Draft202012Validator(SCHEMA)

# El orden del encargo: los ocho de 1.2.0 en su sitio y los cuatro nuevos delante de `unknown`.
ORDER = (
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
)
OLD_TYPES = ORDER[:7] + ("unknown",)
NEW_TYPES = ("web_app", "library", "iot_ot", "os")


def minimum_document(version: str = "1.3.0", counts: dict[str, int] | None = None) -> dict:
    """Un documento mínimo válido: sin fuentes, sin CVE, todos los contadores a 0."""
    if counts is None:
        counts = {name: 0 for name in ORDER}
    zero = 0
    return {
        "schema_version": version,
        "kind": "today-flow",
        "day": "2099-12-31",
        "generated_at": "2099-12-31T12:00:00Z",
        "complete": True,
        "counts": {
            "ingested": zero,
            "eligible": zero,
            "candidates": zero,
            "A": zero,
            "B": zero,
            "C": zero,
            "none": zero,
        },  # fmt: skip
        "discard_counts": {
            "alerted": zero,
            "rejected": zero,
            "not_eligible_baseline": zero,
            "not_eligible_old": zero,
            "no_product": zero,
            "not_exposed": zero,
            "no_impact": zero,
            "no_exploit_evidence": zero,
            "other": zero,
        },
        "device_type_counts": dict(counts),
        "sources": [],
        "source_runs": [],
        "cves": [],
        "in_progress": [],
        "publish_runs": [],
        "agent_day": {
            "investigations": zero,
            "cost_usd": 0,
            "cap_usd": 0,
            "blocked_downgrades": zero,
        },  # fmt: skip
        "controls": [],
    }


def minimum_cve(device_type: str = "unknown") -> dict:
    return {
        "id": "VS-CVE-2099-0001",
        "source": "cvelistv5",
        "source_published_at": "2099-12-31T00:00:00Z",
        "observed_at": "2099-12-31T01:00:00Z",
        "rules": {
            "eligible": True,
            "exposed": True,
            "impact_class": "rce",
            "exploit_rule": "E1",
            "level": "A",
            "reason": ["A.kev"],
            "rules_version": "1.0.0",
            "evaluated_at": "2099-12-31T01:00:00Z",
        },
        "agent": None,
        "level_final": "A",
        "decided_by": "rules",
        "published_at": None,
        "sha256": None,
        "discard_reason": "alerted",
        "cvss_version": "3.1",
        "cvss_score": 9.8,
        "epss": 0.5,
        "epss_date": "2099-12-31",
        "vendor": "acme",
        "product": "thing",
        "device_type": device_type,
        "withdrawn": False,
    }


# Campos de `cves[]` que llegaron en 1.1.0 (no están en un documento 1.0.0).
CVE_FIELDS_1_1 = (
    "discard_reason",
    "cvss_version",
    "cvss_score",
    "epss",
    "epss_date",
    "vendor",
    "product",
)


def document_with_cve(device_type: str, version: str = "1.3.0") -> dict:
    """Un documento del día con una sola CVE de ese tipo, en la forma de su versión.

    En 1.0.0 no hay `device_type`, `device_type_counts`, `discard_counts` ni `source_runs` (llegaron
    en 1.1.0) y en 1.0.0/1.1.0 no hay `withdrawn` (llegó en 1.2.0): un documento antiguo se queda
    como se firmó.
    """
    types = ORDER if version == "1.3.0" else OLD_TYPES
    counts = {name: 0 for name in types}
    counts[device_type] = 1
    doc = minimum_document(version=version, counts=counts)
    doc["cves"] = [minimum_cve(device_type)]
    doc["counts"]["ingested"] = 1
    doc["counts"]["eligible"] = 1
    doc["counts"]["candidates"] = 1
    doc["counts"]["A"] = 1
    doc["discard_counts"]["alerted"] = 1
    if version == "1.0.0":
        del doc["device_type_counts"]
        del doc["cves"][0]["device_type"]
        del doc["discard_counts"]  # 1.1.0
        del doc["source_runs"]  # 1.1.0
    for row in (doc, doc["cves"][0]):
        if version in ("1.0.0", "1.1.0"):
            row.pop("withdrawn", None)  # 1.2.0
    if version == "1.0.0":
        for key in CVE_FIELDS_1_1:
            del doc["cves"][0][key]
    return doc


def with_counters(doc: dict, names) -> dict:
    """Deja `device_type_counts` con exactamente esos contadores (0 salvo lo que ya hubiera)."""
    old = doc["device_type_counts"]
    doc["device_type_counts"] = {name: old.get(name, 0) for name in names}
    return doc


def errors(doc: dict) -> list[jsonschema.ValidationError]:
    return sorted(VALIDATOR.iter_errors(doc), key=lambda e: list(e.absolute_path))


# --- El esquema en sí ---------------------------------------------------------------


def test_schema_is_valid_2020_12():
    """El esquema es un esquema JSON 2020-12 bien formado."""
    jsonschema.Draft202012Validator.check_schema(SCHEMA)


def test_identity_is_1_3_0():
    assert SCHEMA["$id"] == "urn:vuln-sentinel:schema:today-flow:1.3.0"
    assert SCHEMA["title"] == "vuln-sentinel today-flow 1.3.0"
    assert SCHEMA["properties"]["schema_version"] == {"const": "1.3.0"}
    assert SCHEMA["properties"]["kind"] == {"const": "today-flow"}


def test_device_type_enum_is_the_twelve_types_in_order():
    """`device_type` enumera los doce tipos en el orden del contrato (no alfabético)."""
    assert tuple(SCHEMA["$defs"]["device_type"]["enum"]) == ORDER
    assert len(ORDER) == 12 and len(set(ORDER)) == 12
    # El orden es el de los tipos de 1.2.0 y luego los nuevos, con `unknown` al final.
    assert tuple(SCHEMA_1_2["$defs"]["device_type"]["enum"]) == OLD_TYPES
    assert ORDER[:7] == OLD_TYPES[:7] and ORDER[-1] == "unknown"
    assert ORDER[7:11] == NEW_TYPES


def test_device_type_counts_requires_the_twelve_types_in_order():
    """`device_type_counts`: doce contadores obligatorios, los nuevos dentro, `unknown` al final."""
    block = SCHEMA["properties"]["device_type_counts"]
    assert block["additionalProperties"] is False
    assert tuple(block["required"]) == ORDER
    assert tuple(block["properties"]) == ORDER
    for name in ORDER:
        assert block["properties"][name] == {"$ref": "#/$defs/count"}
    # 1.2.0 sigue con sus ocho y rechaza las claves nuevas (no se toca el histórico).
    old = SCHEMA_1_2["properties"]["device_type_counts"]
    assert tuple(old["required"]) == OLD_TYPES
    for name in NEW_TYPES:
        assert name not in old["properties"]


# --- Versión menor compatible: 1.2.0 → 1.3.0 ----------------------------------------


def _only_adds(old_schema: dict, new_schema: dict, added_defs: dict[str, dict[str, object]],
               added_top: set[str] | None = None,
               changed_doc: frozenset[str] = frozenset()) -> None:  # fmt: skip
    """Cada objeto de `old_schema` sigue igual en `new_schema`, salvo lo declarado.

    - `added_defs`: por `$defs`, las entradas nuevas con su valor esperado (`{nombre: entrada}`).
    - `added_top`: propiedades nuevas de la raíz.
    - `changed_doc`: propiedades cuyo único cambio permitido es `description`.
    """
    old_defs, new_defs = old_schema["$defs"], new_schema["$defs"]
    assert set(old_defs) == set(new_defs)
    for name, old in old_defs.items():
        new = new_defs[name]
        assert set(new) == set(old), f"$defs/{name}: cambia la forma"
        # `required` solo puede crecer, y solo si esa propiedad amplía posibilidades (enumeración o
        # contadores); lo que ya era obligatorio sigue siéndolo, en su sitio.
        old_required, new_required = old.get("required", []), new.get("required", [])
        assert set(old_required) <= set(new_required), f"$defs/{name}: required"
        kept = [key for key in new_required if key in set(old_required)]
        assert kept == old_required, f"$defs/{name}: required cambia de orden"
        added_required = added_defs.get(f"#/$defs/{name}@required", {})
        assert set(new_required) - set(old_required) == set(added_required), (
            f"$defs/{name}: required"
        )
        assert new.get("additionalProperties") == old.get("additionalProperties"), name
        for key in set(old) - {"properties", "enum", "description"}:
            assert new[key] == old[key], f"$defs/{name}.{key}"
        if "enum" in old:
            assert set(old["enum"]) <= set(new["enum"]), f"$defs/{name}: pierde valores"
        new_names = set(new.get("properties", {})) - set(old.get("properties", {}))
        extra = {key: new["properties"][key] for key in new_names}
        assert extra == added_defs.get(f"#/$defs/{name}", {}), name
        for key, value in old.get("properties", {}).items():
            assert new["properties"][key] == value, f"{name}.{key}"
    assert set(new_schema) == set(old_schema)
    assert new_schema.get("required") == old_schema.get("required")
    assert new_schema.get("additionalProperties") == old_schema.get("additionalProperties")
    if added_top is not None:
        extra = set(new_schema["properties"]) - set(old_schema["properties"])
        assert extra == added_top
    for key, value in old_schema["properties"].items():
        if key == "schema_version":
            continue
        if key in changed_doc:
            new = new_schema["properties"][key]
            assert set(new) == set(value), f"{key}: cambia la forma"
            # `properties` y `required` pueden crecer con las entradas declaradas en `added_defs`.
            for sub in set(value) - {"description", "properties", "required"}:
                assert new[sub] == value[sub], f"{key}.{sub}"
            added_props = dict(added_defs.get(f"#/$defs/{key}", {}))
            old_props = dict(value.get("properties", {}))
            for name, entry in old_props.items():
                assert new["properties"][name] == entry, f"{key}.{name}"
            grew = set(new.get("properties", {})) - set(old_props)
            assert grew == set(added_props), f"{key}: propiedades nuevas"
            old_required = list(value.get("required", []))
            new_required = list(new.get("required", []))
            assert [k for k in new_required if k in set(old_required)] == old_required, key
            assert set(new_required) - set(old_required) == set(added_props), f"{key}: required"
            assert new.get("description") != value.get("description")
            continue
        assert new_schema["properties"][key] == value, key


def test_1_3_only_adds_four_device_types_to_1_2():
    """1.3.0 es 1.2.0 más cuatro tipos: nada más cambia (ni obligatorios, ni tipos, ni patrones)."""
    added_counts = {name: {"$ref": "#/$defs/count"} for name in NEW_TYPES}
    _only_adds(
        SCHEMA_1_2,
        SCHEMA,
        {
            "#/$defs/device_type_counts": added_counts,
            "#/$defs/device_type_counts@required": {name: True for name in NEW_TYPES},
            "#/$defs/device_type": {},
        },
        set(),
        frozenset({"device_type_counts"}),
    )
    # Las descripciones de `device_type` y `device_type_counts` sí cambian (dicen 1.3.0).
    assert (
        SCHEMA["$defs"]["device_type"]["description"]
        != (SCHEMA_1_2["$defs"]["device_type"]["description"])
    )
    assert SCHEMA["$defs"]["device_type"]["enum"][:7] == list(OLD_TYPES[:7])


def test_1_3_required_device_type_counts_is_1_2_required_plus_the_new():
    """Los doce contadores de 1.3.0 son los ocho de 1.2.0 más los cuatro nuevos, obligatorios."""
    old = set(SCHEMA_1_2["properties"]["device_type_counts"]["required"])
    new = set(SCHEMA["properties"]["device_type_counts"]["required"])
    assert new - old == set(NEW_TYPES)
    assert old <= new
    # Y la raíz exige exactamente los mismos bloques que en 1.2.0.
    assert SCHEMA["required"] == SCHEMA_1_2["required"]


def _tolerant_reader(base: dict) -> dict:
    """Un lector de `base` como lo hace el portal: acepta `1.x`, ignora lo que no conoce.

    `schema_version` pasa a admitir cualquier versión, todo objeto cerrado se abre y
    `device_type` deja de ser una enumeración (el portal pinta el tipo que reciba). Los
    obligatorios, tipos y patrones de `base` se mantienen.
    """
    reader = copy.deepcopy(base)

    def relax(node):
        if isinstance(node, dict):
            if node.get("additionalProperties") is False:
                del node["additionalProperties"]
            for value in node.values():
                relax(value)
        elif isinstance(node, list):
            for value in node:
                relax(value)

    relax(reader)
    reader["properties"]["schema_version"] = {"type": "string", "pattern": r"^\d+\.\d+\.\d+$"}
    if "device_type" in reader["$defs"]:
        reader["$defs"]["device_type"] = {"type": "string"}
    return reader


@pytest.mark.parametrize("base", ["1.1.0", "1.2.0"])
def test_older_readers_still_take_1_3_documents(base):
    """Un lector de 1.1.0 o 1.2.0 que ignora lo nuevo valida el documento 1.3.0 completo."""
    reader = jsonschema.Draft202012Validator(
        _tolerant_reader(SCHEMA_1_1 if base == "1.1.0" else SCHEMA_1_2)
    )
    for kind in ORDER:
        doc = document_with_cve(kind)
        assert doc["schema_version"] == "1.3.0"
        reader.validate(doc)
    # Control: el lector sigue exigiendo lo suyo. Sin un campo obligatorio de su versión, falla.
    broken = document_with_cve("os")
    del broken["cves"][0]["level_final"]
    assert not reader.is_valid(broken)


# --- Documentos 1.3.0 ---------------------------------------------------------------


@pytest.mark.parametrize("kind", ORDER)
def test_document_with_each_of_the_twelve_types_validates(kind):
    """Un 1.3.0 con cualquier tipo (también los cuatro nuevos) valida, y con el recuento del día."""
    doc = document_with_cve(kind)
    VALIDATOR.validate(doc)
    assert doc["cves"][0]["device_type"] == kind


def test_new_types_are_not_valid_as_device_type_in_1_2():
    """En un documento 1.2.0 ninguno de los cuatro tipos nuevos es `device_type` válido."""
    reader = jsonschema.Draft202012Validator(SCHEMA_1_2)
    for kind in NEW_TYPES:
        # Un 1.2.0 con el tipo nuevo ni siquiera se puede escribir sin romper el enum o el cierre.
        doc = document_with_cve(kind, version="1.2.0")
        assert not reader.is_valid(doc), kind
        # El mismo documento con un tipo de 1.2.0 sí valida: lo que sobra es el tipo nuevo.
        doc = document_with_cve("endpoint", version="1.2.0")
        reader.validate(doc)
        doc["cves"][0]["device_type"] = kind
        assert not reader.is_valid(doc), kind
        doc["cves"][0]["device_type"] = "endpoint"
        doc["device_type_counts"][kind] = 0
        assert not reader.is_valid(doc), kind


def test_missing_one_counter_of_the_twelve_is_invalid():
    """Si falta cualquiera de los doce contadores (también uno nuevo), el 1.3.0 no es válido."""
    for missing in ORDER:
        doc = minimum_document()
        doc["device_type_counts"].pop(missing)
        found = errors(doc)
        assert found, f"falta {missing} y valida"
        assert any(list(e.absolute_path)[:1] == ["device_type_counts"] for e in found), missing


def test_missing_all_new_counters_is_invalid():
    """Un 1.3.0 con solo los ocho contadores de 1.2.0 no es válido: faltan los cuatro nuevos."""
    doc = with_counters(minimum_document(), OLD_TYPES)
    found = errors(doc)
    assert found
    missing = {(e.validator, m) for e in found for m in e.validator_value}
    for name in NEW_TYPES:
        assert ("required", name) in missing, name


@pytest.mark.parametrize("extra", ["iot", "webapp", "firewall", "ot", "os_kernel"])
def test_extra_counter_is_invalid(extra):
    """Una clave de más (un tipo que no está en la taxonomía) rompe el objeto cerrado."""
    doc = minimum_document()
    doc["device_type_counts"][extra] = 0
    found = errors(doc)
    assert found
    assert any(e.validator == "additionalProperties" for e in found)
    assert any(list(e.absolute_path)[:1] == ["device_type_counts"] for e in found)


def test_unknown_type_in_device_type_is_invalid():
    """Un tipo fuera de la taxonomía en `cves[].device_type` no es válido en 1.3.0."""
    doc = document_with_cve("unknown")
    doc["cves"][0]["device_type"] = "webapp"
    assert errors(doc)


def test_counter_must_be_a_non_negative_integer():
    """Los contadores nuevos son recuentos: entero ≥ 0, no número libre ni cadena."""
    for bad in (-1, 1.5, "0", None):
        doc = minimum_document()
        doc["device_type_counts"]["os"] = bad
        found = errors(doc)
        assert found, f"{bad!r} valida como contador"


def test_counts_of_1_2_and_1_3_documents_stay_independent():
    """Un 1.3.0 emitido tal cual, leído como 1.2.0 (quitando los cuatro contadores), es un 1.2.0."""
    doc = document_with_cve("endpoint")
    as_1_2 = copy.deepcopy(doc)
    as_1_2["schema_version"] = "1.2.0"
    as_1_2 = with_counters(as_1_2, OLD_TYPES)
    jsonschema.Draft202012Validator(SCHEMA_1_2).validate(as_1_2)
    # Control: con el documento 1.3.0 tal cual, el esquema estricto de 1.2.0 lo rechaza.
    assert not jsonschema.Draft202012Validator(SCHEMA_1_2).is_valid(doc)


# --- El documento antiguo ya firmado sigue validando --------------------------------


def test_old_schemas_are_untouched():
    """Los esquemas 1.0.0, 1.1.0 y 1.2.0 no cambian y siguen con su propia versión y sus tipos.

    1.0.0 no tiene `device_type` (llegó en 1.1.0) y 1.0.0/1.1.0 no tienen `withdrawn` (llegó en
    1.2.0): por eso un documento antiguo ya firmado sigue validando con su propio esquema.
    """
    assert SCHEMA_1_0["properties"]["schema_version"] == {"const": "1.0.0"}
    assert SCHEMA_1_1["properties"]["schema_version"] == {"const": "1.1.0"}
    assert SCHEMA_1_2["properties"]["schema_version"] == {"const": "1.2.0"}
    assert "device_type" not in SCHEMA_1_0["$defs"]
    assert "device_type" not in SCHEMA_1_0["$defs"]["cve"]["properties"]
    assert "device_type_counts" not in SCHEMA_1_0["properties"]
    assert SCHEMA_1_0["properties"]["schema_version"] == {"const": "1.0.0"}
    for old in (SCHEMA_1_0, SCHEMA_1_1):
        assert "withdrawn" not in old["$defs"]["cve"]["properties"]
    withdrawn = SCHEMA_1_2["$defs"]["cve"]["properties"]["withdrawn"]
    assert withdrawn["type"] == "boolean" and withdrawn["description"].startswith("1.2.0.")
    for old in (SCHEMA_1_1, SCHEMA_1_2):
        assert tuple(old["$defs"]["device_type"]["enum"]) == OLD_TYPES
        assert tuple(old["properties"]["device_type_counts"]["required"]) == OLD_TYPES
        # Y ninguno de los antiguos conoce los tipos nuevos.
        assert not set(NEW_TYPES) & set(old["$defs"]["device_type"]["enum"])
        assert not set(NEW_TYPES) & set(old["properties"]["device_type_counts"]["properties"])


SCHEMAS = {"1.0.0": SCHEMA_1_0, "1.1.0": SCHEMA_1_1, "1.2.0": SCHEMA_1_2}


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0", "1.2.0"])
def test_old_document_keeps_its_version_and_validates(version):
    """Un documento 1.0.0/1.1.0/1.2.0 sigue validando con su esquema, con su versión intacta."""
    reader = jsonschema.Draft202012Validator(SCHEMAS[version])
    doc = document_with_cve("endpoint", version=version)
    reader.validate(doc)
    assert doc["schema_version"] == version
    # No se le añaden tipos nuevos ni se le reescribe la versión.
    text = json.dumps(doc)
    assert not set(NEW_TYPES) & set(json.loads(text).get("device_type_counts", {}))
    # El mismo documento, firmado como 1.3.0, no es válido para el lector antiguo: su `const` manda.
    same_as_1_3 = copy.deepcopy(doc)
    same_as_1_3["schema_version"] = "1.3.0"
    assert not reader.is_valid(same_as_1_3)


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0", "1.2.0"])
def test_1_3_schema_rejects_documents_of_older_versions(version):
    """El esquema 1.3.0 no valida un documento con `schema_version` antigua (y no lo reescribe)."""
    doc = document_with_cve("endpoint", version=version)
    found = errors(doc)
    assert found
    assert any(list(e.absolute_path) == ["schema_version"] for e in found), version
    assert doc["schema_version"] == version
