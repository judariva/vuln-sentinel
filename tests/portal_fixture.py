"""API con fixtures para la prueba de humo del portal (T8a). No es un test: lo lanza Playwright.

    uv run python -m tests.portal_fixture --port 8787 --static web/dist

Sirve en el **mismo origen** la API pública (`create_app`, la de T6) y el build del portal, así la
prueba no depende de CORS ni de ningún host. Datos: el montaje de `tests/test_feed.py` (C → B → A,
una CVE `none` y una cuyo único A es `restricted`) más una CVE en C y otra en B, todas ficticias
(`CVE-2099-*`), y métricas sintéticas de `metric_daily`. Reloj fijo.

Con `--volume N` (T8c) se suman N CVE sintéticas al día (`CVE-2099-2000…`), casi todas `none` y unas
pocas A, B y C, repartidas cada 10 minutos: el embudo y las capturas con un día realista. Los tests
de humo siguen con el montaje base (`--volume 0`, por defecto).

Como `job-publish` (VS-API-2): la cabeza del índice lleva `modified` y `sources` (salud de cada
fuente, de sus lecturas del día). Con `--flow` sirve además el documento del día
(`/v1/today/flow.json` y `/v1/days/{día}/flow.json`, esquema 1.2.0) firmado, construido con el mismo
generador (`vs.feed.today`) a partir del motor de reglas en memoria. Sin `--flow` la ruta da 404,
como hoy, porque la prueba de humo del portal en `main` comprueba ese caso; VS-FRONT-5 la activa.

Con `--withdrawn` (VS-DATA-3B), CVE_C (nivel C) se retira a T3: conserva su nivel, `latest.json` la
marca retirada y el documento del día lleva `withdrawn: true`. Es el caso de «retiradas con
documento» de las pruebas de datos.

Sin dependencias nuevas: servidor HTTP de la biblioteca estándar que reenvía `/v1/`, `/.well-known/`
y `/admin` al `TestClient` de la aplicación, en proceso. Solo para pruebas locales y CI.
"""

from __future__ import annotations

import argparse
import gzip
import mimetypes
import threading
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from fastapi.testclient import TestClient

from tests.test_feed import (
    CVE_EXPOSED,
    CVE_OTHER,
    CVE_RESTRICTED,
    T1,
    T2,
    T3,
    cve5_affected,
    epss,
    ghsa_affected,
    kev,
    make,
    msf,
    osv_affected,
    ssvc,
    vuln,
    vulncheck,
)
from vs.api import ApiConfig, create_app
from vs.api.access import AccessConfig, AccessVerifier
from vs.feed.devices import load_device_types
from vs.feed.osv import product_names
from vs.feed.publish import HEAD, FeedPublisher, FeedStatus
from vs.feed.sign import UnavailableSigner
from vs.feed.today import TODAY_PATH, CveOfDay, DayInputs, RunOfDay, build_today_flow, day_path
from vs.instance import load_instance
from vs.jobs.publish import keys_row, presign, signable_documents
from vs.metrics.daily import alert_breakdown, kev_coherence, kev_lead
from vs.metrics.store import MemoryMetricsReader, MetricRow
from vs.rules.engine import Evaluation, RuleEngine, day_evaluation
from vs.rules.lists import ProductRef, producto_expuesto
from vs.sources.base import Entity
from vs.sources.health import source_health
from vs.sources.run import RunStatus, SourceRunResult

ROOT = Path(__file__).resolve().parents[1]
INSTANCE = load_instance(ROOT / "config" / "instance.public.yaml")
DEVICES = load_device_types(ROOT / "config" / "device-types.yaml")
NOW = datetime(2099, 3, 1, 18, 0, tzinfo=UTC)  # «hoy» es el 2099-03-01 (T1..T3)
CVE_C = "CVE-2099-1004"  # producto expuesto, RCE sin auth, sin exploit: C
CVE_B = "CVE-2099-1005"  # producto expuesto, RCE sin auth, exploit a T2: C y luego B
PROXIED = ("/v1/", "/.well-known/", "/admin/")
PROXIED_EXACT = ("/admin",)  # `/admin` sin barra también es de la API; `/administracion` no


