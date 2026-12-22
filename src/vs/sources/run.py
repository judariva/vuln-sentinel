"""Ejecución de un conector: una fila de `source_run` por ejecución y fail-closed (PLAN §4).

Reglas:
- Cualquier fallo (timeout, HTTP 5xx, JSON roto, lectura incompleta, error del conector) da
  `unknown` y **ningún registro**: no se guarda media ejecución como si fuera completa.
  Excepción: un conector que para a propósito (`connector.incomplete`) y declara hasta dónde leyó
  todo (`data_as_of`) da `partial`: guarda lo leído y el cursor no pasa de esa marca.
- Si la fuente no dice de cuándo es su dato, o es más viejo que el umbral, también `unknown`.
  Nunca se publica «sin novedades» por una fuente caída o parada.
- Carga inicial (ADR-0012): si la fuente aún no tiene `baseline_completed_at`, todos los registros
  salen con `baseline = true`, y solo una ejecución `ok` la da por terminada.
- `observed_at` lo sella aquí el ejecutor, con la hora de la ejecución.
- Memoria acotada: los registros se sellan según llegan y se guardan comprimidos por bloques
  (`RecordSpool`). Fail-closed no cambia: hasta leer la fuente entera no se devuelve ninguno.
"""

from __future__ import annotations

import pickle
import zlib
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any, overload

from vs.sources.base import Connector, Record
from vs.sources.http import SourceIncomplete, SourceStale

MAX_ERROR_LEN = 500
FUTURE_TOLERANCE = timedelta(minutes=10)
SPOOL_CHUNK = 5000


class RunStatus(StrEnum):
    """Valores del ENUM `run_status` del modelo."""

    OK = "ok"
    # Lectura parada a medias (presupuesto de tiempo, límite de uso): se guardan los hechos leídos y
    # el cursor avanza solo hasta donde se leyó todo. Para el feed y el latido cuenta como UNKNOWN.
    PARTIAL = "partial"
    UNKNOWN = "unknown"


class RecordSpool(Sequence[Record]):
    """Secuencia de registros que solo tiene un bloque sin comprimir a la vez.

    EPSS son más de 430.000 registros: como objetos ocupan cientos de MB; comprimidos, unos pocos.
    Se recorre las veces que haga falta. Las ejecuciones pequeñas (menos de un bloque) no se
    comprimen. El pickle no sale de este proceso: nunca se lee uno de fuera.
    """

    def __init__(self, chunk: int = SPOOL_CHUNK) -> None:
        self._chunk = chunk
        self._packed: list[bytes] = []
        self._tail: list[Record] = []

    def append(self, record: Record) -> None:
        self._tail.append(record)
        if len(self._tail) >= self._chunk:
            self._packed.append(zlib.compress(pickle.dumps(self._tail, protocol=5), level=1))
            self._tail = []

    @staticmethod
    def _unpack(packed: bytes) -> list[Record]:
        return pickle.loads(zlib.decompress(packed))  # noqa: S301 - escrito por `append`

    def __len__(self) -> int:
        return len(self._packed) * self._chunk + len(self._tail)

    def __iter__(self) -> Iterator[Record]:
        for packed in self._packed:
            yield from self._unpack(packed)
        yield from self._tail

    @overload
    def __getitem__(self, index: int) -> Record: ...
    @overload
    def __getitem__(self, index: slice) -> Sequence[Record]: ...
    def __getitem__(self, index: int | slice) -> Record | Sequence[Record]:
        if isinstance(index, slice):
            return [self[i] for i in range(*index.indices(len(self)))]
        i = index + len(self) if index < 0 else index
        if not 0 <= i < len(self):
            raise IndexError(index)
        n, pos = divmod(i, self._chunk)
        return (self._unpack(self._packed[n]) if n < len(self._packed) else self._tail)[pos]


@dataclass(frozen=True)
class SourceRunResult:
    source: str
    started_at: datetime
    finished_at: datetime
    status: RunStatus
    items_seen: int = 0
    items_new: int = 0
    error: str | None = None
    last_item_published_at: datetime | None = None
    data_as_of: datetime | None = None
    baseline: bool = False
    # True si esta ejecución cierra la carga inicial: quien guarda fija
    # `source.baseline_completed_at = finished_at`.
    baseline_completed: bool = False
    records: Sequence[Record] = ()
    stats: dict[str, int] = field(default_factory=dict)

    def to_row(self) -> dict[str, Any]:
        """Fila de `source_run`."""
        return {
            "source": self.source,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "status": self.status.value,
            "items_seen": self.items_seen,
            "items_new": self.items_new,
            "error": self.error,
            "last_item_published_at": self.last_item_published_at,
            "data_as_of": self.data_as_of,
        }


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _error_text(exc: BaseException) -> str:
    text = f"{type(exc).__name__}: {exc}"
    return text[:MAX_ERROR_LEN]


def run_source(
    connector: Connector,
    *,
    since: datetime | None = None,
    baseline_completed_at: datetime | None = None,
    seen: Callable[[Record], bool] | None = None,
    clock: Callable[[], datetime] = _utcnow,
) -> SourceRunResult:
    """Ejecuta el conector una vez y devuelve la fila de `source_run` con sus registros.

    `since` es el cursor (lo último leído en una ejecución `ok`); `seen` dice si un registro ya
    estaba guardado, para contar `items_new`.
    """
    started = clock()
    baseline = baseline_completed_at is None
    connector.since = since
    connector.data_as_of = None
    connector.stats = {}
    connector.incomplete = None

    def failed(exc: BaseException) -> SourceRunResult:
        return SourceRunResult(
            source=connector.name,
            started_at=started,
            finished_at=clock(),
            status=RunStatus.UNKNOWN,
            error=_error_text(exc),
            data_as_of=connector.data_as_of,
            baseline=baseline,
            stats=dict(connector.stats),
        )

    records = RecordSpool()
    items_new = 0
    last_published: datetime | None = None
    try:
        for raw in connector.records():
            record = replace(raw, observed_at=started, baseline=baseline)
            at = record.source_published_at
            if at is not None and (last_published is None or at > last_published):
                last_published = at
            if seen is None or not seen(record):
                items_new += 1
            records.append(record)
        as_of = connector.data_as_of
        if as_of is None:
            raise SourceStale("la fuente no indica la fecha de su dato")
        incomplete = connector.incomplete
        threshold = connector.threshold()
        if incomplete is None and threshold is not None and started - as_of > threshold:
            raise SourceStale(f"dato del {as_of.isoformat()}, más viejo que el umbral {threshold}")
        if as_of - started > FUTURE_TOLERANCE:
            raise SourceStale(
                f"dato del {as_of.isoformat()}, más allá de la tolerancia futura {FUTURE_TOLERANCE}"
            )
    except Exception as exc:  # fail-closed: cualquier fallo es UNKNOWN
        return failed(exc)

    incomplete = connector.incomplete
    return SourceRunResult(
        source=connector.name,
        started_at=started,
        finished_at=clock(),
        status=RunStatus.PARTIAL if incomplete else RunStatus.OK,
        error=_error_text(SourceIncomplete(incomplete)) if incomplete else None,
        items_seen=len(records),
        items_new=items_new,
        last_item_published_at=last_published,
        data_as_of=as_of,
        baseline=baseline,
        baseline_completed=baseline and not incomplete,
        records=records if len(records) else (),
        stats=dict(connector.stats),
    )
