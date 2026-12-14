"""Lo que alimenta la página de referencia del portal (VS-DOCREF-1).

La página se genera en el build desde `schema/` (`web/scripts/api-reference.mjs`). Aquí se comprueba
lo que necesita Python: que el build lee el OpenAPI igual que PyYAML, que los ejemplos son
lo que responde la API de verdad, que hay uno por ruta y que las imágenes llevan `schema/` al build.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

from scripts.gen_api_examples import OUT, build

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "schema" / "openapi.yaml"
BUILD = ROOT / "web" / "scripts" / "api-reference.mjs"
DOCKERFILES = (ROOT / "Dockerfile", ROOT / "infra" / "compose" / "Dockerfile")


def node(*args: str) -> subprocess.CompletedProcess[str]:
    exe = shutil.which("node")
    assert exe, "hace falta node: lo que lee el build del portal se comprueba con él"
    cmd = [exe, str(BUILD), *args]  # ejecutable resuelto y argumentos del propio test
    return subprocess.run(cmd, capture_output=True, text=True, check=False)  # noqa: S603


#: La dependencia del build. Sin ella (el job `test` de la CI no instala el portal) no hay build
#: que comparar: el job `web` lo ejecuta después de `npm ci` (`.github/workflows/ci.yml`).
YAML_PKG = ROOT / "web" / "node_modules" / "yaml" / "package.json"


@pytest.mark.skipif(
    not YAML_PKG.exists() and not os.environ.get("VS_WEB_DEPS"),
    reason="sin web/node_modules: lo ejecuta el job web (con VS_WEB_DEPS no se salta)",
)
def test_the_build_reads_the_spec_like_pyyaml():
    """El build lee el OpenAPI con la dependencia `yaml` (VS-DOCREF-2): lo mismo que PyYAML."""
    out = node("--spec")
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == yaml.safe_load(SPEC.read_text(encoding="utf-8"))


def shape(example: dict[str, Any]) -> Any:
    """Sin lo que cambia en cada ejecución: firmas y claves salen de una clave recién generada."""
    body = example["body"]
    if example["contentType"] == "application/jose":
        assert re.fullmatch(r"[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+", body), body
        body = "<jws>"
    elif isinstance(body, dict) and "keys" in body:
        body = {"keys": [sorted(k) for k in body["keys"]]}
    return {**example, "body": body}


def test_examples_are_what_the_api_answers():
    saved = json.loads(OUT.read_text(encoding="utf-8"))
    fresh = build()
    hint = "regenera con: uv run python -m scripts.gen_api_examples"
    assert sorted(saved) == sorted(fresh), hint
    for op, example in fresh.items():
        assert shape(saved[op]) == shape(example), f"{op}: {hint}"


def test_every_operation_has_an_example():
    spec = yaml.safe_load(SPEC.read_text(encoding="utf-8"))
    ops = {item["get"]["operationId"] for item in spec["paths"].values()}
    assert set(json.loads(OUT.read_text(encoding="utf-8"))) == ops


def test_images_give_the_portal_build_the_schemas():
    """La etapa web construye en /web: `../schema` es /schema."""
    for dockerfile in DOCKERFILES:
        lines = [ln.strip() for ln in dockerfile.read_text(encoding="utf-8").splitlines()]
        assert lines.index("COPY schema /schema") < lines.index("RUN npm run build"), dockerfile