def compressible(ctype: str) -> bool:
    """Tipos de texto que se sirven con gzip (HTML, JS, CSS, JSON, SVG)."""
    return ctype.startswith("text/") or ctype in (
        "application/javascript",
        "application/json",
        "image/svg+xml",
    )


def is_api(path: str) -> bool:
    """¿La petición es de la API? Por segmentos, no por prefijo de cadena."""
    bare = path.split("?", 1)[0]
    return bare.startswith(PROXIED) or bare in PROXIED_EXACT


# Volumen (T8c): CVE sintéticas que se suman al montaje base para que el embudo y las capturas se
# parezcan a un día real (cientos de CVE con cambios y pocas alertas). Deterministas: el mismo
# `volume` da siempre el mismo feed. Los IDs son ficticios (CVE-2099-2000…; en el feed, VS-CVE-…).
VOLUME_SHOTS = 240  # el de las capturas del embudo
VOLUME_FIRST = 2000
VOLUME_LEVELS = {  # índice → nivel; el resto, `none`
    **dict.fromkeys((17, 133), "A"),
    **dict.fromkeys((5, 61, 150, 201), "B"),
    **dict.fromkeys((29, 88, 112, 177, 230), "C"),
}
VOLUME_STEP = timedelta(minutes=10)
# Productos ficticios de las CVE `none` del volumen (fuera de las listas: no cambian el nivel), para
# que el plano de equipos y `device_type_counts` tengan un día verosímil (VS-API-2). Los dos últimos
# no casan la tabla de `config/device-types.yaml`: salen `unknown`, como en un día real.
VOLUME_PRODUCTS = (
    "VPN Gateway",
    "Edge Router",
    "Example Database",
    "Mail Relay",
    "Desktop Suite",
    "Android Launcher",
    "Cloud Console",
    "Web Portal",
    "Unlisted",
    "Widget",
)


KEV_DUE_DAYS = 21  # plazo ficticio de CISA para las altas en KEV del fixture (gráfico H)


def kev_with_due(cve: str, observed: datetime):
    """La señal KEV del montaje con el `due_date` que guarda el conector real (dueDate)."""
    sig = kev(cve, observed)
    due = (observed + timedelta(days=KEV_DUE_DAYS)).date().isoformat()
    return replace(sig, value={**sig.value, "due_date": due})


def volume_cve(i: int) -> str:
    return f"CVE-2099-{VOLUME_FIRST + i}"


def volume_records(i: int, at: datetime) -> list:
    """Registros de la CVE `i` del volumen, observados a `at`, según su nivel en VOLUME_LEVELS.

    `none`: producto fuera de las listas (uno de VOLUME_PRODUCTS). C: producto expuesto con RCE sin
    auth (como CVE_C). B: además, exploit de Metasploit. A: además, entra en CISA KEV.
    """
    cve = volume_cve(i)
    level = VOLUME_LEVELS.get(i, "none")
    if level == "none":
        product = VOLUME_PRODUCTS[i % len(VOLUME_PRODUCTS)]
        return [vuln(cve, published=at, observed=at, product=product)]
    recs = [vuln(cve, published=at, observed=at), cve5_affected(cve, at), ssvc(cve, at)]
    if level in ("A", "B"):
        recs.append(msf(cve, at))
    if level == "A":
        recs.append(kev_with_due(cve, at))
    return recs


def volume_batches(volume: int) -> dict[datetime, list]:
    """Las CVE del volumen, en tandas cada 10 minutos entre T1 y NOW (sin llegar a NOW)."""
    slots = int((NOW - T1) / VOLUME_STEP) - 1  # 28
    stride = 11  # coprimo con `slots`: recorre todas las tandas
    batches: dict[datetime, list] = {}
    for i in range(volume):
        at = T1 + VOLUME_STEP * (1 + (i * stride) % slots)
        batches.setdefault(at, []).extend(volume_records(i, at))
    return batches


