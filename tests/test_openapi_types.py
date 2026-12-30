"""El esquema anunciado en cada respuesta acepta los documentos de su versión, sin red."""

import pytest
import yaml

from tests.test_openapi import SPEC_PATH, body_validator
from tests.test_schema_feed12 import minimum_record
from tests.test_schema_flow13 import document_with_cve
from tests.test_schema_latest12 import minimum_document as alerts_document

TODAY = "/v1/today/flow.json"
DAY = "/v1/days/{day}/flow.json"
RECORD = "/v1/vulns/{id}.json"
ALERTS = "/v1/feed/alerts/latest.json"


@pytest.fixture(scope="module")
def spec():
    return yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))


def response_schema(spec, path):
    response = spec["paths"][path]["get"]["responses"]["200"]
    return response["content"]["application/json"]["schema"]


@pytest.mark.parametrize("kind", ["web_app", "library", "iot_ot", "os"])
@pytest.mark.parametrize(
    ("path", "example"),
    [
        (TODAY, document_with_cve),
        (DAY, document_with_cve),
        (RECORD, minimum_record),
        (ALERTS, alerts_document),
    ],
)
def test_new_types_through_openapi(spec, path, example, kind):
    body_validator(spec, response_schema(spec, path)).validate(example(kind))


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0", "1.2.0"])
@pytest.mark.parametrize("path", [TODAY, DAY])
def test_flow_still_accepts_original_version(spec, path, version):
    body_validator(spec, response_schema(spec, path)).validate(document_with_cve("router", version))


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0"])
def test_latest_still_accepts_original_version(spec, version):
    doc = alerts_document("router")
    doc.update(schema_version=version, alerts=[])
    body_validator(spec, response_schema(spec, ALERTS)).validate(doc)


def test_changes_still_points_to_its_own_versions(spec):
    changes = "/v1/feed/{feed}/changes"
    assert response_schema(spec, changes) == {"$ref": "changes-1.1.0.json"}
    assert {item["$ref"] for item in response_schema(spec, changes + "/{hour}.json")["oneOf"]} == {
        "changes-1.1.0.json",
        "feed-1.0.0.json#/$defs/changes_page",
    }
