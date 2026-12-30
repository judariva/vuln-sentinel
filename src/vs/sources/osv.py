"""OSV.dev (SRC-006): rangos por ecosistema, con licencia por fuente (ADR-0020).

OSV agrega bases con licencias distintas (https://google.github.io/osv.dev/data/, leído el
2026-11-26, tabla «Current data sources»). El conector decide por el prefijo del identificador:

- `excluded`: Chainguard/Wolfi («CC-BY-NC-ND 4.0 / Chainguard License for Commercial Scanners»).
  También se descarta cualquier `affected` de los ecosistemas Chainguard o Wolfi, venga de donde
  venga el registro.
- `share_alike`: Ubuntu («CC-BY-SA 4.0») y Alpine SecDB («CC-BY-SA 4.0»). Entran, marcados para la
  revisión legal.
- `open`: las fuentes de la tabla con CC0, CC-BY, MIT, BSD o Apache 2.0 cuyo prefijo se conoce.
- Cualquier otro prefijo (p. ej. Debian, o los CVE convertidos de NVD, para los que la página no da
  licencia) **no se lee**: se cuenta en `stats` y se salta. Añadir uno exige comprobar su licencia.

Lectura incremental con `modified_id.csv` («<iso modified date>,<ecosystem_dir>/<id>», del más
reciente al más antiguo). Se pide solo el principio del fichero (cabecera `Range`). Si la ventana
leída no llega al cursor, se pide más larga (`HEAD_GROWTH`) hasta `max_head_bytes`; si ni así
llega, la ejecución es UNKNOWN (fail-closed). Los registros se leen varios a la
vez, con presupuesto de tiempo (`time_budget_s`) y tope (`max_records`): lo que no cabe queda
pendiente con un cursor parcial.

Carga inicial: sin cursor, se leen solo los registros modificados en las últimas
`baseline_lookback_hours` (24 por defecto). La carga completa desde `all.zip` queda pendiente.
"""

from __future__ import annotations

import time
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any
from urllib.parse import quote

from vs.sources.base import Connector, Entity, LicenseClass, Record, is_cve_id, register
from vs.sources.http import (
    DEFAULT_MAX_BYTES,
    SourceError,
    SourceIncomplete,
    get_json,
    get_ok,
    iter_lines,
    parse_ts,
    read_in_order,
)

DEFAULT_MODIFIED_URL = "https://osv-vulnerabilities.storage.googleapis.com/modified_id.csv"
DEFAULT_RECORD_BASE_URL = "https://osv-vulnerabilities.storage.googleapis.com/"
OSV_VULN = "https://osv.dev/vulnerability/"
DEFAULT_HEAD_BYTES = 2 * 1024 * 1024
# Con atraso: medido el 2026-12-30, 27 días sin leer son 42 MB de índice. Es el tope del transporte.
DEFAULT_MAX_HEAD_BYTES = DEFAULT_MAX_BYTES
HEAD_GROWTH = 8
DEFAULT_MAX_RECORDS = 5000
DEFAULT_LOOKBACK_HOURS = 24
# El job `ingest` muere a los 280 s (infra) y cvelistV5 puede gastar 120: OSV no pasa de 60 s.
DEFAULT_TIME_BUDGET_S = 60.0


class OsvPolicy(StrEnum):
    OPEN = "open"
    SHARE_ALIKE = "share_alike"
    EXCLUDED = "excluded"


# (modificado, directorio del ecosistema, id, política)
type _Entry = tuple[datetime, str, str, OsvPolicy]

# Prefijo del id → política. Fuente: tabla de https://google.github.io/osv.dev/data/ (2026-11-26).
PREFIX_POLICY: dict[str, OsvPolicy] = {
    "GHSA": OsvPolicy.OPEN,  # GitHub Advisory Database, CC-BY 4.0
    "PYSEC": OsvPolicy.OPEN,  # PyPI Advisory Database, CC-BY 4.0
    "GO": OsvPolicy.OPEN,  # Go Vulnerability Database, CC-BY 4.0
    "RUSTSEC": OsvPolicy.OPEN,  # Rust Advisory Database, CC0 1.0
    "OSV": OsvPolicy.OPEN,  # OSS-Fuzz, CC-BY 4.0
    "PSF": OsvPolicy.OPEN,  # Python Software Foundation Database, CC-BY 4.0
    "BIT": OsvPolicy.OPEN,  # Bitnami Vulnerability Database, Apache 2.0
    "MAL": OsvPolicy.OPEN,  # OpenSSF Malicious Packages, Apache 2.0
    "HSEC": OsvPolicy.OPEN,  # Haskell Security Advisories, CC0 1.0
    "RLSA": OsvPolicy.OPEN,  # Rocky Linux, BSD
    "RXSA": OsvPolicy.OPEN,  # Rocky Linux, BSD
    "ALSA": OsvPolicy.OPEN,  # AlmaLinux, MIT
    "ALBA": OsvPolicy.OPEN,  # AlmaLinux, MIT
    "ALEA": OsvPolicy.OPEN,  # AlmaLinux, MIT
    "RHSA": OsvPolicy.OPEN,  # Red Hat Security Data, CC-BY 4.0
    "RHBA": OsvPolicy.OPEN,  # Red Hat Security Data, CC-BY 4.0
    "RHEA": OsvPolicy.OPEN,  # Red Hat Security Data, CC-BY 4.0
    "CURL": OsvPolicy.OPEN,  # Curl, MIT
    "DHI": OsvPolicy.OPEN,  # Docker Hardened Images, Apache 2.0
    "UBUNTU": OsvPolicy.SHARE_ALIKE,  # Ubuntu, CC-BY-SA 4.0
    "USN": OsvPolicy.SHARE_ALIKE,  # Ubuntu, CC-BY-SA 4.0
    "LSN": OsvPolicy.SHARE_ALIKE,  # Ubuntu (Livepatch), CC-BY-SA 4.0
    "ALPINE": OsvPolicy.SHARE_ALIKE,  # Alpine SecDB, CC-BY-SA 4.0
    "CGA": OsvPolicy.EXCLUDED,  # Chainguard / Wolfi, CC-BY-NC-ND 4.0
}
EXCLUDED_ECOSYSTEMS = ("Chainguard", "Wolfi")