def publisher(volume: int = 0, flow: bool = False, withdrawn: bool = False) -> FeedPublisher:
    """Feed del día: el de `run_day` (tests/test_feed.py) más CVE_C (C) y CVE_B (C → B).

    Con `volume`, además esas CVE sintéticas (ver `volume_batches`), publicadas en orden de tiempo
    junto con las del montaje base. Con `flow`, también el documento del día firmado. Con
    `withdrawn`, CVE_C se retira a T3 (conserva su nivel).
    """
    pub, _doc = day(volume, flow, withdrawn)
    return pub


# Una lectura de GHSA que falla a media mañana y se recupera: J (lecturas) y CTL-012 con datos. El
# texto del error no sale nunca: solo su clase (`network`).
GHSA_DOWN = (T1 + timedelta(minutes=20), "NetworkError: error de red en https://ghsa.invalid/x")
GHSA_BACK = T2 + timedelta(minutes=15)


def _runs(batches: dict[datetime, list]) -> list[SourceRunResult]:
    """Lecturas de fuente del día: una `ok` por fuente y tanda (con su volumen), más GHSA caída."""
    runs = []
    for at in sorted(batches):
        per: dict[str, int] = {}
        for r in batches[at]:
            if r.license_class.value == "open":  # la instancia pública no lee fuentes restringidas
                per[r.source] = per.get(r.source, 0) + 1
        for source, n in sorted(per.items()):
            runs.append(SourceRunResult(source, at, at + timedelta(seconds=40), RunStatus.OK, n, n))
    down_at, error = GHSA_DOWN
    runs.append(
        SourceRunResult(
            "ghsa", down_at, down_at + timedelta(seconds=30), RunStatus.UNKNOWN, error=error
        )  # fmt: skip
    )
    runs.append(SourceRunResult("ghsa", GHSA_BACK, GHSA_BACK + timedelta(seconds=35), RunStatus.OK,
                                12, 0))  # fmt: skip
    return sorted(runs, key=lambda r: (r.started_at, r.source))


def _cve_of_day(
    cve: str, engine: RuleEngine, pub: FeedPublisher, evals: list[Evaluation]
) -> CveOfDay | None:
    """Lo mismo que `vs.store.load_day` saca de la base de datos, desde el motor en memoria."""
    best = day_evaluation(evals)
    records = engine.records(cve)
    vulns = [r for r in records if r.entity is Entity.VULNERABILITY]
    if best is None or not vulns:
        return None
    v = max(vulns, key=lambda r: r.observed_at)
    products = [r for r in records if r.entity is Entity.AFFECTED_PRODUCT]
    history = [c for c in engine.history if c.cve_id == cve]
    level = engine.level(cve)
    rules_reason = next((c.reason for c in reversed(history) if c.decided_by == "rules"), ())
    published = pub.published_records().get(f"VS-{cve}")
    modified = None
    if published is not None:
        rec = pub.record(f"VS-{cve}")
        modified = datetime.fromisoformat(rec["modified"].replace("Z", "+00:00"))
    epss = [r for r in records if r.kind == "epss"]
    last_epss = max(
        epss, key=lambda r: (str(r.value.get("score_date")), r.observed_at), default=None
    )
    refs = [ProductRef(x.value.get("vendor"), x.value.get("product"), x.value.get("cpe"),
                       x.value.get("purl")) for x in [v, *products]]  # fmt: skip
    found = producto_expuesto(refs, pub.lists)
    vendors, names, cpes = product_names([v, *products])
    return CveOfDay(
        cve_id=cve,
        source=v.source,
        source_published_at=v.source_published_at,
        observed_at=v.observed_at,
        eligible=best.eligible,
        exposed=best.exposed,
        impact_class=best.impact_class.value,
        exploit_rule=best.exploit_rule.value if best.exploit_rule else None,
        rules_level=best.result_level.label,
        rules_reason=tuple(rules_reason) if best.result_level.label != "none" else (),
        rules_version=best.rules_version,
        evaluated_at=best.evaluated_at,
        level_final=level.label,
        decided_by=history[-1].decided_by if history else "rules",
        published_at=modified,
        sha256=published[1] if published else None,
        cvss_vector=v.value.get("cvss_vector"),
        epss=last_epss.value.get("epss") if last_epss else None,
        epss_date=last_epss.value.get("score_date") if last_epss else None,
        withdrawn=bool(v.value.get("withdrawn_at")),
        baseline=v.baseline,
        has_product=bool(v.value.get("vendor") or v.value.get("product") or products),
        vendor=next((x for x in vendors if x), None),
        product=next((x for x in names if x), None),
        category=found.category if found else None,
        cpes=tuple(dict.fromkeys(cpes)),
    )


