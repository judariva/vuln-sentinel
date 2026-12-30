"""Persistencia de los jobs en PostgreSQL (T13): hechos, ejecuciones, reglas y feed publicado.

Une las piezas que ya existen en memoria (`vs.sources.run`, `vs.rules.engine`,
`vs.feed.publish`) con el modelo (`vs.model.schema`). Reglas:

- **Idempotente.** Cada hecho se identifica por la huella de `Record.key()` en `fact_seen`. Volver a
  leer lo mismo no guarda nada ni evalúa nada.
- **Una ejecución, una transacción.** La fila de `source_run`, sus hechos, las evaluaciones y los
  cambios de nivel se guardan juntos o no se guarda nada. Dentro de ella, los hechos van por lotes
  (`INGEST_BATCH`) para que la memoria no crezca con la fuente.
- **Carga inicial sin alertas (ADR-0012).** Un hecho visto durante la carga inicial de su fuente
  conserva esa marca aunque su CVE llegue después a `vulnerability`: nunca alerta como nuevo.
- **CVE que aún no conocemos.** Las señales y los productos de una CVE que no está en
  `vulnerability` no se pueden guardar (clave foránea). Se anota su huella (`stored = false`) y se
  guardan cuando llega la CVE. Si una señal que puede subir el nivel llega **después** de la carga
  inicial (p. ej. una alta en KEV de una CVE antigua), se pide la CVE a cvelistV5 en ese momento,
  con un tope por ejecución.
- **Solo enriquecimiento.** EPSS solo se guarda para CVE conocidas: no crea CVE ni alerta.
- **CC-BY-SA fuera (ADR-0020).** Los registros `share_alike` no se guardan hasta la revisión legal.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from itertools import batched
from typing import Any

from sqlalchemy import Engine, Select, delete, func, select, text, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from vs.feed.changes import ChangeEntry
from vs.feed.devices import normalize_name
from vs.feed.osv import alert_id
from vs.feed.publish import StoredSignature
from vs.feed.today import TODAY_PATH, AiCallOfDay, CveOfDay, Queued, RunOfDay
from vs.instance import Instance, audit
from vs.model.migrate import create_db_engine, require_url
from vs.model.schema import (
    AffectedProduct,
    AiCall,
    Alert,
    AlertLevelHistory,
    FactSeen,
    FeedChange,
    FeedRecord,
    FeedSignature,
    JobState,
    RuleEvaluation,
    Signal,
    Source,
    SourceRun,
    Vulnerability,
)
from vs.rules.engine import (
    A_KINDS,
    AudienceLike,
    BatchResult,
    LevelChange,
    RuleEngine,
    day_evaluation,
)
from vs.rules.exploit import EXPLOIT_KIND
from vs.rules.levels import Level
from vs.rules.lists import EMPTY_LISTS, ProductRef, RuleLists, producto_expuesto
from vs.sources.base import Connector, Entity, LicenseClass, Record, is_cve_id
from vs.sources.run import RunStatus, SourceRunResult

DEFAULT_FRESHNESS = timedelta(hours=24)
# Fuentes que solo enriquecen: no crean CVE y su huella no se guarda si la CVE no se conoce.
ENRICHMENT_ONLY = frozenset({"epss"})
# Señales que pueden subir el nivel: si llegan tras la carga inicial para una CVE desconocida, se
# pide la CVE a cvelistV5 (`CveFetcher`).
LEVEL_KINDS = frozenset({*A_KINDS, EXPLOIT_KIND, "ssvc"})
# Campos que cambian sin que cambie el hecho: KEV repite toda su lista en cada versión del catálogo.
# Se guarda la primera versión en la que apareció la entrada.
VOLATILE_FIELDS: Mapping[str, frozenset[str]] = {"cisa_kev": frozenset({"catalog_version"})}
DEFAULT_FETCH_LIMIT = 50
MARK_BATCH = 5000
INGEST_BATCH = 5000
# Fuentes que emiten retiradas: cada (source, range_source) es un aviso completo (R2).
WITHDRAWABLE = frozenset({"ghsa", "osv"})
ALERT_STATUS = "active"


def connect(url: str | None = None) -> Engine:
    """Motor de SQLAlchemy desde la URL dada o la del entorno (`VS_DATABASE_URL` o Entra, ver
    `vs.model.migrate`). Nunca escribe la URL en logs."""
    # `connect_timeout`: sin él, libpq espera sin límite y un servidor mudo cuelga el job.
    return create_db_engine(
        require_url(url), pool_pre_ping=True, connect_args={"connect_timeout": 15}
    )


def fact_key(record: Record) -> str:
    """Huella estable de un hecho: sha256 de `Record.key()` sin sus campos volátiles."""
    key: tuple = record.key()
    drop = VOLATILE_FIELDS.get(record.source)
    if drop:
        value = {k: v for k, v in record.value.items() if k not in drop}
        key = (*key[:4], json.dumps(value, sort_keys=True, default=str))
    raw = json.dumps(key, sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def kev_vulnerability(record: Record) -> Record:
    """Registro mínimo de catálogo para una CVE aún ausente de cvelistV5.

    Permite persistir la señal KEV y publicar la CVE. El registro de cvelistV5 lo sustituye
    cuando llega; la fecha publicada aquí es la de entrada en KEV, no la de la CVE.
    """
    from vs.sources.http import parse_ts

    return Record(
        source=record.source,
        cve_id=record.cve_id,
        kind="vulnerability",
        entity=Entity.VULNERABILITY,
        license_class=record.license_class,
        value={
            "cna": None,
            "cvss_vector": None,
            "cvss_source": None,
            "cwe": list(record.value.get("cwes") or []),
            "vendor": record.value.get("vendor_project"),
            "product": record.value.get("product"),
        },
        source_published_at=parse_ts(record.value.get("date_added"), "KEV dateAdded"),
        observed_at=record.observed_at,
        baseline=record.baseline,
        url=record.url,
    )


def _jsonable(value: Any) -> Any:
    """Lo que va a JSONB: fechas como texto RFC 3339 y nada que JSON no admita."""
    return json.loads(json.dumps(value, default=_default))


def _default(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat().replace("+00:00", "Z")
    return str(value)


# -- filas → registros ---------------------------------------------------------------------------

VULN_COLUMNS = (
    "cna",
    "cvss_vector",
    "cvss_source",
    "cwe",
    "vendor",
    "product",
    "disputed",
    "withdrawn_at",
)
PRODUCT_COLUMNS = ("vendor", "product", "cpe", "purl", "ecosystem", "ranges", "range_source")
CVE_ORG = "https://www.cve.org/CVERecord?id="


def _lc(row: Any) -> LicenseClass:
    return LicenseClass(row.license_class)


def vuln_record(row: Vulnerability) -> Record:
    return Record(
        source=row.source,
        cve_id=row.cve_id,
        kind="vulnerability",
        license_class=_lc(row),
        licensee=row.licensee,
        entity=Entity.VULNERABILITY,
        value={c: getattr(row, c) for c in VULN_COLUMNS},
        source_published_at=row.source_published_at,
        observed_at=row.observed_at,
        baseline=row.baseline,
        url=CVE_ORG + row.cve_id,
    )


def product_record(row: AffectedProduct) -> Record:
    return Record(
        source=row.source,
        cve_id=row.cve_id,
        kind="affected_product",
        license_class=_lc(row),
        licensee=row.licensee,
        entity=Entity.AFFECTED_PRODUCT,
        value={c: getattr(row, c) for c in PRODUCT_COLUMNS},
        source_published_at=row.source_published_at,
        observed_at=row.observed_at,
    )


def signal_record(row: Signal) -> Record:
    return Record(
        source=row.source,
        cve_id=row.cve_id,
        kind=row.kind,
        license_class=_lc(row),
        licensee=row.licensee,
        entity=Entity.SIGNAL,
        value=dict(row.value or {}),
        source_published_at=row.source_published_at,
        observed_at=row.observed_at,
        baseline=row.baseline,
        url=row.url,
    )


def load_records(session: Session, cve_ids: Iterable[str]) -> dict[str, list[Record]]:
    """Todos los hechos guardados de esas CVE, en orden de observación."""
    ids = sorted(set(cve_ids))
    out: dict[str, list[Record]] = {c: [] for c in ids}
    if not ids:
        return out
    for row in session.scalars(select(Vulnerability).where(Vulnerability.cve_id.in_(ids))):
        out[row.cve_id].append(vuln_record(row))
    for row in session.scalars(
        select(AffectedProduct).where(AffectedProduct.cve_id.in_(ids)).order_by(AffectedProduct.id)
    ):
        out[row.cve_id].append(product_record(row))
    for row in session.scalars(select(Signal).where(Signal.cve_id.in_(ids)).order_by(Signal.id)):
        out[row.cve_id].append(signal_record(row))
    return out


def load_levels(session: Session, cve_ids: Iterable[str]) -> dict[str, Level]:
    ids = sorted(set(cve_ids))
    if not ids:
        return {}
    rows = session.execute(select(Alert.cve_id, Alert.level).where(Alert.cve_id.in_(ids)))
    return {cve: Level.parse(level) for cve, level in rows}


def load_history(session: Session, cve_ids: Iterable[str], feed: str) -> dict[str, list]:
    """`alert_level_history` de esas CVE como `LevelChange` del feed dado."""
    ids = sorted(set(cve_ids))
    out: dict[str, list[LevelChange]] = {c: [] for c in ids}
    if not ids:
        return out
    rows = session.execute(
        select(Alert.cve_id, AlertLevelHistory)
        .join(Alert, Alert.alert_id == AlertLevelHistory.alert_id)
        .where(Alert.cve_id.in_(ids))
        .order_by(AlertLevelHistory.at, AlertLevelHistory.id)
    )
    for cve, h in rows:
        out[cve].append(
            LevelChange(
                cve_id=cve,
                feed=feed,
                level_from=Level.parse(h.level_from),
                level_to=Level.parse(h.level_to),
                reason=tuple(h.reason or ()),
                decided_by=h.decided_by,
                at=h.at,
            )
        )
    return out


# -- fuentes y ejecuciones -----------------------------------------------------------------------


def ensure_sources(session: Session, connectors: Iterable[Connector]) -> None:
    """Una fila de `source` por conector activo (sin tocar la carga inicial ya hecha)."""
    for c in connectors:
        stmt = insert(Source).values(
            name=c.name,
            freshness_threshold=c.threshold() or DEFAULT_FRESHNESS,
            license_class=c.license_class,
            licensee=c.licensee,
        )
        session.execute(
            stmt.on_conflict_do_update(
                index_elements=[Source.name],
                set_={"freshness_threshold": stmt.excluded.freshness_threshold},
            )
        )


@dataclass(frozen=True)
class SourceState:
    baseline_completed_at: datetime | None
    cursor: datetime | None


def source_state(session: Session, name: str) -> SourceState:
    done = session.scalar(select(Source.baseline_completed_at).where(Source.name == name))
    cursor = session.scalar(
        select(SourceRun.data_as_of)
        .where(
            SourceRun.source == name,
            SourceRun.status.in_((RunStatus.OK.value, RunStatus.PARTIAL.value)),
        )
        .order_by(SourceRun.id.desc())
        .limit(1)
    )
    return SourceState(done, cursor)


def baselines(session: Session) -> dict[str, datetime | None]:
    return dict(session.execute(select(Source.name, Source.baseline_completed_at)).all())


def known_cves(session: Session, cve_ids: Iterable[str] | None = None) -> set[str]:
    stmt = select(Vulnerability.cve_id)
    if cve_ids is not None:
        ids = sorted(set(cve_ids))
        if not ids:
            return set()
        stmt = stmt.where(Vulnerability.cve_id.in_(ids))
    return set(session.scalars(stmt))


def recent_runs(session: Session, since: datetime) -> list[SourceRunResult]:
    """Ejecuciones desde `since`, más la última de cada fuente aunque sea anterior."""
    last_ids = select(func.max(SourceRun.id)).group_by(SourceRun.source)
    rows = session.scalars(
        select(SourceRun)
        .where((SourceRun.started_at >= since) | SourceRun.id.in_(last_ids))
        .order_by(SourceRun.id)
    )
    return [
        SourceRunResult(
            source=r.source,
            started_at=r.started_at,
            finished_at=r.finished_at or r.started_at,
            status=RunStatus(r.status),
            items_seen=r.items_seen,
            items_new=r.items_new,
            error=r.error,
            last_item_published_at=r.last_item_published_at,
            data_as_of=r.data_as_of,
        )
        for r in rows
    ]


# -- ingesta -------------------------------------------------------------------------------------

CveFetcher = Callable[[str], list[Record]]
"""Pide una CVE a cvelistV5 y devuelve sus registros normalizados (sin sellar)."""


@dataclass
class IngestStats:
    stored: int = 0
    duplicates: int = 0
    unknown_cve: int = 0
    fetched_cves: int = 0
    fetch_failed: int = 0
    share_alike_dropped: int = 0
    evaluations: int = 0
    alerts: list[tuple[str, str, str]] = field(default_factory=list)  # (cve, de, a)

    def to_json(self) -> dict[str, Any]:
        return {
            "stored": self.stored,
            "duplicates": self.duplicates,
            "unknown_cve": self.unknown_cve,
            "fetched_cves": self.fetched_cves,
            "fetch_failed": self.fetch_failed,
            "share_alike_dropped": self.share_alike_dropped,
            "evaluations": self.evaluations,
            "alerts": [{"cve": c, "from": f, "to": t} for c, f, t in self.alerts],
        }


def ingest_batches(
    records: Sequence[Record], size: int = INGEST_BATCH, *, whole_cves: bool = True
) -> Iterator[list[Record]]:
    """Lotes de unos `size` registros que dan lo mismo que guardarlos todos de una vez.

    Ni una CVE ni un aviso de `WITHDRAWABLE` se parten entre dos lotes. Una CVE partida guardaría
    sus señales antes que su fila (clave foránea) y se evaluaría dos veces; un aviso partido
    borraría en el segundo lote (R2) lo que guardó el primero. Por eso un lote puede pasar de
    `size`: retiene cada grupo hasta su último registro. `whole_cves=False` ahorra ese índice a las
    fuentes que solo enriquecen.
    """
    if len(records) <= size:
        if records:
            yield list(records)
        return
    if not whole_cves:
        for chunk in batched(records, size, strict=False):
            yield list(chunk)
        return

    # Grupos de CVE unidas por un aviso común (union-find), y dónde sale el último de cada grupo.
    parent: dict[str, str] = {}

    def group(key: str) -> str:
        parent.setdefault(key, key)
        while parent[key] != key:
            parent[key] = parent[parent[key]]
            key = parent[key]
        return key

    for r in records:
        cve = group(r.cve_id)
        advisory = r.value.get("range_source") if r.source in WITHDRAWABLE else None
        if advisory:
            parent[group(f"{r.source} {advisory}")] = cve
    last = {group(r.cve_id): i for i, r in enumerate(records)}

    pending: list[Record] = []
    limit = size
    for i, r in enumerate(records):
        pending.append(r)
        if len(pending) < limit:
            continue
        ready = [p for p in pending if last[group(p.cve_id)] <= i]
        pending = [p for p in pending if last[group(p.cve_id)] > i]
        limit = len(pending) + size
        if ready:
            yield ready
    if pending:
        yield pending


class Ingestor:
    """Guarda una ejecución de un conector y pasa sus hechos nuevos por las reglas."""

    def __init__(
        self,
        engine: Engine,
        instance: Instance,
        audience: AudienceLike,
        lists: RuleLists = EMPTY_LISTS,
        fetch_cve: CveFetcher | None = None,
        fetch_limit: int = DEFAULT_FETCH_LIMIT,
        batch_size: int = INGEST_BATCH,
    ) -> None:
        self.engine = engine
        self.instance = instance
        self.audience = audience
        self.lists = lists
        self.fetch_cve = fetch_cve
        self.fetch_limit = fetch_limit
        self.batch_size = batch_size

    # -- pasos --------------------------------------------------------------------------------

    def _insert_run(self, session: Session, result: SourceRunResult) -> int:
        stmt = insert(SourceRun).values(**result.to_row()).returning(SourceRun.id)
        return session.execute(stmt).scalar_one()

    def _category(self, value: Mapping[str, Any]) -> str | None:
        ref = ProductRef(
            value.get("vendor"), value.get("product"), value.get("cpe"), value.get("purl")
        )
        found = producto_expuesto([ref], self.lists)
        return found.category if found else None

    def _store(self, session: Session, r: Record) -> int | None:
        """Guarda un hecho en su tabla. Devuelve el id de la señal (o None)."""
        row = r.to_row()
        if r.entity is Entity.VULNERABILITY:
            row["cwe"] = list(row.get("cwe") or [])
            stmt = insert(Vulnerability).values(**row)
            cols = {c: stmt.excluded[c] for c in (*VULN_COLUMNS, "observed_at", "source")}
            cols["source_published_at"] = stmt.excluded.source_published_at
            cols["baseline"] = Vulnerability.baseline & stmt.excluded.baseline
            session.execute(stmt.on_conflict_do_update(index_elements=["cve_id"], set_=cols))
            return None
        if r.entity is Entity.AFFECTED_PRODUCT:
            row["ranges"] = _jsonable(row.get("ranges") or [])
            row.setdefault("range_source", r.source)
            row["range_source"] = row["range_source"] or r.source
            row["category"] = self._category(row)
            session.execute(insert(AffectedProduct).values(**row))
            return None
        row["value"] = _jsonable(row["value"])
        return session.execute(insert(Signal).values(**row).returning(Signal.id)).scalar_one()

    def _seen(self, session: Session, source: str, keys: Iterable[str]) -> dict[str, FactSeen]:
        ks = list(keys)
        if not ks:
            return {}
        rows = session.scalars(
            select(FactSeen).where(FactSeen.source == source, FactSeen.fact_key.in_(ks))
        )
        return {r.fact_key: r for r in rows}

    @staticmethod
    def _mark(marks: list, source: str, key: str, r: Record, run_id: int, stored: bool) -> None:
        marks.append(
            {
                "source": source,
                "fact_key": key,
                "cve_id": r.cve_id,
                "run_id": run_id,
                "baseline": r.baseline,
                "first_observed_at": r.observed_at,
                "stored": stored,
            }
        )

    @staticmethod
    def _flush_marks(session: Session, marks: list) -> None:
        """Huella de los hechos, en lotes. Si ya estaba, solo cambian `stored` y `run_id`."""
        stmt = insert(FactSeen)
        stmt = stmt.on_conflict_do_update(
            index_elements=["source", "fact_key"],
            set_={"stored": stmt.excluded.stored, "run_id": stmt.excluded.run_id},
        )
        for i in range(0, len(marks), MARK_BATCH):
            session.execute(stmt, marks[i : i + MARK_BATCH])
        marks.clear()

    def _fetch(self, cve_id: str, at: datetime, stats: IngestStats) -> list[Record]:
        if self.fetch_cve is None or stats.fetched_cves + stats.fetch_failed >= self.fetch_limit:
            return []
        try:
            recs = self.fetch_cve(cve_id)
        except Exception:  # la CVE se reintenta cuando su fuente vuelva a enviar el hecho
            stats.fetch_failed += 1
            return []
        stats.fetched_cves += 1
        return [replace(r, observed_at=at, baseline=False) for r in recs if r.cve_id == cve_id]

    # -- ejecución -----------------------------------------------------------------------------

    def save(self, result: SourceRunResult) -> tuple[int, IngestStats]:
        """Guarda la ejecución. Si es `ok`, también sus hechos nuevos y lo que digan las reglas."""
        stats = IngestStats()
        with Session(self.engine) as session, session.begin():
            run_id = self._insert_run(session, result)
            if result.status not in (RunStatus.OK, RunStatus.PARTIAL):
                return run_id, stats
            whole_cves = result.source not in ENRICHMENT_ONLY
            for chunk in ingest_batches(result.records, self.batch_size, whole_cves=whole_cves):
                records = [r for r in chunk if not r.share_alike]
                stats.share_alike_dropped += len(chunk) - len(records)
                audit(self.instance, records)  # la instancia pública nunca guarda `restricted`
                batch = self._ingest(session, result, run_id, records, stats)
                if batch is not None:
                    stats.evaluations += len(batch.evaluations)
                    stats.alerts += [
                        (c.cve_id, c.level_from.label, c.level_to.label) for c in batch.alerts
                    ]
                # Las huellas se escriben sin pasar por el ORM: sin esto, el lote siguiente podría
                # leer una copia vieja, y las filas leídas se quedarían en memoria.
                session.expunge_all()
            session.execute(
                update(SourceRun)
                .where(SourceRun.id == run_id)
                .values(items_new=stats.stored + stats.unknown_cve)
            )
            if result.baseline_completed:
                session.execute(
                    update(Source)
                    .where(Source.name == result.source, Source.baseline_completed_at.is_(None))
                    .values(baseline_completed_at=result.finished_at)
                )
        return run_id, stats

    def _ingest(
        self,
        session: Session,
        result: SourceRunResult,
        run_id: int,
        records: list[Record],
        stats: IngestStats,
    ) -> BatchResult | None:
        now = result.started_at
        by_key: dict[str, Record] = {}
        for r in records:
            by_key.setdefault(fact_key(r), r)
        seen = self._seen(session, result.source, by_key)
        known = known_cves(session, {r.cve_id for r in by_key.values()})
        known |= {r.cve_id for r in by_key.values() if r.entity is Entity.VULNERABILITY}

        to_store: list[Record] = []
        fetched: list[Record] = []
        marks: list[dict[str, Any]] = []
        # R3: una vulnerabilidad se compara con su valor vigente en la tabla, no con las huellas
        # históricas de FactSeen: así A→B→A vuelve a guardar A. Los productos afectados siguen con
        # la huella (sus rangos los sustituye R2 de golpe), y repetir el valor vigente es duplicado.
        current: dict[str, str] = {}
        cve_ids = {r.cve_id for r in by_key.values() if r.entity is Entity.VULNERABILITY}
        if cve_ids:
            for row in session.scalars(
                select(Vulnerability).where(Vulnerability.cve_id.in_(cve_ids))
            ):
                current[row.cve_id] = fact_key(vuln_record(row))
        for key, r in by_key.items():
            s = seen.get(key)
            if s is not None and s.stored:
                reverted = r.entity is Entity.VULNERABILITY and current.get(r.cve_id, key) != key
                if not reverted:
                    stats.duplicates += 1
                    continue
            if r.cve_id not in known:
                # Solo la primera vez que se ve, y solo si puede subir el nivel tras la carga
                # inicial: si cvelistV5 no la tiene, no se reintenta en cada ejecución.
                wants_cve = (
                    s is None
                    and not r.baseline
                    and r.entity is Entity.SIGNAL
                    and r.kind in LEVEL_KINDS
                    and is_cve_id(r.cve_id)
                )
                extra = self._fetch(r.cve_id, now, stats) if wants_cve else []
                if any(x.entity is Entity.VULNERABILITY for x in extra):
                    fetched.extend(extra)
                    known.add(r.cve_id)
                elif r.kind == "kev_cisa" and r.license_class == LicenseClass.OPEN:
                    # KEV trae una CVE pública aunque el registro CVE tarde en llegar.
                    to_store.append(kev_vulnerability(r))
                    known.add(r.cve_id)
                else:
                    if s is None and r.source not in ENRICHMENT_ONLY:
                        self._mark(marks, result.source, key, r, run_id, stored=False)
                        stats.unknown_cve += 1
                    continue
            if s is not None:  # visto antes con su CVE desconocida: conserva su primera marca
                r = replace(r, baseline=s.baseline, observed_at=s.first_observed_at)
            self._mark(marks, result.source, key, r, run_id, stored=True)
            to_store.append(r)

        # Lo traído de cvelistV5 cuenta como hecho de cvelistV5 (si no se tenía ya).
        fetched_new: list[Record] = []
        for src in sorted({r.source for r in fetched}):
            mine = {fact_key(r): r for r in fetched if r.source == src}
            already = self._seen(session, src, mine)
            for key, r in mine.items():
                if key in already and already[key].stored:
                    continue
                self._mark(marks, src, key, r, run_id, stored=True)
                fetched_new.append(r)
        self._flush_marks(session, marks)
        to_store = fetched_new + to_store
        if not to_store:
            return None

        touched = {r.cve_id for r in to_store}
        before = load_records(session, touched)
        levels = load_levels(session, touched)
        history = load_history(session, touched, self.audience.name)
        rules = RuleEngine(self.audience, self.lists, baselines=baselines(session))
        for cve in touched:
            rules.restore(cve, before[cve], levels.get(cve, Level.NONE), history[cve])

        # Primero las CVE (claves foráneas), luego productos y señales.
        order = {Entity.VULNERABILITY: 0, Entity.AFFECTED_PRODUCT: 1, Entity.SIGNAL: 2}
        # R2: sustitución atómica de AffectedProduct para fuentes que emiten retiradas.
        # Cada par (source, range_source) es el conjunto completo de un aviso; la
        # retirada se representa con ranges=[] y se traduce en un conjunto vacío.
        replaced: set[tuple[str, str]] = set()
        dropped: list[Record] = []
        for r in to_store:
            if r.entity is not Entity.AFFECTED_PRODUCT or r.source not in WITHDRAWABLE:
                continue
            rs = r.value.get("range_source", "")
            if not rs:
                continue
            key = (r.source, rs)
            if key in replaced:
                continue
            replaced.add(key)
            session.execute(
                delete(AffectedProduct).where(
                    AffectedProduct.source == r.source,
                    AffectedProduct.range_source == rs,
                )
            )
            # ranges vacío = retirada: no se inserta nada.
            if not r.value.get("ranges"):
                dropped.append(r)
        to_store = [r for r in to_store if r not in dropped]
        signal_ids: dict[int, int] = {}
        epss_batch = result.source == "epss" and all(r.entity is Entity.SIGNAL for r in to_store)
        if epss_batch:
            rows = [r.to_row() for r in to_store]
            for row in rows:
                row["value"] = _jsonable(row["value"])
            stmt = insert(Signal.__table__).returning(Signal.id, sort_by_parameter_order=True)
            ids = session.scalars(stmt, rows)
            signal_ids = {id(r): sid for r, sid in zip(to_store, ids, strict=True)}
        else:
            for r in sorted(to_store, key=lambda x: order[x.entity]):
                sid = self._store(session, r)
                if sid is not None:
                    signal_ids[id(r)] = sid
        stats.stored += len(to_store)

        batch = rules.ingest(to_store, now)
        if epss_batch:
            if batch.evaluations:
                session.execute(
                    insert(RuleEvaluation.__table__).returning(RuleEvaluation.id),
                    [ev.to_row(signal_ids.get(id(ev.trigger))) for ev in batch.evaluations],
                )
        else:
            for ev in batch.evaluations:
                trigger = signal_ids.get(id(ev.trigger)) if ev.trigger is not None else None
                session.execute(insert(RuleEvaluation).values(**ev.to_row(trigger)))
        for change in batch.changes:
            self._save_change(session, change, signal_ids)
        return batch

    def _save_change(self, session: Session, change: LevelChange, signal_ids: dict) -> None:
        trigger = signal_ids.get(id(change.trigger)) if change.trigger is not None else None
        stmt = insert(Alert).values(
            alert_id=change.alert_id,
            cve_id=change.cve_id,
            level=change.level_to.label,
            reason=list(change.reason),
            status=ALERT_STATUS,
            first_published_at=change.at,
            modified_at=change.at,
        )
        session.execute(
            stmt.on_conflict_do_update(
                index_elements=["alert_id"],
                set_={
                    "level": stmt.excluded.level,
                    "reason": stmt.excluded.reason,
                    "modified_at": stmt.excluded.modified_at,
                },
            )
        )
        session.execute(insert(AlertLevelHistory).values(**change.to_row(trigger)))


# -- feed publicado ------------------------------------------------------------------------------


def get_state(session: Session, name: str) -> dict[str, Any]:
    value = session.scalar(select(JobState.value).where(JobState.name == name))
    return dict(value or {})


def set_state(session: Session, name: str, value: Mapping[str, Any], at: datetime) -> None:
    stmt = insert(JobState).values(name=name, value=_jsonable(dict(value)), updated_at=at)
    session.execute(
        stmt.on_conflict_do_update(
            index_elements=["name"],
            set_={"value": stmt.excluded.value, "updated_at": stmt.excluded.updated_at},
        )
    )


def touched_since(
    session: Session,
    run_id: int,
    max_run_id: int,
    history_id: int,
    *,
    after_cve: str | None = None,
    limit: int | None = None,
) -> tuple[set[str], tuple[int, str] | None]:
    """CVE con hechos guardados por ejecuciones posteriores a la marca o con cambios de nivel.

    Con `limit`, como mucho esas CVE de hechos, en orden `(run_id, cve_id)`: devuelve además el
    cursor `(run_id, cve_id)` de la última si quedaba más (si no, `None`). `after_cve` reanuda un
    lote cortado: hechos del propio `run_id` con `cve_id` posterior, y los de ejecuciones
    posteriores. Sin `after_cve`, `run_id` ya está entero publicado.
    """
    after = FactSeen.run_id > run_id
    if after_cve is not None:
        after = after | ((FactSeen.run_id == run_id) & (FactSeen.cve_id > after_cve))
    stmt = (
        select(FactSeen.run_id, FactSeen.cve_id)
        .where(FactSeen.stored, after, FactSeen.run_id <= max_run_id)
        .group_by(FactSeen.run_id, FactSeen.cve_id)
        .order_by(FactSeen.run_id, FactSeen.cve_id)
    )
    if limit is not None:
        stmt = stmt.limit(limit + 1)  # una de más para saber si queda algo
    rows = [(int(r), str(c)) for r, c in session.execute(stmt)]
    cursor: tuple[int, str] | None = None
    if limit is not None and len(rows) > limit:
        rows = rows[:limit]
        cursor = rows[-1]
    cves = {c for _r, c in rows}
    cves |= set(
        session.scalars(
            select(Alert.cve_id)
            .join(AlertLevelHistory, AlertLevelHistory.alert_id == Alert.alert_id)
            .where(AlertLevelHistory.id > history_id)
            .distinct()
        )
    )
    return cves, cursor


def max_ids(session: Session) -> tuple[int, int]:
    run = session.scalar(select(func.max(SourceRun.id))) or 0
    hist = session.scalar(select(func.max(AlertLevelHistory.id))) or 0
    return run, hist


def load_feed_records(
    session: Session, idents: Iterable[str] | None = None
) -> list[tuple[str, bytes, Level]]:
    stmt = select(FeedRecord.id, FeedRecord.body, FeedRecord.level)
    if idents is not None:
        ids = sorted(set(idents))
        if not ids:
            return []
        stmt = stmt.where(FeedRecord.id.in_(ids))
    return [(i, bytes(b), Level.parse(lv)) for i, b, lv in session.execute(stmt)]


def alerting_ids(session: Session) -> set[str]:
    """CVE con una alerta efectiva; el nivel calculado del feed `all` no basta."""
    return set(session.scalars(select(Alert.alert_id).where(Alert.level != "none")))


@dataclass(frozen=True)
class InheritedLevel:
    """Una alerta cuya última evaluación de reglas tiene `result_level = none` (VS-RULES-2)."""

    cve_id: str
    level: str  # publicado (`alert.level`)
    evaluated_at: datetime
    eligible: bool
    computed_level: str | None  # NULL en filas anteriores a la migración 0004

    @property
    def kind(self) -> str:
        """`kept`: no elegible y las reglas siguen dando su nivel (coherente). `below`: las reglas
        dan menos que lo publicado (el nivel no baja solo). `unknown`: fila sin `computed_level`."""
        if self.computed_level is None:
            return "unknown"
        return "kept" if Level.parse(self.computed_level) >= Level.parse(self.level) else "below"


def inherited_levels(session: Session, levels: Iterable[str] = ("A",)) -> list[InheritedLevel]:
    """Alertas con nivel publicado en `levels` cuya **última** evaluación dio `none` en el embudo.

    Solo lectura. Es el barrido de VS-RULES-2: separa las que solo son «no elegibles» (`kept`) de
    las que de verdad tienen las reglas por debajo (`below`).
    """
    last = (
        select(
            RuleEvaluation.cve_id,
            RuleEvaluation.evaluated_at,
            RuleEvaluation.eligible,
            RuleEvaluation.result_level,
            RuleEvaluation.computed_level,
        )
        .distinct(RuleEvaluation.cve_id)
        .order_by(
            RuleEvaluation.cve_id, RuleEvaluation.evaluated_at.desc(), RuleEvaluation.id.desc()
        )
        .subquery()
    )
    rows = session.execute(
        select(
            Alert.cve_id, Alert.level, last.c.evaluated_at, last.c.eligible, last.c.computed_level
        )
        .join(last, last.c.cve_id == Alert.cve_id)
        .where(Alert.level.in_(sorted(set(levels))), last.c.result_level == "none")
        .order_by(Alert.cve_id)
    )
    return [InheritedLevel(*r) for r in rows]


def change_columns(entry: ChangeEntry) -> dict[str, Any]:
    """Columnas `type` y `types` de `feed_change` para una entrada (0005, VS-API-5B).

    `type` lleva un solo valor, el de más prioridad, como en 1.0.0: una API anterior a 0005 lo sigue
    leyendo igual. `types` lleva la lista completa, o NULL si la entrada no la tiene.
    """
    return {
        "type": entry.type,
        "types": list(entry.types) if entry.types is not None else None,
    }


def decode_change(
    feed_id: str,
    modified: datetime,
    level: str,
    type_: str,
    types: Sequence[str] | None,
    sha256: str,
) -> ChangeEntry:
    """Entrada del índice desde una fila de `feed_change`.

    `types` NULL (fila anterior a 0005) se lee como `[type]`, pero la entrada sale sin `types`: no
    se sabe qué otros tipos tuvo y su hora sellada debe seguir con los mismos bytes.
    """
    return ChangeEntry(
        feed_id,
        modified,
        Level.parse(level),
        type_,
        sha256,
        tuple(types) if types is not None else None,
    )


def load_feed_entries(session: Session, horizon: datetime) -> dict[str, list[ChangeEntry]]:
    out: dict[str, list[ChangeEntry]] = {"all": [], "alerts": []}
    rows = session.scalars(
        select(FeedChange)
        .where(FeedChange.modified > horizon)
        .order_by(FeedChange.feed, FeedChange.modified, FeedChange.id)
    )
    for r in rows:
        out[r.feed].append(decode_change(r.id, r.modified, r.level, r.type, r.types, r.sha256))
    return out


def _changes(stmt: Select, session: Session) -> list[ChangeEntry]:
    rows = session.scalars(stmt.order_by(FeedChange.modified, FeedChange.id))
    return [decode_change(r.id, r.modified, r.level, r.type, r.types, r.sha256) for r in rows]


def load_changes_after(
    session: Session, feed: str, key: tuple[datetime, str], limit: int
) -> list[ChangeEntry]:
    """Las primeras `limit` entradas del índice posteriores a `(modified, id)`."""
    later = tuple_(FeedChange.modified, FeedChange.id) > tuple_(*key)
    return _changes(select(FeedChange).where(FeedChange.feed == feed, later).limit(limit), session)


def load_changes_between(
    session: Session, feed: str, start: datetime, end: datetime
) -> list[ChangeEntry]:
    """Entradas del índice con `start <= modified < end`."""
    inside = (FeedChange.modified >= start, FeedChange.modified < end)
    return _changes(select(FeedChange).where(FeedChange.feed == feed, *inside), session)


def last_feed_modified(session: Session) -> datetime | None:
    return session.scalar(select(func.max(FeedChange.modified)))


def save_feed(
    session: Session,
    records: Mapping[str, tuple[bytes, str, Level]],
    entries: Mapping[str, Iterable[ChangeEntry]],
    horizon: datetime,
) -> int:
    """Guarda registros publicados y entradas nuevas; poda lo que sale de la retención."""
    for ident, (body, sha, level) in records.items():
        modified = json.loads(body)["modified"]
        stmt = insert(FeedRecord).values(
            id=ident,
            cve_id=ident.removeprefix("VS-"),
            level=level.label,
            modified=datetime.fromisoformat(modified.replace("Z", "+00:00")),
            sha256=sha,
            body=body,
        )
        session.execute(
            stmt.on_conflict_do_update(
                index_elements=["id"],
                set_={c: stmt.excluded[c] for c in ("level", "modified", "sha256", "body")},
            )
        )
    n = 0
    for feed, items in entries.items():
        for e in items:
            session.execute(
                insert(FeedChange)
                .values(
                    feed=feed,
                    modified=e.modified,
                    id=e.id,
                    level=e.level.label,
                    sha256=e.sha256,
                    **change_columns(e),
                )
                .on_conflict_do_nothing()
            )
            n += 1
    session.execute(delete(FeedChange).where(FeedChange.modified <= horizon))
    return n


VULN_PATH_PREFIX = "/v1/vulns/"


def load_signature(session: Session, path: str) -> StoredSignature | None:
    """La firma que dejó el job de publicación para esa ruta (ADR-0026), para la API."""
    row = session.execute(
        select(
            FeedSignature.sha256, FeedSignature.jws, FeedSignature.kid, FeedSignature.body
        ).where(FeedSignature.path == path)
    ).first()
    if row is None:
        return None
    body = None if row.body is None else bytes(row.body)
    return StoredSignature(path, row.sha256, row.jws, row.kid, body)


def signature_hashes(session: Session) -> dict[str, str]:
    """`ruta → sha256` de lo ya firmado (para no volver a firmar lo mismo)."""
    return dict(session.execute(select(FeedSignature.path, FeedSignature.sha256)).all())


def unsigned_record_ids(session: Session, limit: int) -> list[str]:
    """Registros publicados sin firma guardada de sus bytes actuales (relleno, ADR-0026)."""
    path = VULN_PATH_PREFIX + FeedRecord.id + ".json"
    signed = select(FeedSignature.path).where(
        FeedSignature.path == path, FeedSignature.sha256 == FeedRecord.sha256
    )
    stmt = select(FeedRecord.id).where(~signed.exists()).order_by(FeedRecord.id).limit(limit)
    return list(session.scalars(stmt))


def save_signatures(
    session: Session,
    signatures: Iterable[tuple[StoredSignature, datetime | None]],
    now: datetime,
) -> int:
    """Guarda (o sustituye) cada firma con su caducidad y borra las caducadas."""
    n = 0
    for s, expires in signatures:
        stmt = insert(FeedSignature).values(
            path=s.path,
            sha256=s.sha256,
            jws=s.jws,
            kid=s.kid,
            body=s.body,
            signed_at=now,
            expires_at=expires,
        )
        session.execute(
            stmt.on_conflict_do_update(
                index_elements=["path"],
                set_={
                    c: stmt.excluded[c]
                    for c in ("sha256", "jws", "kid", "body", "signed_at", "expires_at")
                },
            )
        )
        n += 1
    session.execute(delete(FeedSignature).where(FeedSignature.expires_at <= now))
    return n


# -- documento del día (ADR-0029) ----------------------------------------------------------------


@dataclass
class DayRows:
    """Lo que lee `job-publish` para el documento público del día (`vs.feed.today`)."""

    runs: list[RunOfDay] = field(default_factory=list)
    cves: list[CveOfDay] = field(default_factory=list)
    ai_calls: list[AiCallOfDay] = field(default_factory=list)
    queued: list[Queued] = field(default_factory=list)
    signed_today: int = 0


def latest_epss(session: Session, cve_ids: Any) -> dict[str, tuple[Any, Any]]:
    """`cve_id → (epss, score_date)` de la última señal EPSS `open` de cada CVE.

    La última por `score_date` (el día de la puntuación) y, a igualdad, la última observada. Los
    valores salen tal cual de JSONB: los valida quien los publica (`vs.feed.today`).
    """
    score_date = Signal.value["score_date"].astext
    stmt = (
        select(Signal.cve_id, Signal.value)
        .where(
            Signal.cve_id.in_(cve_ids),
            Signal.kind == "epss",
            Signal.license_class == LicenseClass.OPEN,
        )
        .distinct(Signal.cve_id)
        .order_by(
            Signal.cve_id,
            score_date.desc().nulls_last(),
            Signal.observed_at.desc(),
            Signal.id.desc(),
        )
    )
    out: dict[str, tuple[Any, Any]] = {}
    for cve, value in session.execute(stmt):
        v = value if isinstance(value, dict) else {}
        out[cve] = (v.get("epss"), v.get("score_date"))
    return out


def kev_names(session: Session, cve_ids: Any) -> dict[str, tuple[Any, Any]]:
    """`cve_id → (vendorProject, product)` de la última señal KEV `open` de cada CVE."""
    stmt = (
        select(Signal.cve_id, Signal.value)
        .where(
            Signal.cve_id.in_(cve_ids),
            Signal.kind == "kev_cisa",
            Signal.license_class == LicenseClass.OPEN,
        )
        .order_by(Signal.cve_id, Signal.observed_at.desc(), Signal.id.desc())
    )
    out: dict[str, tuple[Any, Any]] = {}
    for cve, value in session.execute(stmt):
        if cve not in out:
            v = value if isinstance(value, dict) else {}
            out[cve] = (v.get("vendor_project"), v.get("product"))
    return out


def _named(*candidates: Any) -> Any:
    """El primer valor que es un nombre (no `n/a`, `unknown`…), sin normalizar; o None."""
    return next((c for c in candidates if normalize_name(c)), None)


def _day_product(
    v: Vulnerability,
    products: list[AffectedProduct],
    lists: RuleLists,
    kev: tuple[Any, Any] | None = None,
) -> tuple[str | None, str | None, str | None, tuple[str, ...]]:
    """(fabricante, producto, categoría expuesta, CPE) de una CVE para el documento del día.

    Fabricante y producto: los de `vulnerability` y, si faltan o son un marcador vacío de CVE 5
    (`n/a`), los del primer `affected_product` que los tenga; y, como último respaldo, los de KEV
    (`vendorProject`, `product`), que traen las CVE antiguas en A con `affected` en `n/a`
    (VS-DATA-1). Sin normalizar: lo hace `vs.feed.today`. KEV no entra en la categoría: esa sale
    de las mismas referencias que usan las reglas (`producto_expuesto`), como `assess`; sin
    listas, la que se guardó con el producto al ingerirlo.
    """
    kev_vendor, kev_product = kev or (None, None)
    vendor = _named(v.vendor, *(p.vendor for p in products), kev_vendor)
    product = _named(v.product, *(p.product for p in products), kev_product)
    refs = [ProductRef(v.vendor, v.product)]
    refs += [ProductRef(p.vendor, p.product, p.cpe, p.purl) for p in products]
    found = producto_expuesto(refs, lists)
    category = found.category if found else next((p.category for p in products if p.category), None)
    cpes = tuple(dict.fromkeys(p.cpe for p in products if p.cpe))
    return vendor, product, category, cpes


def cve_products(
    session: Session, cve_ids: Iterable[str], lists: RuleLists = EMPTY_LISTS
) -> dict[str, tuple[str | None, str | None, str | None, tuple[str, ...]]]:
    """`cve_id → (fabricante, producto, categoría, CPE)` como en el documento del día (`open`)."""
    ids = sorted(set(cve_ids))
    if not ids:
        return {}
    products: dict[str, list[AffectedProduct]] = {}
    for p in session.scalars(
        select(AffectedProduct)
        .where(AffectedProduct.cve_id.in_(ids), AffectedProduct.license_class == LicenseClass.OPEN)
        .order_by(AffectedProduct.cve_id, AffectedProduct.id)
    ):
        products.setdefault(p.cve_id, []).append(p)
    kev = kev_names(session, ids)
    return {
        v.cve_id: _day_product(v, products.get(v.cve_id, []), lists, kev.get(v.cve_id))
        for v in session.scalars(
            select(Vulnerability).where(
                Vulnerability.cve_id.in_(ids), Vulnerability.license_class == LicenseClass.OPEN
            )
        )
    }


def load_day(
    session: Session, start: datetime, end: datetime, lists: RuleLists = EMPTY_LISTS
) -> DayRows:
    """Hechos del día `[start, end)` para el documento público. Solo clase `open` (CTL-011).

    - CVE del día: las que tienen un hecho nuevo guardado ese día, sin contar las fuentes de solo
      enriquecimiento (el EPSS diario tocaría todas las conocidas). De cada una, la evaluación de
      reglas que resume su día (`day_evaluation`: la elegible de nivel más alto y, a igualdad, la
      última). No la última a secas: el EPSS de ese mismo día la vuelve a evaluar, y esa
      evaluación no es elegible y da `none`.
    - `ai_call` del día, solo `open`. El `dossier` se pasa al generador, que solo saca números y
      códigos de una lista fija.
    - Firmas guardadas en el día, sin contar los propios documentos del día.
    """
    out = DayRows()
    for source, started, status, finished, seen, new, error in session.execute(
        select(
            SourceRun.source,
            SourceRun.started_at,
            SourceRun.status,
            SourceRun.finished_at,
            SourceRun.items_seen,
            SourceRun.items_new,
            SourceRun.error,
        )
        .where(SourceRun.started_at >= start, SourceRun.started_at < end)
        .order_by(SourceRun.started_at, SourceRun.id)
    ):
        # `error` solo para su clase (`vs.feed.today.error_class`): el texto nunca se publica.
        out.runs.append(RunOfDay(source, started, status, finished, seen or 0, new or 0, error))

    day_cves = (
        select(FactSeen.cve_id)
        .where(
            FactSeen.stored,
            FactSeen.first_observed_at >= start,
            FactSeen.first_observed_at < end,
            FactSeen.source.notin_(sorted(ENRICHMENT_ONLY)),
        )
        .distinct()
    )
    by_cve: dict[str, list[RuleEvaluation]] = {}
    for ev in session.scalars(
        select(RuleEvaluation)
        .where(
            RuleEvaluation.cve_id.in_(day_cves),
            RuleEvaluation.evaluated_at >= start,
            RuleEvaluation.evaluated_at < end,
        )
        .order_by(RuleEvaluation.cve_id, RuleEvaluation.evaluated_at, RuleEvaluation.id)
    ):
        by_cve.setdefault(ev.cve_id, []).append(ev)
    chosen: dict[str, RuleEvaluation] = {}
    for cve, evs in by_cve.items():
        best = day_evaluation(evs)
        if best is not None:
            chosen[cve] = best
    if chosen:
        vulns = {
            v.cve_id: v
            for v in session.scalars(
                select(Vulnerability).where(
                    Vulnerability.cve_id.in_(day_cves),
                    Vulnerability.license_class == LicenseClass.OPEN,
                )
            )
        }
        # Comprensión y no dict(Result): Result tiene keys() y dict() lo trataría como un mapping.
        levels = {
            cve: level
            for cve, level in session.execute(
                select(Alert.cve_id, Alert.level).where(Alert.cve_id.in_(day_cves))
            )
        }
        decided: dict[str, str] = {}
        rules_reason: dict[str, tuple[str, ...]] = {}
        for cve, by, reason in session.execute(
            select(Alert.cve_id, AlertLevelHistory.decided_by, AlertLevelHistory.reason)
            .join(Alert, Alert.alert_id == AlertLevelHistory.alert_id)
            .where(Alert.cve_id.in_(day_cves))
            .order_by(AlertLevelHistory.at, AlertLevelHistory.id)
        ):
            decided[cve] = by
            if by == "rules":
                rules_reason[cve] = tuple(reason or ())
        records = {
            cve: (modified, sha)
            for cve, modified, sha in session.execute(
                select(FeedRecord.cve_id, FeedRecord.modified, FeedRecord.sha256).where(
                    FeedRecord.cve_id.in_(day_cves)
                )
            )
        }
        epss = latest_epss(session, day_cves)
        products: dict[str, list[AffectedProduct]] = {}
        for p in session.scalars(
            select(AffectedProduct)
            .where(
                AffectedProduct.cve_id.in_(day_cves),
                AffectedProduct.license_class == LicenseClass.OPEN,
            )
            .order_by(AffectedProduct.cve_id, AffectedProduct.id)
        ):
            products.setdefault(p.cve_id, []).append(p)
        kev = kev_names(session, day_cves)
        for cve, ev in sorted(chosen.items()):
            v = vulns.get(cve)
            if v is None:  # sin registro `open` de la CVE: no sale
                continue
            modified, sha = records.get(cve, (None, None))
            # Nivel de la alerta, no el calculado: en «Hoy» level_final ≠ none significa «alertó»
            # (contrato today-flow 1.1.0 y front). El calculado va al feed `all` (ADR-0038).
            level = levels.get(cve, "none")
            score, score_date = epss.get(cve, (None, None))
            prods = products.get(cve, [])
            vendor, product, category, cpes = _day_product(v, prods, lists, kev.get(cve))
            out.cves.append(
                CveOfDay(
                    cve_id=cve,
                    source=v.source,
                    source_published_at=v.source_published_at,
                    observed_at=v.observed_at,
                    eligible=ev.eligible,  # la elegida es elegible si alguna del día lo fue
                    exposed=ev.exposed,
                    impact_class=ev.impact_class,
                    exploit_rule=ev.exploit_rule,
                    rules_level=ev.result_level,
                    rules_reason=rules_reason.get(cve, ()) if ev.result_level != "none" else (),
                    rules_version=ev.rules_version,
                    evaluated_at=ev.evaluated_at,
                    level_final=level,
                    decided_by=decided.get(cve, "rules"),
                    published_at=modified,
                    sha256=sha,
                    cvss_vector=v.cvss_vector,
                    epss=score,
                    epss_date=score_date,
                    withdrawn=v.withdrawn_at is not None,
                    baseline=bool(v.baseline),
                    has_product=bool(v.vendor or v.product or prods),
                    vendor=vendor,
                    product=product,
                    category=category,
                    cpes=cpes,
                )
            )

    for call in session.scalars(
        select(AiCall)
        .where(
            AiCall.at >= start,
            AiCall.at < end,
            AiCall.license_class == LicenseClass.OPEN,
            AiCall.alert_id.is_not(None),
        )
        .order_by(AiCall.at, AiCall.id)
    ):
        out.ai_calls.append(
            AiCallOfDay(
                cve_id=str(call.alert_id).removeprefix("VS-"),
                kind=call.kind,
                proposed_level=call.proposed_level,
                final_level=call.final_level,
                blocked_downgrade=bool(call.blocked_downgrade),
                cost_usd=call.cost_usd,
                at=call.at,
                dossier=call.dossier if isinstance(call.dossier, dict) else None,
            )
        )

    for cve, since in session.execute(
        select(Alert.cve_id, Alert.modified_at)
        .where(Alert.level.in_(("B", "C")), Alert.modified_at >= start, Alert.modified_at < end)
        .order_by(Alert.modified_at, Alert.cve_id)
    ):
        out.queued.append(Queued(cve, since))

    # Lo firmado en el día, sin contar los propios documentos del día (no se prueban a sí mismos).
    stmt = (
        select(func.count())
        .select_from(FeedSignature)
        .where(
            FeedSignature.signed_at >= start,
            FeedSignature.signed_at < end,
            FeedSignature.path != TODAY_PATH,
            FeedSignature.path.not_like("/v1/days/%/flow.json"),
        )
    )
    out.signed_today = int(session.scalar(stmt) or 0)
    return out


def counts(session: Session) -> dict[str, int]:
    """Recuento de filas de las tablas principales (para el informe y los logs)."""
    out = {}
    for table in (
        "vulnerability",
        "affected_product",
        "signal",
        "rule_evaluation",
        "alert",
        "feed_record",
        "feed_change",
        "source_run",
        "fact_seen",
    ):
        out[table] = session.scalar(text(f"SELECT count(*) FROM {table}"))  # noqa: S608
    return out


__all__ = [
    "Ingestor",
    "IngestStats",
    "alert_id",
    "connect",
    "counts",
    "cve_products",
    "ensure_sources",
    "fact_key",
    "load_records",
    "source_state",
]
