"""Configuración de los jobs y de la API por variables de entorno. Sin secretos en el repo.

| Variable | Por defecto | Qué es |
|---|---|---|
| `VS_DATABASE_URL` | (obligatoria fuera de Azure) | PostgreSQL |
| `VS_DATABASE_AUTH=entra` | (Azure) | PostgreSQL con token de Entra (`vs.model.migrate`) |
| `VS_SIGNING_KEY_URI` | (vacío) | clave de Key Vault; en Azure, obligatoria para firmar |
| `VS_CONFIG_DIR` | `config/` del repo | instancia, marca y listas |
| `VS_INSTANCE` | `instance.public.yaml` | configuración de instancia (ADR-0022) |
| `VS_BRAND` | `brand.yaml` o `brand.example.yaml` | marca (ADR-0016); obligatoria en Azure |
| `VS_SIGNING_KEY` | `.cache/signing/dev-es256.pem` | clave de `LocalDevSigner` (nunca en git) |
| `VS_FEED_DIR` | `.cache/feed` | dónde escribe el job de publicación |
| `VS_WEB_DIST` | (vacío) | build del portal que sirve la API en el mismo origen |
| `VS_CONNECTORS` | (todos) | lista separada por comas para limitar los conectores |
| `VS_AGENT_ENABLED` | `0` | `1` activa el job de investigación |
| `VS_INGEST_BUDGET_SECONDS` | `240` | presupuesto de una ingesta, en segundos (entero positivo) |
| `VS_GITHUB_TOKEN` | (vacío) | token opcional; lo leen los conectores por su `token_env` |
| `VS_HEARTBEAT_ENDPOINT` | (vacío = sin latido) | DCR de la plataforma (latido) |
| `VS_HEARTBEAT_DCR_ID` | (vacío) | ídem; las tres o ninguna, sin valor por defecto |
| `VS_HEARTBEAT_STREAM` | (vacío) | ídem; `Custom-<tabla>_CL`, el nombre lo da la plataforma |
| `VS_VERSION` | `dev` | versión o digest de la imagen, para el latido |

En Azure (hay identidad gestionada, `IDENTITY_ENDPOINT`), la firma va con `KeyVaultSigner` y la
clave de desarrollo nunca se usa: sin `VS_SIGNING_KEY_URI`, el job que firma para con error y la
API sirve los documentos sin su `.jws` (503). La escritura del feed pasa a R2 en la F1b.

Producción es Azure (`IDENTITY_ENDPOINT`, como para la firma). Ahí la marca no tiene vuelta
silenciosa al ejemplo (VS-BRAND-1): la API y cada job paran al arrancar (código 2) si falta
`VS_BRAND`, si apunta a `brand.example.yaml` o si su emisor está en un dominio de ejemplo
(RFC 2606). El `kid` de la firma es la huella RFC 7638 de la clave; si la marca trae
`feed.key_id`, tiene que coincidir con ella o el job que firma no arranca.
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from vs.azure_identity import ManagedIdentityCredential, in_azure
from vs.feed.config import FeedConfig, FeedConfigError, is_example_host, load_feed_config
from vs.feed.devices import DeviceTypes, load_device_types
from vs.feed.sign import KeyVaultSigner, LocalDevSigner, Signer, UnavailableSigner
from vs.heartbeat.beat import MAX_VERSION_LEN, Heartbeat, emit, outcome_for
from vs.heartbeat.client import HeartbeatClient, HeartbeatConfigError, client_from_env
from vs.instance import Instance, load_instance
from vs.model.migrate import database_url
from vs.rules.lists import RuleLists, load_lists
from vs.sources.health import SourceHealth

ROOT = Path(__file__).resolve().parents[3]

# Conectores que no son de ingesta: `github_search` solo busca para los candidatos B/C que le pasa
# el job de investigación.
NOT_INGEST = frozenset({"github_search"})


def expected_sources(settings: Settings, instance: Instance) -> tuple[str, ...]:
    """Fuentes que el job de ingesta lanza y que por eso deben tener un `source_run` reciente.

    Las de `NOT_INGEST` nunca escriben `source_run`, y `VS_CONNECTORS` limita las que se lanzan:
    esperar otra cosa dejaría una fuente en UNKNOWN para siempre.
    """
    return tuple(
        c.name
        for c in instance.connectors
        if c.name not in NOT_INGEST
        and (settings.connectors is None or c.name in settings.connectors)
    )


BRAND_FILE = "brand.yaml"  # la marca real, si la imagen la trae (no se versiona: ADR-0016)
EXAMPLE_BRAND_FILE = "brand.example.yaml"  # ficticia: pruebas, fixtures y desarrollo


def default_brand(config_dir: Path) -> Path:
    """`brand.yaml` si existe en el directorio de configuración; si no, la de ejemplo."""
    real = config_dir / BRAND_FILE
    return real if real.is_file() else config_dir / EXAMPLE_BRAND_FILE


class SettingsError(ValueError):
    """Configuración del entorno no válida (código de salida 2)."""


def _path(env: Mapping[str, str], name: str, default: Path, base: Path | None = None) -> Path:
    raw = env.get(name)
    if not raw:
        return default
    p = Path(raw)
    return p if p.is_absolute() or base is None else base / p


DEFAULT_INGEST_BUDGET_SECONDS = 240


def _positive_int(env: Mapping[str, str], name: str, default: int) -> int:
    """Entero positivo de `name`; vacío, el valor por defecto. Otro valor, `SettingsError`."""
    raw = env.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw, 10)
    except ValueError:
        raise SettingsError(f"{name} no es un entero: {raw!r}") from None
    if value <= 0:
        raise SettingsError(f"{name} tiene que ser un entero positivo: {value}")
    return value


@dataclass(frozen=True)
class Settings:
    database_url: str | None
    config_dir: Path
    instance_path: Path
    brand_path: Path
    signing_key: Path
    feed_dir: Path
    web_dist: Path | None
    connectors: frozenset[str] | None
    agent_enabled: bool
    signing_key_uri: str = ""
    azure: bool = False
    database_error: str = ""
    # False si `VS_BRAND` no estaba definida y la marca es la de por defecto (`default_brand`).
    brand_explicit: bool = True
    # Presupuesto de una ejecución de la ingesta, en segundos (`VS_INGEST_BUDGET_SECONDS`).
    ingest_budget_seconds: int = DEFAULT_INGEST_BUDGET_SECONDS

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if env is None else env
        config_dir = _path(env, "VS_CONFIG_DIR", ROOT / "config")
        names = env.get("VS_CONNECTORS", "").strip()
        dist = env.get("VS_WEB_DIST", "").strip()
        try:
            db_url, db_error = database_url(env), ""
        except RuntimeError as exc:
            db_url, db_error = None, str(exc)
        return cls(
            database_url=db_url,
            database_error=db_error,
            signing_key_uri=env.get("VS_SIGNING_KEY_URI", "").strip(),
            azure=in_azure(env),
            config_dir=config_dir,
            instance_path=_path(
                env, "VS_INSTANCE", config_dir / "instance.public.yaml", config_dir
            ),
            brand_path=_path(env, "VS_BRAND", default_brand(config_dir), config_dir),
            brand_explicit=bool(env.get("VS_BRAND", "").strip()),
            signing_key=_path(env, "VS_SIGNING_KEY", ROOT / ".cache" / "signing" / "dev-es256.pem"),
            feed_dir=_path(env, "VS_FEED_DIR", ROOT / ".cache" / "feed"),
            web_dist=Path(dist) if dist else None,
            connectors=frozenset(n.strip() for n in names.split(",") if n.strip()) or None,
            agent_enabled=env.get("VS_AGENT_ENABLED", "0").strip() == "1",
            ingest_budget_seconds=_positive_int(
                env, "VS_INGEST_BUDGET_SECONDS", DEFAULT_INGEST_BUDGET_SECONDS
            ),
        )

    def require_db(self) -> str:
        if self.database_error:
            raise SettingsError(self.database_error)
        if not self.database_url:
            raise SettingsError("falta VS_DATABASE_URL (o VS_DATABASE_AUTH=entra)")
        return self.database_url

    def instance(self) -> Instance:
        return load_instance(self.instance_path)

    def lists(self) -> RuleLists:
        return load_lists(
            self.config_dir / "exposed-products.yaml",
            self.config_dir / "trusted-exploit-authors.yaml",
        )

    def device_types(self) -> DeviceTypes:
        """Tabla de `device_type` (VS-API-2). Sin el fichero, todo `unknown`."""
        return load_device_types(self.config_dir / "device-types.yaml")

    def feed_config(self) -> FeedConfig:
        """Configuración del feed desde la marca. En producción, nunca la de ejemplo."""
        path = self.brand_path
        if self.azure:
            if not self.brand_explicit:
                raise SettingsError(
                    "producción sin VS_BRAND: la marca tiene que ser explícita "
                    f"(no se usa {path.name} por defecto)"
                )
            if path.name == EXAMPLE_BRAND_FILE:
                raise SettingsError(
                    f"producción con la marca de ejemplo ({path.name}): VS_BRAND tiene que "
                    "apuntar a la marca real"
                )
        try:
            cfg = load_feed_config(path)
        except FileNotFoundError:
            raise SettingsError(f"no existe la marca {path} (VS_BRAND)") from None
        except FeedConfigError as exc:
            raise SettingsError(f"marca no válida ({path.name}): {exc}") from exc
        if self.azure and is_example_host(cfg.host):
            raise SettingsError(
                f"producción con un emisor de ejemplo ({cfg.host}) en {path.name}: "
                "la marca real no puede usar dominios reservados"
            )
        return cfg

    def check_brand(self) -> None:
        """Arranque de un job en producción: falla si la marca no es la real (VS-BRAND-1)."""
        if self.azure:
            self.feed_config()

    def signer(self, feed: FeedConfig, *, required: bool = True) -> Signer:
        """Firmante del feed.

        - `VS_SIGNING_KEY_URI` → `KeyVaultSigner` con la identidad gestionada. Su `kid` es la
          huella RFC 7638 de la clave de Key Vault; si la marca trae `feed.key_id` y no coincide,
          para con `SettingsError`.
        - En Azure sin esa variable: el que firma (`required`) para; la API (D-3: no firma) recibe
          un `UnavailableSigner` y sirve los documentos sin `.jws`.
        - Fuera de Azure: `LocalDevSigner` con la clave de `VS_SIGNING_KEY`; `feed.key_id`, si lo
          hay, es su etiqueta (la de ejemplo en las pruebas); si no, la huella.
        """
        if self.signing_key_uri:
            signer = KeyVaultSigner.from_uri(
                self.signing_key_uri, None, ManagedIdentityCredential.from_env()
            )
            if feed.key_id is not None and signer.kid != feed.key_id:
                raise SettingsError(
                    f"feed.key_id de la marca ({feed.key_id}) no es la huella RFC 7638 de la "
                    f"clave de firma ({signer.kid}): quítalo o corrígelo"
                )
            return signer
        if self.azure:
            if required:
                raise SettingsError("en Azure la firma exige VS_SIGNING_KEY_URI (Key Vault)")
            return UnavailableSigner(feed.key_id)
        try:
            return LocalDevSigner.load_or_create(self.signing_key, feed.key_id)
        except FileExistsError:  # otro proceso (la API o un job) la creó a la vez: se lee
            return LocalDevSigner.load_or_create(self.signing_key, feed.key_id)


def log(event: str, **fields) -> None:
    """Una línea JSON por evento en stdout (la recoge Container Apps o `docker compose logs`)."""
    doc = {"at": datetime.now(UTC).isoformat(), "event": event, **fields}
    print(json.dumps(doc, ensure_ascii=False, default=str), flush=True)


UnknownFn = Callable[[Settings, datetime], Iterable[SourceHealth]]


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _run_id(env: Mapping[str, str]) -> str:
    # Nombre de la ejecución del job de Container Apps (SIN VERIFICAR en vivo: se comprueba con el
    # primer latido real). Si no está, un identificador aleatorio: el latido no lo necesita único
    # entre jobs, solo para distinguir ejecuciones.
    name = env.get("CONTAINER_APP_JOB_EXECUTION_NAME", "").strip()
    return name[:128] if name else uuid.uuid4().hex


def _version(env: Mapping[str, str]) -> str:
    raw = env.get("VS_VERSION", "").strip()
    return raw[:MAX_VERSION_LEN] if raw else "dev"


def send_heartbeat(
    job: str,
    exit_code: int,
    started_at: datetime,
    finished_at: datetime,
    *,
    settings: Settings | None,
    unknown: UnknownFn | None,
    env: Mapping[str, str],
    client: HeartbeatClient | None = None,
) -> bool:
    """Latido de una ejecución. Nunca lanza: el latido no cambia el código de salida del job.

    Sin configuración de latido (local) no envía nada. Con configuración a medias, lo registra y no
    envía: la regla de la plataforma «sin latido correcto» salta y lo destapa.
    """
    if client is None:
        try:
            client = client_from_env(env)
        except HeartbeatConfigError as exc:
            log("heartbeat_config_error", job=job, error=str(exc))
            return False
        if client is None:
            return False
    sources: tuple[SourceHealth, ...] = ()
    health_ok = True
    if unknown is not None:
        try:
            if settings is None:
                raise SettingsError("sin configuración")
            sources = tuple(s for s in unknown(settings, finished_at) if s.unknown)
        except Exception as exc:
            health_ok = False
            log("heartbeat_health_error", job=job, error=type(exc).__name__)
    beat = Heartbeat(
        job=job,
        run_id=_run_id(env),
        outcome=outcome_for(exit_code, sources, health_ok=health_ok),
        started_at=started_at,
        finished_at=max(finished_at, started_at),
        unknown_sources=sources,
        version=_version(env),
    )
    sent = emit(client, beat)
    log("heartbeat", job=job, outcome=beat.outcome.value, sent=sent, unknown=len(sources))
    return sent


def run_main(
    fn,
    job: str | None = None,
    *,
    unknown: UnknownFn | None = None,
    env: Mapping[str, str] | None = None,
    heartbeat: HeartbeatClient | None = None,
    clock: Callable[[], datetime] = _utcnow,
) -> int:
    """Ejecuta un job: 0 si va bien, 2 si la configuración no vale, 1 en cualquier otro fallo.

    Con `job`, emite su latido al terminar, **en cada ejecución**: haya hecho algo o no, y también
    si falla (con `Outcome = failed`). `unknown` da la salud de las fuentes (solo `ingest`).
    """
    env = os.environ if env is None else env
    started = clock()
    settings: Settings | None = None
    try:
        settings = Settings.from_env(env)
        settings.check_brand()
        code = int(fn(settings) or 0)
    except SettingsError as exc:
        log("config_error", error=str(exc))
        code = 2
    except Exception as exc:
        log("failed", error=f"{type(exc).__name__}: {exc}"[:500])
        code = 1
    if job is not None:
        try:
            send_heartbeat(
                job,
                code,
                started,
                clock(),
                settings=settings,
                unknown=unknown,
                env=env,
                client=heartbeat,
            )
        except Exception as exc:  # el latido nunca cambia el código de salida del job
            log("heartbeat_error", job=job, error=type(exc).__name__)
    return code


def exit_with(fn, job: str | None = None, *, unknown: UnknownFn | None = None) -> None:
    sys.exit(run_main(fn, job, unknown=unknown))