def day(
    volume: int = 0, flow: bool = False, withdrawn: bool = False
) -> tuple[FeedPublisher, dict | None]:
    """(publicador, documento del día o None). Ver `publisher`."""
    engine, pub = make(devices=DEVICES)
    batch1 = [
        vuln(CVE_EXPOSED),
        cve5_affected(CVE_EXPOSED),
        ssvc(CVE_EXPOSED),
        epss(CVE_EXPOSED, "2099-03-01", 0.42, T1),
        vuln(CVE_OTHER, product="example-left-pad"),
        ghsa_affected(CVE_OTHER),
        osv_affected(CVE_OTHER),
        vuln(CVE_RESTRICTED, product="Unlisted"),
        vulncheck(CVE_RESTRICTED, T1),
        vuln(CVE_C),
        cve5_affected(CVE_C),
        ssvc(CVE_C),
        vuln(CVE_B),
        cve5_affected(CVE_B),
        ssvc(CVE_B),
    ]
    batches = volume_batches(volume)
    for at, recs in (
        (T1, batch1),
        (T2, [msf(CVE_EXPOSED, T2), msf(CVE_B, T2)]),
        (T3, [kev_with_due(CVE_EXPOSED, T3)]
             + ([vuln(CVE_C, observed=T3, withdrawn=T3)] if withdrawn else [])),
    ):  # fmt: skip
        batches.setdefault(at, []).extend(recs)
    evals: dict[str, list[Evaluation]] = {}
    publish_runs: list[tuple[datetime, int]] = []
    for at in sorted(batches):
        for ev in engine.ingest(batches[at], at).evaluations:
            evals.setdefault(ev.cve_id, []).append(ev)
        publish_runs.append((at, len(pub.publish_from_engine(engine, at))))

    runs = _runs(batches)
    health = tuple(source_health(runs))
    last = max(batches)
    pub.set_status(FeedStatus(modified=last + timedelta(minutes=1), sources=health))
    if not flow:
        return pub, None

    cves = [c for c in (_cve_of_day(k, engine, pub, v) for k, v in sorted(evals.items())) if c]
    doc = build_today_flow(
        DayInputs(
            day=NOW.date(),
            generated_at=last + timedelta(minutes=1),
            health=health,
            runs=[
                RunOfDay(
                    r.source,
                    r.started_at,
                    r.status.value,
                    r.finished_at,
                    r.items_seen,
                    r.items_new,
                    r.error,
                )  # fmt: skip
                for r in runs
            ],
            cves=cves,
            publish_runs=publish_runs,
            signed_today=sum(n for _at, n in publish_runs),
            devices=DEVICES,
        )
    )
    docs = [
        (pub.json_document(TODAY_PATH, doc, HEAD), None),
        (pub.json_document(day_path(NOW.date()), doc, HEAD), None),
    ]
    pub.load_signatures([row for _doc, _jws, row, _exp in presign(pub, docs, {})])
    return pub, doc


