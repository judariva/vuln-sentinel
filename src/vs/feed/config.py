"""Configuración del feed (ADR-0016, ADR-0019).

Los hosts y el `kid` salen de la configuración de marca (`config/brand.*.yaml` o las variables del
pipeline), nunca del código. Aquí solo hay valores por defecto que no son hosts.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml

# Contrato §6: `device_type` se amplía de 8 a 12 tipos como versión menor compatible
# (`schema/feed-1.2.0.json`). Un documento ya firmado con 1.0.0 o 1.1.0 sigue validando con su
# esquema y su firma: la versión nueva solo la llevan los documentos nuevos.
FEED_SCHEMA_VERSION = "1.2.0"  # cabecera X-VS-Schema y schema/feed-1.2.0.json
# VS-API-4: `alerts/latest.json` 1.1.0, cambio compatible (schema/alerts-latest-1.1.0.json,
# docs/feed/alerts-latest-1.x.md). La cabecera X-VS-Schema sigue siendo la del feed.
# Contrato §6: 1.2.0 amplía `device_type` a 12 tipos (schema/alerts-latest-1.2.0.json).
ALERTS_LATEST_SCHEMA_VERSION = "1.2.0"
# VS-API-5: índice de cambios 1.1.0 (`types[]` por entrada), cambio compatible
# (schema/changes-1.1.0.json, docs/feed/changes-1.x.md). Una hora sellada solo con entradas
# anteriores sigue en 1.0.0, con sus bytes y su firma de entonces.
CHANGES_SCHEMA_VERSION = "1.1.0"
OSV_SCHEMA_VERSION = "1.9.2"  # ADR-0007
DEFAULT_RETENTION_DAYS = 30  # ADR-0019, punto 4
DEFAULT_PAGE_LIMIT = 1000  # ADR-0019, punto 2
MAX_PAGE_LIMIT = 5000
HEAD_TTL_SECONDS = 60  # ADR-0019, punto 3


class FeedConfigError(ValueError):
    """La configuración del feed no es válida."""


@dataclass(frozen=True)
class FeedConfig:
    """Lo que el feed necesita saber de la instancia.

    `api_base` es la URL pública de la API (`feed.issuer` en la configuración de marca); de ella
    salen los enlaces absolutos, como el del snapshot en un `410`.

    `key_id` (VS-BRAND-1) es opcional. Sin él, el `kid` de la firma es la huella RFC 7638 de la
    clave, calculada en tiempo de ejecución. Con él, en producción tiene que coincidir con esa
    huella o el arranque falla (`Settings.signer`); fuera de producción es la etiqueta fija de las
    pruebas y del desarrollo. `legacy_key_ids` son `kid` anteriores **de la misma clave**: el JWKS
    los publica como alias para que lo ya firmado con ellos siga verificando.
    """

    api_base: str
    key_id: str | None
    legacy_key_ids: tuple[str, ...] = ()
    retention_days: int = DEFAULT_RETENTION_DAYS
    page_limit: int = DEFAULT_PAGE_LIMIT
    max_page_limit: int = MAX_PAGE_LIMIT
    # Datos CC-BY-SA en origen (OSV de Ubuntu y Alpine): fuera del feed hasta la revisión legal
    # (ADR-0020). Cambiarlo es decisión de Juan.
    include_share_alike: bool = False

    def __post_init__(self) -> None:
        parts = urlsplit(self.api_base)
        if parts.scheme != "https" or not parts.netloc or parts.query or parts.fragment:
            raise FeedConfigError(f"api_base debe ser una URL https sin query: {self.api_base!r}")
        object.__setattr__(self, "api_base", self.api_base.rstrip("/"))
        if self.key_id is not None and not self.key_id.strip():
            raise FeedConfigError("key_id vacío")
        legacy = tuple(self.legacy_key_ids)
        if any(not isinstance(k, str) or not k.strip() for k in legacy):
            raise FeedConfigError("legacy_key_ids con un kid vacío")
        if len(set(legacy)) != len(legacy) or (self.key_id is not None and self.key_id in legacy):
            raise FeedConfigError("legacy_key_ids repetidos o iguales a key_id")
        object.__setattr__(self, "legacy_key_ids", legacy)
        if self.retention_days < 1:
            raise FeedConfigError("retention_days debe ser positivo")
        if not 1 <= self.page_limit <= self.max_page_limit:
            raise FeedConfigError("page_limit fuera de rango")

    def url(self, path: str) -> str:
        if not path.startswith("/"):
            raise ValueError(f"ruta relativa: {path!r}")
        return self.api_base + path

    @property
    def host(self) -> str:
        return (urlsplit(self.api_base).hostname or "").lower()


# Nombres reservados para ejemplos y pruebas (RFC 2606 y RFC 6761), por etiquetas y no como hosts:
# `example` bajo estos TLD, y estos TLD enteros. Una marca con el emisor en uno de ellos es de
# ejemplo: en producción no arranca (VS-BRAND-1).
EXAMPLE_LABEL = "example"
EXAMPLE_LABEL_TLDS = ("org", "com", "net")
EXAMPLE_TLDS = ("example", "test", "invalid", "localhost")


def is_example_host(host: str) -> bool:
    labels = host.lower().rstrip(".").split(".")
    if labels[-1] in EXAMPLE_TLDS:
        return True
    return len(labels) >= 2 and labels[-2] == EXAMPLE_LABEL and labels[-1] in EXAMPLE_LABEL_TLDS


def parse_feed_config(brand: Mapping[str, Any], **overrides: Any) -> FeedConfig:
    try:
        feed = brand["feed"]
        key_id = feed.get("key_id")
        legacy = feed.get("legacy_key_ids") or ()
        if key_id is not None and not isinstance(key_id, str):
            raise FeedConfigError("feed.key_id no es una cadena")
        if isinstance(legacy, str) or not isinstance(legacy, list | tuple):
            raise FeedConfigError("feed.legacy_key_ids tiene que ser una lista")
        return FeedConfig(
            api_base=feed["issuer"], key_id=key_id, legacy_key_ids=tuple(legacy), **overrides
        )
    except (KeyError, TypeError, AttributeError) as exc:
        raise FeedConfigError(f"configuración de marca sin 'feed.issuer': {exc}") from exc


def load_feed_config(path: str | Path, **overrides: Any) -> FeedConfig:
    with Path(path).open(encoding="utf-8") as fh:
        return parse_feed_config(yaml.safe_load(fh), **overrides)
