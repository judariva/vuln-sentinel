"""Job de ingesta (CMP-003): una ejecución de cada conector abierto de la instancia.

    python -m vs.jobs.ingest

Por cada conector: `run_source` (fail-closed, `source_run`), guarda los hechos nuevos, pasa las
reglas y guarda evaluaciones y cambios de nivel (`vs.store.Ingestor`). Idempotente: repetirlo con
los mismos datos no guarda nada nuevo.

Salvo en el turno de una fuente que no cabe tras cvelistV5, cvelistV5 va primero. La primera
ejecución de cada fuente es su carga inicial y no alerta (ADR-0012).

Código de salida: 0 si todas las ejecuciones se guardaron (aunque alguna fuente esté en UNKNOWN,
que queda registrada como tal); 1 si alguna no se pudo guardar; 2 si la configuración no vale.

Al terminar, en cada ejecución, emite su latido con las fuentes en UNKNOWN y desde cuándo
(`UnknownSources`). Es el único job que lo rellena: es el que ejecuta las fuentes.

Parada: cada fuente se guarda en su propia transacción, así que lo ya guardado no se pierde si la
ejecución se corta. Al recibir SIGTERM se termina la fuente en curso y no se empieza ninguna más
(la ejecución acaba con código 1: no hay OK parcial). El manejador se pone al entrar y se quita al
salir.

Cadencia: antes de leer una fuente se mira si toca. La que tiene un OK posterior a «inicio de esta
ejecución menos su cadencia» no se lee: los ciclos se comparan con el inicio del ciclo, así que lo
que tardó la vuelta anterior no se suma a la cadencia y un ciclo de 5 minutos no deja de leerse. Un
OK anterior a esa marca es su propia vuelta, con más de una cadencia de retraso, y se lee ya. La
marca lleva un margen (`START_JITTER`): un ciclo puede arrancar antes de cumplir los 5 minutos.

- Sin OK todavía, `partial` o `unknown` en la última ejecución: se lee sin esperar.
- EPSS publica una vez al día: se lee una vez por cada publicación nueva (su fecha UTC), y si la de
  hoy todavía no ha salido se reintenta como mucho cada hora. Una publicación ya guardada no se
  vuelve a guardar y no oculta el error de una ejecución fallida.

Ni la fuente saltada ni la aplazada dejan un `source_run`: no son ejecuciones.
"""

from __future__ import annotations

import signal
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.orm import Session

import vs.sources  # noqa: F401 - registra los conectores
from vs.api.app import api_audience
from vs.jobs.settings import NOT_INGEST, Settings, exit_with, expected_sources, log
from vs.sources.base import Connector, Record
from vs.sources.cvelistv5 import DEFAULT_RECORD_BASE_URL, CveListV5Connector
from vs.sources.health import HEALTH_WINDOW, SourceHealth, source_health
from vs.sources.http import Transport, get_json
from vs.sources.run import RunStatus, SourceRunResult, run_source
from vs.store import (
    ENRICHMENT_ONLY,
    CveFetcher,
    Ingestor,
    SourceState,
    connect,
    ensure_sources,
    get_state,
    known_cves,
    recent_runs,
    set_state,
    source_state,
)

FIRST = ("cvelistv5",)
JOB = "ingest"  # nombre en el latido
# Ventana de `recent_runs` para decidir la cadencia: cualquier OK de más de una cadencia de retraso
# se lee igual, y una diaria necesita ver lo de ayer.
CADENCE_WINDOW = timedelta(days=2)
# El cron sale cada 5 minutos exactos, pero el contenedor tarda más o menos en arrancar: medido en
# Azure, entre dos arranques pasan de 250 a 350 s. Sin este margen, un ciclo que arranca pronto se
# saltaría las fuentes de 5 minutos.
START_JITTER = timedelta(minutes=2)
# EPSS publica una vez al día: si la de hoy no ha salido, un reintento a la hora como mucho.
EPSS_RETRY = timedelta(hours=1)
EPSS = "epss"
# Tiempo observado para leer y guardar la publicación completa antes de tener una muestra local.
EPSS_INITIAL_SECONDS = 150
# Lo mínimo que se reserva para una fuente sin medir. Medidas en frío, las que no son cvelistV5 ni
# EPSS cuestan de 0 a 15 s.
UNSAMPLED_SECONDS = 60


def _utcnow() -> datetime:
    return datetime.now(UTC)


# Puesta a 1 por el manejador de SIGTERM: la ejecución no empieza ninguna fuente más.
_parada = False


