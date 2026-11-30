"""Barrido de VS-RULES-2: alertas cuya última evaluación de reglas dio `none` (solo lectura).

Una A puede tener su última evaluación en `none` por dos motivos muy distintos:

- `kept`: la evaluación no era elegible (CVE antigua y ninguna señal nueva sube su nivel), y las
  reglas siguen dando A. Es lo normal tras un PoC, un EPSS o una actualización de cvelistV5.
- `below`: las reglas, con todo lo visto, dan menos que lo publicado. El nivel no baja solo; esto
  es lo que hay que revisar.
- `unknown`: la fila es anterior a la migración 0004 y no guarda `computed_level`.

Uso (con la URL de la base de datos en el entorno, `VS_DATABASE_URL` o Entra):
    uv run python scripts/audit_inherited_levels.py [--levels A,B,C]

Solo hace un SELECT. Imprime JSON: recuentos por tipo y la lista.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter

from sqlalchemy.orm import Session

from vs.store import connect, inherited_levels


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--levels", default="A", help="niveles publicados a barrer (A,B,C)")
    args = parser.parse_args()
    levels = [x.strip() for x in args.levels.split(",") if x.strip()]
    engine = connect()
    try:
        with Session(engine) as session:
            found = inherited_levels(session, levels)
    finally:
        engine.dispose()
    out = {
        "levels": levels,
        "total": len(found),
        "by_kind": dict(sorted(Counter(f.kind for f in found).items())),
        "items": [
            {
                "cve_id": f.cve_id,
                "level": f.level,
                "kind": f.kind,
                "eligible": f.eligible,
                "computed_level": f.computed_level,
                "evaluated_at": f.evaluated_at.isoformat(),
            }
            for f in found
        ],
    }
    print(json.dumps(out, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
