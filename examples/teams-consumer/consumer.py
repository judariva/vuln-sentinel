#!/usr/bin/env python3
"""Consumidor de ejemplo del feed de alertas de vuln-sentinel para Teams (P-8).

Lee una página del índice de cambios de alertas (`/v1/feed/alerts/changes`, 1.x), comprueba la
firma JWS sobre los bytes exactos **antes de usar nada** y envía una Adaptive Card 1.2 por cada
alerta nueva al webhook de Workflows que venga en `TEAMS_WEBHOOK_URL`. Lo ya enviado se anota en
un fichero de estado local, escrito de forma atómica, y no se repite.

Uso:
    TEAMS_WEBHOOK_URL=https://… TEAMS_CONSUMER_KEY_THUMBPRINT=<huella> \\
        consumer.py --feed URL --jws URL --keys FICHERO --state FICHERO [--inventory FICHERO]

Opciones de red y límites:
    --trusted-thumbprint H  Huella RFC 7638 de una clave en la que se confía (se puede repetir).
                            También se lee de TEAMS_CONSUMER_KEY_THUMBPRINT (separadas por comas).
                            Sin ninguna, la clave que se combina con la firma se acepta tal cual:
                            quien controla el origen podría cambiarla.
    --timeout S             Segundos por petición, del principio al final (por defecto 5).
    --attempts N            Intentos totales por alerta (por defecto 3).
    --backoff S             Espera base entre intentos (por defecto 1; se dobla en cada uno).
    --max-retry-after S     Un `Retry-After` mayor que esto aborta el envío (por defecto 30).

Salidas: 0 si todo lo que había que enviar se envió (o no había nada), 1 si alguna alerta no
salió o la lectura, la clave o el estado fallan, 2 si el uso no es válido y 3 si la firma no vale
(o la página no es la que se espera), que es el caso en el que no se envía nada.

Este ejemplo no forma parte del proyecto. Solo necesita `cryptography`: la verificación es la de
`examples/verify/verify.py`, cargada desde ahí para no duplicarla. Sin dependencias de `vs`.
"""

from __future__ import annotations

import argparse
import contextlib
import email.utils
import importlib.util
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    import fcntl
except ImportError:  # pragma: no cover - solo para plataformas sin `fcntl`: sin cerrojo
    fcntl = None  # type: ignore[assignment]

from cryptography.exceptions import InvalidSignature

# `timezone.utc` y no `datetime.UTC`: el script tiene que funcionar también con Python < 3.11.
UTC = timezone.utc  # noqa: UP017

WEBHOOK_ENV = "TEAMS_WEBHOOK_URL"
THUMBPRINT_ENV = "TEAMS_CONSUMER_KEY_THUMBPRINT"

# 28 KB de Teams, con margen para el resto del sobre.
MAX_CARD_BYTES = 28 * 1024
MAX_PAGE_BYTES = 16 * 1024 * 1024
MAX_RESPONSE_BYTES = 64 * 1024
# Espacio de sobra para un identificador o una frase; nada de lo que se pinta es más largo.
FIELD_CHARS = 200

CARD_CONTENT_TYPE = "application/vnd.microsoft.card.adaptive"
LEVELS = ("A", "B", "C", "none")
CHANGE_TYPES = (
    "new",
    "withdrawn",
    "level_up",
    "kev_added",
    "poc_added",
    "fix_released",
    "range_completed",
    "epss_jump",
    "updated",
)
STATE_FORMAT = 1
# El id se pinta en la tarjeta, que admite Markdown: solo letras, cifras y separadores.
ENTRY_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,199}")

EXIT_OK = 0
EXIT_FAILURE = 1
EXIT_USAGE = 2
EXIT_SIGNATURE = 3


class ConsumerError(RuntimeError):
    """Un fallo esperado: se informa por la salida de error y termina con código distinto de 0."""


class SendError(ConsumerError):
    """El webhook no aceptó la tarjeta: no se anota como enviada."""


