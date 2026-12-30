"""Contrato §6 · alerts/latest.json 1.2.0 (ESPEC punto 6, documento de alertas).

La taxonomía pasa de 8 a 12 tipos (`web_app`, `library`, `iot_ot`, `os`) y eso es **versión menor
compatible**: `schema/alerts-latest-1.2.0.json` se construye desde `1.1.0` y solo amplía la
enumeración de `device_type` (con su descripción). Nada se quita, se renombra ni pasa a
obligatorio, y `null` sigue siendo «no hay dato».

Un documento antiguo ya firmado sigue validando con su propio esquema (1.1.0), que no se toca:
este contrato no reescribe el histórico por versión.

Autónomo: no importa `vs` ni toca la base de datos; compara esquemas y documentos escritos aquí.
"""

from __future__ import annotations

import json
from pathlib import Path

import jsonschema
import pytest

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_DIR = ROOT / "schema"


def _load(version: str) -> dict:
    return json.loads((SCHEMA_DIR / f"alerts-latest-{version}.json").read_text(encoding="utf-8"))


SCHEMA = _load("1.2.0")
SCHEMA_1_1 = _load("1.1.0")

VALIDATOR = jsonschema.Draft202012Validator(SCHEMA)

# El orden del encargo: los ocho de 1.1.0 en su sitio y los cuatro nuevos delante de `unknown`.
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


def minimum_document(device_type: str | None = "unknown") -> dict:
    """Un `alerts/latest.json` mínimo válido con una alerta; `device_type` a elección."""
    return {
        "schema_version": "1.2.0",
        "kind": "alerts_latest",
        "feed": "alerts",
        "generated_at": "2099-12-31T00:00:00Z",
        "alerts": [
            {
                "id": "VS-CVE-2099-0001",
                "modified": "2099-12-31T00:00:00Z",
                "level": "A",
                "sha256": "0" * 64,
                "vendor": "acme",
                "product": "acme gateway",
                "device_type": device_type,
                "cvss_score": 9.8,
                "kev_due_date": "2099-12-31",
                "first_alerted_at": "2099-12-30T00:00:00Z",
                "level_changed_at": "2099-12-31T00:00:00Z",
                "withdrawn": False,
                "withdrawn_at": None,
            }
        ],
    }


def errors(doc: dict) -> list[jsonschema.ValidationError]:
    return sorted(VALIDATOR.iter_errors(doc), key=lambda e: list(e.absolute_path))


def device_type_errors(doc: dict) -> list[jsonschema.ValidationError]:
    return [
        e
        for e in errors(doc)
        if list(e.absolute_path)[-1:] == ["device_type"] and e.validator in ("enum", "anyOf")
    ]


# --- El esquema en sí ---------------------------------------------------------------


def test_schema_is_valid_2020_12():
    """El esquema es un esquema JSON 2020-12 bien formado."""
    jsonschema.Draft202012Validator.check_schema(SCHEMA)


def test_identity_is_1_2_0():
    """La raíz es 1.2.0: solo cambian `$id`, `title` y el enum de `device_type`."""
    assert SCHEMA["$id"] == "urn:vuln-sentinel:schema:alerts-latest:1.2.0"
    assert SCHEMA["title"] == "vuln-sentinel alerts/latest.json 1.2.0"
    assert SCHEMA["properties"]["schema_version"] == {"const": "1.2.0"}
    assert SCHEMA["properties"]["kind"] == {"const": "alerts_latest"}
    assert SCHEMA["properties"]["feed"] == {"const": "alerts"}


def test_device_type_enum_is_the_twelve_types_in_order():
    """`device_type` enumera los doce tipos en el orden del contrato (no alfabético)."""
    node = SCHEMA["$defs"]["alert"]["properties"]["device_type"]
    assert tuple(node["anyOf"][0]["enum"]) == ORDER
    assert len(ORDER) == 12 and len(set(ORDER)) == 12
    # Los ocho de 1.1.0 siguen en su sitio y los nuevos van delante de `unknown`.
    old_node = SCHEMA_1_1["$defs"]["alert"]["properties"]["device_type"]
    assert tuple(old_node["anyOf"][0]["enum"]) == OLD_TYPES
    assert ORDER[:7] == OLD_TYPES[:7]
    assert ORDER[7:11] == NEW_TYPES
    assert ORDER[-1] == "unknown"
    # `null` sigue siendo un valor válido («no hay dato»).
    assert {"type": "null"} in node["anyOf"]


