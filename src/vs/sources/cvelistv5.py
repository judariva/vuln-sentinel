"""cvelistV5 (SRC-001): CVE nuevas y cambiadas, con el ADP de CISA (SSVC).

Licencia (CVE Program Terms of Use, https://www.cve.org/Legal/TermsOfUse; texto leído el
2026-11-26 en su fuente, https://github.com/CVEProject/cve-website,
`src/views/Legal/TermsOfUse.vue`, porque la página es una SPA): «MITRE hereby grants you a
perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright license to
reproduce, prepare derivative works of, publicly display, publicly perform, sublicense, and
distribute Common Vulnerabilities and Exposures (CVE™). Any copy you make for such purposes is
authorized provided that you reproduce MITRE's copyright designation and this license in any such
copy.» Clase `open`; el aviso de MITRE se reproduce en el feed (`NOTICE`).

Lectura incremental con `cves/deltaLog.json` (el repo se actualiza «about every 7 minutes»): cada
entrada trae `fetchTime` y las CVE nuevas y actualizadas con su `githubLink`. Solo se siguen
enlaces bajo `record_base_url`: el dato de la fuente no decide a qué host se conecta el monitor.

Carga inicial: sin cursor, se leen solo las entradas del `deltaLog` de las últimas
`baseline_lookback_hours` (24 por defecto). La carga completa (el zip diario de todas las CVE)
queda pendiente.

Exploit por referencia (E4, VS-RULES-1): una referencia del contenedor del CNA con la etiqueta
`exploit` sale como señal `exploit` (`origin = reference`, `by = cve_record`) solo si el CNA es el
fabricante del producto (`config/vendor-cnas.yaml`, `vs.sources.vendor_cnas`). La ruta de la lista
se puede fijar con `vendor_cnas_file` en la configuración del conector.
"""

from __future__ import annotations

import os
import time
import urllib.parse
from collections.abc import Callable, Iterable, Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from vs.sources import vendor_cnas
from vs.sources.base import Connector, Entity, LicenseClass, Record, is_cve_id, register
from vs.sources.http import (
    DEFAULT_TIMEOUT_S,
    SourceError,
    SourceIncomplete,
    get_json,
    parse_json,
    parse_ts,
)

DEFAULT_DELTA_LOG_URL = (
    "https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json"
)
DEFAULT_RECORD_BASE_URL = "https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/"
CVE_ORG = "https://www.cve.org/CVERecord?id="
DEFAULT_LOOKBACK_HOURS = 24
# El job `ingest` muere a los 280 s (infra): cvelistV5 se queda con la mitad y deja el resto a las
# demás fuentes. Lo que no cabe queda pendiente para la ejecución siguiente (cursor parcial).
DEFAULT_TIME_BUDGET_S = 120.0
DEFAULT_MAX_FETCH_PER_RUN = 1500
MAX_RETRY_WAIT_S = 15.0


class RateLimited(SourceError):
    """La fuente respondió 429 (o 403 de límite de uso). No se reintenta sin esperar."""


def _retry_after(value: str | None) -> float | None:
    try:
        return max(0.0, float(value)) if value is not None else None
    except ValueError:
        return None


# Preferencia de métricas: la versión más reciente de CVSS.
CVSS_KEYS = ("cvssV4_0", "cvssV3_1", "cvssV3_0", "cvssV2_0")
RANGE_KEYS = ("version", "lessThan", "lessThanOrEqual", "status", "versionType", "changes")


def _cvss(metrics: Any) -> str | None:
    if not isinstance(metrics, list):
        return None
    for key in CVSS_KEYS:
        for m in metrics:
            if isinstance(m, dict) and isinstance(m.get(key), dict):
                vector = m[key].get("vectorString")
                if vector:
                    return vector
    return None


