#!/usr/bin/env python3
"""Receptor local de webhooks de Teams para probar el consumidor (P-8, PLAN §12).

Valida la estructura de la tarjeta y el límite de 28 KB, y puede responder 200, 429 y 500 a
petición para provocar el reintento del consumidor. No habla con Teams: es un doble de pruebas.

    python3 receiver.py --port 8765 --statuses 429,200 --retry-after 1
    python3 receiver.py                 # 127.0.0.1:8765, siempre 200

Solo escucha en 127.0.0.1 y solo acepta `POST /webhook` (una consulta detrás, como la que lleva un
webhook de verdad, no cambia la ruta). Cada petición **válida** consume un turno de la secuencia de
estados; las rechazadas (400 y 413) no consumen turno y repiten el estado que tocaba. La secuencia
se recorre en orden y, agotada, se repite el último estado. Un 429 lleva `Retry-After`. Todo lo
demás es 200.

La tarjeta se valida contra lo que Teams acepta: `type=message`, un único adjunto con
`contentType=application/vnd.microsoft.card.adaptive` y un `content` que sea AdaptiveCard
`version` 1.2 con un `body` de TextBlock con texto no vacío. Si no encaja, 400. Si el cuerpo pasa
de 28 KB (28 × 1024 bytes), 413 antes de mirar el JSON.

Los intentos válidos se guardan en `server.requests` (un dict por intento) para que una prueba
pueda contarlos. Nunca se registra la URL ni el contenido de la tarjeta: solo el método, la ruta,
el código y la longitud recibida.
"""

from __future__ import annotations

import argparse
import email.utils
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

HOST = "127.0.0.1"
PATH = "/webhook"
MAX_BYTES = 28 * 1024
CARD_TYPE = "application/vnd.microsoft.card.adaptive"
CARD_VERSION = "1.2"
DEFAULT_STATUSES = (200,)
DEFAULT_RETRY_AFTER = 1


class CardError(ValueError):
    """El cuerpo no tiene la estructura de una tarjeta de Teams."""


def _text(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _check_block(block: Any) -> None:
    if not isinstance(block, dict):
        raise CardError("bloque de body que no es un objeto")
    if block.get("type") != "TextBlock":
        raise CardError("bloque de body que no es TextBlock")
    if not _text(block.get("text")):
        raise CardError("TextBlock sin texto")


def validate_card(document: Any) -> None:
    """Comprueba la estructura mínima de una tarjeta de Teams. Falla con `CardError`."""
    if not isinstance(document, dict):
        raise CardError("el cuerpo no es un objeto JSON")
    if document.get("type") != "message":
        raise CardError("type distinto de message")
    attachments = document.get("attachments")
    if not isinstance(attachments, list) or len(attachments) != 1:
        raise CardError("se exige exactamente un adjunto")
    attachment = attachments[0]
    if not isinstance(attachment, dict):
        raise CardError("el adjunto no es un objeto")
    if attachment.get("contentType") != CARD_TYPE:
        raise CardError("contentType del adjunto no es de Adaptive Card")
    card = attachment.get("content")
    if not isinstance(card, dict):
        raise CardError("content no es un objeto")
    if card.get("type") != "AdaptiveCard":
        raise CardError("content no es un AdaptiveCard")
    if card.get("version") != CARD_VERSION:
        # La versión es la cadena "1.2": un número JSON no es lo que dice el esquema de la tarjeta.
        raise CardError("la tarjeta no es de la versión 1.2")
    body = card.get("body")
    if not isinstance(body, list) or not body:
        raise CardError("la tarjeta no tiene body")
    for block in body:
        _check_block(block)


def build_card(title: str, text: str) -> dict[str, Any]:
    """Tarjeta válida de prueba, con los mismos campos que envía el consumidor."""
    return {
        "type": "message",
        "attachments": [
            {
                "contentType": CARD_TYPE,
                "contentUrl": None,
                "content": {
                    "type": "AdaptiveCard",
                    "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
                    "version": CARD_VERSION,
                    "body": [
                        {"type": "TextBlock", "text": title, "weight": "Bolder", "wrap": True},
                        {"type": "TextBlock", "text": text, "wrap": True},
                    ],
                },
            }
        ],
    }


def _next_status(seq: list[int]) -> int:
    """Siguiente estado de la secuencia; agotada, el último. No muta la lista."""
    return seq[0] if len(seq) == 1 else seq[1]


class _Handler(BaseHTTPRequestHandler):
    server_version = "teams-receiver"
    sys_version = ""

    # `BaseHTTPRequestHandler` registra la línea de petición en stderr si no se sobrescribe.
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def _next_status(self) -> int:
        server: Any = self.server
        seq: list[int] = server.statuses
        status = seq[0]
        server.statuses = seq[1:] if len(seq) > 1 else seq
        return status

    def _reply(self, status: int, headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _reject(self, status: int, note: str) -> None:
        server: Any = self.server
        server.rejected.append({"status": status, "note": note})
        print(f"POST {PATH} -> {status} ({note})", flush=True)
        self._reply(status)

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] != PATH:
            self.close_connection = True
            self._reject(404, "ruta distinta de /webhook")
            return
        length = self.headers.get("Content-Length")
        try:
            size = int(length) if length is not None else -1
        except ValueError:
            size = -1
        if size > MAX_BYTES:
            # No se lee el cuerpo: se corta la conexión tras contestar.
            self.close_connection = True
            self._reject(413, f"{size} bytes superan {MAX_BYTES}")
            return
        if size < 0:
            self.close_connection = True
            self._reject(411, "sin Content-Length")
            return
        raw = self.rfile.read(size)
        if len(raw) > MAX_BYTES:
            self.close_connection = True
            self._reject(413, f"{len(raw)} bytes superan {MAX_BYTES}")
            return
        # Sin `ruff format`: quitaría los paréntesis de `except (A, B):`, y antes de Python 3.14 eso
        # no es válido.
        # fmt: off
        try:
            document = json.loads(raw)
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._reject(400, "cuerpo que no es JSON")
            return
        # fmt: on
        try:
            validate_card(document)
        except CardError as exc:
            self._reject(400, str(exc))
            return
        server: Any = self.server
        server.requests.append(document)
        status = self._next_status()
        headers = None
        if status == 429:
            # `--retry-after-date` cambia los segundos por una fecha HTTP, la otra forma que admite.
            headers = {"Retry-After": server.retry_after_date or str(server.retry_after)}
        print(f"POST {PATH} -> {status} ({len(raw)} bytes, tarjeta válida)", flush=True)
        self._reply(status, headers)

    def do_GET(self) -> None:  # noqa: N802
        self.close_connection = True
        self._reject(405, "solo POST /webhook")


class ReceiverServer(ThreadingHTTPServer):
    """Servidor del receptor. Lleva la secuencia de estados y lo recibido."""

    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self, port: int, statuses: list[int], retry_after: int, retry_after_date: str | None = None
    ) -> None:
        if not statuses:
            raise ValueError("la secuencia de estados está vacía")
        super().__init__((HOST, port), _Handler)
        # Lista de JSON válidos recibidos, uno por intento.
        self.requests: list[Any] = []
        # Rechazos (400, 413, 404, 405, 411) con su motivo: nunca el contenido.
        self.rejected: list[dict[str, Any]] = []
        self.statuses = statuses
        self.retry_after = retry_after
        self.retry_after_date = retry_after_date

    @property
    def url(self) -> str:
        """URL del receptor; solo para la prueba del consumidor, nunca se registra."""
        return f"http://{HOST}:{self.server_address[1]}{PATH}"


