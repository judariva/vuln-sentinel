"""Ayudas comunes para los conectores que leen la API de GitHub (GHSA, PoC-in-GitHub, búsqueda).

- El token se lee de la variable de entorno que nombra la configuración (`token_env`), nunca de un
  fichero ni del valor en la configuración.
- `RateLimiter` respeta un tope de peticiones por minuto (la búsqueda: 30/min con token y 10/min
  sin él, PLAN.md §4). No comparte tokens ni los rota para saltarse el límite (ToS §H, ADR-0020).
- `GithubQuota` lleva la cuota por hora que GitHub anuncia en cada respuesta (`X-RateLimit-*`).
  La comparten todos los conectores del proceso que usan la misma credencial (o ninguna: entonces
  la cuota es la de la IP, 60/h). Con ella:
  - una vez agotada, no se vuelve a llamar hasta `X-RateLimit-Reset`: se falla en el acto;
  - la inspección de PoC (lo único prescindible) se para antes de gastar la reserva que necesitan
    las lecturas de GHSA y nomi-sec de la siguiente hora (`GithubQuota.low`).
  Causa medida el 2026-11-30: la inspección de los repositorios nuevos de un commit de nomi-sec
  agotaba la cuota y dejaba GHSA y nomi-sec en UNKNOWN hasta el reinicio.
"""

from __future__ import annotations

import os
import time
from collections import deque
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from vs.sources.http import DEFAULT_TIMEOUT_S, Response, SourceError, Transport, get_ok

API_VERSION = "2022-11-28"
# Reserva que la inspección deja sin tocar: lo que gastan GHSA y nomi-sec en una hora sin token
# (una petición de cada una por ingesta, 12 ingestas/h = 24), con margen; o el 10 % con token.
DEFAULT_RESERVE = 30
RESERVE_FRACTION = 0.10
_ANON = "<sin token>"


class RateLimited(SourceError):
    """GitHub ha cortado por límite de uso (403 o 429 con sus cabeceras). Lleva a UNKNOWN."""


@dataclass
class _Window:
    limit: int | None = None
    remaining: int | None = None
    reset: float | None = None  # segundos epoch


class GithubQuota:
    """Cuota por recurso (`core`, `search`…) que anuncian las cabeceras de la API de GitHub."""

    def __init__(self, *, clock: Callable[[], float] = time.time) -> None:
        self.clock = clock
        self._windows: dict[str, _Window] = {}

    @staticmethod
    def resource_of(url: str) -> str:
        return "search" if "/search/" in url else "core"

    def window(self, resource: str) -> _Window:
        w = self._windows.setdefault(resource, _Window())
        if w.reset is not None and self.clock() >= w.reset:
            # Ventana vencida: lo anotado ya no vale hasta la siguiente respuesta.
            self._windows[resource] = w = _Window()
        return w

    def exhausted_until(self, resource: str) -> float | None:
        w = self.window(resource)
        if w.remaining is not None and w.remaining <= 0 and w.reset is not None:
            return w.reset
        return None

    def low(self, resource: str = "core", reserve: int | None = None) -> bool:
        """True si lo que queda no pasa de la reserva. Sin dato todavía, False."""
        w = self.window(resource)
        if w.remaining is None:
            return False
        floor = reserve if reserve is not None else DEFAULT_RESERVE
        if reserve is None and w.limit:
            floor = max(floor, int(w.limit * RESERVE_FRACTION))
        return w.remaining <= floor

    def observe(self, resp: Response, url: str) -> None:
        resource = resp.header("X-RateLimit-Resource") or self.resource_of(url)
        w = self.window(resource)
        limit = _int(resp.header("X-RateLimit-Limit"))
        remaining = _int(resp.header("X-RateLimit-Remaining"))
        reset = _int(resp.header("X-RateLimit-Reset"))
        if limit is not None:
            w.limit = limit
        if remaining is not None:
            w.remaining = remaining
        if reset is not None:
            w.reset = float(reset)
        if is_rate_limited(resp):
            # Límite secundario: `Retry-After` en segundos. Sin cabeceras: un minuto (doc. GitHub).
            retry = _int(resp.header("Retry-After"))
            w.remaining = 0
            if retry is not None:
                w.reset = max(w.reset or 0.0, self.clock() + retry)
            elif w.reset is None or w.reset <= self.clock():
                w.reset = self.clock() + 60.0


