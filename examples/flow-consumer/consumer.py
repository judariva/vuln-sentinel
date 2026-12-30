#!/usr/bin/env python3
"""Consumidor de ejemplo de `/v1/today/flow.json` (contrato del documento del día 1.x).

Lee el documento del día ya descargado y lo resume por tipo de equipo: da el recuento de cada uno
de los doce tipos, el reparto del total y las alertas (nivel A, B o C) que son de cada tipo. Sirve
para el plano de equipos: «de lo que se revisó hoy, cuánto es un Linux, cuánto un plugin de
WordPress y cuánto no se sabe».

Uso:
    python examples/flow-consumer/consumer.py examples/flow-consumer/flow-1.3.0.json
    python examples/flow-consumer/consumer.py --json documento.json     # el resumen, en JSON

Reglas del contrato que respeta (ver `docs/feed/today-flow-1.x.md`):

- **La versión manda.** Un `1.3.0` trae los doce tipos; un `1.2.0` o anterior, los ocho de entonces
  (`firewall_vpn`, `router`, `server`, `database`, `endpoint`, `mobile`, `cloud`, `unknown`). Los
  cuatro nuevos (`web_app`, `library`, `iot_ot`, `os`) se dan por 0 en un documento antiguo: no es
  que no haya, es que ese documento no los distingue. Un lector que ignora lo que no conoce sigue
  leyendo un 1.3.0, pero aquí se dice lo que trae cada versión.
- **La suma cuadra.** `device_type_counts` suma `counts.ingested` (todas las CVE revisadas del día,
  aunque `cves[]` vaya recortado con `complete: false`). El recuento de un tipo que falta vale 0, y
  una clave fuera de la taxonomía no se pinta.
- **`unknown` se cuenta, no se oculta.** Es lo que la tabla `config/device-types.yaml` no sitúa.
- **El total de alertas es `discard_counts.alerted`**, no la longitud de `cves[]`: la lista va
  ordenada por nivel y puede ir recortada. El desglose de alertas por tipo sale de las `cves[]` que
  se ven, así que se marca como parcial cuando `complete` es `false`.
- **`device_type` no cambia el nivel.** Solo expone. El nivel sale de las reglas.

Salidas: 0 si el documento se puede leer y las sumas cuadran; 1 si no cuadran o el documento no
tiene la forma esperada (y entonces no se pinta nada); 2 si el uso no es válido.

Este ejemplo no forma parte del proyecto: solo la biblioteca estándar. No toca `vs` ni la base de
datos, así que se puede copiar tal cual a una herramienta del consumidor.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# La taxonomía cerrada, en el orden del contrato (`vs.feed.devices.DEVICE_TYPES`). Copiada a
# propósito: este ejemplo no depende del paquete.
OLD_TYPES = (
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
)
NEW_TYPES = ("web_app", "library", "iot_ot", "os")
DEVICE_TYPES = (*OLD_TYPES, *NEW_TYPES, "unknown")
LEVELS = ("A", "B", "C")  # de más a menos; `none` no es alerta
EXPECTED_OLD = (*OLD_TYPES, "unknown")


class DocumentError(ValueError):
    """El documento no tiene la forma del contrato o sus cifras no cuadran."""


def tipos_de(version: str) -> tuple[str, ...]:
    """Los tipos que trae un documento de esa versión, en el orden de la taxonomía.

    1.3.0 y posteriores: los doce. Antes: los ocho de entonces (los cuatro nuevos valen 0).
    """
    major, minor, *_ = (int(part) for part in str(version).split("."))
    if (major, minor) >= (1, 3):
        return DEVICE_TYPES
    return EXPECTED_OLD


@dataclass(frozen=True)
class Resumen:
    schema_version: str
    ingested: int
    device_type_counts: dict[str, int]
    alerted: int
    alerts_by_device_type: dict[str, dict[str, int]]
    alerts_complete: bool

    def reparto(self, tipo: str) -> float | None:
        """Proporción de un tipo sobre lo revisado. `None` si no hay nada revisado."""
        return self.device_type_counts[tipo] / self.ingested if self.ingested else None


def resumir(doc: dict[str, Any]) -> Resumen:
    """Valida lo imprescindible y devuelve el resumen por tipo de equipo."""
    if not isinstance(doc, dict) or doc.get("kind") != "today-flow":
        raise DocumentError("no es un documento del día (`kind` distinto de `today-flow`)")
    version = doc.get("schema_version")
    if not isinstance(version, str):
        raise DocumentError("sin `schema_version`")
    tipos = tipos_de(version)
    counts = doc.get("counts")
    ingested = counts.get("ingested") if isinstance(counts, dict) else None
    if not isinstance(ingested, int) or isinstance(ingested, bool) or ingested < 0:
        raise DocumentError("`counts.ingested` no es un entero ≥ 0")
    recuento = doc.get("device_type_counts")
    if not isinstance(recuento, dict):
        raise DocumentError("sin `device_type_counts`")
    raros = sorted(set(recuento) - set(tipos))
    if raros:
        raise DocumentError(f"tipos fuera de la taxonomía de {version}: {', '.join(raros)}")
    valores: dict[str, int] = {}
    for tipo in tipos:
        valor = recuento.get(tipo, 0)  # el que falta vale 0
        if not isinstance(valor, int) or isinstance(valor, bool) or valor < 0:
            raise DocumentError(f"`device_type_counts.{tipo}` no es un entero ≥ 0")
        valores[tipo] = valor
    if sum(valores.values()) != ingested:
        raise DocumentError(
            f"`device_type_counts` suma {sum(valores.values())} y `counts.ingested` es {ingested}"
        )
    descartes = doc.get("discard_counts")
    alerted = descartes.get("alerted") if isinstance(descartes, dict) else None
    if not isinstance(alerted, int) or isinstance(alerted, bool) or alerted < 0:
        raise DocumentError("`discard_counts.alerted` no es un entero ≥ 0")
    cves = doc.get("cves")
    if not isinstance(cves, list):
        raise DocumentError("sin lista `cves`")
    alertas: dict[str, dict[str, int]] = {tipo: dict.fromkeys(LEVELS, 0) for tipo in tipos}
    for cve in cves:
        if not isinstance(cve, dict):
            continue
        tipo = cve.get("device_type")
        nivel = cve.get("level_final")
        if tipo in alertas and nivel in LEVELS:
            alertas[tipo][nivel] += 1
    return Resumen(
        schema_version=version,
        ingested=ingested,
        device_type_counts=valores,
        alerted=alerted,
        alerts_by_device_type={t: c for t, c in alertas.items() if any(c.values())},
        alerts_complete=bool(doc.get("complete")),
    )


def como_dict(r: Resumen) -> dict[str, Any]:
    return {
        "schema_version": r.schema_version,
        "ingested": r.ingested,
        "device_type_counts": r.device_type_counts,
        "alerted": r.alerted,
        "alerts_by_device_type": r.alerts_by_device_type,
        "alerts_complete": r.alerts_complete,
    }


def pintar(r: Resumen) -> str:
    lineas = [
        f"Documento del día {r.schema_version}: {r.ingested} CVE revisadas, {r.alerted} alertas.",
        "",
        "Revisadas por tipo:",
    ]
    nuevos = set(NEW_TYPES) if r.schema_version >= "1.3.0" else set()
    for tipo in r.device_type_counts:
        n = r.device_type_counts[tipo]
        parte = (
            "0 %" if r.reparto(tipo) is None else f"{r.reparto(tipo) * 100:.1f} %".replace(".", ",")
        )
        aviso = (
            ""
            if r.schema_version >= "1.3.0" or tipo not in nuevos
            else "  (no lo distingue esta versión)"
        )
        lineas.append(f"  {tipo:<12} {n:>7}  {parte:>6}{aviso}")
    lineas.append(f"  {'total':<12} {sum(r.device_type_counts.values()):>7}")
    lineas += ["", "Alertas (A/B/C) por tipo, de las CVE que trae la lista:"]
    for tipo, por_nivel in r.alerts_by_device_type.items():
        fila = " ".join(f"{nivel}={por_nivel[nivel]}" for nivel in LEVELS)
        lineas.append(f"  {tipo:<12} {fila}")
    if not r.alerts_complete:
        lineas += [
            "",
            "La lista va recortada: el desglose de alertas es parcial. El total no: "
            f"{r.alerted} es `discard_counts.alerted`.",
        ]
    return "\n".join(lineas)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Resumen de flow.json por tipo de equipo.")
    parser.add_argument("documento", type=Path, help="flow.json ya descargado (y verificado)")
    parser.add_argument("--json", action="store_true", help="el resumen en JSON, no en texto")
    args = parser.parse_args(argv)
    try:
        doc = json.loads(args.documento.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"no se puede leer {args.documento.name}: {exc.__class__.__name__}", file=sys.stderr)
        return 2
    try:
        r = resumir(doc)
    except DocumentError as exc:
        print(f"documento no válido: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(como_dict(r), indent=2, ensure_ascii=False) if args.json else pintar(r))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
