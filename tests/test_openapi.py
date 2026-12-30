"""`schema/openapi.yaml` describe la API pública tal como es (VS-OPENAPI-1).

- CA-1: las rutas públicas de `src/vs/api/app.py` y las del fichero son las mismas, ni una de más
  ni de menos, y todas solo `GET`. Una ruta nueva sin documentar hace fallar el test.
- CA-2: el fichero valida contra el metaesquema oficial de OpenAPI 3.1 (con `jsonschema`, sin
  dependencia nueva) y cada `$ref` apunta a algo que existe en `schema/*.json` o en el propio
  fichero. Además, las respuestas reales de la API casan con lo descrito: código, tipo, cabeceras
  y cuerpo validado contra el esquema referenciado.
- CA-3: se sirve como fichero estático en `/schema/openapi.yaml`, con los esquemas al lado, sin
  chocar con la API ni con las rutas del portal.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

from tests.test_api import DAY, NOW, make_app, public_paths
from vs.api.serve import is_api_path, mount_portal
from vs.feed.config import FEED_SCHEMA_VERSION

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_DIR = ROOT / "schema"
SPEC_PATH = SCHEMA_DIR / "openapi.yaml"
OAS_META = ROOT / "tests" / "fixtures" / "openapi" / "oas-3.1-schema-2022-10-07.json"
ROUTES_TS = ROOT / "web" / "src" / "routes.ts"
DOCKERFILES = (ROOT / "Dockerfile", ROOT / "infra" / "compose" / "Dockerfile")

#: Ruta en la que el portal sirve el fichero (la imagen copia `schema/` a `web/dist/schema/`).
SERVED_PATH = "/schema/openapi.yaml"
STATIC_COPY = "COPY schema ./web/dist/schema"

#: Rutas de `app.py` que no son de la API pública, con el motivo. Si desaparecen de `app.py`, el
#: test lo dice: así esta lista no se queda vieja.
NOT_PUBLIC = {
    "/healthz": "sonda de Container Apps; `include_in_schema=False` en app.py",
    "/admin": "administración: exige el JWT de Access",
    "/admin/{}": "administración: exige el JWT de Access",
}

#: Cabeceras que forman parte del contrato: si una respuesta las lleva, tienen que estar descritas.
CONTRACT_HEADERS = ("etag", "cache-control", "x-vs-schema")

BASE_URI = "file:///schema/"
METHODS = {"get", "put", "post", "delete", "options", "head", "patch", "trace"}


# -- utilidades ------------------------------------------------------------------------------------


@pytest.fixture(scope="module")
def spec() -> dict[str, Any]:
    return yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))


def template(path: str) -> str:
    """`/v1/vulns/{ident}.json` y `/v1/vulns/{id}.json` → `/v1/vulns/{}.json`."""
    return re.sub(r"\{[^}]+\}", "{}", path)


def app_routes(app) -> dict[str, set[str]]:
    """Rutas de la aplicación con sus métodos (las que añade FastAPI, como `/docs`, no salen)."""
    out: dict[str, set[str]] = {}
    for r in app.routes:
        if isinstance(r, APIRoute):
            out.setdefault(template(r.path), set()).update(m.lower() for m in r.methods)
    return out


def public_app_routes(app) -> dict[str, set[str]]:
    return {p: m for p, m in app_routes(app).items() if p not in NOT_PUBLIC}


def spec_routes(spec: dict[str, Any]) -> dict[str, set[str]]:
    return {template(p): set(item) & METHODS for p, item in spec["paths"].items()}


def route_diff(app, spec: dict[str, Any]) -> tuple[set[str], set[str]]:
    """(rutas de app.py sin documentar, rutas documentadas que app.py no tiene)."""
    real, doc = set(public_app_routes(app)), set(spec_routes(spec))
    return real - doc, doc - real


def pointer(doc: Any, ref: str) -> Any:
    """Resuelve un JSON Pointer (`/a/b~1c`) dentro de `doc`; KeyError si no existe."""
    node = doc
    for raw in ref.lstrip("/").split("/") if ref.strip("/") else []:
        key = raw.replace("~1", "/").replace("~0", "~")
        node = node[int(key)] if isinstance(node, list) else node[key]
    return node


def deref(spec: dict[str, Any], node: Any) -> Any:
    """Sigue los `$ref` internos (`#/components/...`) del propio fichero."""
    while isinstance(node, dict) and str(node.get("$ref", "")).startswith("#/"):
        node = pointer(spec, node["$ref"][1:])
    return node


def inline_refs(spec: dict[str, Any], node: Any) -> Any:
    """Copia de un esquema con los `$ref` internos sustituidos; los externos se dejan."""
    if isinstance(node, dict):
        if str(node.get("$ref", "")).startswith("#/"):
            return inline_refs(spec, deref(spec, node))
        return {k: inline_refs(spec, v) for k, v in node.items()}
    if isinstance(node, list):
        return [inline_refs(spec, v) for v in node]
    return node


def all_refs(node: Any) -> list[str]:
    if isinstance(node, dict):
        out = [node["$ref"]] if isinstance(node.get("$ref"), str) else []
        return out + [r for v in node.values() for r in all_refs(v)]
    if isinstance(node, list):
        return [r for v in node for r in all_refs(v)]
    return []


def schema_registry() -> Registry:
    """Los esquemas de `schema/` por su nombre relativo (como los resuelve un cliente del fichero
    servido) y por su `$id`."""
    pairs = []
    for f in SCHEMA_DIR.glob("*.json"):
        doc = json.loads(f.read_text(encoding="utf-8"))
        res = Resource.from_contents(doc, default_specification=DRAFT202012)
        pairs += [(BASE_URI + f.name, res), (doc["$id"], res)]
    return Registry().with_resources(pairs)


def body_validator(spec: dict[str, Any], schema: dict[str, Any]) -> Draft202012Validator:
    wrapped = {"$id": BASE_URI + "_respuesta.json", **inline_refs(spec, schema)}
    return Draft202012Validator(wrapped, registry=schema_registry())


# -- CA-1: rutas -----------------------------------------------------------------------------------


def test_every_public_route_is_described_and_nothing_else(spec):
    client, _ = make_app()
    missing, extra = route_diff(client.app, spec)
    assert not missing, f"rutas de app.py sin describir en schema/openapi.yaml: {sorted(missing)}"
    assert not extra, f"rutas descritas que app.py no tiene: {sorted(extra)}"


def test_public_routes_are_get_only_in_app_and_spec(spec):
    client, _ = make_app()
    for path, methods in public_app_routes(client.app).items():
        assert methods <= {"get", "head"}, (path, methods)
    for path, methods in spec_routes(spec).items():
        assert methods == {"get"}, (path, methods)


def test_not_public_list_matches_app(spec):
    client, _ = make_app()
    routes = app_routes(client.app)
    assert set(NOT_PUBLIC) <= set(routes), "NOT_PUBLIC cita rutas que ya no están en app.py"
    assert not set(NOT_PUBLIC) & set(spec_routes(spec))


def test_a_new_route_without_description_fails(spec):
    client, _ = make_app()

    @client.app.get("/v1/ruta-nueva.json")
    def nueva():  # pragma: no cover - solo cuenta que exista
        return {}

    missing, _ = route_diff(client.app, spec)
    assert missing == {"/v1/ruta-nueva.json"}


def test_version_is_the_feed_contract(spec):
    assert spec["openapi"].startswith("3.1.")
    assert spec["info"]["version"] == FEED_SCHEMA_VERSION
    assert deref(spec, {"$ref": "#/components/headers/XVSSchema"})["schema"]["const"] == (
        FEED_SCHEMA_VERSION
    )


# -- CA-2: validez y referencias -------------------------------------------------------------------


def test_validates_against_openapi_3_1_metaschema(spec):
    meta = json.loads(OAS_META.read_text(encoding="utf-8"))
    errors = sorted(Draft202012Validator(meta).iter_errors(spec), key=lambda e: list(e.path))
    assert not errors, "\n".join(f"{list(e.path)}: {e.message}" for e in errors[:10])


def test_inline_schemas_are_valid_json_schema(spec):
    for schema in spec["components"]["schemas"].values():
        Draft202012Validator.check_schema(schema)


def test_every_ref_resolves(spec):
    for ref in all_refs(spec):
        target, _, frag = ref.partition("#")
        if target:
            # Sin duplicar esquemas: los cuerpos apuntan a los ficheros de schema/.
            assert "/" not in target, ref
            doc = json.loads((SCHEMA_DIR / target).read_text(encoding="utf-8"))
        else:
            doc = spec
        try:
            pointer(doc, frag)
        except KeyError, IndexError, ValueError:
            pytest.fail(f"$ref sin destino: {ref}")


def test_bodies_reference_every_versioned_document_schema(spec):
    targets = {r.partition("#")[0] for r in all_refs(spec)} - {""}
    expected = {
        "changes-1.1.0.json",
        "feed-1.0.0.json",  # horas selladas anteriores a 1.1.0
        "feed-1.2.0.json",
        "alerts-latest-1.1.0.json",  # firmadas antes de 1.2.0: se sirven sin tocar
        "alerts-latest-1.2.0.json",
        "today-flow-1.0.0.json",  # días firmados antes de cada versión
        "today-flow-1.1.0.json",
        "today-flow-1.2.0.json",
        "today-flow-1.3.0.json",
    }
    assert targets == expected


def test_path_parameters_match_templates(spec):
    for path, item in spec["paths"].items():
        named = set(re.findall(r"\{([^}]+)\}", path))
        for method in set(item) & METHODS:
            params = [deref(spec, p) for p in item[method].get("parameters", [])]
            in_path = {p["name"] for p in params if p["in"] == "path"}
            assert in_path == named, (path, in_path, named)


# -- CA-2: la API real responde lo que se describe ------------------------------------------------


def operation_for(spec: dict[str, Any], url: str) -> tuple[str, dict[str, Any]]:
    path = url.partition("?")[0]
    hits = []
    for tpl, item in spec["paths"].items():
        rx = "^" + re.sub(r"\\\{[^}]+\\\}", "[^/]+", re.escape(tpl)) + "$"
        if re.match(rx, path):
            hits.append((tpl.count("{"), tpl, item["get"]))
    assert hits, f"ninguna operación describe {path}"
    hits.sort(key=lambda h: h[0])  # la ruta literal gana a la plantilla
    assert len(hits) == 1 or hits[0][0] < hits[1][0], f"{path} casa con varias: {hits}"
    return hits[0][1], hits[0][2]


def check_response(spec: dict[str, Any], url: str, resp) -> None:
    _, op = operation_for(spec, url)
    code = str(resp.status_code)
    assert code in op["responses"], f"{url}: {code} no está descrito ({sorted(op['responses'])})"
    described = deref(spec, op["responses"][code])
    headers = {k.lower(): deref(spec, v) for k, v in described.get("headers", {}).items()}
    # Las cabeceras de contrato que salen tienen que estar descritas, y no al revés solo.
    for name in CONTRACT_HEADERS:
        if name in resp.headers:
            assert name in headers, f"{url} {code}: sale {name} y no está descrita"
    for name, header in headers.items():
        if name not in resp.headers:
            assert not header.get("required"), f"{url} {code}: falta la cabecera {name}"
            continue
        errs = list(body_validator(spec, header["schema"]).iter_errors(resp.headers[name]))
        assert not errs, f"{url} {code} {name}={resp.headers[name]!r}: {errs[0].message}"
    assert resp.headers["x-content-type-options"] == "nosniff", url
    content = described.get("content")
    if not content:
        assert resp.content == b"", f"{url} {code}: se describe sin cuerpo"
        return
    media = resp.headers["content-type"].split(";")[0]
    assert media in content, f"{url} {code}: {media} no está descrito ({sorted(content)})"
    payload = json.loads(resp.content) if media == "application/json" else resp.text
    errs = list(body_validator(spec, content[media]["schema"]).iter_errors(payload))
    assert not errs, f"{url} {code}: {errs[0].message} en {list(errs[0].absolute_path)}"


@pytest.fixture(scope="module")
def api():
    return make_app()


def test_public_documents_match_the_description(spec, api):
    client, pub = api
    for url in public_paths(pub):
        resp = client.get(url)
        assert resp.status_code == 200, url
        check_response(spec, url, resp)
        if resp.headers.get("ETag"):
            again = client.get(url, headers={"If-None-Match": resp.headers["ETag"]})
            assert again.status_code == 304, url
            check_response(spec, url, again)


def test_sealed_hour_matches_the_description(spec, api):
    client, pub = api
    hours = pub.logs["all"].sealed_hours(NOW)
    assert hours, "el montaje no tiene horas selladas"
    for feed in ("all", "alerts"):
        for suffix in (".json", ".json.jws"):
            url = f"/v1/feed/{feed}/changes/{hours[0]}{suffix}"
            resp = client.get(url)
            if feed == "all":
                assert resp.status_code == 200, url
            check_response(spec, url, resp)


ERROR_CASES = [
    ("/v1/feed/otro/changes", 404),
    ("/v1/feed/all/changes?since=no-es-un-cursor", 400),
    ("/v1/feed/all/changes?limit=abc", 400),
    ("/v1/feed/all/changes?limit=0", 400),
    ("/v1/feed/all/changes?since=2099-01-01T00:00:00Z,VS-CVE-2099-0001", 410),
    ("/v1/feed/all/changes.jws?since=no-es-un-cursor", 400),
    ("/v1/feed/all/changes/no-es-una-hora.json", 400),
    ("/v1/feed/all/changes/2099-03-02T10.json", 404),
    ("/v1/feed/all/changes/2099-01-01T00.json", 410),
    ("/v1/feed/all/changes/2099-01-01T00.json.jws", 410),
    ("/v1/vulns/no-es-un-id.json", 404),
    ("/v1/vulns/VS-CVE-2099-999999.json", 404),
    ("/v1/vulns/VS-CVE-2099-999999.json.jws", 404),
    ("/v1/digest/no-es-un-dia.json", 400),
    ("/v1/digest/2099-03-02.json", 404),
    ("/v1/digest/2099-01-01.json", 410),
    ("/v1/digest/2099-01-01.json.jws", 410),
    ("/v1/today/flow.json", 404),
    ("/v1/today/flow.json.jws", 404),
    ("/v1/days/no-es-un-dia/flow.json", 400),
    ("/v1/days/2099-01-01/flow.json", 404),
    ("/v1/days/2099-01-01/flow.json.jws", 404),
    ("/v1/metrics/daily.json?from=ayer", 400),
    ("/v1/metrics/daily.json?from=2099-03-01&to=2099-02-01", 400),
    ("/v1/metrics/daily.json?from=2098-01-01&to=2099-02-01", 400),  # más de 366 días
    ("/v1/metrics/cost.json?from=2096-01&to=2099-02", 400),  # más de 36 meses
    ("/v1/metrics/daily.json?metric=donations.sats", 404),
    ("/v1/metrics/cost.json?from=2099-1", 400),
]


@pytest.mark.parametrize(("url", "status"), ERROR_CASES)
def test_errors_match_the_description(spec, api, url, status):
    client, _ = api
    resp = client.get(url)
    assert resp.status_code == status, (url, resp.text)
    check_response(spec, url, resp)


def test_only_get_405_as_described(spec, api):
    """La descripción dice «solo GET; otro método, 405 con Allow: GET»."""
    assert "`405` con `Allow: GET`" in spec["info"]["description"]
    client, pub = api
    for url in public_paths(pub)[:3]:
        resp = client.post(url)
        assert resp.status_code == 405, url
        assert resp.headers["Allow"] == "GET"
        assert json.loads(resp.content)["error"] == "method_not_allowed"


def test_error_cases_cover_every_described_error_code(spec):
    """Cada código de error descrito (salvo 503, que la API de los tests no da porque firma) sale
    al menos una vez en ERROR_CASES, en alguna operación."""
    described = {
        code
        for item in spec["paths"].values()
        for code in item["get"]["responses"]
        if code.startswith(("4", "5"))
    }
    assert described - {str(s) for _, s in ERROR_CASES} == {"503"}


def test_unsigned_head_is_503_as_described(spec):
    """Sin clave en el origen (la API en Azure), la cabeza del índice no tiene firma: 503."""
    from vs.feed.sign import SigningUnavailable

    client, pub = make_app()

    class NoKey:
        kid = pub.signer.kid

        def sign(self, _data):
            raise SigningUnavailable("sin clave")

        def public_jwk(self):  # pragma: no cover - no se llama
            return pub.signer.public_jwk()

    pub.signer = NoKey()
    url = "/v1/feed/all/changes.jws"
    resp = client.get(url)
    assert resp.status_code == 503
    check_response(spec, url, resp)


def test_keys_without_stored_jwks_nor_key_is_503_as_described(spec):
    """VS-DOCREF-2: sin JWKS guardado por publish y sin clave (la API en Azure antes de la primera
    publicación), `keys.json` da 503 (`app.py`, `keys`; `UnavailableSigner.public_jwk`)."""
    from vs.feed.sign import UnavailableSigner

    client, pub = make_app()
    pub.signer = UnavailableSigner(pub.signer.kid)
    url = "/.well-known/vuln-sentinel/keys.json"
    resp = client.get(url)
    assert resp.status_code == 503
    assert json.loads(resp.content)["error"] == "signing_unavailable"
    check_response(spec, url, resp)


def described_keys(spec: dict[str, Any], schema: dict[str, Any]) -> set[str]:
    return set(deref(spec, schema).get("properties", {}))


def test_cost_with_donations_describes_every_field(spec):
    """VS-DOCREF-2: con las donaciones activas, `cost.json` no saca ningún campo sin describir."""
    client, _pub = make_app(donations=True)
    url = "/v1/metrics/cost.json?from=2099-02&to=2099-03"
    resp = client.get(url)
    assert resp.status_code == 200
    check_response(spec, url, resp)
    cost = deref(spec, spec["components"]["schemas"]["Cost"])
    month = cost["properties"]["months"]["items"]
    body = json.loads(resp.content)
    assert set(body) <= described_keys(spec, cost)
    served = {k for m in body["months"] for k in m}
    assert {"donations_sats", "donations_count", "donations_by_channel"} <= served
    assert served <= described_keys(spec, month), served - described_keys(spec, month)


# -- CA-3: fichero estático ------------------------------------------------------------------------


def test_images_copy_schema_into_the_portal_build():
    for dockerfile in DOCKERFILES:
        lines = [ln.strip() for ln in dockerfile.read_text(encoding="utf-8").splitlines()]
        dist = next(i for i, ln in enumerate(lines) if ln.startswith("COPY --from=web"))
        assert STATIC_COPY in lines[dist + 1 :], f"{dockerfile.name}: falta {STATIC_COPY!r}"


def test_served_path_does_not_collide_with_api_or_portal():
    assert not is_api_path(SERVED_PATH)
    ts = ROUTES_TS.read_text(encoding="utf-8")
    prefixes = re.search(r"API_PREFIXES = \[([^\]]*)\]", ts)
    assert prefixes, "API_PREFIXES no está en routes.ts"
    api = re.findall(r'"(/[^"]*)"', prefixes.group(1))
    assert api and not any(SERVED_PATH.startswith(p) for p in api)
    # Ninguna ruta del portal (es ni en) cae en /schema: el fichero no tapa ninguna pantalla.
    portal = re.findall(r'"(/[^"]*)"', ts)
    assert not [p for p in portal if p == "/schema" or p.startswith("/schema/")]


def test_portal_serves_the_spec_and_its_schemas(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text('<div id="root"></div>', encoding="utf-8")
    shutil.copytree(SCHEMA_DIR, dist / "schema")  # lo mismo que STATIC_COPY en la imagen
    client, _ = make_app()
    mount_portal(client.app, dist)
    client = TestClient(client.app)

    resp = client.get(SERVED_PATH)
    assert resp.status_code == 200
    assert resp.content == SPEC_PATH.read_bytes()
    # Cada $ref externo se resuelve contra la URL servida: /schema/<fichero>.
    spec = yaml.safe_load(resp.content)
    for target in sorted({r.partition("#")[0] for r in all_refs(spec)} - {""}):
        got = client.get(f"/schema/{target}")
        assert got.status_code == 200, target
        assert got.content == (SCHEMA_DIR / target).read_bytes(), target


def test_digest_day_in_public_paths_is_closed():
    # Salvaguarda del montaje: el día del resumen está cerrado (si no, 404 y el test de contrato
    # no comprobaría el 200).
    assert NOW.date().isoformat() > DAY