DETECTION = {  # (p50, p95) en minutos del nivel el día i; solo si ese día hubo alertas del nivel
    "A": lambda i: (35.0 + i % 7, 140.0 + i % 11),
    "B": lambda i: (48.0 + i % 9, 210.0 + i % 13),
    "C": lambda i: (22.0 + i % 5, 95.0 + i % 17),
}


def _kev_rows(i: int, d) -> list[tuple[str, str, datetime | None]]:
    """Altas de KEV del día i para V10, como las da `kev_coherence_kev`: una cada 5 días.

    Los días 10, 20… la CVE ya tenía A desde el último día con A del embudo (`i % 3 == 0`), así que
    la ventaja cuadra con `funnel.alerted:A`; los días 5, 15 y 25 entra en KEV una CVE sin A.
    """
    if i % 5:
        return []
    cve = f"CVE-2099-{3000 + i}"  # ficticia
    if i % 10 == 5:
        return [(cve, d.isoformat(), None)]
    first_a = datetime.combine(d - timedelta(days=i % 3), datetime.min.time(), tzinfo=UTC)
    return [(cve, d.isoformat(), first_a + timedelta(hours=9))]


def metric_rows() -> list[MetricRow]:
    """Métricas sintéticas de 30 días hasta ayer (nombres de web/src/api/metrics.ts).

    Coherentes entre sí (VS-API-5): la detección (V5) solo sale para los niveles con alertas ese
    día; V6 lleva su número de casos (`kev_lead.n`, también 0); V7 (`misses.count`) sale todos los
    días; V10 (`kev_coherence.*`) sale de la misma función que `job-daily`.
    """
    rows: list[MetricRow] = []
    end = NOW.date() - timedelta(days=1)
    for i in range(30):
        d = end - timedelta(days=29 - i)
        ingested = 540 + (i * 37) % 120
        eligible = 60 + (i * 11) % 25
        candidate = 6 + i % 5
        alerted = {"A": int(i % 3 == 0), "B": int(i % 4 == 0), "C": 1 + i % 2}
        rows += [
            MetricRow(d, "funnel.ingested", "", float(ingested)),
            MetricRow(d, "funnel.eligible", "", float(eligible)),
            MetricRow(d, "funnel.candidate", "", float(candidate)),
            *(MetricRow(d, "funnel.alerted", lv, float(n)) for lv, n in alerted.items()),
            MetricRow(d, "changes.by_type", "new", float(ingested)),
            MetricRow(d, "changes.by_type", "level_up", float(i % 3)),
            MetricRow(d, "changes.by_type", "kev_added", float(i % 5 == 0)),
            MetricRow(d, "changes.by_type", "poc_added", float(1 + i % 3)),
            MetricRow(d, "changes.by_type", "fix_released", float(10 + i % 6)),
            MetricRow(d, "cost.eur", "azure", 2.4 + (i % 4) * 0.1),
            MetricRow(d, "cost.eur", "cloudflare", 0.2),
            MetricRow(d, "misses.count", "", float(i % 10 == 7)),
            MetricRow(d, "misses.eligible", "", float(i % 10 == 7) + float(i % 4 == 0)),
        ]
        for lv, n in alerted.items():
            if n:
                p50, p95 = DETECTION[lv](i)
                rows.append(MetricRow(d, "detection.p50_minutes", lv, p50))
                rows.append(MetricRow(d, "detection.p95_minutes", lv, p95))
        # V6: un caso cada 6 días (horas de ventaja de la primera B o C sobre KEV).
        rows += kev_lead(d, [10.0 + i * 2 / 3] if i % 6 == 0 else [])
        kev = _kev_rows(i, d)
        in_kev = sum(1 for _c, added, first in kev if first is not None and first.date() == d)
        rows += kev_coherence(d, alerted["A"], min(in_kev, alerted["A"]), kev)
        # VS-API-2: cada alerta del embudo, con un fabricante y un tipo ficticios. Mismo cálculo que
        # job-daily (`alert_breakdown`): cada desglose suma `funnel.alerted` de su nivel.
        items = []
        for n, (level, count) in enumerate(alerted.items()):
            for k in range(count):
                vendor, device = ALERT_VENDORS[(i + k + n) % len(ALERT_VENDORS)]
                items.append((level, vendor, device))
        rows += alert_breakdown(d, items)
        # VS-API-3: avisos revisados por tipo de equipo (la capa de abajo del radar P). Suman el
        # `ingested` del día; lo que no reparte la tabla, `unknown`, que se cuenta (no se oculta).
        shares = {t: int(ingested * p) for t, p in INGESTED_SHARES}
        shares["unknown"] = ingested - sum(shares.values())
        rows += [
            MetricRow(d, "ingested.by_device_type", t, float(n)) for t, n in shares.items() if n
        ]
    return rows


