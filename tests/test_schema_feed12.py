"""Contrato §6 · registro feed 1.2.0 (ESPEC punto 6, mitad de `feed/`).

La taxonomía pasa de 8 a 12 tipos (`web_app`, `library`, `iot_ot`, `os`) y eso es **versión menor
compatible**: `schema/feed-1.2.0.json` se construye desde `1.1.0` y solo amplía la enumeración de
`device_type` (con su descripción). `device_type_counts` no vive en este esquema (es del documento
del día, `today-flow`), así que aquí lo único que se amplía es `device_type`.

Un documento antiguo ya firmado sigue validando con su propio esquema (1.0.0, 1.1.0), que no se
toca: este contrato no reescribe el registro histórico por versión.

Autónomo: no importa `vs` ni toca la base de datos; compara esquemas y registros escritos aquí.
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
    return json.loads((SCHEMA_DIR / f"feed-{version}.json").read_text(encoding="utf-8"))


SCHEMA = _load("1.2.0")
SCHEMA_1_1 = _load("1.1.0")
SCHEMA_1_0 = _load("1.0.0")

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


def minimum_record(device_type: str | None = "unknown") -> dict:
    """Un registro OSV extendido mínimo válido; `device_type` opcional (None = ausente)."""
    vuln_sentinel: dict = {
        "level": "none",
        "impact_class": "other",
        "level_reason": [],
        "level_history": [],
        "cwe": [],
        "signals": {
            "kev": {"cisa": False, "observed_at": None},
            "exploits": [],
            "fix": {"available": False, "versions": []},
        },
        "sources": [],
        "changes": [{"type": "new", "at": "2099-12-31T00:00:00Z"}],
        "ai": {"used": False},
    }
    if device_type is not None:
        vuln_sentinel["device_type"] = device_type
    return {
        "schema_version": "1.9.2",
        "id": "VS-CVE-2099-0001",
        "aliases": ["CVE-2099-0001"],
        "published": "2099-12-31T00:00:00Z",
        "modified": "2099-12-31T00:00:00Z",
        "database_specific": {"vuln_sentinel": vuln_sentinel},
    }


def errors(doc: dict) -> list[jsonschema.ValidationError]:
    return sorted(VALIDATOR.iter_errors(doc), key=lambda e: list(e.absolute_path))


def device_type_errors(doc: dict) -> list[jsonschema.ValidationError]:
    return [
        e
        for e in errors(doc)
        if list(e.absolute_path)[-1:] == ["device_type"] and e.validator == "enum"
    ]


# --- El esquema en sí ---------------------------------------------------------------


def test_schema_is_valid_2020_12():
    """El esquema es un esquema JSON 2020-12 bien formado."""
    jsonschema.Draft202012Validator.check_schema(SCHEMA)


def test_identity_is_1_2_0():
    assert SCHEMA["$id"] == "urn:vuln-sentinel:schema:feed:1.2.0"
    assert SCHEMA["title"] == "vuln-sentinel feed 1.2.0"
    # El registro sigue siendo OSV 1.9.2 extendido: no cambia la versión del documento.
    assert SCHEMA["$defs"]["record"]["properties"]["schema_version"] == {"const": "1.9.2"}
    assert SCHEMA["$ref"] == "#/$defs/record"


def test_device_type_enum_is_the_twelve_types_in_order():
    """`device_type` enumera los doce tipos en el orden del contrato (no alfabético)."""
    assert tuple(SCHEMA["$defs"]["vuln_sentinel"]["properties"]["device_type"]["enum"]) == ORDER
    assert len(ORDER) == 12 and len(set(ORDER)) == 12
    # Los ocho de 1.1.0 siguen en su sitio y los nuevos van delante de `unknown`.
    assert tuple(SCHEMA_1_1["$defs"]["vuln_sentinel"]["properties"]["device_type"]["enum"]) == (
        OLD_TYPES
    )
    assert ORDER[:7] == OLD_TYPES[:7]
    assert ORDER[7:11] == NEW_TYPES
    assert ORDER[-1] == "unknown"


# --- Versión menor compatible: 1.1.0 → 1.2.0 ----------------------------------------


def _changed(old: dict, new: dict, path: str = "") -> list[str]:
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


def test_1_2_only_changes_the_device_type_enum_and_its_description():
    """1.2.0 es 1.1.0 más cuatro tipos: nada más cambia (ni obligatorios, ni tipos, ni patrones)."""
    changed = set(_changed(SCHEMA_1_1, SCHEMA))
    expected = {
        "/$id",
        "/title",
        "/$defs/vuln_sentinel/properties/device_type/description",
        "/$defs/vuln_sentinel/properties/device_type/enum",
    }
    assert changed == expected
    # Y lo único que cambia de forma cerrada sigue cerrado.
    for name in ("record", "vuln_sentinel"):
        assert SCHEMA["$defs"][name]["additionalProperties"] is False, name
    assert (
        SCHEMA["$defs"]["record"]["additionalProperties"]
        == (SCHEMA_1_1["$defs"]["record"]["additionalProperties"])
    )


def test_1_2_is_1_1_plus_the_four_new_types():
    """El enum nuevo es el de 1.1.0 más los cuatro, sin perder ningún valor y sin reordenar."""
    old = SCHEMA_1_1["$defs"]["vuln_sentinel"]["properties"]["device_type"]["enum"]
    new = SCHEMA["$defs"]["vuln_sentinel"]["properties"]["device_type"]["enum"]
    assert set(new) - set(old) == set(NEW_TYPES)
    assert set(old) <= set(new)
    assert [t for t in new if t in old] == old  # el orden de los antiguos no se toca
    # `device_type_counts` es del documento del día: este esquema no lo tiene ni lo gana.
    assert "device_type_counts" not in json.dumps(SCHEMA_1_1)
    assert "device_type_counts" not in json.dumps(SCHEMA)


def test_device_type_is_still_optional():
    """`device_type` es opcional: no entra en `required` de `vuln_sentinel` ni del registro."""
    assert "device_type" not in SCHEMA["$defs"]["vuln_sentinel"]["required"]
    assert (
        SCHEMA["$defs"]["vuln_sentinel"]["required"]
        == (SCHEMA_1_1["$defs"]["vuln_sentinel"]["required"])
    )
    assert SCHEMA["$defs"]["record"]["required"] == SCHEMA_1_1["$defs"]["record"]["required"]


# --- Registros 1.2.0 ----------------------------------------------------------------


@pytest.mark.parametrize("kind", ORDER)
def test_record_with_each_of_the_twelve_types_validates(kind):
    """Un registro con cualquier tipo (también los cuatro nuevos) valida."""
    doc = minimum_record(kind)
    VALIDATOR.validate(doc)
    assert doc["database_specific"]["vuln_sentinel"]["device_type"] == kind


def test_record_without_device_type_validates():
    """Sin `device_type` el registro valida igual: el campo es opcional."""
    doc = minimum_record(None)
    assert "device_type" not in doc["database_specific"]["vuln_sentinel"]
    VALIDATOR.validate(doc)


def test_four_new_types():
    """Los cuatro tipos nuevos se aceptan uno a uno, y cada uno añade exactamente un valor."""
    for kind in NEW_TYPES:
        doc = minimum_record(kind)
        assert not device_type_errors(doc), kind
        VALIDATOR.validate(doc)


@pytest.mark.parametrize(
    "bad", ["webapp", "iot", "iot-ot", "operating_system", "toaster", "OS", ""]
)
def test_invalid_device_type_is_rejected(bad):
    """Un tipo fuera de la taxonomía (o mal escrito) no es válido."""
    doc = minimum_record(bad)
    found = device_type_errors(doc)
    assert found, f"{bad!r} valida como device_type"
    assert set(found[0].validator_value) == set(ORDER)


def test_non_string_device_type_is_rejected():
    """`device_type` es cadena: un número, nulo o lista no valen."""
    for bad in (1, None, ["os"], {"type": "os"}):
        doc = minimum_record()
        doc["database_specific"]["vuln_sentinel"]["device_type"] = bad
        found = [e for e in errors(doc) if list(e.absolute_path)[-1:] == ["device_type"]]
        assert found, f"{bad!r} valida como device_type"


# --- El documento antiguo ya firmado sigue validando --------------------------------


def test_old_1_1_keeps_its_eight_types_and_rejects_the_new():
    """El esquema 1.1.0 no se toca: sigue con sus ocho tipos y rechaza los cuatro nuevos."""
    reader = jsonschema.Draft202012Validator(SCHEMA_1_1)
    assert SCHEMA_1_1["$id"] == "urn:vuln-sentinel:schema:feed:1.1.0"
    assert tuple(SCHEMA_1_1["$defs"]["vuln_sentinel"]["properties"]["device_type"]["enum"]) == (
        OLD_TYPES
    )
    for kind in NEW_TYPES:
        assert not reader.is_valid(minimum_record(kind)), kind
        # Con un tipo antiguo el mismo registro sí es un 1.1.0 válido.
        assert reader.is_valid(minimum_record("endpoint")), kind


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0"])
def test_old_record_keeps_its_version_and_validates(version):
    """Un registro ya firmado con un tipo antiguo sigue validando con su esquema, sin tocarlo."""
    schema = SCHEMA_1_0 if version == "1.0.0" else SCHEMA_1_1
    reader = jsonschema.Draft202012Validator(schema)
    doc = minimum_record("router")
    reader.validate(doc)
    assert doc["schema_version"] == "1.9.2"
    assert doc["database_specific"]["vuln_sentinel"]["device_type"] == "router"
    # El registro emitido tal cual tampoco es válido con 1.2.0 si lleva un tipo inventado.
    broken = copy.deepcopy(doc)
    broken["database_specific"]["vuln_sentinel"]["device_type"] = "iot"
    assert not reader.is_valid(broken)


def test_1_2_schema_accepts_every_record_the_old_schemas_accepted():
    """Lo antiguo ya firmado sigue validando: todo 1.1.0 válido con tipo antiguo lo es en 1.2.0."""
    reader_1_1 = jsonschema.Draft202012Validator(SCHEMA_1_1)
    reader_1_2 = jsonschema.Draft202012Validator(SCHEMA)
    for kind in OLD_TYPES:
        doc = minimum_record(kind)
        assert reader_1_1.is_valid(doc), kind
        assert reader_1_2.is_valid(doc), kind