def _pedir_parada(signum: int, frame: object) -> None:
    """Manejador temporal de SIGTERM: solo marca la parada. El bucle mira la marca entre fuentes."""
    global _parada
    _parada = True
    log("ingest_stop", detail=f"señal {signum}: no se empieza ninguna fuente más")


@contextmanager
def _sigterm_marca_parada() -> Iterator[None]:
    """Mientras dura, SIGTERM marca la parada en vez de matar el proceso. Al salir, se restituye."""
    global _parada
    _parada = False
    previo = None
    try:
        previo = signal.signal(signal.SIGTERM, _pedir_parada)
    except ValueError:  # fuera del hilo principal: no hay señal que atrapar
        previo = None
    try:
        yield
    finally:
        _parada = False
        if previo is not None:
            signal.signal(signal.SIGTERM, previo)


def _parada_pedida() -> bool:
    return _parada


def cve_record_url(base: str, cve_id: str) -> str:
    """Ruta de un registro en cvelistV5: `cves/<año>/<n // 1000>xxx/<CVE>.json`."""
    _, year, num = cve_id.split("-")
    return f"{base}{year}/{int(num) // 1000}xxx/{cve_id}.json"


def cvelist_fetcher(conn: CveListV5Connector) -> CveFetcher:
    """Pide una CVE concreta a cvelistV5 (señal posterior a la carga inicial de una CVE que aún no
    estaba en la base de datos). Usa la misma normalización y el mismo host que el conector."""
    base = conn.config.get("record_base_url", DEFAULT_RECORD_BASE_URL)

    def fetch(cve_id: str) -> list[Record]:
        raw = get_json(conn.transport, cve_record_url(base, cve_id))
        return list(conn.normalize(raw))

    return fetch


def only_known(conn: Connector, known: set[str]) -> None:
    """Fuente de enriquecimiento: solo los registros de CVE que ya están en la base de datos."""
    original = conn.records

    def records():
        for r in original():
            if r.cve_id in known:
                yield r
            else:
                conn.count("unknown_cve_skipped")

    conn.records = records  # type: ignore[method-assign]


def select_connectors(settings: Settings, built: list[Connector]) -> list[Connector]:
    wanted = [
        c
        for c in built
        if c.name not in NOT_INGEST
        and (settings.connectors is None or c.name in settings.connectors)
    ]
    return sorted(wanted, key=lambda c: (c.name not in FIRST, built.index(c)))


def _day(at: datetime) -> date:
    """Día UTC de un instante venga con la zona que venga."""
    return at.astimezone(UTC).date()


def _due_cycle(conn: Connector, state: SourceState, history, now: datetime, last_cycle=None):
    """Si toca leer la fuente en este ciclo: (sí o no, motivo). `now` es el inicio del ciclo."""
    # Una fuente cuya última ejecución falló o se quedó a medias no espera: se reintenta.
    if state.baseline_completed_at is None or not history:
        return True, "sin carga inicial terminada"
    last = history[-1]
    if last.status is not RunStatus.OK:
        return True, f"última ejecución {last.status.value}"
    cadence = conn.cadencia()
    if conn.name == EPSS:
        return _due_epss(state, last, cadence, now)
    # Los ciclos se comparan con el inicio de este: la duración de la vuelta anterior no cuenta.
    margin = min(START_JITTER, cadence / 2)
    if (last_cycle or last.started_at) > now - cadence + margin:
        return False, f"leída hace menos de {cadence}"
    return True, f"leída hace {cadence} o más"


def _epss_publication(last: SourceRunResult) -> date | None:
    """Día UTC de la publicación que trae guardada la última lectura `ok`, si la había.

    El dato se publica un día y se descarga al siguiente, así que la fecha de publicación es la que
    manda (`last_item_published_at`); `data_as_of` solo vale si no vino ninguna fila.
    """
    for at in (last.last_item_published_at, last.data_as_of):
        if at is not None:
            return _day(at)
    return None


def _due_epss(state: SourceState, last: SourceRunResult, cadence: timedelta, now: datetime):
    """EPSS publica una vez al día: una lectura por publicación nueva, sin esperar a la cadencia.

    - La de hoy ya está guardada: no se lee (como mucho, una vez pasada la cadencia).
    - La de hoy no ha salido: se reintenta como mucho cada hora.
    - Nunca una publicación anterior a la guardada (una repetida no se vuelve a guardar).
    """
    guardada = _epss_publication(last)
    hoy = _day(now)
    if guardada is not None and guardada >= hoy:
        if now - last.started_at < cadence:
            return False, f"epss: publicación del {guardada} ya guardada"
        return True, f"epss: la publicación del {guardada} lleva más de {cadence} guardada"
    if now - last.started_at >= EPSS_RETRY:
        return True, f"epss: reintento de la publicación del {hoy}, aún sin salir"
    return False, f"epss: publicación del {hoy} sin salir, reintento ya hecho"