def _int(value: str | None) -> int | None:
    try:
        return int(value) if value is not None else None
    except ValueError:
        return None


def is_rate_limited(resp: Response) -> bool:
    """429, o 403 con `X-RateLimit-Remaining: 0`, `Retry-After` o el mensaje de límite."""
    if resp.status == 429:
        return True
    if resp.status != 403:
        return False
    if resp.header("X-RateLimit-Remaining") == "0" or resp.header("Retry-After") is not None:
        return True
    return b"rate limit" in resp.body[:2000].lower()


QUOTAS: dict[str, GithubQuota] = {}


def quota_for(config: Mapping[str, Any]) -> GithubQuota:
    """La cuota de la credencial del conector, compartida en el proceso.

    La clave es el nombre de la variable de entorno (o «sin token»), nunca el valor del token.
    """
    key = str(config.get("token_env") or _ANON) if github_token(config) else _ANON
    return QUOTAS.setdefault(key, GithubQuota())


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, UTC).isoformat()


def github_get(
    transport: Transport,
    url: str,
    *,
    headers: Mapping[str, str] | None,
    quota: GithubQuota,
    timeout: float = DEFAULT_TIMEOUT_S,
) -> Response:
    """GET a la API de GitHub que respeta y anota la cuota. Exige 200.

    Con la cuota agotada no llama: `RateLimited` en el acto. Un 403/429 de límite también es
    `RateLimited` (texto «HTTP 403…», clase `rate_limited` en el feed); otro 403 es `SourceError`.
    """
    resource = GithubQuota.resource_of(url)
    until = quota.exhausted_until(resource)
    if until is not None:
        raise RateLimited(
            f"HTTP 403 evitado en {url}: cuota de GitHub ({resource}) agotada hasta {_iso(until)}"
        )
    resp = get_ok(transport, url, headers=headers, timeout=timeout, accept=(200, 403, 429))
    quota.observe(resp, url)
    if is_rate_limited(resp):
        until = quota.exhausted_until(resource)
        when = f" hasta {_iso(until)}" if until is not None else ""
        raise RateLimited(f"HTTP {resp.status} en {url}: límite de GitHub ({resource}){when}")
    if resp.status != 200:
        raise SourceError(f"HTTP {resp.status} en {url}")
    return resp


def github_headers(config: Mapping[str, Any]) -> dict[str, str]:
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": API_VERSION}
    token = github_token(config)
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def github_token(config: Mapping[str, Any]) -> str | None:
    env = config.get("token_env")
    return os.environ.get(env) or None if env else None


class RateLimiter:
    """Ventana deslizante de 60 s: espera antes de pasar de `per_minute` peticiones."""

    def __init__(
        self,
        per_minute: int,
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        if per_minute < 1:
            raise ValueError("per_minute tiene que ser al menos 1")
        self.per_minute = per_minute
        self.clock = clock
        self.sleep = sleep
        self._calls: deque[float] = deque()
        self.waited = 0.0

    def acquire(self) -> None:
        now = self.clock()
        while self._calls and now - self._calls[0] >= 60.0:
            self._calls.popleft()
        if len(self._calls) >= self.per_minute:
            wait = 60.0 - (now - self._calls[0])
            if wait > 0:
                self.sleep(wait)
                self.waited += wait
            now = self.clock()
            while self._calls and now - self._calls[0] >= 60.0:
                self._calls.popleft()
        self._calls.append(now)
