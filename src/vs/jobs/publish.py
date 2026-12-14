"""Job de publicación (CMP-005): feed completo y de alertas, firmados.

    python -m vs.jobs.publish

Publica las CVE con hechos nuevos o cambios de nivel desde la última ejecución (marca de agua en
`job_state`), guarda el feed en la base de datos (`feed_record`, `feed_change`) para que la API
sirva lo mismo, y escribe los documentos y sus firmas detrás de `FeedWriter`: en local, a un
directorio (`VS_FEED_DIR`); en la F1b, a R2.

Firma con `LocalDevSigner` (clave en `.cache/` o en `VS_SIGNING_KEY`); en Azure, `KeyVaultSigner`.

ADR-0026: la API no tiene la clave. Este job firma, **en la misma transacción** en la que guarda el
feed, todo lo que la API sirve firmado y deja las firmas en `feed_signature`: los registros
cambiados (y, hasta `BACKFILL_LIMIT` por ejecución, los que aún no tienen firma de sus bytes
actuales), las páginas selladas, los resúmenes de los días cerrados, `alerts/latest.json`, el JWKS
y el documento del día (ADR-0029: `/v1/today/flow.json` y `/v1/days/{AAAA-MM-DD}/flow.json`, con
su cuerpo, porque depende del reloj del job). Así la API nunca ve un registro nuevo sin su firma.
La cabeza del índice (`changes` sin hora) no se firma: cambia con cada petición; se verifica por
las páginas selladas y el sha256 de cada registro.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Iterable
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Protocol

from sqlalchemy.orm import Session

from vs.agent.investigator import AgentConfig, Budget
from vs.api.app import api_audience
from vs.api.digest import DayNotClosedError, build_digest
from vs.feed.changes import FEEDS, Gone
from vs.feed.config import FeedConfig
from vs.feed.osv import alert_id, ts
from vs.feed.publish import (
    HEAD,
    IMMUTABLE,
    KEYS_PATH,
    LATEST_PATH,
    Document,
    FeedPublisher,
    FeedStatus,
    StoredSignature,
)
from vs.feed.sign import Signer
from vs.feed.snapshot import day_end, expires_at
from vs.feed.snapshot import path_day as snapshot_day
from vs.feed.today import (
    DAY_PATH_RE,
    TODAY_PATH,
    DayInputs,
    DocKinds,
    build_today_flow,
    day_bounds,
    day_path,
)
from vs.jobs.settings import Settings, exit_with, log
from vs.rules.levels import Level
from vs.rules.lists import RuleLists
from vs.sources.health import HEALTH_WINDOW, source_health
from vs.store import (
    alerting_ids,
    connect,
    get_state,
    index_rows,
    last_feed_modified,
    last_record_modified,
    load_day,
    load_feed_entries,
    load_feed_records,
    load_history,
    load_levels,
    load_records,
    max_ids,
    recent_runs,
    save_feed,
    save_signatures,
    set_state,
    signature_hashes,
    snapshot_days,
    touched_since,
    unsigned_record_ids,
)

STATE = "publish"
JOB = "publish"  # nombre en el latido
BACKFILL_LIMIT = 500
# Lo que la API no puede reconstruir igual (depende del reloj del job o de la clave): va entero.
STORED_BODIES = frozenset({LATEST_PATH, KEYS_PATH})
# Ejecuciones de publish que se recuerdan en `job_state` para `publish_runs` (hoy y ayer).
MAX_DAY_RUNS = 400
# Versión de lo que lleva el registro OSV (`vs.feed.osv.build_record`). Solo se republica lo que
# se toca, así que un campo nuevo no llegaba a las CVE con nivel que nadie volvía a tocar: las A
# antiguas siguieron con `vendor`/`product` nulos tras VS-API-4. Al subir esta versión, la primera
# ejecución republica **una vez** todas las CVE con nivel; las que no cambian no dejan entrada
# (`FeedPublisher.publish` compara el contenido). Historial:
# 1 → hasta VS-API-4 (sin `vendor`/`product` en el registro guardado);
# 2 → `vendor`/`product` de VS-API-4, con el respaldo de KEV de VS-DATA-1 (VS-RULES-2).
RECORD_FORMAT = "2"


def device_table_digest(path: Path) -> str:
    """Huella del contenido de `device-types.yaml` (su `version` es la del formato, no la de los
    pares: VS-DATA-1 añadió pares sin subirla). `none` sin fichero."""
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()[:16]
    except FileNotFoundError:
        return "none"


def format_backfill(state: dict, alerting: Iterable[str], device_table: str = "") -> set[str]:
    """CVE que hay que republicar porque el registro que se construiría ya no es el guardado.

    Dos motivos, los dos de una sola vez: cambió el formato del registro (`RECORD_FORMAT`) o la
    tabla de tipos de equipo (`device_table`, el `device_type` del registro y de `latest.json`).
    `alerting` son los ids publicados con nivel (`VS-CVE-…`). Idempotente: con lo guardado en
    `job_state` igual, nada. `flow.json` no lo necesita: recalcula el tipo en cada ejecución.
    """
    same_format = state.get("record_format") == RECORD_FORMAT
    same_table = state.get("device_table", device_table) == device_table
    if same_format and same_table:
        return set()
    return {i.removeprefix("VS-") for i in alerting}


def stores_body(path: str) -> bool:
    """¿La API sirve este documento tal cual lo guardó publish?

    ADR-0026, ADR-0029 y el snapshot índice (VS-SNAPSHOT-2).
    """
    return (
        path in STORED_BODIES
        or path == TODAY_PATH
        or DAY_PATH_RE.fullmatch(path) is not None
        or snapshot_day(path) is not None
    )


def closing_day(state: dict, now: datetime, *, last_record: datetime | None = None) -> date | None:
    """Día cerrado (ayer) cuyo snapshot índice se puede congelar en esta ejecución; None si no.

    Se congela `feed_record` antes de publicar nada, así que solo vale si todo lo que tiene lo
    publicaron ejecuciones que **empezaron** antes del cierre. Lo prueba una de dos cosas:

    - la ejecución anterior (`state["modified"]`, su inicio) empezó antes del cierre: es la
      primera tras la medianoche, o publish estuvo parado y nada ha cambiado desde entonces;
    - ningún registro se publicó después del cierre (`last_record`, el `modified` más reciente de
      `feed_record`; None si está vacío). Cubre la **primera ejecución** de publish: sin registros,
      el cierre de ayer es un feed vacío y su índice vacío es cierto.

    Si no, el cierre ya no se puede reconstruir: nunca se genera un índice que no sea el del cierre.
    Quien llama comprueba además que el snapshot de ese día no exista ya.
    """
    day = now.date() - timedelta(days=1)
    end = day_end(day)
    last = state.get("modified")
    if last and datetime.fromisoformat(str(last).replace("Z", "+00:00")) < end:
        return day
    if last_record is None or last_record < end:
        return day
    return None


def doc_kinds_and_budget(settings: Settings) -> tuple[DocKinds, int, Decimal]:
    """Clasificación de hosts de la traza y topes del agente, de `config/agent.yaml`."""
    path = settings.config_dir / "agent.yaml"
    if not path.is_file():
        b = Budget()
        return DocKinds(), b.max_steps, b.max_usd_per_day
    cfg = AgentConfig.load(path)
    kinds = DocKinds(
        record=cfg.record_domains,
        advisory=cfg.official_advisory_domains,
        code=cfg.code_hosting_domains,
    )
    return kinds, cfg.budget.max_steps, cfg.budget.max_usd_per_day


def _day_runs(state: dict, today: date) -> list[tuple[datetime, int]]:
    """Ejecuciones de publish de hoy y de ayer guardadas en `job_state`."""
    keep = {today.isoformat(), (today - timedelta(days=1)).isoformat()}
    out = []
    for item in state.get("day_runs") or []:
        try:
            at = datetime.fromisoformat(str(item[0]).replace("Z", "+00:00"))
            n = int(item[1])
        except TypeError, ValueError, IndexError:
            continue
        if at.tzinfo is not None and at.date().isoformat() in keep:
            out.append((at, n))
    return sorted(out)[-MAX_DAY_RUNS:]


def flow_documents(
    pub: FeedPublisher,
    session: Session,
    settings: Settings,
    status: FeedStatus,
    runs: list[tuple[datetime, int]],
    now: datetime,
    closed: str | None,
) -> list[tuple[Document, datetime | None]]:
    """Documento del día (ADR-0029) de hoy y, una vez tras medianoche, el cierre de ayer.

    `/v1/today/flow.json` y `/v1/days/{hoy}/flow.json` tienen los mismos bytes. El de cada día
    caduca al final del día siguiente (retención: el día en curso y el anterior).
    """
    kinds, max_steps, cap = doc_kinds_and_budget(settings)
    devices = pub.devices if pub.devices is not None else settings.device_types()
    today = now.date()
    days = [today]
    yesterday = today - timedelta(days=1)
    if closed != yesterday.isoformat():
        days.append(yesterday)
    out: list[tuple[Document, datetime | None]] = []
    for day in days:
        start, end = day_bounds(day)
        rows = load_day(session, start, min(end, now), pub.lists)
        doc = build_today_flow(
            DayInputs(
                day=day,
                generated_at=now,
                health=status.sources,
                runs=rows.runs,
                cves=rows.cves,
                ai_calls=rows.ai_calls,
                queued=rows.queued if settings.agent_enabled else (),
                publish_runs=[r for r in runs if r[0].date() == day],
                signed_today=rows.signed_today,
                agent_enabled=settings.agent_enabled,
                max_steps=max_steps,
                cap_usd=cap,
                doc_kinds=kinds,
                devices=devices,
            )
        )
        expires = end + timedelta(days=1)
        out.append((pub.json_document(day_path(day), doc, HEAD), expires))
        if day == today:
            out.append((pub.json_document(TODAY_PATH, doc, HEAD), None))
    return out


class FeedWriter(Protocol):
    """Dónde se escriben los documentos publicados (ruta → bytes)."""

    def put(self, doc: Document) -> None: ...


class DirWriter:
    """Escribe cada documento bajo `root`, con la ruta de la API (`/v1/...` → `root/v1/...`).

    Una ruta sin extensión (la cabeza `/v1/feed/{feed}/changes`) se escribe como
    `…/changes/index.json`, como en un alojamiento estático: en un sistema de ficheros `changes` no
    puede ser a la vez fichero y el directorio de las horas cerradas (`changes/{hora}.json`). Su
    firma (`changes.jws`) sigue al lado. En almacenamiento de objetos (R2) no hay ese choque.
    """

    def __init__(self, root: Path) -> None:
        self.root = Path(root).resolve()

    def put(self, doc: Document) -> None:
        if doc.status != 200:
            return
        target = (self.root / doc.path.lstrip("/")).resolve()
        if not target.is_relative_to(self.root):
            raise ValueError(f"ruta fuera del directorio del feed: {doc.path!r}")
        if not target.suffix:
            target = target / "index.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(target.name + ".tmp")
        tmp.write_bytes(doc.body)
        tmp.replace(target)


def _utcnow() -> datetime:
    return datetime.now(UTC)


def closed_days(now: datetime, retention: timedelta) -> list[date]:
    """Días UTC ya cerrados dentro de la retención (los que tienen resumen inmutable)."""
    first = (now - retention).date()
    last = now.date() - timedelta(days=1)
    return [first + timedelta(days=i) for i in range((last - first).days + 1)]


def signable_documents(
    pub: FeedPublisher, idents: Iterable[str], now: datetime
) -> list[tuple[Document, datetime | None]]:
    """Lo que la API sirve firmado, con su caducidad (None = mientras exista la ruta)."""
    retention = timedelta(days=pub.config.retention_days)
    docs: list[tuple[Document, datetime | None]] = [
        (pub.vuln(i), None) for i in sorted(set(idents))
    ]
    for feed in FEEDS:
        for doc in pub.sealed_pages(feed, now):
            hour = doc.path.rsplit("/", 1)[1].removesuffix(".json")
            hour_end = datetime.strptime(hour, "%Y-%m-%dT%H").replace(tzinfo=UTC)
            docs.append((doc, hour_end + timedelta(hours=1) + retention))
    for day in closed_days(now, retention):
        try:
            digest = build_digest(pub.logs["all"], day, now)
        except Gone, DayNotClosedError:
            continue
        doc = pub.json_document(f"/v1/digest/{day.isoformat()}.json", digest, IMMUTABLE)
        day_end = datetime.combine(day, time(0), tzinfo=UTC) + timedelta(days=1)
        docs.append((doc, day_end + retention))
    docs.append((pub.alerts_latest(now), None))
    return docs


def presign(
    pub: FeedPublisher,
    docs: Iterable[tuple[Document, datetime | None]],
    already: dict[str, str],
) -> list[tuple[Document, Document, StoredSignature, datetime | None]]:
    """Firma lo que aún no tiene firma de estos mismos bytes. Devuelve (doc, jws, fila, caduca)."""
    out = []
    for doc, expires in docs:
        if already.get(doc.path) == doc.sha256:
            continue
        jws = pub.signature(doc)
        body = doc.body if stores_body(doc.path) else None
        jws_text = jws.body.decode("ascii")
        row = StoredSignature(doc.path, doc.sha256, jws_text, pub.signer.kid, body)
        out.append((doc, jws, row, expires))
    return out


def keys_row(
    pub: FeedPublisher, already: dict[str, str]
) -> tuple[Document, StoredSignature] | None:
    """El JWKS público, guardado entero (la API no tiene la clave para generarlo)."""
    doc = pub.keys()
    if already.get(doc.path) == doc.sha256:
        return None
    return doc, StoredSignature(doc.path, doc.sha256, None, pub.signer.kid, doc.body)


def write_documents(
    writer: FeedWriter,
    pub: FeedPublisher,
    signed: Iterable[tuple[Document, Document]],
    now: datetime,
) -> int:
    """Escribe lo firmado en esta ejecución, la cabeza de cada índice (firmada aquí) y el JWKS."""
    n = 0
    for doc, jws in signed:
        writer.put(doc)
        writer.put(jws)
        n += 1
    for feed in FEEDS:
        head = pub.changes_head(feed, None, now)
        writer.put(head)
        writer.put(pub.signature(head))
        n += 1
    writer.put(pub.keys())
    return n + 1


def run(
    settings: Settings,
    *,
    writer: FeedWriter | None = None,
    signer: Signer | None = None,
    clock: Callable[[], datetime] = _utcnow,
) -> int:
    instance = settings.instance()
    lists: RuleLists = settings.lists()
    feed_cfg: FeedConfig = settings.feed_config()
    signer = signer or settings.signer(feed_cfg)
    writer = writer or DirWriter(settings.feed_dir)
    engine = connect(settings.require_db())
    audience = api_audience(instance)
    now = clock()
    horizon = now - timedelta(days=feed_cfg.retention_days)

    with Session(engine) as session, session.begin():
        state = get_state(session, STATE)
        # VS-SNAPSHOT-2: el índice del día cerrado se congela ANTES de publicar nada en esta
        # ejecución, con lo que `feed_record` tenía al cierre (sin cuerpos: id, modified, nivel,
        # sha256). Solo si ese día aún no tiene snapshot: no se rehace.
        closing = closing_day(state, now, last_record=last_record_modified(session))
        if closing is not None and closing in snapshot_days(session):
            closing = None
        frozen = index_rows(session) if closing is not None else None
        max_run, max_hist = max_ids(session)
        touched = touched_since(
            session, int(state.get("run_id", 0)), max_run, int(state.get("history_id", 0))
        )
        alerting = alerting_ids(session)
        device_table = device_table_digest(settings.config_dir / "device-types.yaml")
        reformat = format_backfill(state, alerting, device_table)
        touched |= reformat
        backfill = unsigned_record_ids(session, BACKFILL_LIMIT)
        pub = FeedPublisher(audience, feed_cfg, signer, lists, devices=settings.device_types())
        # Lo tocado (para comparar con lo publicado), todo lo que tiene nivel (alerts/latest.json)
        # y los registros que aún no tienen firma guardada.
        pub.restore(
            load_feed_records(
                session,
                {alert_id(c) for c in touched} | alerting | set(backfill),
            ),
            load_feed_entries(session, horizon),
            last_feed_modified(session),
            alerting,
        )
        before = {feed: len(log_) for feed, log_ in pub.logs.items()}
        records = load_records(session, touched)
        levels = load_levels(session, touched)
        history = load_history(session, touched, audience.name)
        changed: set[str] = set()
        for cve in sorted(touched):
            entry = pub.publish(
                cve,
                records[cve],
                levels.get(cve, Level.NONE),
                history[cve],
                now,
                alerting=alert_id(cve) in alerting,
            )
            if entry is not None:
                changed.add(entry.id)
        new_entries = {feed: pub.logs[feed].entries()[before[feed] :] for feed in pub.logs}
        published = {i: v for i, v in pub.published_records().items() if i in changed}
        save_feed(session, published, new_entries, horizon)
        pub.prune(now)
        status = FeedStatus(
            modified=now, sources=tuple(source_health(recent_runs(session, now - HEALTH_WINDOW)))
        )
        pub.set_status(status)
        # ADR-0026: las firmas entran en la misma transacción que el feed y que el cambio de
        # `job_state` con el que la API recarga, así que la API nunca ve bytes sin su firma.
        already = signature_hashes(session)
        to_sign = signable_documents(pub, changed | set(backfill), now)
        if closing is not None and frozen is not None:
            # Firmado y guardado con su cuerpo; caduca a los `RETENTION_DAYS` y el borrado de los
            # caducados va en este mismo paso (`save_signatures`).
            to_sign.append((pub.snapshot_document(closing, frozen), expires_at(closing)))
        signed = presign(pub, to_sign, already)
        keys = keys_row(pub, already)
        rows = [(row, expires) for _doc, _jws, row, expires in signed]
        if keys is not None:
            rows.append((keys[1], None))
        save_signatures(session, rows, now)
        # ADR-0029: el documento del día, después de guardar las firmas de esta ejecución (las
        # cuenta como evidencia de CTL-014) y en la misma transacción.
        day_runs = [*_day_runs(state, now.date()), (now, len(rows))]
        flows = presign(
            pub,
            flow_documents(pub, session, settings, status, day_runs, now, state.get("flow_closed")),
            already,
        )
        save_signatures(session, [(row, expires) for _d, _j, row, expires in flows], now)
        signed += flows
        set_state(
            session,
            STATE,
            {
                "run_id": max_run,
                "history_id": max_hist,
                **status.to_json(),
                "day_runs": [[ts(at), n] for at, n in day_runs],
                "flow_closed": (now.date() - timedelta(days=1)).isoformat(),
                "record_format": RECORD_FORMAT,
                "device_table": device_table,
            },
            now,
        )
        # VS-REV-1: el estático se escribe ANTES de confirmar. Si falla, la transacción se
        # deshace y la siguiente ejecución vuelve a firmar y escribir lo mismo; al revés, la BD
        # daría por publicados unos hashes que el directorio no tiene y nunca se reescribirían.
        # Si lo que falla es el commit, el estático queda por delante y se reescribe igual.
        docs = write_documents(writer, pub, [(d, j) for d, j, _row, _exp in signed], now)
    by_level: dict[str, int] = {}
    for _body, _sha, level in published.values():
        by_level[level.label] = by_level.get(level.label, 0) + 1
    log(
        "publish",
        touched=len(touched),
        published=len(changed),
        by_level=by_level,
        entries={f: len(e) for f, e in new_entries.items()},
        documents=docs,
        signed=len(signed),
        backfill=len(set(backfill) - changed),
        reformat=len(reformat),
        reformat_changed=len({alert_id(c) for c in reformat} & changed),
        snapshot=closing.isoformat() if closing is not None else None,
        snapshot_records=len(frozen) if frozen is not None else None,
        modified=ts(now),
        unknown_sources=[s.source for s in status.sources if s.unknown],
    )
    return 0


def main(settings: Settings) -> int:
    return run(settings)


if __name__ == "__main__":
    # Latido en cada ejecución, aunque no haya nada nuevo que publicar.
    exit_with(main, JOB)
