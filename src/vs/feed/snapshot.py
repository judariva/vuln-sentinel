"""Snapshot «índice» del feed `all` (enmienda de ADR-0019 §5, VS-SNAPSHOT-2).

    /v1/feed/all/snapshot/{AAAA-MM-DD}.zip      (+ `.jws`)

El snapshot del día D es un zip con **un solo fichero**, `manifest.json`: la lista de los registros
publicados al cierre de D (`id`, `modified`, `level` y el `sha256` de sus bytes), sin los registros.
Un cliente atrasado baja el índice, pide cada `/v1/vulns/{id}.json` que le falte o haya cambiado y
repite el índice de cambios desde `cursor`. El zip completo (los registros) sigue previsto con J-9.

- **Determinista**: el mismo contenido da los mismos bytes (orden por `id`, JSON canónico, fecha
  del zip fija al cierre del día, atributos fijos). Por eso la firma (ES256, que no es
  determinista) va **fuera** del zip, en `.zip.jws`, como el resto del feed (ADR-0008).
- La genera el job de publicación en la primera ejecución tras la medianoche UTC (ADR-0026: la API
  no tiene la clave) y la deja en `feed_signature` con su cuerpo. La API la lee bajo demanda: no
  entra en lo que `DbFeed` carga en memoria.
- Retención: `RETENTION_DAYS` días.

Contrato: `docs/feed/snapshot-1.x.md`; esquema: `schema/snapshot-index-1.0.0.json`.
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from vs.feed.changes import encode_cursor
from vs.feed.osv import ID_RE, canonical_bytes, ts
from vs.rules.levels import Level

SNAPSHOT_SCHEMA_VERSION = "1.0.0"
PREFIX = "/v1/feed/all/snapshot/"
PATH_RE = re.compile(r"/v1/feed/all/snapshot/(\d{4}-\d{2}-\d{2})\.zip")
ZIP = "application/zip"
MANIFEST = "manifest.json"
# Siete días: el enlace del 410 apunta al último que existe, así que basta con uno; los otros seis
# cubren un publicador parado unos días sin que el enlace deje de llevar a algo. Cada uno ocupa
# ~56 bytes por registro comprimido (medido en `docs/feed/snapshot-1.x.md`).
RETENTION_DAYS = 7
_SHA_RE = re.compile(r"[0-9a-f]{64}")


def snapshot_path(day: date) -> str:
    return f"{PREFIX}{day.isoformat()}.zip"


def path_day(path: str) -> date | None:
    """El día de una ruta de snapshot; None si la ruta no es de un snapshot."""
    m = PATH_RE.fullmatch(path)
    return date.fromisoformat(m.group(1)) if m else None


def day_end(day: date) -> datetime:
    """Cierre del día UTC: la medianoche siguiente."""
    return datetime.combine(day, time(0), tzinfo=UTC) + timedelta(days=1)


def expires_at(day: date) -> datetime:
    """Cuándo caduca el snapshot de `day`. Es el `expires_at` de su fila en `feed_signature`."""
    return day_end(day) + timedelta(days=RETENTION_DAYS)


def is_live(day: date, now: datetime) -> bool:
    """¿Se sirve y se enlaza el snapshot de `day` en `now`?

    La API lo decide sola, con la misma regla con la que publish lo borra (`expires_at <= now`):
    si publish se para, la API no sirve uno caducado; si lo borró, la API tampoco lo enlaza.
    """
    return now < expires_at(day)


@dataclass(frozen=True)
class IndexRow:
    """Un registro publicado al cierre: lo que hay en `feed_record` sin el cuerpo."""

    id: str
    modified: datetime
    level: Level
    sha256: str

    def __post_init__(self) -> None:
        if not ID_RE.fullmatch(self.id):
            raise ValueError(f"id no válido: {self.id!r}")
        if self.modified.tzinfo is None:
            raise ValueError("modified sin zona horaria")
        if not _SHA_RE.fullmatch(self.sha256):
            raise ValueError(f"sha256 no válido en {self.id}")

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "modified": ts(self.modified),
            "level": self.level.label,
            "sha256": self.sha256,
        }


def build_manifest(day: date, rows: Iterable[IndexRow]) -> dict[str, Any]:
    """Manifiesto del día con `rows` tal cual, ordenadas por `id`.

    Qué entra lo decide quien congela (`vs.jobs.publish.closing_day`): todo lo publicado por las
    ejecuciones que empezaron antes del cierre. No se recorta por `modified`: una ejecución que
    empieza justo antes de la medianoche da a sus últimos registros un `modified` unos
    microsegundos posterior (`modified` crece 1 µs por registro), y siguen siendo del día cerrado.

    `cursor` es la clave `(modified, id)` del registro más reciente del índice: lo que se pide al
    índice de cambios (`since`) para seguir desde el snapshot. None si el índice está vacío.
    """
    end = day_end(day)
    kept = sorted(rows, key=lambda r: r.id)
    ids = [r.id for r in kept]
    if len(ids) != len(set(ids)):
        raise ValueError("ids repetidos en el índice")
    last = max(kept, key=lambda r: (r.modified, r.id), default=None)
    return {
        "schema_version": SNAPSHOT_SCHEMA_VERSION,
        "kind": "snapshot_index",
        "feed": "all",
        "day": day.isoformat(),
        "closed_at": ts(end),
        "cursor": encode_cursor(last.modified, last.id) if last else None,
        "count": len(kept),
        "records": [r.to_json() for r in kept],
    }


def pack(manifest: dict[str, Any]) -> bytes:
    """Zip determinista con `manifest.json` (JSON canónico). Mismo manifiesto, mismos bytes."""
    day = date.fromisoformat(manifest["day"])
    info = zipfile.ZipInfo(MANIFEST, date_time=(day.year, day.month, day.day, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3  # Unix, en cualquier plataforma
    info.external_attr = 0o100644 << 16
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(info, canonical_bytes(manifest), compresslevel=9)
    return buf.getvalue()


def unpack(body: bytes) -> dict[str, Any]:
    """El manifiesto de un snapshot. Exige que el zip lleve solo `manifest.json`."""
    with zipfile.ZipFile(io.BytesIO(body)) as zf:
        names = zf.namelist()
        if names != [MANIFEST]:
            raise ValueError(f"el snapshot debe llevar solo {MANIFEST}: {names}")
        return json.loads(zf.read(MANIFEST))


__all__ = [
    "MANIFEST",
    "PREFIX",
    "RETENTION_DAYS",
    "SNAPSHOT_SCHEMA_VERSION",
    "ZIP",
    "IndexRow",
    "build_manifest",
    "day_end",
    "expires_at",
    "is_live",
    "pack",
    "path_day",
    "snapshot_path",
    "unpack",
]