def policy_for(osv_id: str, ecosystem_dir: str = "") -> OsvPolicy | None:
    """Política del registro; None si su fuente no tiene licencia comprobada."""
    if ecosystem_dir.split(":", 1)[0] in EXCLUDED_ECOSYSTEMS:
        return OsvPolicy.EXCLUDED
    return PREFIX_POLICY.get(osv_id.split("-", 1)[0].upper())


def _excluded_ecosystem(ecosystem: str | None) -> bool:
    return bool(ecosystem) and ecosystem.split(":", 1)[0] in EXCLUDED_ECOSYSTEMS


@register
class OsvConnector(Connector):
    name = "osv"
    license_class = LicenseClass.OPEN
    # `modified_id.csv` cambia varias veces por hora.
    freshness_threshold = timedelta(hours=6)
    # Inyectable en los tests.
    _clock: Callable[[], float] = staticmethod(time.monotonic)

    def _window(self) -> tuple[datetime, datetime, list[_Entry]]:
        """(fecha del dato, cursor, registros que hay que leer) de `modified_id.csv`.

        Pide el principio del fichero. Si no llega al cursor (la fuente estuvo días sin leerse),
        lo vuelve a pedir más largo, hasta `max_head_bytes`. Cada intento es una sola respuesta:
        así nunca mezcla dos versiones de un fichero que cambia varias veces por hora.
        """
        url = self.config.get("modified_url", DEFAULT_MODIFIED_URL)
        head = int(self.config.get("head_bytes", DEFAULT_HEAD_BYTES))
        max_head = max(head, int(self.config.get("max_head_bytes", DEFAULT_MAX_HEAD_BYTES)))
        while True:
            resp = get_ok(
                self.transport, url, headers={"Range": f"bytes=0-{head - 1}"}, accept=(200, 206)
            )
            truncated = resp.status == 206 or len(resp.body) >= head
            as_of, since, oldest, todo, skipped = self._parse_window(resp.body, url, truncated)
            if not truncated or oldest <= since:
                break
            if head >= max_head:
                raise SourceIncomplete(
                    f"OSV: la ventana de {head} bytes no llega al cursor {since.isoformat()}"
                )
            head = min(head * HEAD_GROWTH, max_head)
        for reason, n in skipped.items():
            self.count(reason, n)
        return as_of, since, todo

    def _parse_window(
        self, body: bytes, url: str, truncated: bool
    ) -> tuple[datetime, datetime, datetime, list[_Entry], Counter[str]]:
        # Línea a línea y guardando solo lo que se va a leer: una ventana larga tiene cientos de
        # miles de líneas, casi todas de fuentes que no se usan, y el job tiene 512 MB.
        since = self.since
        as_of: datetime | None = None
        oldest: datetime | None = None
        todo: list[_Entry] = []
        skipped: Counter[str] = Counter()
        for line in iter_lines(body, url):
            if truncated and not line.endswith("\n"):
                break  # la última línea puede estar cortada
            if not line.strip():
                continue
            ts_text, sep, path = line.strip().partition(",")
            eco, sep2, osv_id = path.rpartition("/")
            if not sep or not sep2 or not osv_id:
                raise SourceError(f"OSV: línea no válida en modified_id.csv: {line!r}")
            ts = parse_ts(ts_text, "OSV modified")
            if as_of is None or oldest is None:
                as_of = oldest = ts
                if since is None:  # carga inicial: solo lo reciente (ver docstring del módulo)
                    hours = float(
                        self.config.get("baseline_lookback_hours", DEFAULT_LOOKBACK_HOURS)
                    )
                    since = ts - timedelta(hours=hours)
            elif ts > oldest:
                # Llegar al cursor solo significa «leído todo» si el fichero va en orden.
                raise SourceError("OSV: modified_id.csv no está ordenado por fecha")
            oldest = ts
            if ts <= since:
                continue
            policy = policy_for(osv_id, eco)
            if policy is None:
                skipped["sin_licencia_comprobada"] += 1
            elif policy is OsvPolicy.EXCLUDED:
                skipped["excluidos"] += 1
            else:
                todo.append((ts, eco, osv_id, policy))
        if as_of is None or oldest is None or since is None:
            raise SourceError("OSV: modified_id.csv vacío")
        return as_of, since, oldest, todo, skipped

    def fetch(self) -> Iterator[dict[str, Any]]:
        base = self.config.get("record_base_url", DEFAULT_RECORD_BASE_URL)
        limit = int(self.config.get("max_records", DEFAULT_MAX_RECORDS))
        # El presupuesto incluye el índice: con atraso, bajarlo y leerlo son varios segundos.
        budget = float(self.config.get("time_budget_s", DEFAULT_TIME_BUDGET_S))
        deadline = self._clock() + budget
        self.data_as_of, since, todo = self._window()
        # Del más antiguo al más reciente: si no cabe todo, el cursor avanza hasta lo leído y el
        # resto queda para la ejecución siguiente (igual que cvelistV5).
        todo.sort(key=lambda x: x[0])

        def read(entry: _Entry) -> dict[str, Any]:
            _, eco, osv_id, policy = entry
            url = f"{base}{quote(eco)}/{quote(osv_id)}.json"
            rec = get_json(self.transport, url)
            if not isinstance(rec, dict) or rec.get("id") != osv_id:
                raise SourceError(f"OSV: {url} no contiene {osv_id}")
            return {**rec, "_policy": policy}

        done = 0
        with closing(
            read_in_order(todo[:limit], read, admit=lambda: self._clock() < deadline)
        ) as records:
            for rec in records:
                done += 1
                yield rec
        if done < len(todo):
            stop = (
                f"tope de {limit} registros por ejecución"
                if done >= limit
                else f"presupuesto de {budget:g} s agotado"
            )
            # Lo anterior al primero sin leer está leído entero: el cursor no pasa de ahí.
            mark = max((e[0] for e in todo[:done] if e[0] < todo[done][0]), default=since)
            if mark <= since:
                raise SourceIncomplete(f"OSV: sin avance, {stop}")
            self.data_as_of = mark
            self.incomplete = f"OSV: parada tras {done} de {len(todo)} registros, {stop}"
            self.count("pending_records", len(todo) - done)

    def normalize(self, raw: dict[str, Any]) -> Iterable[Record]:
        osv_id = raw.get("id") or ""
        policy = raw.get("_policy") or policy_for(osv_id)
        if policy is None or policy is OsvPolicy.EXCLUDED:
            # Defensa en profundidad: `fetch` ya no los lee.
            self.count("excluidos" if policy else "sin_licencia_comprobada")
            return
        aliases = [osv_id, *(raw.get("aliases") or [])]
        cves = sorted({a for a in aliases if is_cve_id(a)})
        if not cves:
            self.count("sin_cve")
            return
        published = parse_ts(raw.get("published") or raw.get("modified"), f"OSV {osv_id}")
        withdrawn = raw.get("withdrawn")
        if withdrawn:
            self.count("retirados")
            withdrawn_at = parse_ts(withdrawn, f"OSV {osv_id} withdrawn")
            for cve in cves:
                yield Record(
                    source=self.name,
                    cve_id=cve,
                    kind="affected_product",
                    license_class=self.license_class,
                    entity=Entity.AFFECTED_PRODUCT,
                    value={
                        "vendor": None,
                        "product": None,
                        "cpe": None,
                        "purl": None,
                        "ecosystem": None,
                        "ranges": [],
                        "range_source": f"osv:{osv_id}",
                    },
                    source_published_at=withdrawn_at,
                    url=OSV_VULN + quote(osv_id),
                    share_alike=policy is OsvPolicy.SHARE_ALIKE,
                )
            return
        for a in raw.get("affected") or []:
            pkg = (a or {}).get("package") or {}
            if _excluded_ecosystem(pkg.get("ecosystem")):
                self.count("affected_excluidos")
                continue
            ranges = list(a.get("ranges") or [])
            if a.get("versions"):
                ranges.append({"type": "versions", "versions": list(a["versions"])})
            for cve in cves:
                yield Record(
                    source=self.name,
                    cve_id=cve,
                    kind="affected_product",
                    license_class=self.license_class,
                    entity=Entity.AFFECTED_PRODUCT,
                    value={
                        "vendor": None,
                        "product": pkg.get("name"),
                        "cpe": None,
                        "purl": pkg.get("purl"),
                        "ecosystem": pkg.get("ecosystem"),
                        "ranges": ranges,
                        "range_source": f"osv:{osv_id}",
                    },
                    source_published_at=published,
                    url=OSV_VULN + quote(osv_id),
                    share_alike=policy is OsvPolicy.SHARE_ALIKE,
                )
