"""¿Cuántas CVE reales quedan en `device_type = unknown` con `config/device-types.yaml`? (VS-API-3)

Lee registros CVE 5 (`CVE-*.json`, uno por fichero) de un directorio y los clasifica de dos formas:

- `names` (la medición de WINTERMUTE): todos los fabricantes, productos y CPE de `affected`, sin la
  categoría del producto expuesto. Es la cota superior de `unknown`.
- `production`: como lo hacen `vs.store._day_product` y `vs.feed.today` con lo que guarda
  `vs.sources.cvelistv5`: el fabricante y el producto del primer `affected` (el producto, o si
  falta su `packageName`), el primer CPE de cada `affected` y la categoría de
  `producto_expuesto` con `config/exposed-products.yaml`.

Y mide aparte las CVE que casan con un producto expuesto (`producto_expuesto`, la función de las
reglas): su `unknown` en producción y con las reglas solas (sin la tabla `categories`).

`library_candidates` cuenta las `unknown` de producción que parecen «aplicación o librería» de un
ecosistema: algún `affected` con `packageURL` o `collectionURL`, o un CPE con `target_sw` de
ecosistema. Es la cifra para decidir si falta ese tipo (no está en la taxonomía).

Uso:
    uv run python scripts/measure_device_types.py <dir_cache> [--out salida.json]

No escribe nada salvo `--out`. Determinista: mismo directorio, misma salida.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from vs.feed.devices import DeviceTypes, load_device_types, normalize_name
from vs.rules.lists import ProductRef, RuleLists, load_lists, producto_expuesto

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config"
ECOSYSTEM_TARGET_SW = frozenset(
    {
        "node.js",
        "nodejs",
        "python",
        "ruby",
        "rust",
        "go",
        "golang",
        "java",
        "php",
        ".net",
        "wordpress",
        "drupal",
        "joomla",
        "joomla!",
        "magento",
        "jenkins",
    }
)


def _pct(part: int, total: int) -> float:
    return round(100 * part / total, 1) if total else 0.0


def _affected(rec: Mapping[str, Any]) -> list[dict[str, Any]]:
    cna = (rec.get("containers") or {}).get("cna") or {}
    return [a for a in cna.get("affected") or [] if isinstance(a, dict)]


def production_inputs(
    affected: list[dict[str, Any]],
) -> tuple[str | None, str | None, list[ProductRef], tuple[str, ...]]:
    """(fabricante, producto, referencias para `producto_expuesto`, CPE) como en producción."""
    first = affected[0] if affected else {}
    v_vendor = first.get("vendor")
    v_product = first.get("product") or first.get("packageName")
    prods = [
        (
            a.get("vendor"),
            a.get("product") or a.get("packageName"),
            (a.get("cpes") or [None])[0],
            a.get("packageURL"),
        )
        for a in affected
    ]
    vendor = v_vendor or next((p[0] for p in prods if p[0]), None)
    product = v_product or next((p[1] for p in prods if p[1]), None)
    refs = [ProductRef(v_vendor, v_product)] + [ProductRef(*p) for p in prods]
    cpes = tuple(dict.fromkeys(p[2] for p in prods if isinstance(p[2], str) and p[2]))
    return vendor, product, refs, cpes


def _is_library(affected: list[dict[str, Any]]) -> bool:
    for a in affected:
        if a.get("packageURL") or a.get("collectionURL"):
            return True
        for c in a.get("cpes") or []:
            parts = str(c).lower().split(":")
            if len(parts) > 10 and parts[10] in ECOSYSTEM_TARGET_SW:
                return True
    return False


def measure(cache: Path, devices: DeviceTypes, lists: RuleLists) -> dict[str, Any]:
    rules_only = DeviceTypes(categories={}, rules=devices.rules, version=devices.version)
    names_c: Counter[str] = Counter()
    prod_c: Counter[str] = Counter()
    exp_prod: Counter[str] = Counter()
    exp_rules: Counter[str] = Counter()
    unk_vendor: Counter[str] = Counter()
    unk_pair: Counter[str] = Counter()
    library = 0
    n = skipped = 0
    for path in sorted(cache.glob("CVE-*.json")):
        rec = json.loads(path.read_text(encoding="utf-8"))
        if (rec.get("cveMetadata") or {}).get("state") == "REJECTED" or "_error" in rec:
            skipped += 1
            continue
        n += 1
        aff = _affected(rec)
        all_cpes = [c for a in aff for c in a.get("cpes") or []]
        names_c[
            devices.classify(
                None, [a.get("vendor") for a in aff], [a.get("product") for a in aff], all_cpes
            )
        ] += 1

        vendor, product, refs, cpes = production_inputs(aff)
        found = producto_expuesto(refs, lists)
        category = found.category if found else None
        t = devices.classify(category, [vendor], [product], cpes)
        prod_c[t] += 1
        if found is not None:
            exp_prod[t] += 1
            exp_rules[rules_only.classify(None, [vendor], [product], cpes)] += 1
        if t == "unknown":
            v = normalize_name(vendor) or "(sin fabricante)"
            unk_vendor[v] += 1
            unk_pair[f"{v} / {normalize_name(product) or '(sin producto)'}"] += 1
            library += _is_library(aff)

    def table(c: Counter[str], total: int) -> dict[str, list[float]]:
        return {k: [v, _pct(v, total)] for k, v in _ranked(c)}

    n_exp = sum(exp_prod.values())
    return {
        "cve_evaluated": n,
        "cve_skipped": skipped,
        "names": {"unknown_pct": _pct(names_c["unknown"], n), "by_type": table(names_c, n)},
        "production": {"unknown_pct": _pct(prod_c["unknown"], n), "by_type": table(prod_c, n)},
        "exposed": {
            "cve": n_exp,
            "unknown_pct_production": _pct(exp_prod["unknown"], n_exp),
            "unknown_pct_rules_only": _pct(exp_rules["unknown"], n_exp),
            "by_type_rules_only": table(exp_rules, n_exp),
        },
        "library_candidates": {
            "cve": library,
            "pct_of_all": _pct(library, n),
            "pct_of_unknown": _pct(library, prod_c["unknown"]),
        },
        "unknown_top_vendors": _ranked(unk_vendor)[:60],
        "unknown_top_pairs": _ranked(unk_pair)[:80],
    }


def _ranked(c: Counter[str]) -> list[tuple[str, int]]:
    """De más a menos y, a igualdad, por nombre: la salida no depende del orden de lectura."""
    return sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("cache", type=Path, help="directorio con CVE-*.json (registros CVE 5)")
    ap.add_argument("--out", type=Path, help="fichero JSON con el resultado completo")
    ap.add_argument("--config", type=Path, default=CONFIG, help="directorio de config/")
    args = ap.parse_args(argv)
    if not args.cache.is_dir():
        print(f"no existe el directorio {args.cache}", file=sys.stderr)
        return 2
    devices = load_device_types(args.config / "device-types.yaml")
    lists = load_lists(
        args.config / "exposed-products.yaml", args.config / "trusted-exploit-authors.yaml"
    )
    out = measure(args.cache, devices, lists)
    if args.out:
        args.out.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    summary = {k: out[k] for k in ("cve_evaluated", "cve_skipped", "library_candidates")}
    summary["names_unknown_pct"] = out["names"]["unknown_pct"]
    summary["production_unknown_pct"] = out["production"]["unknown_pct"]
    summary["exposed"] = {k: v for k, v in out["exposed"].items() if k != "by_type_rules_only"}
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
