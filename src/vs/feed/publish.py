"""Publicador del feed de una audiencia: registros, feed completo, feed de alertas y firma.

ADR-0019: dos feeds sobre el mismo modelo. `all` lleva toda CVE nueva o cambiada con su nivel
(`A`, `B`, `C` o `none`); `alerts`, solo las que tienen nivel A, B o C (y la bajada manual de una
que lo tenía, para que el consumidor la vea).

ADR-0022: cada publicador trabaja para **una audiencia**. Todo registro que la audiencia no puede
recibir se descarta antes de construir el documento, así que ni el registro ni su nivel dependen
de datos que esa audiencia no puede ver.

ADR-0008: cada documento sale como bytes exactos (`Document.body`) y su firma JWS detached se
sirve en la misma ruta con `.jws`.

ADR-0026: quien no tiene la clave (la API en Azure) sirve las firmas que dejó el job de
publicación (`StoredSignature`). Una firma guardada solo se usa si sus bytes tienen el mismo
sha256 que el documento que se sirve; si no, se firma en el momento o, sin clave,
`SigningUnavailable` (503).

Todo en memoria: la persistencia (PostgreSQL) y la escritura en R2 quedan fuera de esta tarea.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from vs.feed import cvss
from vs.feed.changes import (
    ChangeEntry,
    ChangeLog,
    CursorError,
    EmptyHourError,
    Gone,
    hour_of,
)
from vs.feed.config import (
    ALERTS_LATEST_SCHEMA_VERSION,
    CHANGES_SCHEMA_VERSION,
    FEED_SCHEMA_VERSION,
    HEAD_TTL_SECONDS,
    FeedConfig,
)
from vs.feed.devices import DeviceTypes, first_name
from vs.feed.osv import (
    CHANGE_TYPES,
    alert_id,
    build_record,
    canonical_bytes,
    product_names,
    sha256_hex,
    ts,
)
from vs.feed.sign import KidAlias, Signer, jwks, sign_detached
from vs.feed.snapshot import (
    ZIP,
    IndexRow,
    build_manifest,
    is_live,
    pack,
    path_day,
    snapshot_path,
)
from vs.rules.engine import AudienceLike, LevelChange, RuleEngine, assess
from vs.rules.levels import Level
from vs.rules.lists import EMPTY_LISTS, RuleLists
from vs.sources.base import Record
from vs.sources.health import SourceHealth

JSON = "application/json"
JWS = "application/jose"
IMMUTABLE = "public, max-age=31536000, immutable"
HEAD = f"public, max-age={HEAD_TTL_SECONDS}"
KEYS_PATH = "/.well-known/vuln-sentinel/keys.json"
LATEST_PATH = "/v1/feed/alerts/latest.json"
_TICK = timedelta(microseconds=1)


@dataclass(frozen=True)
class StoredSignature:
    """Lo que el job de publicación deja firmado para la API (ADR-0026, tabla `feed_signature`).

    `sha256` es el de los bytes firmados. `jws` es None en lo que no se firma (`keys.json`).
    `body` solo en los documentos que la API no puede reconstruir igual.
    """

    path: str
    sha256: str
    jws: str | None
    kid: str
    body: bytes | None = None

    def __post_init__(self) -> None:
        if self.body is not None and sha256_hex(self.body) != self.sha256:
            raise ValueError(f"el cuerpo guardado de {self.path} no tiene el sha256 declarado")


@dataclass(frozen=True)
class Document:
    """Un documento publicable: ruta, bytes exactos y cabeceras HTTP."""

    path: str
    body: bytes
    headers: Mapping[str, str]
    status: int = 200

    @property
    def sha256(self) -> str:
        return sha256_hex(self.body)


@dataclass
class _Published:
    record: dict[str, Any]
    body: bytes
    sha256: str
    level: Level


@dataclass(frozen=True)
class FeedStatus:
    """Estado del monitor que lleva el índice «head» para el vigilante externo (PLAN §11).

    `modified` es el final de la última ejecución completa del job de publicación, haya cambiado
    algo o no: así un día tranquilo no parece un monitor parado. `sources` es la salud de cada
    fuente (`vs.sources.health`), con las que están en UNKNOWN y desde cuándo.
    """

    modified: datetime
    sources: tuple[SourceHealth, ...]

    def __post_init__(self) -> None:
        if self.modified.tzinfo is None:
            raise ValueError("modified sin zona horaria")
        names = [s.source for s in self.sources]
        if len(names) != len(set(names)):
            raise ValueError(f"fuentes repetidas en el estado: {names}")

    def to_json(self) -> dict[str, Any]:
        return {
            "modified": ts(self.modified),
            "sources": [s.to_json() for s in sorted(self.sources, key=lambda s: s.source)],
        }


@dataclass
class PublishStats:
    dropped_by_rights: int = 0
    dropped_share_alike: int = 0
    unchanged: int = 0
    published: int = 0
    by_type: dict[str, int] = field(default_factory=dict)


def _content(record: Mapping[str, Any]) -> bytes:
    """Lo que define si un registro ha cambiado: todo salvo `modified` y la lista de cambios."""
    doc = {k: v for k, v in record.items() if k != "modified"}
    ext = dict(doc["database_specific"]["vuln_sentinel"])
    ext.pop("changes", None)
    doc["database_specific"] = {**doc["database_specific"], "vuln_sentinel": ext}
    return canonical_bytes(doc)


def _ranges(record: Mapping[str, Any]) -> bool:
    return any(a.get("ranges") or a.get("versions") for a in record.get("affected") or [])


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def snapshot_headers(sha256: str) -> dict[str, str]:
    """Cabeceras del zip del snapshot: inmutable y con `ETag` = sha256 de sus bytes."""
    return {
        "Content-Type": ZIP,
        "X-VS-Schema": FEED_SCHEMA_VERSION,
        "ETag": f'"{sha256}"',
        "Cache-Control": IMMUTABLE,
    }


def snapshot_documents(row: StoredSignature | None) -> tuple[Document, Document] | None:
    """(zip, firma) de una fila guardada de snapshot. La firma es la que dejó publish: aquí no se
    firma nada (ADR-0026). None sin fila, sin cuerpo o sin firma.

    El `ETag` es el `sha256` de la fila, que `StoredSignature` ya comprobó contra el cuerpo: no se
    vuelve a hashear el zip."""
    if row is None or row.body is None or not row.jws:
        return None
    doc = Document(row.path, row.body, snapshot_headers(row.sha256))
    jws_headers = {
        "Content-Type": JWS,
        "X-VS-Schema": FEED_SCHEMA_VERSION,
        "Cache-Control": IMMUTABLE,
    }
    return doc, Document(row.path + ".jws", row.jws.encode("ascii"), jws_headers)


def latest_entry(
    ident: str, record: Mapping[str, Any], level: Level, sha256: str
) -> dict[str, Any]:
    """Entrada de `alerts/latest.json` 1.1.0 (`docs/feed/alerts-latest-1.x.md`).

    Todo sale del registro publicado; nada se calcula aparte ni se inventa. `null` es «no hay
    dato». El nivel es el publicado: una CVE retirada lo conserva (`withdrawn: true`) hasta que
    una persona lo baje (decisión 2 de VS-DATA-1, opción b).
    """
    ext = record["database_specific"]["vuln_sentinel"]
    history = ext.get("level_history") or []
    alerted = [_parse(h["at"]) for h in history if h.get("level") in ("A", "B", "C")]
    to_current = [h["at"] for h in history if h.get("level") == level.label]
    severity = record.get("severity") or []
    score = cvss.base_score(severity[0].get("score"))[1] if severity else None
    withdrawn = record.get("withdrawn")
    return {
        "id": ident,
        "modified": record["modified"],
        "level": level.label,
        "sha256": sha256,
        "vendor": ext.get("vendor"),
        "product": ext.get("product"),
        "device_type": ext.get("device_type"),
        "cvss_score": score,
        "kev_due_date": ext["signals"]["kev"].get("due_date"),
        "first_alerted_at": ts(min(alerted)) if alerted else None,
        "level_changed_at": to_current[-1] if to_current else None,
        "withdrawn": withdrawn is not None,
        "withdrawn_at": withdrawn,
    }


def changes_page_version(entries: Iterable[ChangeEntry]) -> str:
    """Versión de una página sellada (VS-API-5).

    Una hora cerrada es inmutable: si todas sus entradas son anteriores a 1.1.0 (sin `types`), se
    sirve en 1.0.0 con los mismos bytes que se firmaron entonces. En cuanto lleva una entrada con
    `types`, es 1.1.0. La cabeza (`changes_head`) no es inmutable y va siempre en 1.1.0.
    """
    if any(e.types is not None for e in entries):
        return CHANGES_SCHEMA_VERSION
    return "1.0.0"


def classify(
    prev: Mapping[str, Any] | None,
    new: Mapping[str, Any],
    epss_jump: float | None = None,
) -> list[str]:
    """Tipos de cambio entre dos versiones del registro, en orden de prioridad (PLAN.md §3).

    `epss_jump` es el umbral de salto de EPSS; sin umbral no se emite (lo decide Juan).
    """
    if prev is None:
        return ["new"]
    p = prev["database_specific"]["vuln_sentinel"]
    n = new["database_specific"]["vuln_sentinel"]
    out = []
    if new.get("withdrawn") and not prev.get("withdrawn"):
        out.append("withdrawn")
    if Level.parse(n["level"]) > Level.parse(p["level"]):
        out.append("level_up")
    if n["signals"]["kev"]["cisa"] and not p["signals"]["kev"]["cisa"]:
        out.append("kev_added")
    if len(n["signals"]["exploits"]) > len(p["signals"]["exploits"]):
        out.append("poc_added")
    if set(n["signals"]["fix"]["versions"]) - set(p["signals"]["fix"]["versions"]):
        out.append("fix_released")
    if _ranges(new) and not _ranges(prev):
        out.append("range_completed")
    if epss_jump is not None:
        delta = (n["signals"].get("epss") or {}).get("delta_7d")
        before = (p["signals"].get("epss") or {}).get("delta_7d")
        if delta is not None and delta >= epss_jump and (before is None or before < epss_jump):
            out.append("epss_jump")
    out = out or ["updated"]
    return sorted(out, key=CHANGE_TYPES.index)


class FeedPublisher:
    """Feed completo y de alertas de **una audiencia**, firmados."""

    def __init__(
        self,
        audience: AudienceLike,
        config: FeedConfig,
        signer: Signer,
        lists: RuleLists = EMPTY_LISTS,
        epss_jump: float | None = None,
        devices: DeviceTypes | None = None,
    ) -> None:
        # Sin `key_id` en la marca, el `kid` es el del firmante (huella de su clave, VS-BRAND-1).
        if config.key_id is not None and signer.kid != config.key_id:
            raise ValueError(f"el kid del firmante ({signer.kid}) no es el de la configuración")
        self.audience = audience
        self.config = config
        self.signer = signer
        self.lists = lists
        self.epss_jump = epss_jump
        # VS-API-2: con la tabla, cada registro lleva `device_type`; sin ella, el de antes.
        self.devices = devices
        self.stats = PublishStats()
        retention = timedelta(days=config.retention_days)
        self.logs = {
            "all": ChangeLog("all", retention, self.snapshot_url),
            "alerts": ChangeLog("alerts", retention, self.snapshot_url),
        }
        self._records: dict[str, _Published] = {}
        self._alerting: set[str] = set()
        self._stored: dict[str, StoredSignature] = {}
        self._last: datetime | None = None
        self.status: FeedStatus | None = None
        # Días con snapshot índice guardado (VS-SNAPSHOT-2). Solo los días: el cuerpo se lee
        # bajo demanda (`snapshot`), no se carga con el feed.
        self.snapshot_days: set[date] = set()

    # -- utilidades -----------------------------------------------------------------------------

    def snapshot_url(self, now: datetime) -> str:
        """Último snapshot índice que existe y no ha caducado; sin ninguno, el del día anterior.

        El snapshot de D lo genera la primera publicación tras la medianoche: hasta entonces el
        último que existe es el de D-1, y el enlace del 410 lleva a ese en vez de a un 404. La
        caducidad se mira aquí, con el reloj de la petición, y no en `snapshot_days` (que es de la
        última recarga): así nunca se enlaza un día que publish ya ha borrado o que la ruta del zip
        ya no sirve (`is_live`). Sin ninguno solo pasa antes del primer cierre que publish pudo
        congelar (`vs.jobs.publish.closing_day`) o con publish parado más de la retención.
        """
        yesterday = (now - timedelta(days=1)).date()
        days = [d for d in self.snapshot_days if d <= yesterday and is_live(d, now)]
        return self.config.url(snapshot_path(max(days) if days else yesterday))

    def _allowed(self, records: Iterable[Record]) -> list[Record]:
        out = []
        for r in records:
            if not self.audience.allows(r):
                self.stats.dropped_by_rights += 1
            elif r.share_alike and not self.config.include_share_alike:
                self.stats.dropped_share_alike += 1
            else:
                out.append(r)
        return out

    def _tick(self, now: datetime) -> datetime:
        """`modified` estrictamente creciente en todo el feed: el índice nunca se reordena."""
        when = now if self._last is None or now > self._last else self._last + _TICK
        self._last = when
        return when

    # -- publicación ----------------------------------------------------------------------------

    def publish(
        self,
        cve_id: str,
        records: Iterable[Record],
        level: Level,
        history: Sequence[LevelChange],
        now: datetime,
        *,
        alerting: bool | None = None,
    ) -> ChangeEntry | None:
        """Publica (o actualiza) el registro de una CVE. None si no hay nada nuevo que publicar."""
        ident = alert_id(cve_id)
        allowed = [r for r in self._allowed(records) if r.cve_id == cve_id]
        if not allowed:
            return None
        foreign = {c.feed for c in history} - {self.audience.name}
        if foreign:
            raise ValueError(f"historial de niveles de otro feed: {sorted(foreign)}")
        history = [c for c in history if c.cve_id == cve_id]
        previously_alerting = ident in self._alerting
        was_alerting = level is not Level.NONE
        assessment = assess(cve_id, allowed, self.lists)
        # El feed completo informa del peligro calculado incluso durante la carga inicial.
        # La existencia de una alerta se decide por separado (ADR-0012).
        if not history or history[-1].decided_by in ("rules", "ai"):
            level = max(level, assessment.level)
        if alerting is None:
            alerting = was_alerting
        if alerting:
            self._alerting.add(ident)
        else:
            self._alerting.discard(ident)
        reason = (
            list(history[-1].reason)
            if history and level is not Level.NONE
            else list(assessment.reason)
            if level is not Level.NONE
            else []
        )
        prev = self._records.get(ident)
        published = (
            datetime.fromisoformat(prev.record["published"].replace("Z", "+00:00")) if prev else now
        )
        vendors, products, cpes = product_names(allowed)
        device_type = None
        if self.devices is not None:
            device_type = self.devices.classify(assessment.category, vendors, products, cpes)

        def build(modified: datetime, changes: list[dict[str, Any]]) -> dict[str, Any]:
            return build_record(
                cve_id,
                allowed,
                level=level,
                level_reason=reason,
                impact_class=assessment.impact_class.value,
                history=history,
                changes=changes,
                published=published,
                modified=modified,
                lists=self.lists,
                device_type=device_type,
                vendor=first_name(*vendors),
                product=first_name(*products),
            )

        old_changes = prev.record["database_specific"]["vuln_sentinel"]["changes"] if prev else []
        draft = build(now, old_changes)
        if prev is not None and _content(draft) == _content(prev.record):
            self.stats.unchanged += 1
            return None

        modified = self._tick(now)
        types = classify(prev.record if prev else None, draft, self.epss_jump)
        new_changes = []
        for t in types:
            change: dict[str, Any] = {"type": t, "at": ts(modified)}
            if t == "level_up" or (t == "updated" and prev and prev.level != level):
                change.update(level_from=prev.level.label if prev else "none", level_to=level.label)
            new_changes.append(change)
        record = build(modified, [*old_changes, *new_changes])
        body = canonical_bytes(record)
        digest = sha256_hex(body)
        entry = ChangeEntry(ident, modified, level, types[0], digest, tuple(types))
        self.logs["all"].append(entry)
        if alerting or previously_alerting:
            self.logs["alerts"].append(entry)
        self._records[ident] = _Published(record, body, digest, level)
        self.stats.published += 1
        self.stats.by_type[types[0]] = self.stats.by_type.get(types[0], 0) + 1
        return entry

    def restore(
        self,
        records: Iterable[tuple[str, bytes, Level]],
        entries: Mapping[str, Iterable[ChangeEntry]] | None = None,
        last_modified: datetime | None = None,
        alerting_ids: Iterable[str] | None = None,
    ) -> None:
        """Carga el estado publicado guardado (`vs.store`): registros e índices de cambios.

        `records` son `(id, bytes exactos, nivel)`. Las entradas de cada índice llegan en orden
        `(modified, id)`. `last_modified` es el último `modified` publicado, aunque no se haya
        cargado su entrada: el siguiente `modified` será posterior.
        """
        for ident, body, level in records:
            record = json.loads(body)
            self._records[ident] = _Published(record, bytes(body), sha256_hex(body), level)
        for feed, items in (entries or {}).items():
            log = self._log(feed)
            for e in items:
                log.append(e)
        self._alerting = (
            set(alerting_ids)
            if alerting_ids is not None
            else {e.id for e in self.logs["alerts"].entries()}
        )
        stamps = [log.last_modified for log in self.logs.values() if log.last_modified]
        if last_modified is not None:
            stamps.append(last_modified)
        if stamps:
            latest = max(stamps)
            self._last = latest if self._last is None else max(self._last, latest)

    def published_records(self) -> dict[str, tuple[bytes, str, Level]]:
        """`id → (bytes, sha256, nivel)` de todo lo publicado en memoria (para guardarlo)."""
        return {i: (p.body, p.sha256, p.level) for i, p in self._records.items()}

    def publish_from_engine(
        self, engine: RuleEngine, now: datetime, cve_ids: Iterable[str] | None = None
    ) -> list[ChangeEntry]:
        """Publica las CVE del motor de reglas del mismo feed, con su nivel publicado."""
        if engine.audience.name != self.audience.name:
            raise ValueError(
                f"el motor es del feed '{engine.audience.name}', no de '{self.audience.name}'"
            )
        ids = sorted(cve_ids) if cve_ids is not None else engine.cve_ids()
        out = []
        for cve in ids:
            entry = self.publish(
                cve,
                engine.records(cve),
                engine.level(cve),
                engine.history,
                now,
                alerting=engine.level(cve) is not Level.NONE,
            )
            if entry is not None:
                out.append(entry)
        return out

    def prune(self, now: datetime) -> int:
        return sum(log.prune(now) for log in self.logs.values())

    def set_status(self, status: FeedStatus) -> None:
        """Lo fija el job de publicación al terminar cada ejecución. Nunca retrocede."""
        if self.status is not None and status.modified < self.status.modified:
            raise ValueError("el estado del feed no puede retroceder en el tiempo")
        self.status = status

    # -- documentos -----------------------------------------------------------------------------

    def _json(self, path: str, doc: Any, cache: str | None = None, status: int = 200) -> Document:
        return self._json_bytes(path, canonical_bytes(doc), cache, status)

    def json_document(self, path: str, doc: Any, cache: str | None = None) -> Document:
        """Documento JSON canónico (mismos bytes que sirve la API para ese contenido)."""
        return self._json(path, doc, cache)

    def _json_bytes(
        self, path: str, body: bytes, cache: str | None = None, status: int = 200
    ) -> Document:
        headers = {
            "Content-Type": JSON,
            "X-VS-Schema": FEED_SCHEMA_VERSION,
            "ETag": f'"{sha256_hex(body)}"',
        }
        if cache:
            headers["Cache-Control"] = cache
        return Document(path, body, headers, status)

    def load_signatures(self, stored: Iterable[StoredSignature]) -> None:
        """Firmas y documentos que dejó el job de publicación (lo que sirve la API, ADR-0026)."""
        for s in stored:
            self._stored[s.path] = s
            day = path_day(s.path)
            if day is not None:
                self.snapshot_days.add(day)

    # -- snapshot índice (VS-SNAPSHOT-2) ----------------------------------------------------------

    def index_rows(self) -> list[IndexRow]:
        """Lo publicado en memoria como filas del índice (en el job salen de `feed_record`)."""
        return [
            IndexRow(i, _parse(p.record["modified"]), p.level, p.sha256)
            for i, p in self._records.items()
        ]

    def snapshot_document(self, day: date, rows: Iterable[IndexRow]) -> Document:
        """El zip del índice del día `day`, con los registros vigentes a su cierre."""
        body = pack(build_manifest(day, rows))
        return Document(snapshot_path(day), body, snapshot_headers(sha256_hex(body)))

    def snapshot(self, day: date, now: datetime) -> tuple[Document, Document] | None:
        """(zip, firma) del snapshot guardado de `day`; None si no existe, no tiene firma o ha
        caducado en `now`."""
        if not is_live(day, now):
            return None
        return snapshot_documents(self._stored.get(snapshot_path(day)))

    def stored_document(self, path: str, cache: str | None = HEAD) -> Document | None:
        """Documento guardado tal cual lo publicó el job (`alerts/latest.json`, `keys.json`)."""
        s = self._stored.get(path)
        if s is None or s.body is None:
            return None
        return self._json_bytes(path, s.body, cache)

    def signature(self, doc: Document) -> Document:
        """Firma JWS detached de los bytes exactos del documento, en `<ruta>.jws`.

        Usa la firma guardada si es de estos mismos bytes; si no, firma con el firmante, que en un
        proceso sin clave lanza `SigningUnavailable`.
        """
        s = self._stored.get(doc.path)
        if s is not None and s.jws and s.sha256 == doc.sha256:
            jws = s.jws.encode("ascii")
        else:
            jws = sign_detached(doc.body, self.signer).encode("ascii")
        headers = {"Content-Type": JWS, "X-VS-Schema": FEED_SCHEMA_VERSION}
        if "Cache-Control" in doc.headers:
            headers["Cache-Control"] = doc.headers["Cache-Control"]
        return Document(doc.path + ".jws", jws, headers, doc.status)

    def signed(self, doc: Document) -> tuple[Document, Document]:
        return doc, self.signature(doc)

    def record(self, ident: str) -> dict[str, Any]:
        return self._records[ident].record

    def vuln(self, ident: str) -> Document:
        """`/v1/vulns/{id}.json`: el registro OSV completo, con ETag igual a su hash."""
        pub = self._records[ident]
        headers = {
            "Content-Type": JSON,
            "X-VS-Schema": FEED_SCHEMA_VERSION,
            "ETag": f'"{pub.sha256}"',
        }
        return Document(f"/v1/vulns/{ident}.json", pub.body, headers)

    def _log(self, feed: str) -> ChangeLog:
        try:
            return self.logs[feed]
        except KeyError:
            raise ValueError(f"feed no válido: {feed!r}") from None

    def changes_head(
        self, feed: str, since: str | None, now: datetime, limit: int | None = None
    ) -> Document:
        """`/v1/feed/{feed}/changes?since=`: página con cursor. TTL de 60 s.

        Lanza `Gone` si el cursor es más antiguo que la retención y `CursorError` si no es válido.
        """
        log = self._log(feed)
        limit = self.config.page_limit if limit is None else limit
        entries, nxt, more = log.page(since, limit, self.config.max_page_limit, now)
        doc = {
            "schema_version": CHANGES_SCHEMA_VERSION,
            "kind": "changes",
            "feed": feed,
            "sealed": False,
            "generated_at": ts(now),
            "entries": [e.to_json() for e in entries],
            "next": nxt,
            "has_more": more,
        }
        if self.status is not None:
            # `modified` y `sources` los lee el vigilante externo (PLAN §11, `vs.watchdog`).
            doc.update(self.status.to_json())
        return self._json(f"/v1/feed/{feed}/changes", doc, HEAD)

    def sealed_page(
        self, feed: str, hour: str, now: datetime, *, allow_empty: bool = True
    ) -> Document:
        """`/v1/feed/{feed}/changes/{AAAA-MM-DDTHH}.json`: hora cerrada, inmutable.

        Solo se publican y firman las horas con cambios (`sealed_pages`). La API pide
        `allow_empty=False`: una hora sin cambios no existe, como en el estático (VS-REV-1), en vez
        de un 200 cuyo `.jws` no tiene firma guardada (503 en Azure).
        """
        entries = self._log(feed).hour_entries(hour, now)
        if not entries and not allow_empty:
            raise EmptyHourError(f"la hora {hour} no tiene cambios: no hay página sellada")
        doc = {
            "schema_version": changes_page_version(entries),
            "kind": "changes",
            "feed": feed,
            "sealed": True,
            "hour": hour,
            "entries": [e.to_json() for e in entries],
        }
        return self._json(f"/v1/feed/{feed}/changes/{hour}.json", doc, IMMUTABLE)

    def sealed_pages(self, feed: str, now: datetime) -> list[Document]:
        """Todas las horas cerradas dentro de la retención (lo que se escribe en R2)."""
        return [self.sealed_page(feed, h, now) for h in self._log(feed).sealed_hours(now)]

    def current_hour(self, now: datetime) -> str:
        return hour_of(now)

    def alerts_latest(self, now: datetime) -> Document:
        """`/v1/feed/alerts/latest.json` 1.1.0: estado actual de las alertas (A, B y C).

        Cada entrada sale solo del registro firmado (`latest_entry`), así que es la misma tanto si
        el registro se acaba de publicar como si se ha cargado de la base de datos (`restore`).
        """
        alerts = [
            latest_entry(ident, pub.record, pub.level, pub.sha256)
            for ident, pub in self._records.items()
            if ident in self._alerting
        ]
        alerts.sort(key=lambda a: (-Level.parse(a["level"]), a["id"]))
        doc = {
            "schema_version": ALERTS_LATEST_SCHEMA_VERSION,
            "kind": "alerts_latest",
            "feed": "alerts",
            "generated_at": ts(now),
            "alerts": alerts,
        }
        return self._json(LATEST_PATH, doc, HEAD)

    def gone_document(self, path: str, exc: Gone) -> Document:
        return self._json(path, exc.body(), status=410)

    def keys(self, previous: Iterable[Signer] = ()) -> Document:
        """JWKS público con la clave activa y las anteriores aún válidas (rotación por `kid`).

        La activa va la primera. Detrás, la misma clave con cada `kid` anterior de la marca
        (`legacy_key_ids`, VS-BRAND-1): lo firmado con ellos conserva sus bytes y sigue verificando.
        """
        aliases = [KidAlias(self.signer, k) for k in self.config.legacy_key_ids]
        return self._json(KEYS_PATH, jwks([self.signer, *aliases, *previous]), HEAD)


__all__ = [
    "CursorError",
    "Document",
    "FeedPublisher",
    "FeedStatus",
    "Gone",
    "PublishStats",
    "StoredSignature",
    "changes_page_version",
    "classify",
    "latest_entry",
]
