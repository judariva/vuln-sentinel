"""Transporte HTTP de los conectores y errores de fuente.

Los conectores no llaman a la red directamente: piden a un `Transport`. En producción es
`UrllibTransport` (solo GET y solo HTTPS); en los tests, un transporte simulado que sirve fixtures.
Así ningún test hace una llamada de red real.

Cualquier error aquí (timeout, HTTP distinto de 2xx, JSON roto, cuerpo demasiado grande) es una
`SourceError`: el ejecutor (`vs.sources.run`) la convierte en UNKNOWN, nunca en «sin novedades».
"""

from __future__ import annotations

import gzip
import io
import json
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from collections import deque
from collections.abc import Callable, Iterable, Iterator, Mapping
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Protocol

DEFAULT_TIMEOUT_S = 30.0
DEFAULT_MAX_BYTES = 64 * 1024 * 1024
DEFAULT_RETRIES = 2
DEFAULT_BACKOFF_S = (1.0, 4.0)
RETRY_STATUS = frozenset({502, 503, 504})
# Lecturas a la vez de una cola de registros sueltos, y desde cuántos compensa.
DEFAULT_WORKERS = 8
PARALLEL_FROM = 32
# Genérico a propósito: sin hosts ni datos de contacto (ADR-0016).
USER_AGENT = "vuln-sentinel"


class SourceError(RuntimeError):
    """La fuente no ha dado un dato utilizable. Lleva a UNKNOWN."""


class NetworkError(SourceError):
    """Timeout o fallo de conexión o de TLS. Se reintenta un número acotado de veces."""


class SourceStale(SourceError):
    """El dato de la fuente es más viejo que el umbral."""


class SourceIncomplete(SourceError):
    """No se ha podido leer todo lo nuevo desde el cursor (ventana o páginas insuficientes)."""


@dataclass(frozen=True)
class Response:
    status: int
    body: bytes
    headers: Mapping[str, str] = field(default_factory=dict)

    def header(self, name: str) -> str | None:
        low = name.lower()
        for k, v in self.headers.items():
            if k.lower() == low:
                return v
        return None


class Transport(Protocol):
    def get(
        self, url: str, *, headers: Mapping[str, str] | None = None, timeout: float = ...
    ) -> Response: ...