# --- Versión menor compatible: 1.1.0 → 1.2.0 ----------------------------------------


def _changed(old: object, new: object, path: str = "") -> list[str]:
    """Rutas donde `new` no es igual a `old` (solo compara estructura y valores)."""
    out: list[str] = []
    if isinstance(old, dict) and isinstance(new, dict):
        for key in set(old) | set(new):
            out += _changed(old.get(key), new.get(key), f"{path}/{key}")
        return out
    if isinstance(old, list) and isinstance(new, list):
        if len(old) != len(new):
            return [path]
        for index, (a, b) in enumerate(zip(old, new, strict=True)):
            out += _changed(a, b, f"{path}/{index}")
        return out
    return [] if old == new else [path]


def test_1_2_only_changes_identity_and_the_device_type_node():
    """1.2.0 es 1.1.0 más cuatro tipos: ni obligatorios, ni tipos, ni patrones cambian."""
    changed = set(_changed(SCHEMA_1_1, SCHEMA))
    expected = {
        "/$id",
        "/title",
        "/description",
        "/properties/schema_version/const",
        "/$defs/alert/properties/device_type/description",
        "/$defs/alert/properties/device_type/anyOf/0/enum",
    }
    assert changed == expected
    # Nada se vuelve obligatorio y lo cerrado sigue cerrado.
    assert SCHEMA["required"] == SCHEMA_1_1["required"]
    assert SCHEMA["additionalProperties"] is False
    assert SCHEMA_1_1["additionalProperties"] is False
    assert SCHEMA["$defs"]["alert"]["required"] == SCHEMA_1_1["$defs"]["alert"]["required"]
    assert SCHEMA["$defs"]["alert"]["additionalProperties"] is False
    assert (
        SCHEMA["$defs"]["alert"]["additionalProperties"]
        == (SCHEMA_1_1["$defs"]["alert"]["additionalProperties"])
    )


def test_1_2_is_1_1_plus_the_four_new_types():
    """El enum nuevo es el de 1.1.0 más los cuatro, sin perder ningún valor ni reordenar."""
    old = SCHEMA_1_1["$defs"]["alert"]["properties"]["device_type"]["anyOf"][0]["enum"]
    new = SCHEMA["$defs"]["alert"]["properties"]["device_type"]["anyOf"][0]["enum"]
    assert set(new) - set(old) == set(NEW_TYPES)
    assert set(old) <= set(new)
    assert [t for t in new if t in old] == old  # el orden de los antiguos no se toca
    # `device_type_counts` no vive en este documento: ni aparece ni se gana.
    assert "device_type_counts" not in json.dumps(SCHEMA_1_1)
    assert "device_type_counts" not in json.dumps(SCHEMA)


def test_device_type_is_still_required_but_nullable():
    """`device_type` sigue en `required` y sigue admitiendo `null`, como en 1.1.0."""
    assert "device_type" in SCHEMA["$defs"]["alert"]["required"]
    assert "device_type" in SCHEMA_1_1["$defs"]["alert"]["required"]
    doc = minimum_document(None)
    VALIDATOR.validate(doc)
    assert doc["alerts"][0]["device_type"] is None


# --- Documentos 1.2.0 ---------------------------------------------------------------


@pytest.mark.parametrize("kind", ORDER)
def test_document_with_each_of_the_twelve_types_validates(kind):
    """Un documento con cualquier tipo (también los cuatro nuevos) valida."""
    doc = minimum_document(kind)
    VALIDATOR.validate(doc)
    assert doc["alerts"][0]["device_type"] == kind


def test_four_new_types():
    """Los cuatro tipos nuevos se aceptan uno a uno."""
    for kind in NEW_TYPES:
        doc = minimum_document(kind)
        assert not device_type_errors(doc), kind
        VALIDATOR.validate(doc)


