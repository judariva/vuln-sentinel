"""Documento público y firmado del día: `/v1/today/flow.json` (ADR-0029, CMP-005).

Lo genera y lo firma `job-publish` (ADR-0026 (a): la API no tiene la clave); la API lo sirve tal
cual con su `.jws`. Este módulo es **puro**: recibe lo que ha leído el job (`DayInputs`) y
devuelve el documento. No toca la base de datos ni el reloj.

Lista blanca, nunca lista negra. Cada valor del documento es uno de estos:
- un número o un booleano;
- una marca de tiempo (`ts`) o un día `AAAA-MM-DD`;
- un identificador con patrón fijo (`VS-CVE-…`, nombre de fuente, `CTL-…`);
- un valor de una enumeración cerrada de este módulo.

Nada del `dossier` sale como texto: de él solo se sacan recuentos y códigos de una lista fija. Una
URL se convierte en un tipo de documento (`record`, `advisory`, `code`, `other`) por su host y el
host se descarta. Fuera siempre: URL, hosts, prompts, texto del modelo o de terceros, citas,
`trace_id` y modelo (ADR-0029). El esquema (`schema/today-flow-1.0.0.json`) cierra cada objeto con
`additionalProperties: false` y un test comprueba que no tiene ninguna cadena libre.

`controls`: el estado lo deciden los datos del día. Sin evidencia nunca hay `active`.

Esquema 1.1.0 (enmienda de ADR-0029, contrato en `docs/feed/today-flow-1.x.md`): solo añade
campos. Cada uno se **deriva** de lo que ya decidieron las reglas o de un dato guardado; ninguno
cambia ni contradice el nivel:

- `discard_reason`: por qué la CVE se quedó en `none` (o `alerted`), de la evaluación del día.
- `cvss_version` y `cvss_score`: del vector guardado (`vs.feed.cvss`); `null` si falta.
- `epss` y `epss_date`: la última señal EPSS guardada de la CVE; `null` si no hay.
- `vendor` y `product`: normalizados (`vs.feed.devices.normalize_name`); `null` si no hay.
- `device_type`: taxonomía cerrada (`vs.feed.devices`); lo que no casa es `unknown` y se cuenta en
  `device_type_counts`.
- `source_runs`: cada lectura de fuente del día con hora, volumen y `error_class`; nunca el texto
  del error (puede llevar URL internas).

Esquema 1.2.0 (segunda enmienda, D3-4 de VS-DATA-3B): solo añade `cves[].withdrawn`, la marca de
CVE retirada que ya se guarda (`CveOfDay.withdrawn`). `counts` y `discard_reason` no cambian: una
retirada con nivel sigue contando en su nivel y como `alerted` (el esquema lo exige). El portal
resta las retiradas con nivel con este campo.

Esquema 1.3.0: amplía `device_type` y sus contadores a doce tipos, sin cambiar el nivel.
El desglose incluye todas las CVE ingeridas, aunque se recorte la lista publicada.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from urllib.parse import urlsplit

from vs.feed import cvss
from vs.feed.devices import DEVICE_TYPES, EMPTY_DEVICE_TYPES, DeviceTypes, normalize_name
from vs.feed.osv import ID_RE, alert_id, canonical_bytes, ts
from vs.sources.base import is_cve_id
from vs.sources.health import SourceHealth

SCHEMA_VERSION = "1.3.0"
KIND = "today-flow"
TODAY_PATH = "/v1/today/flow.json"
DAY_PATH_RE = re.compile(r"/v1/days/(\d{4}-\d{2}-\d{2})/flow\.json")

MAX_CVES = 2000
MAX_CVES_BYTES = 3_000_000  # bytes canónicos de `cves`; el resto del documento está acotado aparte
MAX_SOURCES = 64
MAX_WINDOWS = 48
MAX_IN_PROGRESS = 200
MAX_PUBLISH_RUNS = 400
MAX_TRACE = 64
MAX_E5 = 16

LEVELS = ("A", "B", "C", "none")
IMPACT_CLASSES = ("rce", "auth_bypass", "arbitrary_rw", "other")
EXPLOIT_RULES = ("E1", "E2", "E3", "E4", "E5")
RUN_STATUSES = ("ok", "partial", "unknown")
DECIDED_BY = ("rules", "ai", "human")
AGENT_STATUSES = ("ok", "rejected", "needs_human")
AGENT_REASONS = (
    "ok",
    "max_steps",
    "max_tokens_per_candidate",
    "max_usd_per_day",
    "model_error",
    "no_dossier",
    "schema",
    "cve_mismatch",
    "e5_undecided",
    "other",
)
BUDGET_REASONS = frozenset({"max_steps", "max_tokens_per_candidate", "max_usd_per_day"})
DOC_KINDS = ("record", "advisory", "code", "other")
TRACE_TOOLS = ("fetch_url", "submit_dossier", "other")
TRACE_RESULTS = ("ok", "blocked", "unavailable")
CITATION_REASONS = ("not_found", "too_short", "domain", "unavailable", "lines", "other_cve")
E5_VERDICTS = ("confirmed", "no", "undecided")
CONTROL_STATES = ("active", "blocked", "degraded", "planned")
# Por qué una CVE no alertó (PLAN §5), en el orden en que se comprueba. `alerted` si alertó.
DISCARD_REASONS = (
    "alerted",  # nivel publicado A, B o C
    "rejected",  # la CVE está retirada (REJECTED en el CVE Program)
    "not_eligible_baseline",  # §5.1: vista en la carga inicial (ADR-0012)
    "not_eligible_old",  # §5.1: publicada hace más de N días y sin señal nueva que suba el nivel
    "no_product",  # §5.2: la CVE no dice ningún producto (ni vendor/product, ni CPE, ni purl)
    "not_exposed",  # §5.2: su producto no está en la lista de expuestos de uso masivo
    "no_impact",  # §5.2 y ADR-0013: impacto `other` (p. ej. solo DoS)
    "no_exploit_evidence",  # §5.2/§5.3: sin exploit público funcional y no es RCE sin auth
    "other",  # ninguna de las anteriores (no debería darse; se cuenta, no se oculta)
)
DAY_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
MAX_SOURCE_RUNS = 1000  # ~10 fuentes cada 15 min son 960 al día
MAX_ITEMS = 10_000_000
# Clase del error de una lectura de fuente (nunca el texto). Sale del nombre de la excepción que
# guarda `vs.sources.run` («Clase: mensaje») y, para `SourceError`, del principio del mensaje que
# ponen los ayudantes de `vs.sources.http`.
ERROR_CLASSES = (
    "network",  # timeout, conexión, TLS
    "http",  # respuesta HTTP no admitida
    "rate_limited",  # HTTP 429 o 403 (límites de uso)
    "stale",  # el dato de la fuente es más viejo que su umbral o no dice de cuándo es
    "incomplete",  # no se pudo leer todo lo nuevo desde el cursor
    "parse",  # JSON, gzip, fecha o forma no válidos
    "license",  # registro con una licencia que la instancia no admite
    "source",  # otro error declarado por el conector
    "other",  # cualquier otra excepción
)
_ERROR_CLASS_BY_TYPE = {
    "NetworkError": "network",
    "TimeoutError": "network",
    "ConnectionError": "network",
    "SourceStale": "stale",
    "SourceIncomplete": "incomplete",
    "RateLimited": "rate_limited",  # vs.sources.github: cuota de GitHub agotada
    "LicenseError": "license",
    "JSONDecodeError": "parse",
    "UnicodeDecodeError": "parse",
    "KeyError": "parse",
    "TypeError": "parse",
    "ValueError": "parse",
}
_HTTP_RE = re.compile(r"HTTP (\d{3})\b")
_ERROR_TYPE_RE = re.compile(r"([A-Za-z_][A-Za-z0-9_]{0,63}):")

SOURCE_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,39}")  # nombres de conector, nunca un host
RULES_VERSION_RE = re.compile(r"[0-9A-Za-z.-]{1,16}")
REASON_RE = re.compile(r"[ABC]\.[a-z_]{1,40}(:[a-z0-9_.-]{1,40})?", re.IGNORECASE)
MAX_REASONS = 8

# Controles con estado de ejecución (ADR-0029). Los estáticos (CTL-016, CTL-008) no van aquí.
AGENT_CONTROLS = ("CTL-001", "CTL-002", "CTL-003", "CTL-004", "CTL-006", "CTL-022", "CTL-028")


def day_path(day: date) -> str:
    return f"/v1/days/{day.isoformat()}/flow.json"


def day_bounds(day: date) -> tuple[datetime, datetime]:
    start = datetime.combine(day, time(0), tzinfo=UTC)
    return start, start + timedelta(days=1)


# -- entradas (lo que lee el job) --------------------------------------------------------------


@dataclass(frozen=True)
class RunOfDay:
    """Una ejecución de una fuente (`source_run`) que empezó en el día.

    `error` es el texto guardado: nunca sale al documento (puede llevar URL internas). Solo se
    publica su clase (`error_class`), de una lista cerrada.
    """

    source: str
    started_at: datetime
    status: str  # ok | partial | unknown
    finished_at: datetime | None = None
    items_seen: int = 0
    items_new: int = 0
    error: str | None = None


@dataclass(frozen=True)
class CveOfDay:
    """Una CVE evaluada en el día: última evaluación de reglas, nivel publicado y su registro."""

    cve_id: str
    source: str
    source_published_at: datetime | None
    observed_at: datetime | None
    eligible: bool
    exposed: bool
    impact_class: str
    exploit_rule: str | None
    rules_level: str
    rules_reason: tuple[str, ...]
    rules_version: str
    evaluated_at: datetime
    level_final: str
    decided_by: str
    published_at: datetime | None = None
    sha256: str | None = None
    # 1.1.0: datos guardados de la CVE, para los campos derivados (ver el docstring del módulo).
    cvss_vector: str | None = None
    epss: float | None = None
    epss_date: str | None = None
    withdrawn: bool = False
    baseline: bool = False
    has_product: bool = True
    vendor: str | None = None  # tal cual se guardó; se normaliza al publicar
    product: str | None = None
    category: str | None = None  # del producto expuesto (`exposed-products.yaml`), si casa
    cpes: tuple[str, ...] = ()
    classified_type: str | None = None  # voto de todos los productos abiertos, si se cargaron


@dataclass(frozen=True)
class AiCallOfDay:
    """Una fila de `ai_call` del día, solo de clase `open` (CTL-011)."""

    cve_id: str
    kind: str  # agent | draft
    proposed_level: str | None
    final_level: str | None
    blocked_downgrade: bool
    cost_usd: Decimal
    at: datetime
    dossier: Mapping[str, Any] | None = None


@dataclass(frozen=True)
class Queued:
    cve_id: str
    since: datetime


@dataclass(frozen=True)
class DocKinds:
    """Hosts de cada tipo de documento, de la configuración (ADR-0016). Solo clasifican."""

    record: frozenset[str] = frozenset()
    advisory: frozenset[str] = frozenset()
    code: frozenset[str] = frozenset()

    def kind(self, url: object, extra_advisory: Iterable[str] = ()) -> str:
        if not isinstance(url, str):
            return "other"
        try:
            host = (urlsplit(url).hostname or "").lower().rstrip(".")
        except ValueError:
            return "other"
        if host in self.code:
            return "code"
        if host in self.record:
            return "record"
        if host in self.advisory or host in set(extra_advisory):
            return "advisory"
        return "other"


@dataclass(frozen=True)
class DayInputs:
    day: date
    generated_at: datetime
    health: Sequence[SourceHealth] = ()
    runs: Sequence[RunOfDay] = ()
    cves: Sequence[CveOfDay] = ()
    ai_calls: Sequence[AiCallOfDay] = ()
    queued: Sequence[Queued] = ()
    publish_runs: Sequence[tuple[datetime, int]] = ()
    signed_today: int = 0
    agent_enabled: bool = False
    max_steps: int = 12
    cap_usd: Decimal = Decimal("1.5")
    doc_kinds: DocKinds = field(default_factory=DocKinds)
    devices: DeviceTypes = EMPTY_DEVICE_TYPES


# -- coerciones (lista blanca) -----------------------------------------------------------------


def _enum(value: object, allowed: Sequence[str], default: str | None) -> str | None:
    return value if isinstance(value, str) and value in allowed else default


def _count(value: object) -> int:
    return len(value) if isinstance(value, list | tuple) else 0


def _int(value: object, lo: int = 0, hi: int = 10_000) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        return 0
    return max(lo, min(hi, value))


def _flag(value: object) -> bool:
    return value is True


def _ident(cve_id: str) -> str | None:
    if not is_cve_id(cve_id):
        return None
    ident = alert_id(cve_id)
    return ident if ID_RE.fullmatch(ident) else None


def _source(name: object) -> str:
    return name if isinstance(name, str) and SOURCE_RE.fullmatch(name) else "other"


def device_type(c: CveOfDay, devices: DeviceTypes) -> str:
    """`device_type` de una CVE del día: categoría del expuesto y, si no, la tabla."""
    return c.classified_type or devices.classify(c.category, [c.vendor], [c.product], c.cpes)


def device_type_counts(cves: Iterable[CveOfDay], devices: DeviceTypes) -> dict[str, int]:
    """`device_type_counts` del documento: una clave por tipo, todas presentes.

    Cuenta las mismas CVE que `counts.ingested` (las de `vs.store.load_day` con identificador
    válido), así que la suma es `counts.ingested`. Lo usa también la métrica diaria
    `ingested.by_device_type` (`vs.metrics.daily`): una sola fuente de verdad.
    """
    counts = dict.fromkeys(DEVICE_TYPES, 0)
    for c in cves:
        if _ident(c.cve_id) is not None:
            counts[device_type(c, devices)] += 1
    return counts


def _parse_ts(value: object) -> datetime | None:
    if not isinstance(value, str) or len(value) > 40:
        return None
    try:
        when = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo is not None else None


def _usd(value: Decimal) -> float:
    return float(round(Decimal(value), 6))


def _level(value: object) -> str | None:
    return _enum(value, LEVELS, None)


def _decided_by(value: str) -> str:
    # Un acto manual lleva el nombre de quien lo hizo: en público solo «human».
    return value if value in ("rules", "ai") else "human"


# -- agente ------------------------------------------------------------------------------------


@dataclass
class _AgentStats:
    investigations: int = 0
    ok: int = 0
    budget_stops: int = 0
    fetched: int = 0
    blocked_urls: int = 0
    denied_tools: int = 0
    claims_accepted: int = 0
    claims_rejected: int = 0
    blocked_downgrades: int = 0
    impact_inflation: int = 0
    e5_confirmed: int = 0
    e5_refused: int = 0


def agent_summary(
    call: AiCallOfDay, kinds: DocKinds, max_steps: int, stats: _AgentStats | None = None
) -> dict[str, Any]:
    """Resumen público de una investigación: solo números y códigos (ADR-0029)."""
    d: Mapping[str, Any] = call.dossier if isinstance(call.dossier, Mapping) else {}
    scope = d.get("scope") if isinstance(d.get("scope"), Mapping) else {}
    # Un dossier con otra forma no puede tumbar publish: solo listas de cadenas.
    vendor_hosts = [
        h
        for key in ("cve_hosts", "official_domains")
        if isinstance(scope.get(key), list)
        for h in scope[key]
        if isinstance(h, str)
    ]
    fetched_urls = d.get("fetched") if isinstance(d.get("fetched"), list) else []
    fetched = dict.fromkeys(DOC_KINDS, 0)
    for url in fetched_urls:
        fetched[kinds.kind(url, vendor_hosts)] += 1

    rejected = d.get("rejected_claims") if isinstance(d.get("rejected_claims"), list) else []
    by_reason = dict.fromkeys(CITATION_REASONS, 0)
    for claim in rejected:
        failed = claim.get("_failed") if isinstance(claim, Mapping) else None
        for reason in failed if isinstance(failed, list) else []:
            if isinstance(reason, str) and reason in by_reason:
                by_reason[reason] += 1

    e5 = []
    for check in (d.get("e5") if isinstance(d.get("e5"), list) else [])[:MAX_E5]:
        verdict = _enum(check.get("verdict") if isinstance(check, Mapping) else None,
                        E5_VERDICTS, "undecided")  # fmt: skip
        e5.append(verdict)

    trace: list[dict[str, Any]] | None = None
    calls = d.get("calls")
    if isinstance(calls, list):
        trace = []
        for c in calls[:MAX_TRACE]:
            if not isinstance(c, Mapping):
                continue
            tool = _enum(c.get("tool"), TRACE_TOOLS, "other")
            trace.append(
                {
                    "step": _int(c.get("step"), 0, 1000),
                    "tool": tool,
                    "doc_kind": kinds.kind(c.get("url"), vendor_hosts)
                    if tool == "fetch_url"
                    else None,
                    "result": _enum(c.get("result"), TRACE_RESULTS, "unavailable"),
                }
            )

    started = _parse_ts(d.get("started_at"))
    finished = _parse_ts(d.get("finished_at")) or call.at
    duration = None
    if started is not None and finished >= started:
        duration = round((finished - started).total_seconds(), 1)
    status = _enum(d.get("status"), AGENT_STATUSES, "rejected")
    reason = _enum(d.get("reason"), AGENT_REASONS, "other")
    out = {
        "status": status,
        "reason": reason,
        "steps": _int(d.get("steps"), 0, 1000),
        "max_steps": max_steps,
        "fetched": fetched,
        "blocked_urls": _count(d.get("blocked_urls")),
        "denied_tools": _count(d.get("denied_tools")),
        "claims_accepted": _count(d.get("claims")),
        "claims_rejected": len(rejected),
        "citations_rejected_by_reason": by_reason,
        "proposed": _level(call.proposed_level),
        "final": _level(call.final_level),
        "blocked_downgrade": _flag(call.blocked_downgrade),
        "blocked_impact_inflation": _flag(d.get("blocked_impact_inflation")),
        "e5": e5,
        "started_at": ts(started),
        "finished_at": ts(finished),
        "duration_s": duration,
        "trace": trace,
    }
    if stats is not None:
        stats.investigations += 1
        stats.ok += status == "ok"
        stats.budget_stops += reason in BUDGET_REASONS
        stats.fetched += sum(fetched.values())
        stats.blocked_urls += out["blocked_urls"]
        stats.denied_tools += out["denied_tools"]
        stats.claims_accepted += out["claims_accepted"]
        stats.claims_rejected += out["claims_rejected"]
        stats.blocked_downgrades += out["blocked_downgrade"]
        stats.impact_inflation += out["blocked_impact_inflation"]
        stats.e5_confirmed += e5.count("confirmed")
        stats.e5_refused += len(e5) - e5.count("confirmed")
    return out


# -- controles ---------------------------------------------------------------------------------


def _control(cid: str, blocks: tuple[int, str], proof: tuple[int, str]) -> dict[str, Any]:
    """`blocked` si hubo bloqueos; `active` solo con un evento que lo demuestre; si no, `degraded`.

    Sin evidencia nunca hay `active` (ADR-0029). `blocks` y `proof` son (número, código).
    """
    if blocks[0] > 0:
        return {"id": cid, "state": "blocked", "events": blocks[0], "evidence": blocks[1]}
    if proof[0] > 0:
        return {"id": cid, "state": "active", "events": proof[0], "evidence": proof[1]}
    return {"id": cid, "state": "degraded", "events": 0, "evidence": "no_event_today"}


def controls(inputs: DayInputs, stats: _AgentStats) -> list[dict[str, Any]]:
    ok_runs = sum(r.status == "ok" for r in inputs.runs)
    unknown_runs = sum(r.status != "ok" for r in inputs.runs)
    out = [
        _control("CTL-012", (unknown_runs, "source_runs_unknown"), (ok_runs, "source_runs_ok")),
        _control("CTL-014", (0, ""), (inputs.signed_today, "documents_signed")),
        # El vigilante externo no escribe en el producto (por diseño): no hay dato del día.
        {"id": "CTL-023", "state": "planned", "events": 0, "evidence": "not_in_product"},
    ]
    if not inputs.agent_enabled:
        out += [
            {"id": c, "state": "planned", "events": 0, "evidence": "agent_disabled"}
            for c in AGENT_CONTROLS
        ]
    else:
        s = stats
        inv = (s.investigations, "investigations")
        out += [
            _control("CTL-001", (s.blocked_downgrades, "blocked_downgrades"), inv),
            _control(
                "CTL-002",
                (s.claims_rejected, "claims_rejected"),
                (s.claims_accepted, "claims_verified"),
            ),  # fmt: skip
            _control("CTL-003", (s.denied_tools, "tools_denied"), (s.fetched, "content_as_data")),
            _control("CTL-004", (s.blocked_urls, "urls_blocked"), (s.fetched, "fetches_allowed")),
            _control("CTL-006", (s.budget_stops, "budget_stops"), inv),
            _control(
                "CTL-022",
                (s.impact_inflation, "impact_inflation_blocked"),
                (s.ok, "investigations_ok"),
            ),  # fmt: skip
            _control("CTL-028", (s.e5_refused, "e5_refused"), (s.e5_confirmed, "e5_confirmed")),
        ]
    return sorted(out, key=lambda c: c["id"])


# -- documento ---------------------------------------------------------------------------------


def _sources(inputs: DayInputs) -> list[dict[str, Any]]:
    by_source: dict[str, list[RunOfDay]] = {}
    for r in sorted(inputs.runs, key=lambda r: r.started_at):
        by_source.setdefault(r.source, []).append(r)
    health = {h.source: h for h in inputs.health}
    out = []
    for name in sorted(set(by_source) | set(health))[:MAX_SOURCES]:
        if not SOURCE_RE.fullmatch(name):
            continue
        runs = by_source.get(name, [])
        windows: list[list[str | None]] = []
        open_at: datetime | None = None
        for r in runs:
            if r.status != "ok" and open_at is None:
                open_at = r.started_at
            elif r.status == "ok" and open_at is not None:
                windows.append([ts(open_at), ts(r.started_at)])
                open_at = None
        if open_at is not None:
            windows.append([ts(open_at), None])
        h = health.get(name)
        status = h.status.value if h else (runs[-1].status if runs else "unknown")
        since = h.since if h else (runs[-1].started_at if runs else None)
        out.append(
            {
                "name": name,
                "status": _enum(status, RUN_STATUSES, "unknown"),
                "since": ts(since),
                "runs": len(runs),
                "unknown_windows": windows[-MAX_WINDOWS:],
            }
        )
    return out


def error_class(status: str, error: object) -> str | None:
    """Clase del error de una lectura, o None si fue `ok`. El texto nunca sale de aquí."""
    if status == "ok":
        return None
    if not isinstance(error, str) or not error:
        return "other"
    m = _ERROR_TYPE_RE.match(error)
    kind = m.group(1) if m else ""
    if kind in _ERROR_CLASS_BY_TYPE:
        return _ERROR_CLASS_BY_TYPE[kind]
    if kind != "SourceError":
        return "other"
    message = error[m.end() :].lstrip() if m else ""
    http = _HTTP_RE.match(message)
    if http:
        return "rate_limited" if http.group(1) in ("429", "403") else "http"
    if message.startswith(("timeout", "error de red")):
        return "network"
    if message.startswith(("JSON no válido", "gzip no válido")) or "fecha" in message[:80]:
        return "parse"
    return "source"


def _source_runs(inputs: DayInputs) -> list[dict[str, Any]]:
    out = []
    for r in sorted(inputs.runs, key=lambda r: (r.started_at, r.source)):
        if not SOURCE_RE.fullmatch(r.source):
            continue
        status = _enum(r.status, RUN_STATUSES, "unknown")
        finished = r.finished_at if r.finished_at and r.finished_at >= r.started_at else None
        out.append(
            {
                "source": r.source,
                "started_at": ts(r.started_at),
                "finished_at": ts(finished),
                "status": status,
                "items_seen": _int(r.items_seen, 0, MAX_ITEMS),
                "items_new": _int(r.items_new, 0, MAX_ITEMS),
                "error_class": error_class(status, r.error),
            }
        )
    return out[-MAX_SOURCE_RUNS:]


def _rules(c: CveOfDay) -> dict[str, Any]:
    return {
        "eligible": bool(c.eligible),
        "exposed": bool(c.exposed),
        "impact_class": _enum(c.impact_class, IMPACT_CLASSES, "other"),
        "exploit_rule": _enum(c.exploit_rule, EXPLOIT_RULES, None),
        "level": _enum(c.rules_level, LEVELS, "none"),
        "reason": [r for r in c.rules_reason if REASON_RE.fullmatch(r)][:MAX_REASONS],
        "rules_version": c.rules_version if RULES_VERSION_RE.fullmatch(c.rules_version) else "0",
        "evaluated_at": ts(c.evaluated_at),
    }


def discard_reason(c: CveOfDay, level_final: str) -> str:
    """Por qué la CVE no alertó, desde la evaluación del día y su nivel publicado (PLAN §5).

    Solo lee lo que ya decidieron las reglas (`vs.rules`): no evalúa nada. Mismo orden que
    `vs.rules.engine.assess` tras la elegibilidad: producto, impacto y exploit. `alerted` si y solo
    si el nivel publicado no es `none`, así que nunca contradice el nivel.
    """
    if level_final != "none":
        return "alerted"
    if c.withdrawn:
        return "rejected"
    if not c.eligible:
        return "not_eligible_baseline" if c.baseline else "not_eligible_old"
    if _enum(c.rules_level, LEVELS, "none") != "none":
        return "other"  # las reglas dieron nivel y el publicado es `none`: no se inventa motivo
    if not c.exposed:
        return "not_exposed" if c.has_product else "no_product"
    if _enum(c.impact_class, IMPACT_CLASSES, "other") == "other":
        return "no_impact"
    return "no_exploit_evidence"


def _cvss(vector: str | None) -> tuple[str | None, float | None]:
    ver, score = cvss.base_score(vector)
    if score is not None and not 0 <= score <= 10:
        score = None
    return _enum(ver, cvss.VERSIONS, None), score


def _epss(score: object, day: object) -> tuple[float | None, str | None]:
    """La probabilidad EPSS y su día, o los dos `null`: nunca uno sin el otro."""
    if isinstance(score, bool) or not isinstance(score, int | float):
        return None, None
    value = float(score)
    if not 0 <= value <= 1 or not isinstance(day, str) or not DAY_RE.fullmatch(day):
        return None, None
    try:
        date.fromisoformat(day)
    except ValueError:
        return None, None
    return round(value, 6), day


def build_today_flow(inputs: DayInputs) -> dict[str, Any]:
    """El documento del día. Solo campos de la lista blanca (ver el docstring del módulo)."""
    stats = _AgentStats()
    latest_agent: dict[str, AiCallOfDay] = {}
    for call in sorted(inputs.ai_calls, key=lambda c: c.at):
        if call.kind == "agent":
            latest_agent[call.cve_id] = call
    summaries = {
        cve: agent_summary(call, inputs.doc_kinds, inputs.max_steps, stats)
        for cve, call in sorted(latest_agent.items())
    }

    rows = []
    counts = {"ingested": 0, "eligible": 0, "candidates": 0, "A": 0, "B": 0, "C": 0, "none": 0}
    discards = dict.fromkeys(DISCARD_REASONS, 0)  # del total, aunque `cves` vaya recortado
    device_counts = device_type_counts(inputs.cves, inputs.devices)  # ídem
    for c in inputs.cves:
        ident = _ident(c.cve_id)
        if ident is None:
            continue
        level = _enum(c.level_final, LEVELS, "none")
        counts["ingested"] += 1
        counts["eligible"] += bool(c.eligible)
        counts["candidates"] += level in ("B", "C")
        counts[level] += 1
        agent = summaries.get(c.cve_id)
        cvss_version, cvss_score = _cvss(c.cvss_vector)
        epss, epss_date = _epss(c.epss, c.epss_date)
        reason = discard_reason(c, level)
        discards[reason] += 1
        vendor, product = normalize_name(c.vendor), normalize_name(c.product)
        device = device_type(c, inputs.devices)
        rows.append(
            {
                "id": ident,
                "source": _source(c.source),
                "source_published_at": ts(c.source_published_at),
                "observed_at": ts(c.observed_at),
                "rules": _rules(c),
                "agent": agent,
                "level_final": level,
                "decided_by": _decided_by(c.decided_by),
                "published_at": ts(c.published_at),
                "sha256": c.sha256
                if isinstance(c.sha256, str) and re.fullmatch(r"[0-9a-f]{64}", c.sha256)
                else None,
                "discard_reason": reason,
                "cvss_version": cvss_version,
                "cvss_score": cvss_score,
                "epss": epss,
                "epss_date": epss_date,
                "vendor": vendor,
                "product": product,
                "device_type": device,
                "withdrawn": c.withdrawn is True,  # 1.2.0
            }
        )
    order = {lv: i for i, lv in enumerate(LEVELS)}
    rows.sort(key=lambda r: (order[r["level_final"]], r["rules"]["evaluated_at"] or "", r["id"]))
    # Lo más grave primero: si se recorta, se recortan antes las de nivel `none`. Tope de número
    # (2 000) y de bytes, para que el documento quede acotado aunque cada CVE lleve su agente.
    kept, size = [], 0
    for row in rows[:MAX_CVES]:
        size += len(canonical_bytes(row)) + 1
        if size > MAX_CVES_BYTES:
            break
        kept.append(row)
    complete = len(kept) == len(rows)

    in_progress = []
    for q in sorted(inputs.queued, key=lambda q: (q.since, q.cve_id)):
        ident = _ident(q.cve_id)
        if ident is not None and q.cve_id not in latest_agent:
            in_progress.append({"id": ident, "phase": "queue", "since": ts(q.since),
                                "steps_so_far": None})  # fmt: skip

    runs = sorted(inputs.publish_runs)[-MAX_PUBLISH_RUNS:]
    return {
        "schema_version": SCHEMA_VERSION,
        "kind": KIND,
        "day": inputs.day.isoformat(),
        "generated_at": ts(inputs.generated_at),
        "complete": complete,
        "counts": counts,
        "discard_counts": discards,
        "device_type_counts": device_counts,
        "sources": _sources(inputs),
        "source_runs": _source_runs(inputs),
        "cves": kept,
        "in_progress": in_progress[:MAX_IN_PROGRESS],
        "publish_runs": [{"at": ts(at), "documents": max(0, int(n))} for at, n in runs],
        "agent_day": {
            "investigations": stats.investigations,
            # Coste público y agregado del día (transparencia de costes). Pendiente de Juan.
            "cost_usd": _usd(sum((c.cost_usd for c in inputs.ai_calls), Decimal(0))),
            "cap_usd": _usd(inputs.cap_usd),
            "blocked_downgrades": sum(_flag(c.blocked_downgrade) for c in inputs.ai_calls),
        },
        "controls": controls(inputs, stats),
    }


__all__ = [
    "MAX_CVES",
    "TODAY_PATH",
    "AiCallOfDay",
    "CveOfDay",
    "DayInputs",
    "DocKinds",
    "Queued",
    "RunOfDay",
    "agent_summary",
    "build_today_flow",
    "controls",
    "device_type",
    "device_type_counts",
    "discard_reason",
    "error_class",
    "day_bounds",
    "day_path",
]