def _due(
    conn: Connector, state: SourceState, history, now: datetime, last_cycle=None
) -> str | None:
    """None si toca leer; si no, el motivo por el que se salta."""
    due, reason = _due_cycle(conn, state, history, now, last_cycle)
    return None if due else reason


def _orden(connectors, deferred, costs, due, budget, ordinary_turn):
    """El sort es estable: a igual espera se mantiene el orden de la instancia."""

    def espera(conn):
        pending = deferred.get(conn.name)
        return (0, datetime.fromisoformat(pending["deferred_since"])) if pending else (1, None)

    waiting = sorted(connectors, key=espera)
    reserved = sum(costs.get(name, 0) for name in FIRST if name in due)
    large = [
        c
        for c in waiting
        if c.name in due
        and (
            costs.get(c.name, 0) > budget
            or (
                c.name in deferred
                and c.name not in FIRST
                and costs.get(c.name, 0) > budget - reserved
            )
        )
    ]
    first = None
    if large and (not ordinary_turn or len(large) == len(due)):
        first = large[0]
    return sorted(waiting, key=lambda c: (c is not first, c.name not in FIRST)), first


def run(
    settings: Settings,
    *,
    transport: Transport | None = None,
    clock: Callable[[], datetime] = _utcnow,
) -> int:
    inicio = clock()
    instance = settings.instance()
    lists = settings.lists()
    engine = connect(settings.require_db())
    built = instance.build_connectors()
    if transport is not None:
        for c in built:
            c._transport = transport
    connectors = select_connectors(settings, built)
    if not connectors:
        log("ingest_empty", detail="ningún conector de ingesta activo")
        engine.dispose()
        return 0
    cvelist = next((c for c in built if isinstance(c, CveListV5Connector)), None)
    ingestor = Ingestor(
        engine,
        instance,
        api_audience(instance),
        lists,
        fetch_cve=cvelist_fetcher(cvelist) if cvelist is not None else None,
    )
    with Session(engine) as session, session.begin():
        ensure_sources(session, built)
        durations = get_state(session, "ingest:durations")
        cycles = get_state(session, "ingest:cycles")
        deferred = get_state(session, "ingest:deferred")
        ordinary_turn = get_state(session, "ingest:turn").get("ordinary", False)
        costs = durations.copy()
        history = {}
        for r in recent_runs(session, inicio - CADENCE_WINDOW):
            history.setdefault(r.source, []).append(r)
        states = {c.name: source_state(session, c.name) for c in connectors}
        skips = {}
        for c in connectors:
            runs = history.get(c.name, [])
            cycle = None
            if runs:
                last = runs[-1]
                stamp = cycles.get(c.name)
                if stamp and datetime.fromisoformat(stamp[0]) == last.started_at:
                    cycle = datetime.fromisoformat(stamp[1])
                costs.setdefault(c.name, (last.finished_at - last.started_at).total_seconds())
            skips[c.name] = _due(c, states[c.name], runs, inicio, cycle)
        due = {name for name, reason in skips.items() if reason is None}
        if EPSS in deferred:
            costs.setdefault(EPSS, EPSS_INITIAL_SECONDS)
        connectors, first = _orden(
            connectors, deferred, costs, due, settings.ingest_budget_seconds, ordinary_turn
        )
        if ordinary_turn and first is None:
            set_state(session, "ingest:turn", {"ordinary": False}, inicio)

    failures = 0
    slowest = 0.0
    something_read = False
    parada = False
    try:
        with _sigterm_marca_parada():
            for conn in connectors:
                if _parada_pedida():
                    parada = True
                    log("source_run_skipped", source=conn.name, reason="parada pedida (SIGTERM)")
                    break
                state = states[conn.name]
                salto = skips[conn.name]
                if conn.name == EPSS and salto is not None:
                    # La hora de reintento puede cumplirse mientras se guardan otras fuentes.
                    salto = _due(conn, state, history[conn.name], clock())
                if salto is not None:
                    log("source_due_skipped", source=conn.name, reason=salto)
                    continue
                if conn.name in ENRICHMENT_ONLY:
                    with Session(engine) as session:
                        only_known(conn, known_cves(session))
                now = clock()
                remaining = settings.ingest_budget_seconds - (now - inicio).total_seconds()
                cost = costs.get(conn.name)
                if cost is None:
                    # Sin muestra propia, reservar al menos lo que costó la más lenta de la vuelta.
                    # cvelistV5 no cuenta: al ponerse al día agota su plazo y aplazaría a todas.
                    least = EPSS_INITIAL_SECONDS if conn.name == EPSS else UNSAMPLED_SECONDS
                    cost = max(least, slowest) if something_read else 0
                if conn is not first and (remaining <= 0 or cost > remaining):
                    if conn.name not in deferred:
                        threshold = conn.threshold()
                        deferred[conn.name] = {
                            "deferred_since": now.astimezone(UTC).isoformat(),
                            "threshold_s": threshold.total_seconds()
                            if threshold is not None
                            else None,
                        }
                        with Session(engine) as session, session.begin():
                            set_state(session, "ingest:deferred", deferred, now)
                    log("source_deferred", source=conn.name, cost_s=cost, remaining_s=remaining)
                    continue
                if conn is first:
                    # Ceder antes de leer, por si el proceso se corta a mitad.
                    with Session(engine) as session, session.begin():
                        set_state(session, "ingest:turn", {"ordinary": True}, now)
                if _parada_pedida():  # la señal puede llegar al preparar el turno
                    parada = True
                    log("source_run_skipped", source=conn.name, reason="parada pedida (SIGTERM)")
                    break
                if conn.name not in durations:
                    # Si el proceso se corta en esta primera lectura, la fuente no volverá a ir la
                    # última con lo que sobre: contará como una que no cabe y tendrá su turno.
                    durations[conn.name] = settings.ingest_budget_seconds + 1
                    with Session(engine) as session, session.begin():
                        set_state(session, "ingest:durations", durations, now)
                result = run_source(
                    conn,
                    since=state.cursor,
                    baseline_completed_at=state.baseline_completed_at,
                    clock=clock,
                )
                try:
                    run_id, stats = ingestor.save(result)
                except Exception as exc:
                    failures += 1
                    error = f"guardar: {type(exc).__name__}: {exc}"[:500]
                    failed = SourceRunResult(
                        source=result.source,
                        started_at=result.started_at,
                        finished_at=clock(),
                        status=RunStatus.UNKNOWN,
                        error=error,
                        data_as_of=result.data_as_of,
                        baseline=result.baseline,
                    )
                    run_id, stats = ingestor.save(failed)
                    result = failed
                end = clock()
                durations[conn.name] = (end - result.started_at).total_seconds()
                something_read = True
                if conn.name not in FIRST:
                    slowest = max(slowest, durations[conn.name])
                with Session(engine) as session, session.begin():
                    set_state(session, "ingest:durations", durations, end)
                    cycles[conn.name] = [result.started_at.isoformat(), inicio.isoformat()]
                    set_state(session, "ingest:cycles", cycles, end)
                    if deferred.pop(conn.name, None) is not None:
                        set_state(session, "ingest:deferred", deferred, end)
                log(
                    "source_run",
                    source=result.source,
                    run_id=run_id,
                    status=result.status.value,
                    baseline=result.baseline,
                    items_seen=result.items_seen,
                    data_as_of=result.data_as_of,
                    error=result.error,
                    connector_stats=result.stats,
                    **stats.to_json(),
                )
    finally:
        engine.dispose()
    if parada:
        log("ingest_stopped", detail="parada a mitad: lo guardado queda, sin ejecución OK parcial")
    return 1 if failures or parada else 0


def health_now(settings: Settings, now: datetime) -> list[SourceHealth]:
    """Salud de cada fuente tras la ejecución, para `UnknownSources` del latido (regla «> 2 h»).

    La misma cuenta que lee el feed (`publish`): `source_run` de la ventana, con la racha final.
    """
    instance = settings.instance()
    engine = connect(settings.require_db())
    try:
        with Session(engine) as session:
            return source_health(
                recent_runs(session, now - HEALTH_WINDOW),
                expected=expected_sources(settings, instance),
                now=now,
                deferred=get_state(session, "ingest:deferred"),
            )
    finally:
        engine.dispose()


def main(settings: Settings) -> int:
    return run(settings)


if __name__ == "__main__":
    exit_with(main, JOB, unknown=health_now)
