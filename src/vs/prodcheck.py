"""Comprobación de producción en solo lectura (B3/B4): `python -m vs.prodcheck`.

Sustituye al guion de validación que se ejecutaba a mano en el navegador. Recibe la URL base del
origen y comprueba, solo con GET:

- **Documento del día** (`/v1/today/flow.json`): esquema 1.1.0, 1.2.0 o 1.3.0, día real (no de
  ejemplo), frescura, `discard_counts` y `device_type_counts` suman `counts.ingested`, los niveles
  de `counts` también, cada CVE trae los campos de su versión (1.2.0: también `withdrawn`; desde
  1.3.0 el recuento lleva los doce tipos de la taxonomía), cada `device_type` es de la taxonomía y
  el recuento de 1.3.0 no lleva claves fuera de ella, `alerted` ⇔ nivel A/B/C, y el nivel publicado
  nunca está por debajo del de las reglas («la IA nunca baja un nivel»), y fuentes: que estén las
  esperadas (8 por defecto) y en `ok` (si no, aviso).
- **Alertas** (`alerts/latest.json`): contrato 1.1.0 o 1.2.0 (cabecera, los 13 campos y sus
  valores), alertas con tipo `unknown` contadas contra un umbral (aviso) y `vendor_null`, las
  alertas sin fabricante: aviso si pasa de 0, o fallo con `--vendor-null fail`.
- **Firmas**: el documento del día, `alerts/latest.json`, una hora cerrada y una muestra de fichas
  se verifican con la clave publicada (`keys.json`). Además, cada documento verificado se vuelve a
  verificar con **un byte alterado**, que tiene que fallar: si no falla, el verificador no sirve.
- **Hora cerrada** servida (`/v1/feed/all/changes/<hora>.json`), con una versión publicada (1.1.0;
  las selladas antes, 1.0.0).
- **Métricas nuevas** presentes en `/v1/metrics/daily.json`, y V10: los recuentos de
  `kev_coherence` en el último día, coherentes entre sí.
- **Portal**: `/alertas` sirve el índice de la SPA.

Correcciones de lo medido el 2026-11-29 y el 2026-11-30 (no son fallos):

- las cabezas `/v1/feed/*/changes` no se firman en el origen de Azure (ADR-0026): un 503
  `signing_unavailable` se informa (`info`); si llevan firma, se verifica;
- no toda alerta tiene tipo de equipo (A1; 4 en `latest.json` el 30-11, por diseño): se cuentan y
  se avisa (`warn`) por encima de un umbral (10 por defecto);
- un `level_final` heredado de una evaluación anterior con `rules.level = none` se informa (A2).

Cada comprobación sale como `ok`, `fail`, `warn` o `info`. Código de salida: 0 si no hay ningún
`fail` (los avisos no cambian el código), 1 si hay alguno, 2 si falta o está mal la configuración.

Con `--flow FICHERO` solo comprueba un `flow.json` ya descargado, sin red (la frescura se salta:
depende de cuándo se descargó).

Acceso: si el origen está detrás de Cloudflare Access, se pueden dar las cabeceras de un service
token por entorno (`VS_ACCESS_CLIENT_ID`, `VS_ACCESS_CLIENT_SECRET`). No se imprimen nunca, igual
que la URL base: la salida solo lleva rutas, códigos y el motivo.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from vs.feed.sign import SignatureError, verify_detached
from vs.sources.http import SourceError, Transport, UrllibTransport

KEYS_PATH = "/.well-known/vuln-sentinel/keys.json"
FLOW_PATH = "/v1/today/flow.json"
LATEST_PATH = "/v1/feed/alerts/latest.json"
METRICS_PATH = "/v1/metrics/daily.json"
HEAD_PATHS = ("/v1/feed/all/changes", "/v1/feed/alerts/changes")
PORTAL_PATHS = ("/alertas",)  # páginas de la SPA servidas por el mismo origen (VS-FRONT-IA-2)
PORTAL_MARK = b'id="root"'  # el índice de la SPA; la página de login de Access no lo lleva
# El que emite publish (`vs.feed.today.SCHEMA_VERSION`). 1.1.0 y 1.2.0 se siguen aceptando: el cron
# diario corre contra producción también entre la fusión y el despliegue de cada versión, y los
# documentos ya firmados de esos días siguen ahí.
FLOW_SCHEMA = "1.3.0"
FLOW_SCHEMAS = ("1.1.0", "1.2.0", FLOW_SCHEMA)
SCHEMA = "1.2.0"  # alerts/latest.json (`vs.feed.config.ALERTS_LATEST_SCHEMA_VERSION`)
LATEST_SCHEMAS = ("1.1.0", SCHEMA)
# La hora cerrada de changes no cambia de versión con la taxonomía: sigue en la que emite publish
# (`vs.feed.config.CHANGES_SCHEMA_VERSION`) y las horas selladas antes siguen en 1.0.0.
CHANGES_SCHEMA = "1.1.0"
CHANGES_SCHEMAS = ("1.0.0", CHANGES_SCHEMA)
CVE_FIELDS = ("discard_reason", "cvss_score", "epss", "vendor", "product", "device_type")
CVE_FIELDS_1_2 = (
    "withdrawn",
)  # D3-4: obligatorio desde 1.2.0 (todas las versiones de FLOW_SCHEMAS menos 1.1.0)
NEW_METRICS = ("alerts.by_vendor", "alerts.by_device_type", "ingested.by_device_type")
# V10 (docs/feed/alerts-latest-1.x.md): los recuentos salen siempre, también a 0.
KEV_COUNTS = (
    "kev_coherence.a_total",
    "kev_coherence.a_in_kev",
    "kev_coherence.kev_total",
    "kev_coherence.kev_not_a",
    "kev_coherence.lead_days_n",
)
# Contrato de alerts/latest.json 1.1.0 (schema/alerts-latest-1.1.0.json, `$defs.alert.required`).
ALERT_FIELDS = (
    "id", "modified", "level", "sha256", "vendor", "product", "device_type", "cvss_score",
    "kev_due_date", "first_alerted_at", "level_changed_at", "withdrawn", "withdrawn_at",
)  # fmt: skip
# Taxonomía cerrada (`vs.feed.devices.DEVICE_TYPES`): los ocho de 1.1.0/1.2.0 y, desde 1.3.0,
# web_app, library, iot_ot y os delante de `unknown`. Los documentos antiguos solo traen los ocho.
NEW_DEVICE_TYPES = ("web_app", "library", "iot_ot", "os")
DEVICE_TYPES = (
    "firewall_vpn", "router", "server", "database", "endpoint", "mobile", "cloud",
    *NEW_DEVICE_TYPES, "unknown",
)  # fmt: skip
LEVELS = ("none", "C", "B", "A")  # de menos a más
OLD_DEVICE_TYPES = tuple(t for t in DEVICE_TYPES if t not in NEW_DEVICE_TYPES)
ALERT_LEVELS = ("A", "B", "C")
EXAMPLE_YEAR = "2099"  # los datos de ejemplo y de los fixtures usan 2099

MAX_AGE = timedelta(minutes=20)
MAX_SKEW = timedelta(minutes=5)
# El job publica la hora cerrada en punto (#32): en los primeros minutos de la hora, la anterior
# puede no estar aún; entonces se mira la de antes.
SEAL_GRACE = timedelta(minutes=10)
# Alertas vigentes (latest.json) con tipo `unknown`: el 30-11 había 4, por diseño (el núcleo de
# Linux, por ejemplo, no tiene un tipo de equipo). Por encima de 10, algo ha cambiado: avisa.
MAX_UNKNOWN_ALERTS = 10
UNKNOWN_INGESTED = 0.60
# Fuentes en el documento del día con lectura propia (medido el 30-11: 8 de 8 en ok).
SOURCES_EXPECTED = 8
WARN_MODE, FAIL_MODE = "warn", "fail"  # qué hace `vendor_null` > 0
VULNS_SAMPLE = 15
TIMEOUT_S = 20.0
MAX_BYTES = 16 * 1024 * 1024

ENV_BASE_URL = "VS_FEED_BASE_URL"
ENV_ACCESS_ID = "VS_ACCESS_CLIENT_ID"
ENV_ACCESS_SECRET = "VS_ACCESS_CLIENT_SECRET"  # noqa: S105 - nombre de la variable, no el valor

OK, FAIL, WARN, INFO = "ok", "fail", "warn", "info"


@dataclass(frozen=True)
class Check:
    name: str
    status: str
    detail: Any = None

    def __str__(self) -> str:
        detail = "" if self.detail is None else f": {json.dumps(self.detail, ensure_ascii=False)}"
        return f"[{self.status}] {self.name}{detail}"


@dataclass(frozen=True)
class Options:
    max_age: timedelta = MAX_AGE
    max_unknown_alerts: int = MAX_UNKNOWN_ALERTS
    unknown_ingested: float = UNKNOWN_INGESTED
    sources_expected: int = SOURCES_EXPECTED
    vendor_null: str = WARN_MODE  # `fail` para que una alerta sin fabricante sea un fallo
    allow_example_day: bool = False
    check_freshness: bool = True
    vulns_sample: int = VULNS_SAMPLE


def _ok(name: str, cond: bool, detail: Any = None, *, otherwise: str = FAIL) -> Check:
    return Check(name, OK if cond else otherwise, detail)


def _parse_ts(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.endswith("Z"):
        return None
    try:
        return datetime.fromisoformat(value[:-1] + "+00:00").astimezone(UTC)
    except ValueError:
        return None


def _sum(counts: Any) -> int | None:
    if not isinstance(counts, Mapping):
        return None
    values = list(counts.values())
    if not all(isinstance(v, int) and not isinstance(v, bool) for v in values):
        return None
    return sum(values)


def _rank(level: Any) -> int:
    return LEVELS.index(level) if level in LEVELS else -1


def _pct(part: int, whole: int) -> float:
    return round(100 * part / whole, 1) if whole else 0.0


# -- documento del día --------------------------------------------------------------------------


def check_flow(doc: Any, now: datetime, opts: Options = Options()) -> list[Check]:  # noqa: B008
    """Comprobaciones sobre el documento del día ya leído. No hace red."""
    if not isinstance(doc, Mapping) or doc.get("kind") != "today-flow":
        return [Check("flow.json es el documento del día", FAIL, "kind != today-flow")]
    out: list[Check] = []
    version = doc.get("schema_version")
    out.append(_ok("flow.json es " + ", ".join(FLOW_SCHEMAS), version in FLOW_SCHEMAS, version))

    day = doc.get("day")
    example = isinstance(day, str) and day.startswith(EXAMPLE_YEAR)
    if not isinstance(day, str):
        out.append(Check("día real, no de ejemplo", FAIL, day))
    elif example and opts.allow_example_day:
        out.append(Check("día real, no de ejemplo", INFO, f"{day} (permitido: fixture)"))
    else:
        out.append(_ok("día real, no de ejemplo", not example, day))

    if opts.check_freshness:
        gen = _parse_ts(doc.get("generated_at"))
        if gen is None:
            out.append(Check("flow.json fresco", FAIL, "sin generated_at válido"))
        elif gen - now > MAX_SKEW:
            out.append(Check("flow.json fresco", FAIL, f"generated_at en el futuro: {gen:%H:%MZ}"))
        else:
            age = int((now - gen).total_seconds() // 60)
            limit = int(opts.max_age.total_seconds() // 60)
            out.append(_ok("flow.json fresco", now - gen < opts.max_age,
                           {"edad_min": age, "max_min": limit}))  # fmt: skip

    counts = doc.get("counts") if isinstance(doc.get("counts"), Mapping) else {}
    ingested = counts.get("ingested")
    if not isinstance(ingested, int) or isinstance(ingested, bool) or ingested < 0:
        out.append(Check("counts.ingested válido", FAIL, ingested))
        ingested = None
    # Desde 1.3.0 el recuento lleva los doce tipos, todos obligatorios, y ninguna otra clave.
    dt_keys = doc.get("device_type_counts")
    dt_keys = set(dt_keys) if isinstance(dt_keys, Mapping) else set()
    if version == FLOW_SCHEMA:
        dt_complete = dt_keys == set(DEVICE_TYPES)
    else:  # 1.1.0 y 1.2.0: los ocho de entonces
        dt_complete = dt_keys == set(DEVICE_TYPES) - set(NEW_DEVICE_TYPES)
    for key in ("discard_counts", "device_type_counts"):
        total = _sum(doc.get(key))
        complete = dt_complete if key == "device_type_counts" else True
        out.append(_ok(f"{key} suma counts.ingested",
                       ingested is not None and total == ingested and complete,
                       {"ingested": ingested, "suma": total}))  # fmt: skip
    # Desde 1.3.0 el recuento lleva los doce tipos, todos obligatorios, y ninguna otra clave.
    if version == FLOW_SCHEMA:
        keys = doc.get("device_type_counts")
        keys = set(keys) if isinstance(keys, Mapping) else set()
        out.append(
            _ok(
                f"device_type_counts con los {len(DEVICE_TYPES)} tipos",
                keys >= set(DEVICE_TYPES),
                {"faltan": [t for t in DEVICE_TYPES if t not in keys]},
            )
        )
        out.append(
            _ok(
                "device_type_counts sin claves fuera de la taxonomía",
                keys <= set(DEVICE_TYPES),
                {"sobran": sorted(keys - set(DEVICE_TYPES))},
            )
        )
    by_level = _sum({k: counts.get(k) for k in LEVELS})
    out.append(_ok("counts A+B+C+none suma counts.ingested",
                   ingested is not None and by_level == ingested,
                   {"ingested": ingested, "suma": by_level}))  # fmt: skip
    alerted_count = (doc.get("discard_counts") or {}).get("alerted")
    alert_levels = _sum({k: counts.get(k) for k in ALERT_LEVELS})
    out.append(_ok("discard_counts.alerted = counts A+B+C", alerted_count == alert_levels,
                   {"alerted": alerted_count, "abc": alert_levels}))  # fmt: skip

    devices = (
        doc.get("device_type_counts") if isinstance(doc.get("device_type_counts"), Mapping) else {}
    )
    unknown = devices.get("unknown", 0)
    if ingested:
        out.append(_ok(f"device_type unknown ≤ {opts.unknown_ingested:.0%} de lo ingerido",
                       isinstance(unknown, int) and unknown / ingested <= opts.unknown_ingested,
                       {"pct": _pct(unknown, ingested)}, otherwise=WARN))  # fmt: skip

    out += check_sources(doc.get("sources"), opts)
    out += check_cves(doc.get("cves"), ingested, opts, version)
    return out


def check_sources(sources: Any, opts: Options = Options()) -> list[Check]:  # noqa: B008
    """Fuentes del documento del día. Que falte una es un fallo; que no esté en `ok`, un aviso.

    Una fuente caída sale como `unknown` (fail-closed) y el latido ya la lleva a Sentinel: aquí se
    avisa. Que desaparezca del documento no lo ve nadie más: eso falla.
    """
    if not isinstance(sources, list) or not all(isinstance(s, Mapping) for s in sources):
        return [Check("fuentes en el documento del día", FAIL, "sources no es una lista")]
    names = [s.get("name") for s in sources]
    not_ok = [[s.get("name"), s.get("status")] for s in sources if s.get("status") != "ok"]
    ok_n = len(sources) - len(not_ok)
    out = [
        _ok(f"fuentes en el documento del día ≥ {opts.sources_expected}",
            len(sources) >= opts.sources_expected,
            {"fuentes": len(sources), "esperadas": opts.sources_expected, "nombres": names}),
        _ok("fuentes en ok", not not_ok,
            {"ok": f"{ok_n}/{len(sources)}", "no_ok": not_ok}, otherwise=WARN),
    ]  # fmt: skip
    return out


def check_cves(
    cves: Any,
    ingested: int | None,
    opts: Options = Options(),  # noqa: B008
    version: Any = FLOW_SCHEMA,
) -> list[Check]:
    if not isinstance(cves, list) or not all(isinstance(c, Mapping) for c in cves):
        return [Check("cves es una lista de objetos", FAIL)]
    out: list[Check] = []
    out.append(_ok("hay CVE si se ingirió algo", bool(cves) or not ingested,
                   {"cves": len(cves), "ingested": ingested}))  # fmt: skip
    fields = CVE_FIELDS + (CVE_FIELDS_1_2 if version in FLOW_SCHEMAS[1:] else ())
    missing = [c.get("id") for c in cves if any(k not in c for k in fields)]
    out.append(_ok("cada CVE trae los campos de su versión", not missing,
                   {"version": version, "faltan_en": missing[:10]}))  # fmt: skip
    bad = [c.get("id") for c in cves if "withdrawn" in c and not isinstance(c["withdrawn"], bool)]
    out.append(_ok("withdrawn es booleano", not bad, {"ids": bad[:10]}))
    types = DEVICE_TYPES if version == FLOW_SCHEMA else OLD_DEVICE_TYPES
    bad_types = [c.get("id") for c in cves if c.get("device_type") not in types]
    out.append(_ok("cada CVE trae un device_type de la taxonomía", not bad_types,
                   {"ids": bad_types[:10]}))  # fmt: skip
    zero = [c.get("id") for c in cves if c.get("cvss_score") == 0 and not c.get("cvss_vector")]
    out.append(_ok("cvss_score nunca 0 por defecto", not zero, {"ids": zero[:10]}))

    def level(c: Mapping[str, Any]) -> Any:
        return c.get("level_final")

    def rules_level(c: Mapping[str, Any]) -> Any:
        rules = c.get("rules")
        return rules.get("level") if isinstance(rules, Mapping) else None

    bad_level = [c.get("id") for c in cves if level(c) not in LEVELS]
    out.append(_ok("level_final válido", not bad_level, {"ids": bad_level[:10]}))

    def is_alerted(c: Mapping[str, Any]) -> bool:
        return c.get("discard_reason") == "alerted"

    mismatch = [c.get("id") for c in cves if is_alerted(c) != (level(c) in ALERT_LEVELS)]
    out.append(_ok("alerted ⇔ nivel A/B/C", not mismatch, {"ids": mismatch[:10]}))

    def lowered_by_ai(c: Mapping[str, Any]) -> bool:
        return rules_level(c) in LEVELS and _rank(level(c)) < _rank(rules_level(c))

    lowered = [c.get("id") for c in cves if lowered_by_ai(c)]
    out.append(
        _ok("level_final nunca por debajo de rules.level", not lowered, {"ids": lowered[:10]})
    )

    # A2: nivel heredado de una evaluación anterior (hoy, reglas en none). Se informa.
    inherited = [c.get("id") for c in cves if level(c) in ALERT_LEVELS and rules_level(c) == "none"]
    if inherited:
        out.append(Check("level_final heredado con rules.level = none (A2)", INFO,
                         {"n": len(inherited), "ids": inherited[:10]}))  # fmt: skip
    # A1 (alertas con tipo unknown) se mide sobre alerts/latest.json: check_latest.
    return out


# -- alerts/latest.json 1.1.0 ---------------------------------------------------------------------


def check_latest(doc: Any, opts: Options = Options()) -> list[Check]:  # noqa: B008
    """Contrato 1.1.0 o 1.2.0 de alertas, alertas con tipo unknown (A1) y `vendor_null`."""
    version_ok = "alerts/latest.json es " + ", ".join(LATEST_SCHEMAS)
    if not isinstance(doc, Mapping) or not isinstance(doc.get("alerts"), list):
        return [Check(version_ok, FAIL, "sin lista alerts")]
    alerts = [a for a in doc["alerts"] if isinstance(a, Mapping)]
    out: list[Check] = []
    head = {k: doc.get(k) for k in ("schema_version", "kind", "feed")}
    out.append(_ok(version_ok,
                   head.get("schema_version") in LATEST_SCHEMAS
                   and head.get("kind") == "alerts_latest" and head.get("feed") == "alerts"
                   and len(alerts) == len(doc["alerts"]), head))  # fmt: skip

    missing = [a.get("id") for a in alerts if any(k not in a for k in ALERT_FIELDS)]
    out.append(
        _ok(
            "cada alerta trae los 13 campos de 1.1.0 en adelante",
            not missing,
            {"faltan_en": missing[:10]},
        )  # fmt: skip
    )

    types = DEVICE_TYPES if head.get("schema_version") == SCHEMA else OLD_DEVICE_TYPES

    def bad_values(a: Mapping[str, Any]) -> bool:
        withdrawn = a.get("withdrawn")
        return (
            a.get("level") not in ALERT_LEVELS
            or a.get("device_type") not in (*types, None)
            or not isinstance(withdrawn, bool)
            or (a.get("withdrawn_at") is None) == withdrawn  # null si y solo si no está retirada
            or a.get("cvss_score") == 0  # nunca 0 por defecto
        )

    bad = [a.get("id") for a in alerts if a.get("id") not in missing and bad_values(a)]
    out.append(_ok("valores de cada alerta según el contrato 1.2.0", not bad, {"ids": bad[:10]}))

    # A1: no toda alerta tiene tipo (el núcleo de Linux, por diseño). Se cuenta y se avisa.
    unknown = [a.get("id") for a in alerts if a.get("device_type") == "unknown"]
    out.append(_ok(f"alertas con tipo unknown ≤ {opts.max_unknown_alerts}",
                   len(unknown) <= opts.max_unknown_alerts,
                   {"alertas": len(alerts), "unknown": len(unknown), "ids": unknown[:10]},
                   otherwise=WARN))  # fmt: skip

    # vendor_null: tras el relleno de VS-RULES-2 tiene que ser 0. Aviso o fallo, configurable.
    vendor_null = [a.get("id") for a in alerts if a.get("vendor") is None]
    out.append(_ok("vendor_null = 0", not vendor_null,
                   {"vendor_null": len(vendor_null), "ids": vendor_null[:10]},
                   otherwise=FAIL if opts.vendor_null == FAIL_MODE else WARN))  # fmt: skip
    return out


# -- métricas y portal ----------------------------------------------------------------------------


def _number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def check_metrics(doc: Any) -> list[Check]:
    rows = doc.get("rows") if isinstance(doc, Mapping) else None
    if not isinstance(rows, list):
        return [Check("métricas nuevas publicadas", FAIL, "sin rows")]
    rows = [r for r in rows if isinstance(r, Mapping)]
    names = {r.get("metric") or r.get("name") for r in rows}
    missing = [n for n in NEW_METRICS if n not in names]
    return [_ok("métricas nuevas publicadas", not missing, {"faltan": missing}), *check_v10(rows)]


def check_v10(rows: Sequence[Mapping[str, Any]]) -> list[Check]:
    """V10: los cinco recuentos de `kev_coherence` en el último día con métricas, y coherentes."""
    days = [r["day"] for r in rows if isinstance(r.get("day"), str)]
    if not days:
        return [Check("V10: recuentos kev_coherence del último día", FAIL, "sin días")]
    last = max(days)
    values = {
        r.get("metric"): r.get("value")
        for r in rows
        # La API publica la dimensión vacía como "" (`vs.metrics.store`); None se acepta igual.
        if r.get("day") == last and r.get("metric") in KEV_COUNTS and not r.get("dimension")
    }
    missing = [m for m in KEV_COUNTS if not _number(values.get(m))]
    out = [_ok("V10: recuentos kev_coherence del último día", not missing,
               {"dia": last, "faltan": missing})]  # fmt: skip
    if not missing:

        def v(name: str) -> float:
            return values[f"kev_coherence.{name}"]

        coherent = v("a_in_kev") <= v("a_total") and v("kev_not_a") <= v("kev_total")
        detail = {"dia": last, **{k.split(".", 1)[1]: values[k] for k in KEV_COUNTS}}
        out.append(_ok("V10: a_in_kev ≤ a_total y kev_not_a ≤ kev_total", coherent, detail))
    return out


def check_portal(fetch: Fetcher, paths: Sequence[str] = PORTAL_PATHS) -> list[Check]:
    """Las páginas de la SPA responden con el índice del portal (no con la página de login)."""
    out: list[Check] = []
    for path in paths:
        status, body = fetch.get(path)
        detail = _status_detail(status) if status != 200 else "sin el índice del portal"
        out.append(_ok(f"página {path}", status == 200 and PORTAL_MARK in body,
                       None if status == 200 and PORTAL_MARK in body else detail))  # fmt: skip
    return out


# -- firmas ---------------------------------------------------------------------------------------


def tampered(body: bytes) -> bytes:
    """El mismo documento con un byte cambiado (el del medio). Vacío: un byte añadido."""
    if not body:
        return b"\x00"
    i = len(body) // 2
    return body[:i] + bytes([body[i] ^ 0x01]) + body[i + 1 :]


def verify_with_negative(jws: str, body: bytes, jwks: Mapping[str, Any]) -> tuple[bool, bool, str]:
    """(firma válida, la alterada se rechaza, motivo). Fail-closed: un error es «no válida»."""
    try:
        verify_detached(jws, body, jwks)
    except SignatureError as exc:
        return False, True, str(exc)
    try:
        verify_detached(jws, tampered(body), jwks)
    except SignatureError:
        return True, True, ""
    return True, False, "una copia con un byte alterado también verifica"


# -- lectura ---------------------------------------------------------------------------------------


class Fetcher:
    """GET relativo a la URL base. Nunca pone la URL completa en un error: solo la ruta."""

    def __init__(self, base: str, transport: Transport, headers: Mapping[str, str]) -> None:
        self.base = base.rstrip("/")
        self.transport = transport
        self.headers = dict(headers)

    def get(self, path: str) -> tuple[int, bytes]:
        try:
            resp = self.transport.get(self.base + path, headers=self.headers, timeout=TIMEOUT_S)
        except (SourceError, OSError) as exc:
            return -1, type(exc).__name__.encode()
        return resp.status, resp.body

    def json(self, path: str) -> tuple[int, Any]:
        status, body = self.get(path)
        if status != 200:
            return status, None
        try:
            return status, json.loads(body)
        except UnicodeDecodeError, json.JSONDecodeError:
            # Un 200 que no es JSON suele ser la página de login del proveedor de identidad.
            return -2, None


def _status_detail(status: int) -> str:
    if status == -1:
        return "error de red"
    if status == -2:
        return "200 que no es JSON (¿página de login?)"
    return f"HTTP {status}"


def _error_code(body: bytes) -> str | None:
    try:
        doc = json.loads(body)
    except UnicodeDecodeError, json.JSONDecodeError:
        return None
    return doc.get("error") if isinstance(doc, Mapping) else None


def sealed_hour(now: datetime) -> str:
    when = now - timedelta(hours=1)
    if now - now.replace(minute=0, second=0, microsecond=0) < SEAL_GRACE:
        when -= timedelta(hours=1)
    return when.strftime("%Y-%m-%dT%H")


def check_sealed(doc: Any, hour: str) -> list[Check]:
    """La hora cerrada lleva una versión que publish emite y el `kind` que le toca.

    Una hora sellada antes de una versión nueva conserva la suya (los bytes y la firma de entonces):
    se aceptan todas las publicadas.
    """
    name = "hora cerrada con una versión publicada"
    ok = (
        isinstance(doc, Mapping)
        and doc.get("schema_version") in CHANGES_SCHEMAS
        and isinstance(doc.get("kind"), str)
        and doc.get("kind", "").startswith("changes")
    )
    version = doc.get("schema_version") if isinstance(doc, Mapping) else None
    return [_ok(name, ok, {"hora": hour, "version": version})]


def check_signatures(
    fetch: Fetcher, jwks: Mapping[str, Any], paths: Sequence[str], heads: Sequence[str]
) -> list[Check]:
    out: list[Check] = []
    verified, bad, weak = [], [], []
    for path in paths:
        status, body = fetch.get(path)
        jstatus, jws = fetch.get(path + ".jws")
        if status != 200 or jstatus != 200:
            bad.append(
                {"ruta": path, "doc": _status_detail(status), "jws": _status_detail(jstatus)}
            )
            continue
        try:
            text = jws.decode("ascii").strip()
        except UnicodeDecodeError:
            bad.append({"ruta": path, "motivo": "jws no es ASCII"})
            continue
        valid, negative, why = verify_with_negative(text, body, jwks)
        if not valid:
            bad.append({"ruta": path, "motivo": why})
        elif not negative:
            weak.append(path)
        else:
            verified.append(path)
    out.append(_ok("firmas verificadas con la clave publicada", bool(paths) and not bad,
                   {"verificadas": len(verified), "fallan": bad[:10]}))  # fmt: skip
    out.append(_ok("un byte alterado no verifica (caso negativo)", not weak and bool(verified),
                   {"comprobadas": len(verified), "no_rechazan": weak}))  # fmt: skip

    for head in heads:
        status, body = fetch.get(head)
        jstatus, jws = fetch.get(head + ".jws")
        name = f"cabeza {head}"
        if status != 200:
            out.append(Check(name, FAIL, _status_detail(status)))
        elif jstatus == 503 and _error_code(jws) == "signing_unavailable":
            out.append(
                Check(name, INFO, "sin firma en este origen (signing_unavailable, ADR-0026)")
            )
        elif jstatus != 200:
            out.append(Check(name, FAIL, f".jws {_status_detail(jstatus)}"))
        else:
            try:
                valid, negative, why = verify_with_negative(jws.decode("ascii").strip(), body, jwks)
            except UnicodeDecodeError:
                valid, negative, why = False, True, "jws no es ASCII"
            out.append(_ok(name, valid and negative, why or "firma válida"))
    return out


def run(
    base_url: str,
    transport: Transport,
    now: datetime,
    opts: Options = Options(),  # noqa: B008
    headers: Mapping[str, str] | None = None,
) -> list[Check]:
    fetch = Fetcher(base_url, transport, headers or {})
    out: list[Check] = []

    status, keys = fetch.json(KEYS_PATH)
    jwks = keys if isinstance(keys, Mapping) and isinstance(keys.get("keys"), list) else None
    kids = [k.get("kid") for k in jwks["keys"] if isinstance(k, Mapping)] if jwks else None
    out.append(_ok("claves publicadas", bool(kids), kids or _status_detail(status)))

    status, flow = fetch.json(FLOW_PATH)
    if flow is None:
        out.append(Check("flow.json responde", FAIL, _status_detail(status)))
    else:
        out += check_flow(flow, now, opts)

    status, metrics = fetch.json(METRICS_PATH)
    out += (check_metrics(metrics) if metrics is not None
            else [Check("métricas responden", FAIL, _status_detail(status))])  # fmt: skip

    status, latest = fetch.json(LATEST_PATH)
    if latest is None:
        out.append(Check("alerts/latest.json responde", FAIL, _status_detail(status)))
        latest = {}
    else:
        out += check_latest(latest, opts)
    alerts = latest.get("alerts") if isinstance(latest, Mapping) else None
    ids = [
        a.get("id") for a in alerts or [] if isinstance(a, Mapping) and isinstance(a.get("id"), str)
    ]

    hour = sealed_hour(now)
    sealed = f"/v1/feed/all/changes/{hour}.json"
    status, sealed_doc = fetch.json(sealed)
    out.append(
        _ok("hora cerrada servida", status == 200, {"hora": hour, "estado": _status_detail(status)})
    )
    if status == 200:
        out += check_sealed(sealed_doc, hour)

    if jwks:
        paths = [FLOW_PATH, LATEST_PATH]
        if status == 200:
            paths.append(sealed)
        paths += [f"/v1/vulns/{i}.json" for i in ids[: opts.vulns_sample]]
        out += check_signatures(fetch, jwks, paths, HEAD_PATHS)

    out += check_portal(fetch)
    return out


# -- CLI -----------------------------------------------------------------------------------------


def _check_base_url(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.netloc or parts.query or parts.fragment:
        raise ValueError(f"{ENV_BASE_URL} debe ser una URL https sin query")


def _access_headers(env: Mapping[str, str]) -> dict[str, str]:
    cid, secret = env.get(ENV_ACCESS_ID, "").strip(), env.get(ENV_ACCESS_SECRET, "").strip()
    if bool(cid) != bool(secret):
        raise ValueError(f"{ENV_ACCESS_ID} y {ENV_ACCESS_SECRET} van juntas")
    return {"CF-Access-Client-Id": cid, "CF-Access-Client-Secret": secret} if cid else {}


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m vs.prodcheck", description=__doc__.splitlines()[0])
    p.add_argument("--base-url", help=f"URL base del origen (si no, {ENV_BASE_URL})")
    p.add_argument("--flow", type=Path, help="comprobar solo un flow.json local, sin red")
    p.add_argument("--max-age-min", type=float, default=MAX_AGE.total_seconds() / 60)
    p.add_argument("--max-unknown-alerts", type=int, default=MAX_UNKNOWN_ALERTS,
                   help="aviso si más alertas de latest.json tienen tipo unknown")  # fmt: skip
    p.add_argument("--unknown-ingested", type=float, default=UNKNOWN_INGESTED)
    p.add_argument("--sources-expected", type=int, default=SOURCES_EXPECTED,
                   help="fuentes mínimas en el documento del día (0: no se comprueba)")  # fmt: skip
    p.add_argument("--vendor-null", choices=(WARN_MODE, FAIL_MODE), default=WARN_MODE,
                   help="qué hace una alerta de latest.json sin fabricante")  # fmt: skip
    p.add_argument("--allow-example-day", action="store_true",
                   help="acepta un día 2099 (solo para el fixture local)")  # fmt: skip
    p.add_argument("--json", action="store_true", help="salida en JSON")
    return p


@dataclass
class Report:
    checks: list[Check] = field(default_factory=list)

    @property
    def failed(self) -> list[Check]:
        return [c for c in self.checks if c.status == FAIL]

    def to_json(self, at: datetime) -> str:
        return json.dumps(
            {
                "at": at.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "fail": len(self.failed),
                "warn": sum(c.status == WARN for c in self.checks),
                "checks": [asdict(c) for c in self.checks],
            },
            ensure_ascii=False,
        )


def main(
    argv: Sequence[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    transport: Transport | None = None,
    clock: Callable[[], datetime] | None = None,
) -> int:
    env = os.environ if env is None else env
    try:
        args = _parser().parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    now = (clock or (lambda: datetime.now(UTC)))()
    if not 0 <= args.unknown_ingested <= 1:
        print("configuración no válida: --unknown-ingested va de 0 a 1", file=sys.stderr)
        return 2
    for name in ("max_unknown_alerts", "sources_expected"):
        if getattr(args, name) < 0:
            print(f"configuración no válida: --{name.replace('_', '-')} < 0", file=sys.stderr)
            return 2
    opts = Options(
        max_age=timedelta(minutes=args.max_age_min),
        max_unknown_alerts=args.max_unknown_alerts,
        unknown_ingested=args.unknown_ingested,
        sources_expected=args.sources_expected,
        vendor_null=args.vendor_null,
        allow_example_day=args.allow_example_day,
        check_freshness=args.flow is None,
    )
    report = Report()
    if args.flow is not None:
        try:
            doc = json.loads(args.flow.read_bytes())
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            print(f"no se pudo leer el flow.json local: {type(exc).__name__}", file=sys.stderr)
            return 2
        report.checks = check_flow(doc, now, opts)
    else:
        base = (args.base_url or env.get(ENV_BASE_URL, "")).strip()
        if not base:
            print(f"falta la URL base (--base-url o {ENV_BASE_URL})", file=sys.stderr)
            return 2
        try:
            _check_base_url(base)
            headers = _access_headers(env)
        except ValueError as exc:
            print(f"configuración no válida: {exc}", file=sys.stderr)
            return 2
        report.checks = run(
            base,
            transport or UrllibTransport(timeout=TIMEOUT_S, max_bytes=MAX_BYTES),
            now,
            opts,
            headers,
        )
    if args.json:
        print(report.to_json(now))
    else:
        for c in report.checks:
            print(c)
        warns = sum(c.status == WARN for c in report.checks)
        print(f"prodcheck: {len(report.checks)} comprobaciones, {len(report.failed)} fallan, "
              f"{warns} avisos")  # fmt: skip
    return 1 if report.failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
