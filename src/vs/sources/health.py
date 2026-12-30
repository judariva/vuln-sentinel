"""Salud de cada fuente a partir de sus ejecuciones (`source_run`), para el latido y el feed.

De cada fuente interesa su estado actual (el de la última ejecución) y **desde cuándo** está así:
la regla «una fuente en UNKNOWN más de 2 h» (PLAN §11) mide la racha, no una ejecución suelta.

- `since` es el inicio de la primera ejecución de la racha final con el mismo estado.
- `last_ok_at` es el final de la última ejecución `ok` (None si nunca la hubo).

Una fuente saltada por cadencia o aplazada por presupuesto no es una ejecución: no se inventa
ninguna fila, así que no rompe la racha ni entra en la regla de 2 h. Si el aplazamiento dura más
que su umbral de frescura, la fuente se declara UNKNOWN desde que venció el umbral (no desde que
empezó el aplazamiento): lo último publicado ya no es fresco.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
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


@dataclass(frozen=True)
class Deferred:
    """Fuente aplazada: desde cuándo y a partir de cuándo su dato deja de ser fresco."""

    since: datetime
    threshold: timedelta | None = None

    def __post_init__(self) -> None:
        if self.since.tzinfo is None:
            raise ValueError("aplazamiento sin zona horaria")

    @classmethod
    def parse(cls, raw: Mapping[str, Any], source: str) -> Deferred:
        since = _instant(raw.get("deferred_since"), f"deferred_since de {source}")
        threshold_s = raw.get("threshold_s")
        if threshold_s is None:
            return cls(since, None)
        if isinstance(threshold_s, bool) or not isinstance(threshold_s, int | float):
            raise ValueError(f"threshold_s de {source} no es un número")
        if not math.isfinite(threshold_s) or threshold_s < 0:
            raise ValueError(f"threshold_s de {source} fuera de rango")
        return cls(since, timedelta(seconds=threshold_s))

    def expired_at(self) -> datetime | None:
        """Momento en que vence el umbral de frescura (None si no hay umbral)."""
        return None if self.threshold is None else self.since + self.threshold


def _instant(value: Any, what: str) -> datetime:
    """Instante con zona horaria a partir de un ISO 8601 o de un `datetime`."""
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str) and value.strip():
        try:
            moment = datetime.fromisoformat(value.strip())
        except ValueError as exc:
            raise ValueError(f"{what} no es una fecha ISO 8601") from exc
    else:
        raise ValueError(f"falta {what}")
    if moment.tzinfo is None:
        raise ValueError(f"{what} sin zona horaria")
    return moment.astimezone(UTC)


def _deferred_map(deferred: Mapping[str, Any] | None) -> dict[str, Deferred]:
    if deferred is None:
        return {}
    if not isinstance(deferred, Mapping):
        raise ValueError("el mapa de aplazamientos no es un mapa")
    out: dict[str, Deferred] = {}
    for source, raw in deferred.items():
        if not isinstance(source, str) or not source:
            raise ValueError("aplazamiento con fuente sin nombre")
        if isinstance(raw, Deferred):
            out[source] = raw
            continue
        if not isinstance(raw, Mapping):
            raise ValueError(f"aplazamiento de {source} no es un mapa")
        out[source] = Deferred.parse(raw, source)
    return out


def source_health(
    runs: Iterable[SourceRunResult],
    *,
    expected: Iterable[str] = (),
    now: datetime | None = None,
    deferred: Mapping[str, Any] | None = None,
) -> list[SourceHealth]:
    """Estado actual de cada fuente, ordenado por nombre.

    Los productores del feed y del latido pasan el inventario y el reloj: una fuente sin ejecución o
    sin un OK dentro de la ventana es UNKNOWN. Los argumentos opcionales conservan el cálculo sobre
    un historial acotado para los consumidores que no representan un inventario completo.

    `deferred` (nombre → `{deferred_since, threshold_s}`) no añade ejecuciones: solo cambia lo que
    se publica. Una fuente aplazada cuyo aplazamiento empezó después de su última ejecución no se
    declara caída mientras esté vigente; si lleva más que su umbral de frescura, es UNKNOWN desde
    el vencimiento. Una marca anterior a una ejecución real ya está superada y se ignora.
    """
    expected = tuple(expected)
    if expected and now is None:
        raise ValueError("now es obligatorio al pasar el inventario esperado")
    aplazadas = _deferred_map(deferred)
    by_source: dict[str, list[SourceRunResult]] = {}
    for run in runs:
        by_source.setdefault(run.source, []).append(run)
    out = []
    for source in sorted(by_source.keys() | set(expected)):
        history = sorted(by_source.get(source, []), key=lambda r: (r.started_at, r.finished_at))
        marca = aplazadas.get(source)
        if not history:
            if now is None:  # Solo puede ocurrir si `expected` está vacío y `runs` no.
                raise ValueError("now es obligatorio para una fuente sin ejecuciones")
            # Aplazada sin historial: no se inventa una caída. Solo aparece si su umbral de
            # frescura ya venció (y entonces desde el vencimiento).
            vence = None if marca is None else marca.expired_at()
            if vence is None and marca is not None:
                continue  # aplazada sin umbral: nada que publicar
            if vence is not None and vence >= now:
                continue  # todavía vigente
            out.append(SourceHealth(source, RunStatus.UNKNOWN, now if vence is None else vence))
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
        # Una marca que un OK posterior ya dejó atrás no describe el presente.
        if marca is not None and last.finished_at > marca.since:
            marca = None
        vigente = marca is not None and not _vencida(marca, now)
        # Fuera de la ventana es UNKNOWN, salvo que un aplazamiento vigente explique la pausa de
        # una fuente cuyo último resultado fue bueno: no leerla no es fallar.
        fuera = last_ok is None or (now is not None and last_ok < now - HEALTH_WINDOW)
        if fuera and not (vigente and last.status is RunStatus.OK):
            status = RunStatus.UNKNOWN
        # Aplazada más que su umbral de frescura: el dato está seco y se ve desde el vencimiento,
        # aunque la fuente no haya fallado (si falló, manda su racha).
        if last.status is RunStatus.OK and marca is not None and not vigente:
            status, since = RunStatus.UNKNOWN, marca.expired_at()
        out.append(SourceHealth(source, status, since, last_ok))
    return out


def _vencida(marca: Deferred, now: datetime | None) -> bool:
    """Si el umbral de frescura del aplazamiento ya pasó (sin reloj no se puede saber)."""
    vence = marca.expired_at()
    return vence is not None and now is not None and vence < now


def unknown_sources(health: Iterable[SourceHealth]) -> list[SourceHealth]:
    return [h for h in health if h.unknown]


__all__ = ["HEALTH_WINDOW", "Deferred", "SourceHealth", "source_health", "unknown_sources"]
