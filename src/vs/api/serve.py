"""Servidor de la API pública sobre PostgreSQL (CMP-002).

    python -m vs.api.serve            # escucha en VS_API_HOST:VS_API_PORT (0.0.0.0:8080)

La aplicación es la de `create_app` (T6). El feed lo lee de lo que guardó el job de publicación
(`feed_record`, `feed_change`, `feed_signature`, `job_state`): `DbFeed` consulta en cada petición
solo lo que sirve, así la memoria no crece con el feed. Las métricas salen de `metric_daily`. En
Azure no hay clave (ADR-0026): las firmas son las de `feed_signature`.

Con `VS_WEB_DIST` sirve además el build del portal en el **mismo origen** (como la prueba de humo
de T8a): cualquier ruta que no sea de la API devuelve el fichero o, si no existe, `index.html`.
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.responses import FileResponse, Response
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from vs.api.access import AccessConfig, AccessVerifier
from vs.api.app import ApiConfig, api_audience, create_app, error
from vs.feed.changes import ChangeEntry, ChangeLog
from vs.feed.config import FeedConfig
from vs.feed.osv import sha256_hex
from vs.feed.publish import (
    Document,
    FeedPublisher,
    FeedStatus,
    StoredSignature,
    _Published,
)
from vs.feed.sign import Signer
from vs.jobs.settings import Settings, SettingsError, log
from vs.metrics.store import SqlMetricsReader
from vs.model.schema import JobState
from vs.rules.lists import RuleLists
from vs.sources.health import SourceHealth
from vs.sources.run import RunStatus
from vs.store import (
    alerting_ids,
    connect,
    load_changes_after,
    load_changes_between,
    load_feed_records,
    load_signature,
)

PUBLISH_STATE = "publish"
API_PREFIXES = ("v1/", ".well-known/", "admin/")
NO_CACHE = "no-cache"
ASSET_CACHE = "public, max-age=31536000, immutable"


def _parse_ts(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def status_from_state(value: dict[str, Any]) -> FeedStatus | None:
    if not value.get("modified"):
        return None
    sources = tuple(
        SourceHealth(s["name"], RunStatus(s["status"]), _parse_ts(s["since"]))
        for s in value.get("sources") or []
    )
    return FeedStatus(_parse_ts(value["modified"]), sources)


class DbChangeLog(ChangeLog):
    """Índice de cambios leído de `feed_change` por tramos, nunca entero."""

    def __init__(self, engine: Engine, log: ChangeLog) -> None:
        super().__init__(log.feed, log.retention, log._snapshot_url)
        self.engine = engine

    def after(self, key: tuple[datetime, str], limit: int) -> list[ChangeEntry]:
        with Session(self.engine) as session:
            return load_changes_after(session, self.feed, key, limit)

    def between(self, start: datetime, end: datetime) -> list[ChangeEntry]:
        with Session(self.engine) as session:
            return load_changes_between(session, self.feed, start, end)

    def entries(self) -> tuple[ChangeEntry, ...]:
        raise TypeError("el índice de la API no se lee entero: usa `after` o `between`")


class DbFeed(FeedPublisher):
    """El feed publicado, de solo lectura: cada petición lee de la base solo lo que sirve.

    No guarda nada entre peticiones. Hasta 2026-12-30 cargaba el feed entero en memoria y, con
    decenas de miles de registros, la primera lectura acababa con el proceso (512 MB).
    """

    def __init__(
        self,
        engine: Engine,
        audience,
        config: FeedConfig,
        signer: Signer,
        lists: RuleLists,
    ) -> None:
        super().__init__(audience, config, signer, lists)
        self.engine = engine
        self.logs = {feed: DbChangeLog(engine, log) for feed, log in self.logs.items()}

    def _stored_signature(self, path: str) -> StoredSignature | None:
        with Session(self.engine) as session:
            return load_signature(session, path)

    def _published(self, ident: str) -> _Published:
        with Session(self.engine) as session:
            rows = load_feed_records(session, [ident])
        if not rows:
            raise KeyError(ident)
        _, body, level = rows[0]
        return _Published(json.loads(body), body, sha256_hex(body), level)

    def _feed_status(self) -> FeedStatus | None:
        with Session(self.engine) as session:
            state = session.scalar(select(JobState.value).where(JobState.name == PUBLISH_STATE))
        return status_from_state(dict(state or {}))

    def alerts_latest(self, now: datetime) -> Document:
        """Solo si publish aún no ha dejado el suyo: se monta con los registros en alerta."""
        with Session(self.engine) as session:
            ids = alerting_ids(session)
            records = load_feed_records(session, ids)
        pub = FeedPublisher(self.audience, self.config, self.signer, self.lists)
        pub.restore(records, alerting_ids=ids)
        return pub.alerts_latest(now)


def is_api_path(path: str) -> bool:
    bare = path.lstrip("/")
    return bare.startswith(API_PREFIXES) or bare == "admin"


def mount_portal(app: FastAPI, dist: Path) -> None:
    """El build del portal en el mismo origen; las rutas de la SPA sirven `index.html`."""
    root = dist.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise SettingsError(f"VS_WEB_DIST no tiene index.html: {root}")

    @app.get("/{path:path}", include_in_schema=False)
    def portal(path: str) -> Response:
        if is_api_path(path):
            return error(404, "not_found", "ruta de la API desconocida")
        target = (root / path).resolve() if path else index
        if not target.is_relative_to(root) or not target.is_file():
            target = index
        cache = ASSET_CACHE if target.parent.name == "assets" else NO_CACHE
        return FileResponse(target, headers={"Cache-Control": cache})


def access_config_from_env(env: Mapping[str, str]) -> AccessConfig:
    """`AccessConfig` desde `VS_ACCESS_TEAM_DOMAIN`, `VS_ACCESS_AUDIENCE` y
    `VS_ACCESS_REQUIRE_ON_READ` ("true" o "false"). Sin variables, la de por defecto. Fail-closed:
    un valor no válido, o `require_on_read` sin dominio y audiencia, impide arrancar."""
    team = env.get("VS_ACCESS_TEAM_DOMAIN", "").strip() or None
    aud = env.get("VS_ACCESS_AUDIENCE", "").strip() or None
    raw = env.get("VS_ACCESS_REQUIRE_ON_READ", "").strip()
    if raw not in ("", "true", "false"):
        raise SettingsError(f"VS_ACCESS_REQUIRE_ON_READ debe ser 'true' o 'false': {raw!r}")
    require = raw == "true"
    if require and not (team and aud):
        raise SettingsError(
            "VS_ACCESS_REQUIRE_ON_READ=true exige VS_ACCESS_TEAM_DOMAIN y VS_ACCESS_AUDIENCE"
        )
    try:
        return AccessConfig(team, aud, require_on_read=require)
    except ValueError as exc:
        raise SettingsError(f"VS_ACCESS_TEAM_DOMAIN no válido: {exc}") from exc


def build_app(
    settings: Settings,
    engine: Engine | None = None,
    clock: Callable[[], datetime] | None = None,
    env: Mapping[str, str] | None = None,
) -> FastAPI:
    instance = settings.instance()
    feed_cfg = settings.feed_config()
    access = access_config_from_env(os.environ if env is None else env)
    engine = engine or connect(settings.require_db())
    audience = api_audience(instance)
    if clock is None:
        clock = lambda: datetime.now(UTC)  # noqa: E731
    feed = DbFeed(
        engine,
        audience,
        feed_cfg,
        settings.signer(feed_cfg, required=False),
        settings.lists(),
    )
    cfg = ApiConfig(
        instance=instance,
        publisher=feed,
        metrics=SqlMetricsReader(engine),
        access=AccessVerifier(access),
        donations_enabled=False,
        clock=clock,  # retención y días fijos
    )
    app = create_app(cfg)
    if settings.web_dist is not None:
        mount_portal(app, settings.web_dist)
    return app


def main() -> int:
    import uvicorn

    settings = Settings.from_env()
    try:
        app = build_app(settings)
    except SettingsError as exc:
        log("config_error", error=str(exc))
        return 2
    host = os.environ.get("VS_API_HOST", "0.0.0.0")  # noqa: S104 - dentro del contenedor
    port = int(os.environ.get("VS_API_PORT", "8080"))
    log("api_start", host=host, port=port, portal=bool(settings.web_dist))
    uvicorn.run(app, host=host, port=port, log_level="info", proxy_headers=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