# Reparto ficticio de los avisos revisados por tipo de equipo; el resto va a `unknown`.
INGESTED_SHARES = (
    ("server", 0.30),
    ("firewall_vpn", 0.10),
    ("endpoint", 0.10),
    ("router", 0.08),
    ("database", 0.07),
    ("cloud", 0.05),
    ("mobile", 0.02),
)


# Fabricantes ficticios (y su tipo de equipo) de las alertas sintéticas de las métricas.
ALERT_VENDORS = (
    ("Examplesoft", "server"),
    ("TunnelCorp", "firewall_vpn"),
    ("Example Corp", "router"),
    ("Example DB Inc", "database"),
    (None, "unknown"),
)


def as_in_azure(pub: FeedPublisher) -> FeedPublisher:
    """La API en Azure (ADR-0026): sin clave, con lo que firmó y guardó publish en su última
    ejecución (`vs.jobs.publish.run`: `signable_documents`, `presign` y `keys_row`).

    Publish corrió por última vez cuando lo dice `modified` de la cabeza; desde entonces no ha
    firmado nada. Así que solo faltan las firmas que Azure no puede dar: la cabeza del índice
    (cambia en cada petición) y lo que se ha sellado después (`app.py:5-7`).
    """
    last_run = pub.status.modified if pub.status else NOW
    docs = signable_documents(pub, pub.published_records(), last_run)
    rows = [row for _doc, _jws, row, _exp in presign(pub, docs, {})]
    keys = keys_row(pub, {})
    if keys is not None:
        rows.append(keys[1])
    pub.load_signatures(rows)  # los documentos del día ya los guardó `day` (con `--flow`)
    pub.signer = UnavailableSigner(pub.signer.kid)
    return pub


def without_signatures(pub: FeedPublisher) -> FeedPublisher:
    """Un origen sin clave y sin ninguna firma guardada: cada `.jws` y el JWKS responden 503."""
    pub._stored = {path: replace(s, jws=None) for path, s in pub._stored.items()}
    pub.signer = UnavailableSigner(pub.signer.kid)
    return pub


def make_app(
    volume: int = 0,
    flow: bool = False,
    unsigned: bool = False,
    no_signatures: bool = False,
    withdrawn: bool = False,
):
    pub = publisher(volume, flow, withdrawn)
    if unsigned and no_signatures:
        raise ValueError("--unsigned y --no-signatures son excluyentes")
    if unsigned:
        pub = as_in_azure(pub)
    elif no_signatures:
        pub = without_signatures(pub)
    cfg = ApiConfig(
        instance=INSTANCE,
        publisher=pub,
        metrics=MemoryMetricsReader(metric_rows()),
        access=AccessVerifier(AccessConfig()),  # sin Access configurado: /admin cierra (403)
        donations_enabled=False,
        clock=lambda: NOW,
    )
    return create_app(cfg)


