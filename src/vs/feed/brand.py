"""Marca real de una instancia, generada desde su origen público (VS-BRAND-1, ADR-0016).

    python -m vs.feed.brand --origin https://<host> --legacy-kid <kid> --out config/brand.yaml

Los hosts reales no se versionan (regla 8, ADR-0016): `config/brand.yaml` lo escribe el build de la
imagen (`images.yml`) con el origen que ya tiene el pipeline (`VS_FEED_BASE_URL`), y está en
`.gitignore`. El portal y la API van en el mismo origen, así que de él salen los hosts, el emisor
del feed y la URL de cada alerta en el portal (`/alertas/{alert_id}`, `web/src/routes.ts`).

No lleva `feed.key_id`: el `kid` es la huella RFC 7638 de la clave de firma, calculada en tiempo de
ejecución. `--legacy-kid` añade un `kid` anterior de la misma clave, que el JWKS sigue publicando
como alias para lo ya firmado con él.

Solo biblioteca estándar: se ejecuta en el runner antes del build, sin instalar el proyecto. El
YAML se escribe a mano con escalares entre comillas dobles (cadenas JSON, que YAML acepta tal cual).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

DEFAULT_PRODUCT_NAME = "vuln-sentinel"
# Ruta de la ficha de una alerta en el portal: `PATHS.detail` de web/src/routes.ts (lo comprueba
# un test) más el ID de la alerta.
ALERT_PATH_TEMPLATE = "/alertas/{alert_id}"
# Mismos nombres reservados que `vs.feed.config.is_example_host` (se repiten aquí para no importar
# el paquete, que necesita sus dependencias; un test comprueba que coinciden).
_EXAMPLE_LABEL = "example"
_EXAMPLE_LABEL_TLDS = ("org", "com", "net")
_EXAMPLE_TLDS = ("example", "test", "invalid", "localhost")


def _is_example_host(host: str) -> bool:
    labels = host.lower().rstrip(".").split(".")
    if labels[-1] in _EXAMPLE_TLDS:
        return True
    return len(labels) >= 2 and labels[-2] == _EXAMPLE_LABEL and labels[-1] in _EXAMPLE_LABEL_TLDS


class BrandError(ValueError):
    """El origen o los `kid` no valen para una marca real."""


def _origin(raw: str) -> tuple[str, str]:
    """`https://host` sin ruta, query, fragmento, credenciales ni puerto → (origen, host)."""
    parts = urlsplit(raw.strip())
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host:
        raise BrandError("el origen tiene que ser una URL https con host")
    if parts.path not in ("", "/") or parts.query or parts.fragment:
        raise BrandError("el origen no puede llevar ruta, query ni fragmento")
    if parts.username or parts.password or parts.port is not None:
        raise BrandError("el origen no puede llevar credenciales ni puerto")
    if _is_example_host(host):
        raise BrandError("el origen está en un dominio de ejemplo: no es una marca real")
    return f"https://{host}", host


def build_brand(
    origin: str, legacy_kids: list[str] | None = None, product_name: str = DEFAULT_PRODUCT_NAME
) -> dict:
    base, host = _origin(origin)
    kids = [k.strip() for k in legacy_kids or []]
    if any(not k for k in kids) or len(set(kids)) != len(kids):
        raise BrandError("--legacy-kid vacío o repetido")
    if not product_name.strip():
        raise BrandError("product_name vacío")
    feed: dict = {"issuer": base}
    if kids:
        feed["legacy_key_ids"] = kids
    return {
        "product_name": product_name.strip(),
        "hosts": {"front": host, "api": host},
        "feed": feed,
        "social": {"alert_url_template": base + ALERT_PATH_TEMPLATE},
    }


def _q(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def render(brand: dict) -> str:
    feed = brand["feed"]
    lines = [
        "# Marca real (VS-BRAND-1), generada por `vs.feed.brand` en el build de la imagen.",
        "# No se versiona (ADR-0016, regla 8). Sin feed.key_id: el kid es la huella de la clave.",
        f"product_name: {_q(brand['product_name'])}",
        "hosts:",
        f"  front: {_q(brand['hosts']['front'])}",
        f"  api: {_q(brand['hosts']['api'])}",
        "feed:",
        f"  issuer: {_q(feed['issuer'])}",
    ]
    if feed.get("legacy_key_ids"):
        lines.append("  legacy_key_ids:")
        lines += [f"    - {_q(k)}" for k in feed["legacy_key_ids"]]
    lines += ["social:", f"  alert_url_template: {_q(brand['social']['alert_url_template'])}"]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m vs.feed.brand", description=__doc__.split("\n")[0])
    p.add_argument("--origin", required=True, help="origen público https del portal y la API")
    p.add_argument("--legacy-kid", action="append", default=[], dest="legacy_kids")
    p.add_argument("--product-name", default=DEFAULT_PRODUCT_NAME)
    p.add_argument("--out", required=True, type=Path)
    args = p.parse_args(argv)
    try:
        text = render(build_brand(args.origin, args.legacy_kids, args.product_name))
    except BrandError as exc:
        # Sin el valor: el origen viene de un secreto del pipeline.
        print(f"marca no válida: {exc}", file=sys.stderr)
        return 2
    args.out.write_text(text, encoding="utf-8")
    print(f"marca escrita en {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