def test_null_device_type_validates():
    """`null` es «no hay dato» y valida, con la taxonomía completa detrás."""
    doc = minimum_document(None)
    assert not device_type_errors(doc)
    VALIDATOR.validate(doc)


def test_missing_device_type_is_rejected():
    """El campo es obligatorio: sin `device_type` el documento no es un 1.2.0 válido."""
    doc = minimum_document()
    del doc["alerts"][0]["device_type"]
    found = [e for e in errors(doc) if "device_type" in (e.message or "")]
    assert found, [e.message for e in errors(doc)]
    assert found[0].validator == "required"
    assert not VALIDATOR.is_valid(doc)


@pytest.mark.parametrize(
    "bad", ["webapp", "iot", "iot-ot", "operating_system", "toaster", "OS", ""]
)
def test_invalid_device_type_is_rejected(bad):
    """Un tipo fuera de la taxonomía (o mal escrito) no es válido."""
    doc = minimum_document(bad)
    found = device_type_errors(doc)
    assert found, f"{bad!r} valida como device_type"
    assert set(found[0].validator_value if found[0].validator == "enum" else ORDER) == set(ORDER)


def test_non_string_device_type_is_rejected():
    """`device_type` es cadena o nulo: número y lista no valen."""
    for bad in (1, ["os"], {"type": "os"}, True):
        doc = minimum_document()
        doc["alerts"][0]["device_type"] = bad
        found = [e for e in errors(doc) if list(e.absolute_path)[-1:] == ["device_type"]]
        assert found, f"{bad!r} valida como device_type"


# --- El documento antiguo ya firmado sigue validando --------------------------------


def test_old_1_1_keeps_its_eight_types_and_rejects_the_new():
    """El esquema 1.1.0 no se toca: sigue con sus ocho tipos y rechaza los cuatro nuevos."""
    reader = jsonschema.Draft202012Validator(SCHEMA_1_1)
    assert SCHEMA_1_1["$id"] == "urn:vuln-sentinel:schema:alerts-latest:1.1.0"
    old = SCHEMA_1_1["$defs"]["alert"]["properties"]["device_type"]["anyOf"][0]["enum"]
    assert tuple(old) == OLD_TYPES
    for kind in NEW_TYPES:
        assert not reader.is_valid(minimum_document(kind)), kind
        # Con un tipo antiguo el mismo documento (como 1.1.0) sí es válido.
        old_doc = minimum_document("endpoint")
        old_doc["schema_version"] = "1.1.0"
        assert reader.is_valid(old_doc), kind


def test_old_signed_document_keeps_its_version_and_validates():
    """Un documento ya firmado como 1.1.0 sigue validando con su esquema, sin tocarlo."""
    reader = jsonschema.Draft202012Validator(SCHEMA_1_1)
    doc = minimum_document("router")
    doc["schema_version"] = "1.1.0"
    reader.validate(doc)
    assert doc["schema_version"] == "1.1.0"
    assert doc["alerts"][0]["device_type"] == "router"
    # Ese documento no es un 1.2.0 (la versión va en el propio documento).
    assert not VALIDATOR.is_valid(doc)


def test_1_2_accepts_every_old_type_with_the_old_schema():
    """Lo antiguo ya firmado sigue validando: cada 1.1.0 previo pasa también por 1.2.0."""
    reader_1_1 = jsonschema.Draft202012Validator(SCHEMA_1_1)
    doc_1_1 = minimum_document()
    doc_1_1["schema_version"] = "1.1.0"
    for kind in OLD_TYPES:
        doc = json.loads(json.dumps(doc_1_1))
        doc["alerts"][0]["device_type"] = kind
        reader_1_1.validate(doc)  # sigue siendo válido con 1.1.0
        # Y con 1.2.0 el mismo contenido (con la versión al día) también valida.
        doc["schema_version"] = "1.2.0"
        VALIDATOR.validate(doc)


def test_1_2_document_rejects_an_invented_type():
    """Un documento 1.2.0 con tipo inventado no valida (ni con 1.2.0 ni con 1.1.0)."""
    doc = minimum_document("iot")
    assert device_type_errors(doc)
    assert not jsonschema.Draft202012Validator(SCHEMA_1_1).is_valid(doc)