def _cwes(container: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for pt in container.get("problemTypes") or []:
        for d in pt.get("descriptions") or []:
            cwe = d.get("cweId")
            if isinstance(cwe, str) and cwe.startswith("CWE-") and cwe not in out:
                out.append(cwe)
    return out


def _ssvc(adp: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
    for m in adp.get("metrics") or []:
        other = m.get("other") if isinstance(m, dict) else None
        if isinstance(other, dict) and other.get("type") == "ssvc":
            content = other.get("content") or {}
            opts: dict[str, str] = {}
            for o in content.get("options") or []:
                if isinstance(o, dict):
                    opts.update({str(k): str(v) for k, v in o.items()})
            value = {
                "exploitation": opts.get("Exploitation", "").lower() or None,
                "automatable": opts.get("Automatable", "").lower() or None,
                "technical_impact": opts.get("Technical Impact", "").lower() or None,
                "version": content.get("version"),
                "role": content.get("role"),
            }
            return value, content.get("timestamp")
    return None


def _exploit_refs(cna: dict[str, Any]) -> list[tuple[str, list[str]]]:
    """(url, etiquetas) de las referencias del CNA etiquetadas `exploit`, sin repetir url."""
    out: dict[str, list[str]] = {}
    for ref in cna.get("references") or []:
        if not isinstance(ref, dict):
            continue
        url, tags = ref.get("url"), ref.get("tags") or []
        if not isinstance(url, str) or not url.startswith(("https://", "http://")):
            continue
        tags = sorted({str(t).lower() for t in tags if isinstance(t, str)})
        if "exploit" in tags and url not in out:
            out[url] = tags
    return sorted(out.items())


@register
class CveListV5Connector(Connector):
    name = "cvelistv5"
    license_class = LicenseClass.OPEN
    # El deltaLog se regenera cada pocos minutos; dos horas sin cambios es una avería.
    freshness_threshold = timedelta(hours=2)
    _vendor_cnas: vendor_cnas.VendorCnas | None = None
    # Inyectables en los tests.
    _clock: Callable[[], float] = staticmethod(time.monotonic)
    _sleep: Callable[[float], None] = staticmethod(time.sleep)

    @property
    def vendor_cnas(self) -> vendor_cnas.VendorCnas:
        if self._vendor_cnas is None:
            path = self.config.get("vendor_cnas_file")
            self._vendor_cnas = vendor_cnas.load(Path(path) if path else None)
        return self._vendor_cnas

    def fetch(self) -> Iterator[dict[str, Any]]:
        log_url = self.config.get("delta_log_url", DEFAULT_DELTA_LOG_URL)
        base = self.config.get("record_base_url", DEFAULT_RECORD_BASE_URL)
        log = get_json(self.transport, log_url, headers=self._auth_headers(log_url))
        if not isinstance(log, list) or not log:
            raise SourceError("cvelistV5: deltaLog vacío o sin formato de lista")
        deltas: list[tuple[datetime, dict[str, Any]]] = []
        for d in log:
            if not isinstance(d, dict):
                raise SourceError("cvelistV5: entrada de deltaLog que no es un objeto")
            deltas.append((parse_ts(d.get("fetchTime"), "deltaLog fetchTime"), d))
        self.data_as_of = max(t for t, _ in deltas)
        since = self.since
        if since is None:  # carga inicial: solo la ventana reciente (ver docstring del módulo)
            hours = float(self.config.get("baseline_lookback_hours", DEFAULT_LOOKBACK_HOURS))
            since = self.data_as_of - timedelta(hours=hours)
        elif min(t for t, _ in deltas) > since:
            raise SourceIncomplete(f"cvelistV5: el deltaLog no llega al cursor {since.isoformat()}")
        # La entrada más reciente gana: un registro actualizado dos veces se lee una sola, en el
        # grupo de su última entrada. Los grupos se leen por orden de `fetchTime`.
        #
        # Un grupo puede traer más de 6.000 CVE con la misma hora, y no cabe en una ejecución. Cada
        # CVE tiene su sitio propio, un microsegundo por puesto justo antes de la hora del grupo
        # (la última, la hora exacta): así el cursor avanza también a mitad de un grupo. El puesto
        # sale de la entrada entera, que no cambia una vez publicada, y no de lo que quede por leer.
        links: dict[str, tuple[datetime, str]] = {}
        times: set[datetime] = {t for t, _ in deltas}
        for t, d in sorted(deltas, key=lambda x: x[0]):
            if t <= since:
                continue
            items = [*(d.get("new") or []), *(d.get("updated") or [])]
            place = {c: n for n, c in enumerate(sorted({str(i.get("cveId")) for i in items}))}
            for item in items:
                cve, link = item.get("cveId"), item.get("githubLink")
                if not is_cve_id(cve):
                    raise SourceError(f"cvelistV5: cveId no válido: {cve!r}")
                if not isinstance(link, str) or not link.startswith(base):
                    raise SourceError(f"cvelistV5: enlace fuera de {base}: {link!r}")
                at = t - timedelta(microseconds=len(place) - 1 - place[cve])
                times.add(at)
                if at > since:  # lo anterior ya se leyó en otra ejecución
                    links[cve] = (at, link)
        # Sin tope total: tras una caída la cola legítima pasa de 20.000 (picos de ~10.000 al día,
        # incidente 2026-12-08) y un tope que da UNKNOWN la deja atascada para siempre. Lo que acota
        # el trabajo es `max_fetch_per_run` y el presupuesto de tiempo; el resto queda pendiente.
        todo = sorted(links.items(), key=lambda kv: (kv[1][0], kv[0]))
        budget = float(self.config.get("time_budget_s", DEFAULT_TIME_BUDGET_S))
        per_run = int(self.config.get("max_fetch_per_run", DEFAULT_MAX_FETCH_PER_RUN))
        headers = self._auth_headers(base)
        deadline = self._clock() + budget
        for n, (cve, (t, link)) in enumerate(todo):
            stop = None
            if n >= per_run:
                stop = f"tope de {per_run} registros por ejecución"
            elif self._clock() >= deadline:
                stop = f"presupuesto de {budget:g} s agotado"
            rec = None
            if stop is None:
                try:
                    rec = self._get_record(link, headers, deadline)
                except RateLimited as exc:
                    stop = str(exc)
            if stop is not None:
                # Todo lo anterior al puesto `t` está leído: el cursor no pasa de ahí.
                mark = max((u for u in times if u < t), default=since)
                if mark <= since:
                    raise SourceIncomplete(f"cvelistV5: sin avance, {stop}")
                self.data_as_of = mark
                self.incomplete = f"cvelistV5: parada tras {n} de {len(todo)} registros, {stop}"
                self.count("pending_records", len(todo) - n)
                return
            got = (rec.get("cveMetadata") or {}).get("cveId") if isinstance(rec, dict) else None
            if got != cve:
                raise SourceError(f"cvelistV5: {link} no contiene {cve} (trae {got!r})")
            yield rec

    def _auth_headers(self, url: str) -> dict[str, str]:
        """Token de GitHub solo hacia el host de los registros (nunca a otro host)."""
        env = self.config.get("token_env")
        token = os.environ.get(env) if env else None
        host = urllib.parse.urlsplit(url).hostname
        if token and host == "raw.githubusercontent.com":
            return {"Authorization": f"Bearer {token}"}
        return {}

    def _get_record(self, link: str, headers: dict[str, str], deadline: float) -> Any:
        """Un registro. Un 429 espera `Retry-After` solo si cabe en el presupuesto; si no, para."""
        for attempt in (0, 1):
            remaining = deadline - self._clock()
            timeout = max(1.0, min(DEFAULT_TIMEOUT_S, remaining))
            try:
                resp = self.transport.get(link, headers=headers, timeout=timeout)
            except SourceError:
                raise
            except OSError as exc:
                raise SourceError(f"error de red en {link}: {exc}") from exc
            if resp.status == 200:
                return parse_json(resp.body, link)
            if resp.status not in (403, 429):
                raise SourceError(f"HTTP {resp.status} en {link}")
            wait = _retry_after(resp.header("Retry-After"))
            if attempt == 0 and wait is not None and wait <= min(MAX_RETRY_WAIT_S, remaining / 2):
                self._sleep(wait)
                continue
            raise RateLimited(
                f"HTTP {resp.status}"
                + (f", Retry-After {wait:g} s" if wait is not None else ", sin Retry-After")
            )
        raise AssertionError("inalcanzable")

    def normalize(self, raw: dict[str, Any]) -> Iterable[Record]:
        meta = raw.get("cveMetadata") or {}
        cve = meta.get("cveId")
        if not is_cve_id(cve):
            raise SourceError(f"cvelistV5: cveId no válido: {cve!r}")
        state = meta.get("state")
        cna = (raw.get("containers") or {}).get("cna") or {}
        adps = [a for a in (raw.get("containers") or {}).get("adp") or [] if isinstance(a, dict)]
        url = CVE_ORG + cve

        if state == "REJECTED":
            when = meta.get("dateRejected") or meta.get("dateUpdated")
            ts = parse_ts(when, f"{cve} dateRejected")
            published = parse_ts(meta.get("datePublished") or when, f"{cve} datePublished")
            yield self._vuln(cve, published, {"cna": meta.get("assignerShortName")}, ts)
            return
        if state != "PUBLISHED":
            raise SourceError(f"cvelistV5: estado desconocido en {cve}: {state!r}")

        published = parse_ts(meta.get("datePublished"), f"{cve} datePublished")
        affected = [a for a in cna.get("affected") or [] if isinstance(a, dict)]
        cvss, cvss_source = _cvss(cna.get("metrics")), "cna"
        if cvss is None:
            for adp in adps:
                cvss = _cvss(adp.get("metrics"))
                if cvss:
                    cvss_source = (adp.get("providerMetadata") or {}).get("shortName") or "adp"
                    break
        cwes = _cwes(cna)
        for adp in adps:
            cwes += [c for c in _cwes(adp) if c not in cwes]
        first = affected[0] if affected else {}
        yield self._vuln(
            cve,
            published,
            {
                "cna": meta.get("assignerShortName"),
                "cvss_vector": cvss,
                "cvss_source": cvss_source if cvss else None,
                "cwe": cwes,
                "vendor": first.get("vendor"),
                "product": first.get("product") or first.get("packageName"),
                "disputed": "disputed"
                in {str(tag).lower() for tag in cna.get("tags") or [] if isinstance(tag, str)},
            },
            None,
        )

        cna_updated = (cna.get("providerMetadata") or {}).get("dateUpdated")
        range_published = (
            parse_ts(cna_updated, f"{cve} cna.dateUpdated") if cna_updated else published
        )
        for a in affected:
            ranges = [
                {k: v for k, v in ver.items() if k in RANGE_KEYS}
                for ver in a.get("versions") or []
                if isinstance(ver, dict)
            ]
            cpes = a.get("cpes") or []
            yield Record(
                source=self.name,
                cve_id=cve,
                kind="affected_product",
                license_class=self.license_class,
                entity=Entity.AFFECTED_PRODUCT,
                value={
                    "vendor": a.get("vendor"),
                    "product": a.get("product") or a.get("packageName"),
                    "cpe": cpes[0] if cpes else None,
                    "purl": a.get("packageURL"),
                    "ecosystem": a.get("collectionURL"),
                    "ranges": [
                        {
                            "type": "cve5",
                            "default_status": a.get("defaultStatus"),
                            "versions": ranges,
                        }
                    ],
                    "range_source": f"cna:{meta.get('assignerShortName')}",
                },
                source_published_at=range_published,
                url=url,
            )

        assigner = meta.get("assignerShortName")
        refs = _exploit_refs(cna)
        if refs and self.vendor_cnas.owns(assigner, [a.get("vendor") for a in affected]):
            for ref_url, tags in refs:
                yield Record(
                    source=self.name,
                    cve_id=cve,
                    kind="exploit",
                    license_class=self.license_class,
                    entity=Entity.SIGNAL,
                    value={
                        "origin": "reference",
                        "by": "cve_record",
                        "cna": assigner,
                        "tags": tags,
                        "url": ref_url,
                    },
                    source_published_at=range_published,
                    url=ref_url,
                )

        for adp in adps:
            found = _ssvc(adp)
            if found is None:
                continue
            value, ts = found
            yield Record(
                source=self.name,
                cve_id=cve,
                kind="ssvc",
                license_class=self.license_class,
                entity=Entity.SIGNAL,
                value={**value, "provider": (adp.get("providerMetadata") or {}).get("shortName")},
                source_published_at=parse_ts(ts, f"{cve} SSVC timestamp") if ts else None,
                url=url,
            )

    def _vuln(
        self,
        cve: str,
        published: datetime,
        cols: dict[str, Any],
        withdrawn_at: datetime | None,
    ) -> Record:
        return Record(
            source=self.name,
            cve_id=cve,
            kind="vulnerability",
            license_class=self.license_class,
            entity=Entity.VULNERABILITY,
            value={**cols, "withdrawn_at": withdrawn_at},
            source_published_at=published,
            url=CVE_ORG + cve,
        )