def _load_verify(repo_root: Path):
    """Carga `examples/verify/verify.py` por ruta: el directorio lleva guion y no es un paquete."""
    path = repo_root / "examples" / "verify" / "verify.py"
    if not path.is_file():
        raise ConsumerError(f"no está {path}: la verificación va en examples/verify/verify.py")
    spec = importlib.util.spec_from_file_location("vs_verify", path)
    if spec is None or spec.loader is None:
        raise ConsumerError(f"no se puede cargar {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# -- lectura de la página --------------------------------------------------------------------------


def split_url(url: str, name: str) -> urllib.parse.SplitResult:
    try:
        return urllib.parse.urlsplit(url)
    except ValueError:
        # El motivo puede citar la URL: no se copia.
        raise ConsumerError(f"{name}: la URL no es válida") from None


def check_feed_url(url: str) -> None:
    """Solo `https`, y solo `http` contra `127.0.0.1` (receptor local de la prueba).

    El feed y su firma van juntos: `http` en local solo si los dos son locales (ADR-0026: la cabeza
    sin firma no se usa, así que la prueba necesita las dos URLs en el mismo sitio).
    """
    parts = split_url(url, "--feed o --jws")
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "http" and parts.hostname == "127.0.0.1":
        return
    raise ConsumerError(f"--feed y --jws tienen que ser https (o http en 127.0.0.1): {redact(url)}")


def redact(url: str) -> str:
    """La URL sin credenciales, ruta ni consulta: nunca se escribe entera en los registros.

    De la dirección solo queda el esquema; el puerto, la ruta y la consulta pueden llevar datos
    (un secreto de webhook va en la consulta), así que tampoco. Se dice además la URL entera para
    una limpieza literal de lo que se registre después.
    """
    return f"<url {redact_scheme(url)}>"


def redact_scheme(url: str) -> str:
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return "no válida"
    return f"{parts.scheme or 'sin esquema'}://"


def scrub(text: str, urls: list[str]) -> str:
    """Quita de un mensaje cualquier URL que se le haya pasado: se registra sin ellas."""
    for url in urls:
        if url:
            text = text.replace(url, redact(url))
    return text


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    @staticmethod
    def redirect_request(req, fp, code, msg, headers, newurl):
        # Ninguna redirección: ni el documento, ni la firma, ni la tarjeta se mandan a otro sitio.
        raise ConsumerError(f"respuesta {code}: no se siguen redirecciones")


def _read_capped(resp, limit: int, deadline: float) -> bytes:
    """Cuerpo hasta `limit`, sin pasar de `deadline` (reloj monótono).

    `timeout` de `urlopen` vale por cada espera del zócalo: un servidor que suelta un byte cada
    poco lo respeta eternamente. El tope de la petición es del principio al final, así que aquí se
    lee en trozos pequeños y se compara con el reloj entre uno y otro.
    """
    chunks: list[bytes] = []
    total = 0
    while total <= limit:
        if deadline - time.monotonic() <= 0:
            raise TimeoutError("se agotó el tiempo de la petición")
        try:
            chunk = resp.read1(min(4096, limit + 1 - total))
        except TimeoutError:
            break  # la pausa del zócalo ya llegó al tope: lo leído no vale como página entera
        if not chunk:
            break
        chunks.append(chunk)
        total += len(chunk)
    return b"".join(chunks)


def fetch(url: str, timeout: float, limit: int) -> bytes:
    req = urllib.request.Request(  # noqa: S310 - esquema comprobado arriba
        url, headers={"Accept": "*/*", "User-Agent": "vs-teams-consumer"}
    )
    opener = urllib.request.build_opener(_NoRedirect())
    deadline = time.monotonic() + timeout
    try:
        with opener.open(req, timeout=timeout) as resp:  # noqa: S310 — https o 127.0.0.1, comprobado
            body = _read_capped(resp, limit, deadline)
    except InvalidSignature:
        # Es de la firma que se lee después, con estos mismos bytes: se deja subir.
        raise
    except ConsumerError:
        raise
    except urllib.error.HTTPError as exc:
        exc.close()
        raise ConsumerError(f"{redact(url)}: respuesta {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        # El motivo de un URLError puede llevar la URL entera: no se copia.
        raise ConsumerError(f"{redact(url)}: no responde ({type(exc).__name__})") from None
    if len(body) > limit:
        raise ConsumerError(f"{redact(url)}: respuesta de más de {limit} bytes")
    return body


def _fetch_jws(url: str, timeout: float) -> str:
    """El JWS como texto. Va antes que el documento: sin firma no se pide ni se mira el otro."""
    return fetch(url, timeout, 64 * 1024).decode("ascii", "replace")


def _looks_like_jws(text: str) -> bool:
    """Un JWS compacto detached: `cabecera..firma`. Lo demás (JSON, HTML, vacío) no lo es."""
    parts = text.strip().split(".")
    return len(parts) == 3 and not parts[1] and bool(parts[0]) and bool(parts[2])


def parse_page(payload: bytes) -> dict[str, Any]:
    try:
        page = json.loads(payload)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ConsumerError(f"la página no es JSON: {exc}") from exc
    if not isinstance(page, dict):
        raise ConsumerError("la página no es un objeto JSON")
    if page.get("kind") != "changes":
        raise ConsumerError("el documento no es un índice de cambios")
    if page.get("feed") != "alerts":
        raise ConsumerError("el documento no es del feed de alertas")
    version = page.get("schema_version")
    if not isinstance(version, str) or not version.startswith("1."):
        raise ConsumerError(f"schema_version no es 1.x: {version!r}")
    entries = page.get("entries")
    if not isinstance(entries, list):
        raise ConsumerError("la página no lleva entries[]")
    return page


def parse_entry(raw: object) -> dict[str, Any] | None:
    """Un cambio válido o None. Lo que no encaja se descarta; la firma ya lo cubrió."""
    if not isinstance(raw, dict):
        return None
    entry_id, modified, level, kind = (
        raw.get("id"),
        raw.get("modified"),
        raw.get("level"),
        raw.get("type"),
    )
    if not all(isinstance(v, str) and v for v in (entry_id, modified, level, kind)):
        return None
    if level not in LEVELS or kind not in CHANGE_TYPES or not ENTRY_ID.fullmatch(entry_id):
        return None
    try:
        datetime.fromisoformat(modified.replace("Z", "+00:00"))
    except ValueError:
        return None
    types = raw.get("types")
    changes = [kind]
    if isinstance(types, list):
        changes = [t for t in types if isinstance(t, str) and t in CHANGE_TYPES] or [kind]
    return {
        "id": entry_id,
        "modified": modified,
        "level": level,
        "type": kind,
        "types": changes,
        "sha256": raw.get("sha256") if isinstance(raw.get("sha256"), str) else None,
    }


def plain(text: str) -> str:
    """Quita caracteres de control: la tarjeta es JSON y un salto de línea parte el texto."""
    return " ".join("".join(c if c.isprintable() else " " for c in text).split())


def clip(text: str, size: int = FIELD_CHARS) -> str:
    return text if len(text) <= size else text[: size - 1] + "…"


def load_inventory(path: str | None) -> set[str] | None:
    """JSON con una lista de identificadores, o un objeto con `ids`. Sin fichero, no se filtra.

    Para cada id vale tal cual o con su prefijo `VS-`: el feed nombra las alertas `VS-CVE-2099-1001`
    y quien lleva el inventario casi siempre anota la CVE (`CVE-2099-1001`).
    """
    if path is None:
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as exc:
        raise ConsumerError(f"inventario ilegible: {exc}") from exc
    if isinstance(data, dict):
        data = data.get("ids")
    if not isinstance(data, list) or not all(isinstance(i, str) and i for i in data):
        raise ConsumerError("el inventario tiene que ser una lista JSON de identificadores")
    inventory = set(data)
    inventory.update(f"VS-{i}" for i in list(inventory) if not i.startswith("VS-"))
    return inventory


# -- estado (atómico) ------------------------------------------------------------------------------


def read_state(path: str) -> dict[str, Any]:
    """Lo ya enviado. Un estado ilegible no se trata como vacío: se avisa y se para."""
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return {"format": STATE_FORMAT, "sent": {}, "last_since": None}
    except (OSError, ValueError) as exc:
        raise ConsumerError(f"estado ilegible en {path}: {exc}") from exc
    if not isinstance(data, dict) or not isinstance(data.get("sent"), dict):
        raise ConsumerError(f"estado ilegible en {path}")
    sent = {
        key: value
        for key, value in data["sent"].items()
        if isinstance(key, str) and isinstance(value, str | dict)
    }
    last_since = data.get("last_since")
    return {
        "format": STATE_FORMAT,
        "sent": sent,
        "last_since": last_since if isinstance(last_since, str) else None,
    }


def write_state(path: str, state: dict[str, Any]) -> None:
    """Escribe en un temporal del mismo directorio y lo recoloca: nunca queda a medias."""
    directory = os.path.dirname(os.path.abspath(path)) or "."
    tmp = f"{path}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(state, fh, ensure_ascii=False, sort_keys=True)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except OSError as exc:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise ConsumerError(f"no se puede guardar el estado en {path}: {exc}") from exc
    finally:
        _fsync_dir(directory)


def _fsync_dir(directory: str) -> None:
    with contextlib.suppress(OSError):
        fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def state_key(entry: dict[str, Any]) -> str:
    """Identidad de lo enviado: (id, modified)."""
    return f"{entry['id']}@{entry['modified']}"


def sent_mark(entry: dict[str, Any]) -> dict[str, Any]:
    """Lo que se anota de una entrega: cuándo se envió y el `modified` firmado de la alerta."""
    return {
        "sent_at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "modified": plain(clip(entry["modified"])),
    }


@contextlib.contextmanager
def state_lock(path: str):
    """Cerrojo exclusivo junto al estado: dos ejecuciones no leen y envían lo mismo a la vez.

    La sustitución atómica del fichero no basta para eso: coordina la escritura, no la lectura y el
    envío. El cerrojo se toma y se suelta con `flock`, así que un proceso muerto no lo deja puesto.
    No se crea ningún fichero de más cuando no hay `fcntl`.
    """
    if fcntl is None:  # pragma: no cover - sin cerrojo no hay coordinación en esa plataforma
        yield
        return
    with open(f"{path}.lock", "a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


# -- webhook ---------------------------------------------------------------------------------------


def check_webhook_url(url: str) -> None:
    parts = split_url(url, WEBHOOK_ENV)
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "http" and parts.hostname == "127.0.0.1":
        return
    raise ConsumerError(f"{WEBHOOK_ENV} tiene que ser https (o http en 127.0.0.1): {redact(url)}")


def language(text: str) -> str:
    return text.replace("_", " ")


def card(entry: dict[str, Any]) -> dict[str, Any]:
    """Adaptive Card 1.2 con un solo TextBlock: id, nivel, cambio y fecha, todo ahí."""
    cve = plain(clip(entry["id"]))
    level = entry["level"]
    line = clip(", ".join(language(t) for t in entry["types"]))
    lines = [
        f"**{level}** · {cve}",
        f"Cambio: {line}",
        f"Fecha (UTC): {plain(clip(entry['modified']))}",
    ]
    text = "\n\n".join(lines)
    if entry["level"] == "none":
        text += "\n\nSolo informativo: fuera de A, B y C."
    return {
        "type": "AdaptiveCard",
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "version": "1.2",
        "body": [{"type": "TextBlock", "text": text, "wrap": True}],
    }


def message(entry: dict[str, Any], content: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "type": "message",
        "attachments": [
            {
                "contentType": CARD_CONTENT_TYPE,
                "contentUrl": None,
                "content": card(entry) if content is None else content,
            }
        ],
    }


def encode(entry: dict[str, Any], content: dict[str, Any] | None = None) -> bytes:
    """El POST completo. Falla si el cuerpo pasa del tope: no se manda y no se anota."""
    body = message(entry, content)
    body = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(body) > MAX_CARD_BYTES:
        size = f"{len(body)} bytes, tope {MAX_CARD_BYTES}"
        raise SendError(f"{plain(clip(entry['id']))}: tarjeta de {size}")
    return body


# Sin `ruff format`: quitaría los paréntesis de `except (A, B):`, y antes de Python 3.14 eso no es
# válido. Este script tiene que funcionar también con versiones anteriores.
# fmt: off
def retry_after(value: str | None, now: datetime | None = None) -> float | None:
    """`Retry-After` en segundos: segundos enteros o fecha HTTP (RFC 9110), que es lo que admite.

    Una fecha se mide contra `now`: si ya pasó, no hay nada que esperar (0). La fecha viene en
    segundos enteros y el reloj de este lado no está ajustado al del webhook, así que se redondea
    hacia arriba: adelantarse un segundo es reintentar antes de lo que pidió, y eso no se hace.
    Lo que no se entiende se trata como desconocido.
    """
    if value is None:
        return None
    try:
        seconds = float(value.strip())
    except ValueError:
        pass
    else:
        return seconds if seconds >= 0 else None
    try:
        when = email.utils.parsedate_to_datetime(value.strip())
    except (TypeError, ValueError):
        return None
    if when is None:
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    delay = (when - (now or datetime.now(UTC))).total_seconds()
    whole = math.ceil(delay - 1e-9)
    return float(whole if whole > 0 else 0.0)


# fmt: on


def post_once(url: str, body: bytes, timeout: float) -> tuple[int, str | None]:
    """(código, Retry-After). Un 3xx es `ConsumerError`: no se sigue la redirección."""
    opener = urllib.request.build_opener(_NoRedirect())
    req = urllib.request.Request(  # noqa: S310 - esquema comprobado arriba
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/json; charset=utf-8"},
    )
    try:
        with opener.open(req, timeout=timeout) as resp:  # noqa: S310 — comprobado al empezar
            resp.read(MAX_RESPONSE_BYTES)
            return resp.status, resp.headers.get("Retry-After")
    except urllib.error.HTTPError as exc:
        try:
            exc.read(MAX_RESPONSE_BYTES)
            if 300 <= exc.code < 400:
                raise ConsumerError(f"respuesta {exc.code}: no se siguen redirecciones") from None
            return exc.code, exc.headers.get("Retry-After") if exc.headers else None
        finally:
            exc.close()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SendError(f"sin respuesta ({type(exc).__name__})") from None


def deliver(
    url: str,
    entry: dict[str, Any],
    *,
    timeout: float,
    attempts: int,
    backoff: float,
    max_retry_after: float,
    sleep=time.sleep,
) -> None:
    """POST con reintentos acotados. Si no sale, `SendError`: no se marca como enviada."""
    body = encode(entry)
    reason = "sin intentos"
    for attempt in range(1, attempts + 1):
        try:
            status, header = post_once(url, body, timeout)
        except SendError as exc:
            reason = str(exc)
            status, header = None, None
        if status is not None and 200 <= status < 300:
            return
        if status is not None:
            reason = f"respuesta {status}"
        wait = backoff * (2 ** (attempt - 1))
        hinted = retry_after(header) if status is not None else None
        if hinted is not None and hinted > max_retry_after:
            # Lo que el webhook aplaza no se adelanta: queda pendiente para otra ejecución.
            raise SendError(f"Retry-After de {hinted:g} s (> {max_retry_after:g}): no espero")
        if status == 429 and hinted is not None:
            wait = hinted
        if attempt == attempts:
            break
        sleep(wait)
    raise SendError(f"{reason}, tras {attempts} intentos")


# -- línea de órdenes ------------------------------------------------------------------------------


def _seconds(text: str) -> float:
    try:
        value = float(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"no es un número: {text!r}") from None
    if value <= 0:
        raise argparse.ArgumentTypeError(f"tiene que ser mayor que 0: {text!r}")
    return value


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="consumer.py",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("--feed", required=True, metavar="URL", help="página JSON de cambios de alertas")
    p.add_argument("--jws", required=True, metavar="URL", help="su JWS detached")
    p.add_argument("--keys", required=True, metavar="FICHERO", help="JWKS local de confianza")
    p.add_argument("--state", required=True, metavar="FICHERO", help="estado local (lo enviado)")
    p.add_argument("--inventory", metavar="FICHERO", help="JSON con la lista de ids que interesan")
    p.add_argument("--trusted-thumbprint", action="append", metavar="H", dest="thumbprints")
    p.add_argument("--timeout", type=_seconds, default=5.0)
    p.add_argument("--attempts", type=int, default=3)
    p.add_argument("--backoff", type=float, default=1.0)
    p.add_argument("--max-retry-after", type=float, default=30.0, dest="max_retry_after")
    return p


def _webhook() -> str:
    url = os.environ.get(WEBHOOK_ENV, "").strip()
    if not url:
        raise ConsumerError(f"falta la variable de entorno {WEBHOOK_ENV}")
    check_webhook_url(url)
    return url


def _thumbprints(args) -> list[str] | None:
    raw = list(args.thumbprints or [])
    raw.extend(os.environ.get(THUMBPRINT_ENV, "").split(","))
    pinned = [t.strip() for t in raw if t.strip()]
    return pinned or None


def since_of(page: dict[str, Any]) -> str | None:
    """Cursor de la página firmada: el `next` de la cabeza y la `hour` de una hora sellada.

    El cursor es el `next` que acompaña a esas entradas (el final de lo que la página cubre), no
    `generated_at`, que es cuándo se generó y deja un hueco entre una cosa y la otra.
    """
    if page.get("sealed") is False:
        value = page.get("next")
        return value if isinstance(value, str) and value else None
    value = page.get("hour")
    return value if isinstance(value, str) and value else None


def with_since(url: str, since_value: str) -> str:
    """La URL con `since`, sin pisar lo que ya venga en la consulta.

    `since` cierra la página: un índice de cambios pide una lista de lo publicado desde esa marca
    (`/v1/feed/alerts/changes?since=`). La URL de horas selladas (`…/changes/{AAAA-MM-DDTHH}.json`)
    ya es una página cerrada y no lleva cursor: pedírselo la convertiría en otra cosa.
    """
    parts = urllib.parse.urlsplit(url)
    if "since" in urllib.parse.parse_qs(parts.query):
        return url
    if parts.path != "" and not parts.path.endswith("/changes"):
        return url
    since = urllib.parse.quote(since_value)
    query = f"{parts.query}&since={since}" if parts.query else f"since={since}"
    return urllib.parse.urlunsplit(parts._replace(query=query))


def run(args, *, verify_module, sleep=time.sleep, log=print) -> int:
    # Ninguna URL que se haya pasado sale en un mensaje: se tapa antes de registrarlo.
    urls = _given_urls(args)

    def say(text: str) -> None:
        log(scrub(text, urls))

    webhook = _webhook()
    check_feed_url(args.feed)
    check_feed_url(args.jws)
    if urllib.parse.urlsplit(args.jws).scheme != urllib.parse.urlsplit(args.feed).scheme:
        # La firma tiene que venir del mismo sitio que el documento: si no, no prueba nada.
        raise ConsumerError("--feed y --jws tienen que usar el mismo esquema (https las dos)")
    if args.attempts < 1:
        raise ConsumerError("--attempts tiene que ser 1 o más")
    if args.max_retry_after <= 0 or args.backoff < 0:
        raise ConsumerError("--max-retry-after tiene que ser > 0 y --backoff no negativo")
    # Leer y enviar va bajo un cerrojo por estado: dos ejecuciones a la vez no mandan lo mismo.
    # Sin cerrojo coordinado, la sustitución atómica no bastaría y se repetiría el envío.
    with state_lock(args.state):
        return _receive(args, verify_module, webhook, say, sleep=sleep)


def _receive(args, verify_module, webhook: str, say, *, sleep) -> int:
    # El estado se lee aquí dentro: otra ejecución pudo anotar entregas mientras se esperaba.
    inventory = load_inventory(args.inventory)
    state = read_state(args.state)
    pinned = _thumbprints(args)
    if pinned is None:
        say("aviso: sin huella fijada; la clave del JWKS se acepta tal cual")

    since = state["last_since"]
    with_cursor = bool(since) and with_since(args.feed, since) != args.feed
    feed_url = with_since(args.feed, since) if since else args.feed
    # Con cursor, se piden las dos firmas: la de la URL pedida (la consulta es otro documento) y la
    # de la URL sin cursor, que es la que cubre los mismos bytes cuando el servidor firma la cabeza
    # entera. Se verifica la primera que cuadre, siempre sobre estos bytes exactos.
    jws_urls = [args.jws]
    if with_cursor:
        jws_urls.insert(0, with_since(args.jws, since))
    try:
        payload, kid = _signed_page(args, jws_urls, feed_url, verify_module, pinned=pinned, say=say)
    except verify_module.VerifyError as exc:
        say(f"FIRMA NO VÁLIDA: {exc}")
        return EXIT_SIGNATURE
    except ValueError as exc:
        # `decode(..., "replace")` de aquí al lado no falla; esto es por si el módulo cambia.
        raise ConsumerError(f"no se puede leer el JWS: {exc}") from exc
    except InvalidSignature as exc:
        # La firma no cuadra con estos bytes: no se sigue y no se envía nada.
        say(f"FIRMA NO VÁLIDA: {exc or type(exc).__name__}")
        return EXIT_SIGNATURE
    say(f"firma válida (kid={kid})" if pinned else f"firma válida (kid={kid}, sin huella fijada)")

    try:
        page = parse_page(payload)
    except ConsumerError as exc:
        say(f"PÁGINA NO VÁLIDA: {exc}")
        return EXIT_SIGNATURE

    entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw in page["entries"]:
        entry = parse_entry(raw)
        if entry is None or state_key(entry) in seen:
            continue
        seen.add(state_key(entry))
        entries.append(entry)
    entries.sort(key=lambda e: (e["modified"], e["id"]))
    wanted = [e for e in entries if inventory is None or e["id"] in inventory]
    fresh = [e for e in wanted if state_key(e) not in state["sent"]]
    say(
        f"{len(page['entries'])} entradas en la página; {len(wanted)} del inventario; "
        f"{len(fresh)} sin enviar"
    )

    failed = 0
    for entry in fresh:
        try:
            deliver(
                webhook,
                entry,
                timeout=args.timeout,
                attempts=args.attempts,
                backoff=args.backoff,
                max_retry_after=args.max_retry_after,
                sleep=sleep,
            )
        except SendError as exc:
            failed += 1
            say(f"no enviada {plain(clip(entry['id']))}: {exc}")
            continue
        # Cada éxito se persiste antes de seguir: si el proceso muere, no se repite.
        state["sent"][state_key(entry)] = sent_mark(entry)
        write_state(args.state, state)
        say(f"enviada {plain(clip(entry['id']))} ({entry['level']}, {entry['type']})")

    cursor = since_of(page)
    if failed:
        # Sin cursor guardado, la próxima pide la misma página y reintenta lo pendiente.
        say(f"{failed} alerta(s) sin enviar")
        return EXIT_FAILURE
    if cursor and cursor != state["last_since"]:
        state["last_since"] = cursor
        write_state(args.state, state)
    return EXIT_OK


def _signed_page(
    args, jws_urls: list[str], feed_url: str, verify_module, *, pinned, say
) -> tuple[bytes, str]:
    """El documento y el `kid` de la firma que lo cubre. Falla con `VerifyError` si no la hay.

    La firma va primero y nunca se usa el documento sin verificar. `jws_urls` viene en el orden en
    que se prueban (la de la URL pedida y, con cursor, la de la URL sin `since`): todas se verifican
    sobre estos bytes exactos, así que una firma de otra página no cuela.
    """
    try:
        with open(args.keys, encoding="utf-8") as fh:
            jwks = json.load(fh)
    except (OSError, ValueError) as exc:
        raise ConsumerError(f"JWKS ilegible: {exc}") from exc
    last: Exception = verify_module.VerifyError("no hay ninguna firma para la página")
    candidates: list[str] = []
    for url in jws_urls:
        try:
            text = _fetch_jws(url, args.timeout)
        except ConsumerError as exc:
            if url == jws_urls[0]:
                raise
            say(f"aviso: el .jws no se lee sin `since`: {exc}")
            continue
        # ADR-0026: la cabeza abierta no lleva firma. Si su .jws no es una firma, no hay nada que
        # verificar en esa URL y no se usa: se para en vez de leer datos sin firma. Con una sola
        # URL es el caso de siempre (salida 3); con la segunda, se prueba la otra.
        if not _looks_like_jws(text):
            last = verify_module.VerifyError(
                "el .jws de la cabeza no es un JWS (ADR-0026: la cabeza abierta va sin firma); "
                "usa una página sellada o un origen que firme lo que sirve"
            )
            if len(jws_urls) == 1:
                raise last
            continue
        candidates.append(text)
    payload = fetch(feed_url, args.timeout, MAX_PAGE_BYTES)
    for candidate in candidates:
        try:
            return payload, verify_module.verify(payload, candidate, jwks, pinned)
        except (verify_module.VerifyError, InvalidSignature) as exc:
            last = exc
    raise last


def main(argv: list[str]) -> int:
    repo_root = Path(__file__).resolve().parents[2]
    try:
        args = _parser().parse_args(argv)
    except SystemExit as exc:
        return EXIT_OK if exc.code == 0 else EXIT_USAGE
    try:
        verify_module = _load_verify(repo_root)
        return run(args, verify_module=verify_module)
    except ConsumerError as exc:
        sys.stderr.write(scrub(f"error: {exc}", _given_urls(args)) + "\n")
        return EXIT_FAILURE


def _given_urls(args) -> list[str]:
    """Las URLs que se le pasaron, para no dejarlas en ningún mensaje."""
    urls = [os.environ.get(WEBHOOK_ENV, "").strip(), args.feed, args.jws]
    return [url for url in urls if isinstance(url, str) and url]


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
