"""Contrato §6 · ejemplo de consumo del documento del día 1.3.0 por tipo de equipo.

Lo que se prueba:

1. el documento de ejemplo (`examples/flow-consumer/flow-1.3.0.json`) valida con el esquema
   `schema/today-flow-1.3.0.json` y con un lector que ignora lo que no conoce (la compatibilidad
   hacia atrás de la enmienda 1.3.0);
2. sus sumas cuadran y dan el resultado esperado que publica el README;
3. `consumer.py` da exactamente lo que el README dice que da, y se niega con código 1 cuando un
   documento no cuadra.

Autónomo: solo lee ficheros, no importa `vs` ni toca la base de datos.
"""

from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import jsonschema

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples" / "flow-consumer"
READER = EXAMPLE / "consumer.py"
DOC = EXAMPLE / "flow-1.3.0.json"
README = (EXAMPLE / "README.md").read_text(encoding="utf-8")


def _load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


SCHEMA = _load(ROOT / "schema" / "today-flow-1.3.0.json")
DOCUMENTO = _load(DOC)

# Los doce tipos, en el orden del contrato: los ocho de 1.2.0 y los cuatro nuevos delante de
# `unknown` (ESPEC punto 1).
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
OLD_TYPES = (
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
    "unknown",
)


def run(*args: str) -> subprocess.CompletedProcess[str]:
    cmd = [sys.executable, str(READER), *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=False)  # noqa: S603


def test_example_validates_with_1_3_schema() -> None:
    """El ejemplo es un documento 1.3.0 completo y válido."""
    jsonschema.Draft202012Validator(SCHEMA).validate(DOCUMENTO)
    assert DOCUMENTO["schema_version"] == "1.3.0"
    assert DOCUMENTO["kind"] == "today-flow"


def test_example_carries_the_twelve_types_in_order() -> None:
    """`device_type_counts` lleva los doce, en el orden de la taxonomía y sin claves de más."""
    counts = DOCUMENTO["device_type_counts"]
    assert list(counts) == list(ORDER)
    assert SCHEMA["$defs"]["device_type"]["enum"] == list(ORDER)
    assert set(SCHEMA["properties"]["device_type_counts"]["required"]) == set(ORDER)
    assert {c["device_type"] for c in DOCUMENTO["cves"]} <= set(ORDER)


def test_example_sums_are_the_ones_the_readme_promises() -> None:
    """La suma y el resultado esperado del README: 10 revisadas, 6 alertas, 10 por todo."""
    counts = DOCUMENTO["counts"]
    assert sum(DOCUMENTO["device_type_counts"].values()) == 10 == counts["ingested"]
    assert sum(DOCUMENTO["discard_counts"].values()) == 10 == counts["ingested"]
    assert sum(counts[nivel] for nivel in ("A", "B", "C", "none")) == 10
    assert DOCUMENTO["discard_counts"]["alerted"] == 6 == counts["A"] + counts["B"] + counts["C"]
    # Y la tabla del README dice esas mismas cifras.
    assert (
        "| `device_type_counts` suma | 1+1+1+0+1+1+0+1+1+1+1+1 = **10** = `counts.ingested` |"
        in README
    )
    assert "| `discard_counts.alerted` | **6** = 3+2+1 |" in README


def test_an_old_reader_still_reads_the_1_3_document() -> None:
    """La compatibilidad de la enmienda: un lector de 1.2.0 (ignora lo nuevo) lee el 1.3.0 tal cual.

    Es la misma proyección que usa `tests/test_today_flow.py` para 1.0.0 y 1.1.0: fuera los campos
    que no conocía, y el 1.2.0 tiene que validar. Nada de lo que había cambia de tipo.
    """
    viejo = copy.deepcopy(DOCUMENTO)
    viejo["schema_version"] = "1.2.0"
    viejo["device_type_counts"] = {
        t: n for t, n in viejo["device_type_counts"].items() if t in OLD_TYPES
    }
    # Un lector de 1.2.0 no conoce los cuatro tipos nuevos; en la lista solo mira los que entiende.
    for cve in viejo["cves"]:
        if cve["device_type"] not in OLD_TYPES:
            cve["device_type"] = "unknown"
    jsonschema.Draft202012Validator(_load(ROOT / "schema" / "today-flow-1.2.0.json")).validate(
        viejo
    )
    assert set(viejo["device_type_counts"]) == set(OLD_TYPES)
    assert sum(viejo["device_type_counts"].values()) == 6  # los cuatro tipos nuevos valen 0


def test_example_output_is_the_one_in_the_readme() -> None:
    """Lo que pinta `consumer.py` es literalmente el bloque del README (suma y esperado)."""
    salida = run(str(DOC))
    assert salida.returncode == 0, salida.stderr
    bloque = README.split("```text\n", 1)[1].split("```", 1)[0]
    assert salida.stdout == bloque
    assert "Documento del día 1.3.0: 10 CVE revisadas, 6 alertas." in salida.stdout
    assert "  unknown            1  10,0 %" in salida.stdout


def test_example_json_summary_sums_to_ingested() -> None:
    """El resumen en JSON: los doce tipos, la suma y las alertas por tipo."""
    salida = run("--json", str(DOC))
    assert salida.returncode == 0, salida.stderr
    resumen = json.loads(salida.stdout)
    assert list(resumen["device_type_counts"]) == list(ORDER)
    assert sum(resumen["device_type_counts"].values()) == resumen["ingested"] == 10
    assert resumen["alerted"] == 6
    alertas = resumen["alerts_by_device_type"]
    assert sum(sum(por_nivel.values()) for por_nivel in alertas.values()) == 6
    assert alertas["library"] == {"A": 1, "B": 0, "C": 0}


def test_a_document_that_does_not_sum_is_refused(tmp_path: Path) -> None:
    """Si `device_type_counts` no suma `counts.ingested`, no se pinta nada y sale 1."""
    roto = copy.deepcopy(DOCUMENTO)
    roto["device_type_counts"]["unknown"] += 1
    path = tmp_path / "roto.json"
    path.write_text(json.dumps(roto), encoding="utf-8")
    salida = run(str(path))
    assert salida.returncode == 1
    assert "cuadra" not in salida.stdout
    assert "`device_type_counts` suma 11" in salida.stderr