def make_server(
    port: int, statuses: list[int], retry_after: int, retry_after_date: str | None = None
) -> ReceiverServer:
    """Servidor estándar listo para `serve_forever()`. Puerto 0 = uno libre."""
    return ReceiverServer(int(port), list(statuses), int(retry_after), retry_after_date)


def parse_statuses(text: str) -> list[int]:
    """`429,200` → `[429, 200]`. Solo 200, 429 y 500: los que pide el PLAN."""
    statuses = []
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            code = int(part)
        except ValueError as exc:
            raise argparse.ArgumentTypeError(f"estado no válido: {part!r}") from exc
        if code not in (200, 429, 500):
            raise argparse.ArgumentTypeError(f"estado no admitido: {code} (200, 429 o 500)")
        statuses.append(code)
    if not statuses:
        raise argparse.ArgumentTypeError("--statuses vacío")
    return statuses


def parse_retry_after(text: str) -> int:
    try:
        seconds = int(text)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"segundos no válidos: {text!r}") from exc
    if seconds < 0:
        raise argparse.ArgumentTypeError("--retry-after no puede ser negativo")
    return seconds


def parse_retry_after_date(text: str) -> str:
    """Fecha HTTP (`Sun, 01 Mar 2099 16:00:00 GMT`), la otra forma que admite `Retry-After`."""
    try:
        parsed = email.utils.parsedate_to_datetime(text)
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError(f"fecha HTTP no válida: {text!r}") from exc
    if parsed is None or parsed.tzinfo is None:
        raise argparse.ArgumentTypeError(f"fecha HTTP no válida (hace falta la zona GMT): {text!r}")
    return text


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="receiver.py",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--statuses", type=parse_statuses, default=list(DEFAULT_STATUSES), metavar="L")
    p.add_argument("--retry-after", type=parse_retry_after, default=DEFAULT_RETRY_AFTER)
    p.add_argument(
        "--retry-after-date", type=parse_retry_after_date, dest="retry_after_date", metavar="FECHA"
    )
    return p


def main(argv: list[str]) -> int:
    try:
        args = _parser().parse_args(argv)
    except SystemExit as exc:
        return 0 if exc.code == 0 else 2
    try:
        server = make_server(args.port, args.statuses, args.retry_after, args.retry_after_date)
    except OSError as exc:
        sys.stderr.write(f"no se puede escuchar en {HOST}:{args.port}: {exc.strerror}\n")
        return 2
    print(f"receptor en {HOST}:{server.server_address[1]}{PATH}", flush=True)
    print(f"estados: {','.join(map(str, args.statuses))} (se repite el último)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