class _SameHostHttpsRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        current = urllib.parse.urlsplit(req.full_url)
        target = urllib.parse.urlsplit(newurl)
        origin = (current.hostname, current.port or 443)
        same_origin = (target.hostname, target.port or 443) == origin
        if target.scheme != "https" or not same_origin:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class UrllibTransport:
    """GET por HTTPS con timeout y tamaño máximo. Redirige solo a HTTPS en el mismo host.

    Un 502, 503 o 504, un timeout o un fallo de conexión o de TLS se reintentan como mucho
    `retries` veces, con espera creciente (T13): la carga inicial de cvelistV5 u OSV son miles de
    GET, y un 503 o un timeout suelto la dejaba entera en UNKNOWN. Un certificado no válido se
    reintenta igual y sigue fallando: la verificación nunca se relaja.
    Si persiste, se devuelve tal cual y el conector da UNKNOWN. Un 429 o un 403 no se reintentan:
    son límites de uso y reintentar solo los empeora.
    """

    def __init__(
        self,
        *,
        timeout: float = DEFAULT_TIMEOUT_S,
        max_bytes: int = DEFAULT_MAX_BYTES,
        retries: int = DEFAULT_RETRIES,
        backoff: tuple[float, ...] = DEFAULT_BACKOFF_S,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.timeout = timeout
        self.max_bytes = max_bytes
        self.retries = retries
        self.backoff = backoff
        self._sleep = sleep
        self._opener = urllib.request.build_opener(_SameHostHttpsRedirect)

    def get(
        self, url: str, *, headers: Mapping[str, str] | None = None, timeout: float | None = None
    ) -> Response:
        attempt = 0
        while True:
            try:
                resp = self._get_once(url, headers=headers, timeout=timeout)
            except NetworkError:
                if attempt >= self.retries:
                    raise
            else:
                if resp.status not in RETRY_STATUS or attempt >= self.retries:
                    return resp
            self._sleep(self.backoff[min(attempt, len(self.backoff) - 1)])
            attempt += 1

    def _get_once(
        self, url: str, *, headers: Mapping[str, str] | None = None, timeout: float | None = None
    ) -> Response:
        if not url.startswith("https://"):
            raise SourceError(f"solo se admite HTTPS: {url}")
        req = urllib.request.Request(  # noqa: S310 - esquema comprobado arriba
            url, headers={"User-Agent": USER_AGENT, **dict(headers or {})}, method="GET"
        )
        try:
            with self._opener.open(req, timeout=timeout or self.timeout) as resp:
                body = resp.read(self.max_bytes + 1)
                status = resp.status
                hdrs = dict(resp.headers.items())
        except urllib.error.HTTPError as exc:
            return Response(exc.code, exc.read(self.max_bytes + 1), dict(exc.headers.items()))
        except (TimeoutError, urllib.error.URLError, OSError) as exc:
            raise NetworkError(f"error de red en {url}: {exc}") from exc
        if len(body) > self.max_bytes:
            raise SourceError(f"respuesta de más de {self.max_bytes} bytes: {url}")
        return Response(status, body, hdrs)


# -- ayudas para los conectores -----------------------------------------------------------------


def get_ok(
    transport: Transport,
    url: str,
    *,
    headers: Mapping[str, str] | None = None,
    timeout: float = DEFAULT_TIMEOUT_S,
    accept: tuple[int, ...] = (200,),
) -> Response:
    """GET que exige un estado admitido. El timeout del transporte también es `SourceError`."""
    try:
        resp = transport.get(url, headers=headers, timeout=timeout)
    except SourceError:
        raise
    except TimeoutError as exc:
        raise SourceError(f"timeout en {url}") from exc
    except OSError as exc:
        raise SourceError(f"error de red en {url}: {exc}") from exc
    if resp.status not in accept:
        raise SourceError(f"HTTP {resp.status} en {url}")
    return resp


def parse_json(body: bytes, url: str) -> Any:
    try:
        return json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SourceError(f"JSON no válido en {url}: {exc}") from exc


def get_json(transport: Transport, url: str, **kwargs: Any) -> Any:
    return parse_json(get_ok(transport, url, **kwargs).body, url)


def read_in_order[T, R](
    items: Iterable[T],
    read: Callable[[T], R],
    *,
    workers: int = DEFAULT_WORKERS,
    admit: Callable[[], bool] = lambda: True,
) -> Iterator[R]:
    """`read(item)` de cada elemento, en su orden, con hasta `workers` lecturas a la vez.

    Una cola de miles de registros sueltos, leída de uno en uno, pasa casi todo el tiempo esperando
    a la red. Con menos de `PARALLEL_FROM` elementos va de uno en uno. Antes de cada lectura
    pregunta a `admit`: si dice que no, no pide nada más, entrega lo ya pedido y termina. Un error
    sale en el lugar de su elemento, y lo que quede por pedir ya no se pide. Al dejar de consumir
    espera a las lecturas en curso, que como mucho son `workers`.
    """
    queue = list(items)
    if workers < 2 or len(queue) < PARALLEL_FROM:
        for item in queue:
            if not admit():
                return
            yield read(item)
        return
    pending: deque[Future[R]] = deque()
    rest = iter(queue)
    pool = ThreadPoolExecutor(workers, thread_name_prefix="vs-read")
    try:
        while True:
            while len(pending) < workers and admit():
                try:
                    item = next(rest)
                except StopIteration:
                    break
                pending.append(pool.submit(read, item))
            if not pending:
                return
            yield pending.popleft().result()
    finally:
        pool.shutdown(wait=True, cancel_futures=True)


def maybe_gunzip(body: bytes, url: str, *, max_bytes: int = DEFAULT_MAX_BYTES) -> bytes:
    if body[:2] != b"\x1f\x8b":
        return body
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(body)) as compressed:
            data = compressed.read(max_bytes + 1)
    except (OSError, EOFError) as exc:
        raise SourceError(f"gzip no válido en {url}: {exc}") from exc
    if len(data) > max_bytes:
        raise SourceError(f"contenido descomprimido de más de {max_bytes} bytes: {url}")
    return data


def iter_lines(body: bytes, url: str, *, max_bytes: int = DEFAULT_MAX_BYTES) -> Iterator[str]:
    """Líneas de un texto UTF-8 (con o sin gzip), una a una y con su fin de línea.

    Descomprime y decodifica según se lee: nunca tiene el texto entero en memoria. Mantiene el tope
    de `maybe_gunzip` sobre lo descomprimido. Un error a mitad es `SourceError` igual que al
    principio: quien consume (`vs.sources.run`) descarta entonces todo lo leído.
    """
    raw = io.BytesIO(body)
    stream = gzip.GzipFile(fileobj=raw) if body[:2] == b"\x1f\x8b" else raw
    read = 0
    while True:
        try:
            line = stream.readline(max_bytes - read + 1)
        except (OSError, EOFError, zlib.error) as exc:
            raise SourceError(f"gzip no válido en {url}: {exc}") from exc
        if not line:
            return
        read += len(line)
        if read > max_bytes:
            raise SourceError(f"contenido descomprimido de más de {max_bytes} bytes: {url}")
        try:
            yield line.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise SourceError(f"el texto no es UTF-8 en {url}: {exc}") from exc


def parse_ts(value: Any, what: str) -> datetime:
    """Fecha ISO 8601 a `datetime` con zona (UTC si no la trae). Error de fuente si no vale."""
    if not isinstance(value, str) or not value:
        raise SourceError(f"{what}: fecha ausente o no válida: {value!r}")
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    # OSV da nanosegundos; `fromisoformat` admite como mucho microsegundos.
    # Solo los dígitos seguidos tras el punto son la fracción; lo demás (`+02:00`) es la zona.
    if "." in text:
        head, _, rest = text.partition(".")
        n = 0
        while n < len(rest) and rest[n].isdigit():
            n += 1
        text = f"{head}.{rest[:n][:6]}{rest[n:]}"
    try:
        ts = datetime.fromisoformat(text)
    except ValueError as exc:
        raise SourceError(f"{what}: fecha no válida: {value!r}") from exc
    return ts if ts.tzinfo else ts.replace(tzinfo=UTC)
