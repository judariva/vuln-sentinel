"""Salud de cada fuente a partir de sus ejecuciones (`source_run`), para el latido y el feed.

De cada fuente interesa su estado actual (el de la última ejecución) y **desde cuándo** está así:
la regla «una fuente en UNKNOWN más de 2 h» (PLAN §11) mide la racha, no una ejecución suelta.

- `since` es el inicio de la primera ejecución de la racha final con el mismo estado.
- `last_ok_at` es el final de la última ejecución `ok` (None si nunca la hubo).
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from vs.feed.osv import ts
from vs.sources.run import RunStatus, SourceRunResult

# Ejecuciones que se leen para calcular la racha (`vs.store.recent_runs` añade la última de cada
# fuente aunque sea anterior). Muy por encima de la regla de 2 h.
HEALTH_WINDOW = timedelta(days=2)


@dataclass(frozen=True)
class SourceHealth:
    source: str
    status: RunStatus
    since: datetime
    last_ok_at: datetime | None = None

    def __post_init__(self) -> None:
        if not self.source:
            raise ValueError("fuente sin nombre")
        if self.since.tzinfo is None:
            raise ValueError("since sin zona horaria")

    @property
    def unknown(self) -> bool:
        # `partial` (lectura parada a medias) no es «sin novedades»: se declara como UNKNOWN.
        return self.status is not RunStatus.OK

    def to_json(self) -> dict[str, Any]:
        """Entrada de `sources` en el índice «head» del feed (`schema/feed-1.1.0.json`)."""
        return {"name": self.source, "status": self.status.value, "since": ts(self.since)}


def source_health(
    runs: Iterable[SourceRunResult],
    *,
    expected: Iterable[str] = (),
    now: datetime | None = None,
) -> list[SourceHealth]:
    """Estado actual de cada fuente, ordenado por nombre.

    Los productores del feed y del latido pasan el inventario y el reloj: una fuente sin ejecución o
    sin un OK dentro de la ventana es UNKNOWN. Los argumentos opcionales conservan el cálculo sobre
    un historial acotado para los consumidores que no representan un inventario completo.
    """
    expected = tuple(expected)
    if expected and now is None:
        raise ValueError("now es obligatorio al pasar el inventario esperado")
    by_source: dict[str, list[SourceRunResult]] = {}
    for run in runs:
        by_source.setdefault(run.source, []).append(run)
    out = []
    for source in sorted(by_source.keys() | set(expected)):
        history = sorted(by_source.get(source, []), key=lambda r: (r.started_at, r.finished_at))
        if not history:
            if now is None:  # Solo puede ocurrir si `expected` está vacío y `runs` no.
                raise ValueError("now es obligatorio para una fuente sin ejecuciones")
            out.append(SourceHealth(source, RunStatus.UNKNOWN, now))
            continue
        last = history[-1]
        since = last.started_at
        for run in reversed(history):
            if run.status is not last.status:
                break
            since = run.started_at
        oks = [r.finished_at for r in history if r.status is RunStatus.OK]
        last_ok = max(oks) if oks else None
        status = last.status
        if now is not None and (last_ok is None or last_ok < now - HEALTH_WINDOW):
            status = RunStatus.UNKNOWN
        out.append(SourceHealth(source, status, since, last_ok))
    return out


def unknown_sources(health: Iterable[SourceHealth]) -> list[SourceHealth]:
    return [h for h in health if h.unknown]


__all__ = ["HEALTH_WINDOW", "SourceHealth", "source_health", "unknown_sources"]