def handler(client: TestClient, static: Path | None):
    lock = threading.Lock()
    root = static.resolve() if static else None

    class Handler(BaseHTTPRequestHandler):
        server_version = "vs-portal-fixture"
        sys_version = ""

        def log_message(self, fmt, *args):  # silencio: la salida la lee Playwright
            return

        def _send(self, status: int, headers: dict[str, str], body: bytes) -> None:
            self.send_response(status)
            for k, v in headers.items():
                if k.lower() not in ("content-length", "transfer-encoding", "connection"):
                    self.send_header(k, v)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _api(self) -> None:
            fwd = {k: v for k, v in self.headers.items() if k.lower() not in ("host",)}
            with lock:
                resp = client.request(self.command, self.path, headers=fwd)
            headers = {k: v for k, v in resp.headers.items() if k.lower() != "content-encoding"}
            body = resp.content
            ctype = headers.get("content-type", "").split(";")[0].strip()
            if compressible(ctype) and "gzip" in self.headers.get("Accept-Encoding", ""):
                body = gzip.compress(body, compresslevel=6)
                headers["Content-Encoding"] = "gzip"
                headers["Vary"] = "Accept-Encoding"
            self._send(resp.status_code, headers, body)

        def _static(self) -> None:
            if root is None:
                self._send(404, {"Content-Type": "text/plain"}, b"sin build")
                return
            rel = self.path.split("?", 1)[0].lstrip("/") or "index.html"
            path = (root / rel).resolve()
            if not path.is_relative_to(root) or not path.is_file():
                path = root / "index.html"  # SPA: cualquier ruta del portal sirve el índice
            ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            headers = {
                "Content-Type": ctype,
                "Cache-Control": "no-store",
                "Vary": "Accept-Encoding",
            }
            body = path.read_bytes()
            # Comprimido como lo sirve el borde en producción: si no, Lighthouse mide la red con el
            # JS sin comprimir (T8b).
            if compressible(ctype) and "gzip" in self.headers.get("Accept-Encoding", ""):
                body = gzip.compress(body, compresslevel=6)
                headers["Content-Encoding"] = "gzip"
            self._send(200, headers, body)

        def do_GET(self):  # noqa: N802 - nombre de BaseHTTPRequestHandler
            if is_api(self.path):
                self._api()
            else:
                self._static()

        do_HEAD = do_GET  # noqa: N815

        def _write(self):
            if is_api(self.path):
                self._api()
            else:
                self._send(405, {"Allow": "GET"}, b"")

        do_POST = do_PUT = do_PATCH = do_DELETE = _write  # noqa: N815

    return Handler


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--static", type=Path, default=None, help="build del portal (web/dist)")
    ap.add_argument(
        "--volume",
        type=int,
        default=0,
        help=f"CVE sintéticas extra en el día (capturas: {VOLUME_SHOTS}); 0 = montaje base",
    )
    ap.add_argument(
        "--flow",
        action="store_true",
        help="sirve también /v1/today/flow.json firmado (esquema 1.2.0); sin él, 404 como en main",
    )
    ap.add_argument(
        "--withdrawn",
        action="store_true",
        help="retira CVE_C (nivel C) a T3: retiradas con documento (VS-DATA-3B)",
    )
    signing = ap.add_mutually_exclusive_group()
    signing.add_argument(
        "--unsigned",
        action="store_true",
        help="como la API en Azure: sin clave, con las firmas y el JWKS que guardó publish; "
        "503 solo en la cabeza del índice y en lo sellado después de la última publicación",
    )
    signing.add_argument(
        "--no-signatures",
        action="store_true",
        help="sin clave y sin ninguna firma guardada: cada .jws y el JWKS dan 503",
    )
    args = ap.parse_args()
    client = TestClient(
        make_app(args.volume, args.flow, args.unsigned, args.no_signatures, args.withdrawn)
    )
    server = ThreadingHTTPServer((args.host, args.port), handler(client, args.static))
    print(f"portal fixture en http://{args.host}:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()


__all__ = [
    "NOW",
    "VOLUME_LEVELS",
    "VOLUME_PRODUCTS",
    "VOLUME_SHOTS",
    "day",
    "is_api",
    "make_app",
    "metric_rows",
    "publisher",
    "volume_batches",
    "volume_cve",
]
