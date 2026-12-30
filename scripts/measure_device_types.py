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

También admite un catálogo JSON de KEV o un .jsonl con un producto por línea
(vendor, product, cpes, purl, categoría opcional `category`, peso `n` y origen `de`).
Cuenta el peso por tipo y origen. Muestra hasta tres ejemplos por tipo, ordenados por
peso y, en caso de empate, por fabricante, producto y motivo.

Uso:
    uv run python scripts/measure_device_types.py <directorio_o_fichero> [--out salida.json]

No escribe nada salvo `--out`. Determinista: misma entrada, misma salida.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

from vs.feed.devices import DEVICE_TYPES, DeviceTypes, load_device_types, normalize_name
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
    samples = defaultdict(Counter)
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
        items = [
            dict(
                vendor=a.get("vendor"),
                product=a.get("product") or a.get("packageName"),
                cpes=a.get("cpes"),
                purls=a.get("packageURL"),
            )
            for a in aff
        ]
        names_type, _ = devices.classify(None, items=items, explain=True)
        names_c[names_type] += 1

        vendor, product, refs, cpes = production_inputs(aff)
        found = producto_expuesto(refs, lists)
        category = found.category if found else None
        item = dict(vendor=vendor, product=product, cpes=cpes, category=category)
        t, reason = devices.classify(None, items=[item], explain=True)
        prod_c[t] += 1
        samples[t][vendor or "", product or "", reason] += 1
        if found is not None:
            exp_prod[t] += 1
            rule_type, _ = devices.classify(None, items=[dict(item, category=None)], explain=True)
            exp_rules[rule_type] += 1
        if t == "unknown":
            v = normalize_name(vendor) or "(sin fabricante)"
            unk_vendor[v] += 1
            unk_pair[f"{v} / {normalize_name(product) or '(sin producto)'}"] += 1
            library += _is_library(aff)

    def table(c: Counter[str], total: int) -> dict[str, list[float]]:
        return {k: [v, _pct(v, total)] for k, v in _ranked(c)}

    n_exp = sum(exp_prod.values())
    return {
        "by_type": _breakdown(samples),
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


def _rows(path: Path) -> Iterator[dict[str, Any]]:
    with path.open(encoding="utf-8") as stream:
        if path.suffix.lower() == ".jsonl":
            for line_no, line in enumerate(stream, 1):
                if line.strip():
                    row = json.loads(line)
                    if not isinstance(row, dict):
                        raise ValueError(f"línea {line_no}: se esperaba un objeto")
                    yield row
        else:
            catalog = json.load(stream)
            if not isinstance(catalog, dict) or not isinstance(
                catalog.get("vulnerabilities"), list
            ):
                raise ValueError("el catálogo KEV debe contener una lista vulnerabilities")
            for row in catalog["vulnerabilities"]:
                yield {
                    "vendor": row.get("vendorProject"),
                    "product": row.get("product"),
                    "de": "kev",
                }


def _examples(counts: Counter[tuple[str, str, str]]) -> list[dict[str, Any]]:
    return [
        {"vendor": v, "product": p, "reason": r, "n": n}
        for (v, p, r), n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:3]
    ]


def _breakdown(samples: dict[str, Counter]) -> dict[str, Any]:
    return {
        kind: {"count": samples[kind].total(), "examples": _examples(samples[kind])}
        for kind in DEVICE_TYPES
    }


def measure_file(path: Path, devices: DeviceTypes, lists: RuleLists) -> dict[str, Any]:
    samples = defaultdict(Counter)
    groups = defaultdict(Counter)
    for row in _rows(path):
        vendor, product = row.get("vendor"), row.get("product")
        cpes, purl = row.get("cpes") or [], row.get("purl")
        if isinstance(cpes, str):
            cpes = [cpes]
        category = row.get("category")
        if not category:
            refs = [ProductRef(vendor, product, purl=purl), *(ProductRef(cpe=c) for c in cpes)]
            exposed = producto_expuesto(refs, lists)
            category = exposed.category if exposed else None
        item = dict(
            vendor=vendor,
            product=product,
            cpes=cpes,
            purls=[purl],
            category=category,
            collection=row.get("col"),
            cwes=row.get("cwe") or [],
        )
        kind, reason = devices.classify(None, items=[item], explain=True)
        n = row.get("n", 1)
        if type(n) is not int or n < 0:
            raise ValueError("n debe ser un entero no negativo")
        if n:
            groups[row.get("de") or "unspecified"][kind] += n
            samples[kind][vendor or "", product or "", reason] += n

    return {
        "cve_evaluated": sum(group.total() for group in groups.values()),
        "by_type": _breakdown(samples),
        "by_de": {
            name: {kind: group[kind] for kind in DEVICE_TYPES}
            for name, group in sorted(groups.items())
        },
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "cache", type=Path, help="directorio CVE 5, catálogo JSON KEV o productos .jsonl"
    )
    ap.add_argument("--out", type=Path, help="fichero JSON con el resultado completo")
    ap.add_argument("--config", type=Path, default=CONFIG, help="directorio de config/")
    args = ap.parse_args(argv)
    if not (args.cache.is_dir() or args.cache.is_file()):
        print(f"no existe la entrada {args.cache}", file=sys.stderr)
        return 2
    devices = load_device_types(args.config / "device-types.yaml")
    lists = load_lists(
        args.config / "exposed-products.yaml", args.config / "trusted-exploit-authors.yaml"
    )
    if args.cache.is_dir():
        out = measure(args.cache, devices, lists)
        summary = {
            k: out[k] for k in ("cve_evaluated", "cve_skipped", "library_candidates", "by_type")
        }
        summary["names_unknown_pct"] = out["names"]["unknown_pct"]
        summary["production_unknown_pct"] = out["production"]["unknown_pct"]
        summary["exposed"] = {k: v for k, v in out["exposed"].items() if k != "by_type_rules_only"}
    else:
        try:
            out = measure_file(args.cache, devices, lists)
        except ValueError as exc:
            print(f"{args.cache}: {exc}", file=sys.stderr)
            return 2
        summary = out
    if args.out:
        args.out.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
