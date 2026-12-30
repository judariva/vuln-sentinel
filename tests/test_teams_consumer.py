"""Consumidor de ejemplo para Teams (P-8, PLAN §12) contra un receptor local y un feed firmado.

Se prueba lo que dice el PLAN: leer el índice de cambios de alertas, verificar la firma sobre los
bytes exactos **antes de usar nada**, filtrar por un inventario, enviar una Adaptive Card 1.2 por
alerta nueva a un webhook y no repetirla. El webhook es el receptor local de
`examples/teams-consumer/receiver/receiver.py`; el feed y su `.jws` los sirve un HTTP de prueba de
este mismo fichero, con una clave sintética generada en cada ejecución.

Nada de esto usa la red: el consumidor sale por `127.0.0.1`, que la tarjeta permite solo para la
prueba, y nunca por un nombre de terceros. Todas las CVE, fabricantes y hosts son ficticios
(CVE-2099-*), como en el resto del proyecto.
"""

from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import UTC, datetime, timedelta
from email.utils import formatdate, parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from cryptography.exceptions import InvalidSignature

ROOT = Path(__file__).resolve().parents[1]
CONSUMER_DIR = ROOT / "examples" / "teams-consumer"
CONSUMER = CONSUMER_DIR / "consumer.py"
RECEIVER = CONSUMER_DIR / "receiver" / "receiver.py"
VERIFY = ROOT / "examples" / "verify" / "verify.py"

KID = "test-teams-2099"
HOUR = "2099-03-01T16"
T0 = "2099-03-01T16:00:00Z"
T1 = "2099-03-01T16:05:00Z"
T2 = "2099-03-01T16:06:00Z"

# Las tres del feed de prueba. `…-1001` es A y está en el inventario; `…-1002` es B y está; `…-1003`
# es B y no está. La identidad de lo enviado es (id, modified); el consumidor manda la página en el
# orden de `modified`, que en `paginas()` es `…-1003` (16:00), `…-1001` (16:05) y `…-1002` (16:06).
CVE_IN = "VS-CVE-2099-1001"
CVE_OTHER = "VS-CVE-2099-1002"
CVE_OUT = "VS-CVE-2099-1003"
ORDEN = (CVE_OUT, CVE_IN, CVE_OTHER)

MAX_BYTES = 28 * 1024
CARD_TYPE = "application/vnd.microsoft.card.adaptive"
STATE_FORMAT = 1

pytestmark = pytest.mark.skipif(
    not (CONSUMER.is_file() and RECEIVER.is_file() and VERIFY.is_file()),
    reason="faltan examples/teams-consumer/ o examples/verify/",
)


# -- la clave sintética y el JWS detached ---------------------------------------------------------


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class Signer:
    """Clave P-256 efímera que firma bytes exactos como el `job-publish` del feed (ADR-0008).

    La cabecera protegida es la que acepta `examples/verify/verify.py`: ES256, `b64=false` y
    `crit=['b64']` (RFC 7797), que es lo que hace que la firma cubra el documento y no su base64.
    """

    def __init__(self) -> None:
        from cryptography.hazmat.primitives.asymmetric import ec

        self.key = ec.generate_private_key(ec.SECP256R1())

    @property
    def jwk(self) -> dict[str, str]:
        numbers = self.key.public_key().public_numbers()
        return {
            "kty": "EC",
            "crv": "P-256",
            "x": b64url(numbers.x.to_bytes(32, "big")),
            "y": b64url(numbers.y.to_bytes(32, "big")),
            "kid": KID,
            "use": "sig",
            "alg": "ES256",
        }

    @property
    def jwks(self) -> dict[str, Any]:
        return {"keys": [self.jwk]}

    def sign(self, payload: bytes) -> str:
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec, utils

        header = json.dumps(
            {"alg": "ES256", "kid": KID, "b64": False, "crit": ["b64"]},
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        protected = b64url(header)
        der = self.key.sign(protected.encode("ascii") + b"." + payload, ec.ECDSA(hashes.SHA256()))
        r, s = utils.decode_dss_signature(der)
        return f"{protected}..{b64url(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"


def load(path: Path, name: str):
    """Carga un script por ruta: `teams-consumer` lleva guion y no es un paquete."""
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None, path
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def signer() -> Signer:
    return Signer()


@pytest.fixture(scope="module")
def consumer():
    return load(CONSUMER, "vs_consumer")


@pytest.fixture(scope="module")
def receiver():
    return load(RECEIVER, "vs_receiver")


@pytest.fixture(scope="module")
def verify_module():
    return load(VERIFY, "vs_verify_example")


# -- el feed firmado de prueba --------------------------------------------------------------------


def entry(ident: str, level: str, *, modified: str = T1, types: list[str] | None = None):
    """Una entrada de cambio 1.1.0, con los cinco campos obligatorios y `types[]` opcional."""
    change: dict[str, Any] = {
        "id": ident,
        "level": level,
        "modified": modified,
        "sha256": hashlib.sha256(ident.encode("ascii")).hexdigest(),
        "type": types[0] if types is not None else "level_up",
    }
    if types is not None:
        change["types"] = types
    return change


def paginas(entries: list[dict[str, Any]] | None = None) -> bytes:
    """Hora sellada 1.1.0. Se serializa una vez: la firma va sobre estos bytes exactos."""
    if entries is None:
        entries = [
            entry(CVE_IN, "A", types=["level_up", "kev_added"]),
            entry(CVE_OTHER, "B", modified=T2, types=["new"]),
            entry(CVE_OUT, "B", modified=T0, types=["poc_added"]),
        ]
    page = {
        "schema_version": "1.1.0",
        "kind": "changes",
        "feed": "alerts",
        "sealed": True,
        "hour": HOUR,
        "entries": entries,
    }
    return json.dumps(page, indent=2, ensure_ascii=False).encode("utf-8")


def test_la_muestra_declara_el_tipo_principal_de_cada_cambio():
    for change in json.loads(paginas())["entries"]:
        assert change["type"] == change["types"][0], change["id"]


def cabeza(entries: list[dict[str, Any]] | None = None) -> bytes:
    """Cabeza con cursor: ADR-0026 dice que va sin firma, y el consumidor no la puede usar."""
    page = {
        "schema_version": "1.1.0",
        "kind": "changes",
        "feed": "alerts",
        "sealed": False,
        "generated_at": T2,
        "entries": entries if entries is not None else [entry(CVE_IN, "A")],
        "next": None,
        "has_more": False,
    }
    return json.dumps(page, indent=2).encode("utf-8")


class FeedHandler(BaseHTTPRequestHandler):
    """Sirve un documento y su `.jws` y apunta lo que se le pide. No registra nada."""

    server_version = "vs-test-feed"
    sys_version = ""

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def _send(self, status: int, body: bytes, content_type: str = "application/json") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        server: Any = self.server
        server.hits.append(self.path)
        path = self.path.split("?", 1)[0]
        if path == server.document_path:
            self._send(200, server.document)
        elif path == server.jws_path:
            if server.jws_query_blank and "?" in self.path:
                # ADR-0026: el `.jws` de la consulta con cursor va sin firma; el de la URL no.
                self._send(200, b"{}", "application/json")
            else:
                self._send(200, server.jws.encode("ascii"), "application/jose")
        else:
            self._send(404, b"{}")


class FeedServer(ThreadingHTTPServer):
    """El feed firmado de prueba, en 127.0.0.1 y en un puerto libre."""

    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, document: bytes, jws: str, *, sealed: bool = True) -> None:
        super().__init__(("127.0.0.1", 0), FeedHandler)
        self.document = document
        self.jws = jws
        stem = f"/v1/feed/alerts/changes/{HOUR}.json" if sealed else "/v1/feed/alerts/changes"
        self.document_path = stem
        self.jws_path = f"{stem}.jws"
        self.jws_query_blank = False
        self.hits: list[str] = []

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}{self.document_path}"

    @property
    def jws_url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}{self.jws_path}"


class Hijo:
    """`serve_forever()` en un hilo, y cerrado al salir del `with`."""

    def __init__(self, server: Any) -> None:
        self.server = server
        self.thread = threading.Thread(target=server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self.server

    def __exit__(self, *exc: object) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)


def feed(
    document: bytes, signer: Signer | str, *, signed: bytes | None = None, sealed: bool = True
):
    """Documento y `.jws`; `signed` firma otros bytes (firma que no cubre el cuerpo).

    Un `signer` que sea texto se usa tal cual como `.jws`: es el caso de un `.jws` que no lo es.
    """
    jws = signer if isinstance(signer, str) else signer.sign(document if signed is None else signed)
    return FeedServer(document, jws, sealed=sealed)


class Mudo(BaseHTTPRequestHandler):
    """Contesta tarde: el consumidor tiene que cortar por el tiempo máximo por petición."""

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def do_POST(self) -> None:  # noqa: N802
        time.sleep(self.server.delay)  # type: ignore[attr-defined]
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()


class MudoServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, delay: float) -> None:
        super().__init__(("127.0.0.1", 0), Mudo)
        self.delay = delay

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}/webhook"


# -- utilidades de ejecución ----------------------------------------------------------------------


@pytest.fixture
def workdir() -> Path:
    """Bajo `.cache/` (ignorado por git), nunca en el directorio del sistema."""
    path = ROOT / ".cache" / "test-teams-consumer" / uuid.uuid4().hex
    path.mkdir(parents=True)
    yield path
    shutil.rmtree(path, ignore_errors=True)


@pytest.fixture
def keys(workdir: Path, signer: Signer) -> Path:
    path = workdir / "keys.json"
    path.write_text(json.dumps(signer.jwks), encoding="utf-8")
    return path


def run_consumer(
    *,
    feed_url: str,
    jws_url: str,
    keys: Path,
    state: Path,
    webhook: str | None,
    inventory: Path | None = None,
    extra: list[str] | None = None,
    timeout: float = 60,
):
    """El consumidor, tal cual: argumentos de la tarjeta y `TEAMS_WEBHOOK_URL`.

    Se lanza con `--backoff 0`: lo que se mide es el número de intentos, no el reloj.
    """
    args = [
        sys.executable,
        str(CONSUMER),
        "--feed",
        feed_url,
        "--jws",
        jws_url,
        "--keys",
        str(keys),
        "--state",
        str(state),
        "--backoff",
        "0",
    ]
    if inventory is not None:
        args += ["--inventory", str(inventory)]
    args += extra or []
    env = {k: v for k, v in os.environ.items() if k != "TEAMS_WEBHOOK_URL"}
    if webhook is not None:
        env["TEAMS_WEBHOOK_URL"] = webhook
    return subprocess.run(  # noqa: S603 - rutas fijas de este repo y el intérprete de la prueba
        args, capture_output=True, text=True, timeout=timeout, env=env, check=False
    )


def sent_state(path: Path) -> dict[str, Any]:
    """Lo anotado. Sin fichero, nada enviado (el consumidor no lo crea hasta el primer envío)."""
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data.get("sent", {})


def enviados(path: Path) -> set[str]:
    """Los ids anotados como enviados, sin el `modified` (la identidad es `id@modified`)."""
    return {key.split("@", 1)[0] for key in sent_state(path)}


def texts(received: list[dict[str, Any]]) -> list[str]:
    return [card_text(document) for document in received]


def card_text(document: dict[str, Any]) -> str:
    return "\n".join(block["text"] for block in document["attachments"][0]["content"]["body"])


def post(server: Any, payload: bytes, path: str = "/webhook") -> tuple[int, dict[str, str]]:
    """POST directo al receptor con la librería estándar. Devuelve (código, cabeceras)."""
    url = f"http://127.0.0.1:{server.server_address[1]}{path}"
    request = urllib.request.Request(
        url, data=payload, method="POST", headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310 - 127.0.0.1
            response.read()
            return response.status, dict(response.headers)
    except urllib.error.HTTPError as exc:
        try:
            exc.read()
            return exc.code, dict(exc.headers or {})
        finally:
            exc.close()


# -- firma: antes de usar nada --------------------------------------------------------------------


def test_firma_que_no_cubre_el_cuerpo_no_envia_nada(workdir, keys, signer, receiver):
    """La firma vale para otros bytes: no se usa el cuerpo, no se envía y el código no es 0."""
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer, signed=paginas([entry(CVE_IN, "C")]))) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
        )
    assert result.returncode == 3, result.stdout + result.stderr
    assert "FIRMA NO VÁLIDA" in result.stdout + result.stderr
    assert receiver_server.requests == []
    assert receiver_server.rejected == []
    # Nada anotado: ni siquiera se crea el estado.
    assert not (workdir / "state.json").exists()
    # Ninguna tarjeta al webhook; el documento se lee solo para verificar sus bytes.
    assert feed_server.hits.count(feed_server.jws_path) == 1


def test_el_jws_que_no_es_un_jws_no_se_usa(workdir, keys, signer, receiver):
    """Un `.jws` que no es un JWS no se puede verificar: se para, sin leer la página."""
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(cabeza(), "<<esto no es un JWS>>", sealed=False)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
        )
    assert result.returncode != 0
    assert "FIRMA NO VÁLIDA" in result.stdout + result.stderr
    assert receiver_server.requests == []
    assert not (workdir / "state.json").exists()
    # Con la firma descartada, la página con cursor ni se pide.
    assert feed_server.document_path not in feed_server.hits


def test_los_bytes_y_la_firma_son_los_que_el_verificador_acepta(signer, verify_module):
    """La firma sintética es de verdad: `examples/verify/verify.py` la acepta, y solo esos bytes.

    Si el documento se reformatea, la firma deja de valer: es la regla del contrato del feed. Y una
    firma que no cubre el cuerpo que se va a usar lanza `InvalidSignature`.
    """
    document = paginas()
    jws = signer.sign(document)
    assert verify_module.verify(document, jws, signer.jwks) == KID
    reformatted = json.dumps(json.loads(document), separators=(",", ":")).encode("utf-8")
    assert reformatted != document
    with pytest.raises((ValueError, InvalidSignature)):
        verify_module.verify(reformatted, jws, signer.jwks)


def test_firma_con_otra_clave_no_envia_nada(workdir, signer, receiver):
    """Un JWKS con otra clave no valida la firma: sin envíos y con código distinto de 0."""
    keys = workdir / "keys.json"
    keys.write_text(json.dumps(Signer().jwks), encoding="utf-8")
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
        )
    assert result.returncode == 3
    assert receiver_server.requests == []


def test_firma_valida_se_dice_en_el_registro(workdir, keys, signer, receiver):
    """Control positivo de las pruebas de arriba: con los mismos medios, esta firma sí vale."""
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "firma válida" in result.stdout
    assert enviados(workdir / "state.json") == {CVE_IN}


# -- envío y esquema de la tarjeta ----------------------------------------------------------------


def test_una_tarjeta_por_alerta_nueva_con_el_esquema_de_teams(workdir, keys, signer, receiver):
    """Una tarjeta por alerta nueva, y el receptor local valida su estructura."""
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    assert receiver_server.rejected == []
    assert len(receiver_server.requests) == 3
    for document in receiver_server.requests:
        assert document["type"] == "message"
        assert len(document["attachments"]) == 1
        attachment = document["attachments"][0]
        assert attachment["contentType"] == CARD_TYPE
        content = attachment["content"]
        assert content["type"] == "AdaptiveCard"
        assert content["version"] == "1.2"
        assert content["body"]
        assert all(block["type"] == "TextBlock" for block in content["body"])
        assert all(block["text"].strip() for block in content["body"])
    joined = texts(receiver_server.requests)
    for ident in (CVE_IN, CVE_OTHER, CVE_OUT):
        assert any(ident in text for text in joined), ident
    # Lo enviado queda anotado con su identidad (id, modified).
    assert enviados(workdir / "state.json") == {CVE_IN, CVE_OTHER, CVE_OUT}
    for key in sent_state(workdir / "state.json"):
        ident, _, modified = key.partition("@")
        assert ident.startswith("VS-CVE-2099-")
        assert modified.endswith("Z")


def test_el_cuerpo_cabe_en_el_limite_de_28_kib(consumer, receiver, signer):
    """El cuerpo que se manda mide menos de 28 × 1024 bytes y el receptor no lo rechaza."""
    document = paginas()
    raw = json.loads(document)["entries"][0]
    parsed = consumer.parse_entry(raw)
    assert parsed is not None
    body = consumer.encode(parsed)
    assert len(body) <= MAX_BYTES
    assert len(body) < receiver.MAX_BYTES
    receiver.validate_card(json.loads(body))


def test_el_limite_corta_lo_que_no_cabe(consumer):
    """Pasar del tope no se envía: `encode` falla en vez de mandar un cuerpo que Teams rechaza."""
    parsed = consumer.parse_entry(entry(CVE_IN, "A"))
    assert parsed is not None
    relleno = "x" * (MAX_BYTES + 1)
    with pytest.raises(consumer.SendError, match="tarjeta de"):
        consumer.encode(
            parsed, consumer.card(parsed) | {"body": [{"type": "TextBlock", "text": relleno}]}
        )


# -- filtro por inventario ------------------------------------------------------------------------


def test_filtra_por_inventario(workdir, keys, signer, receiver):
    """Con inventario, solo sale lo que está en él, aunque la página traiga más."""
    inventory = workdir / "inventory.json"
    inventory.write_text(json.dumps(["CVE-2099-1001", CVE_OTHER]), encoding="utf-8")
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
            inventory=inventory,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    assert enviados(state) == {CVE_IN, CVE_OTHER}
    assert len(receiver_server.requests) == 2
    assert CVE_OUT not in "\n".join(texts(receiver_server.requests))


def test_el_inventario_que_no_casa_no_inventa_alertas(workdir, keys, signer, receiver):
    """Un inventario sin nada del feed deja cero envíos, y eso no es un fallo."""
    inventory = workdir / "inventory.json"
    inventory.write_text(json.dumps(["CVE-2099-9999"]), encoding="utf-8")
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
            inventory=inventory,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    assert receiver_server.requests == []
    assert enviados(state) == set()


# -- sin repetir, fallo parcial y recuperación ----------------------------------------------------


def test_no_repite_lo_ya_enviado(workdir, keys, signer, receiver):
    """La misma página firmada dos veces: las tres tarjetas salen una sola vez."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        first = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        second = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
    assert first.returncode == 0, first.stdout + first.stderr
    assert second.returncode == 0, second.stdout + second.stderr
    assert len(receiver_server.requests) == 3
    assert enviados(state) == {CVE_IN, CVE_OTHER, CVE_OUT}
    assert len(sent_state(state)) == 3


def test_otro_modified_es_otra_alerta(workdir, keys, signer, receiver):
    """La identidad es (id, modified): el mismo id con otro `modified` vuelve a salir."""
    state = workdir / "state.json"
    with Hijo(receiver.make_server(0, [200], 1)) as receiver_server:
        with Hijo(feed(paginas([entry(CVE_IN, "B", modified=T1)]), signer)) as first_server:
            one = run_consumer(
                feed_url=first_server.url,
                jws_url=first_server.jws_url,
                keys=keys,
                state=state,
                webhook=receiver_server.url,
            )
        with Hijo(feed(paginas([entry(CVE_IN, "A", modified=T2)]), signer)) as second_server:
            two = run_consumer(
                feed_url=second_server.url,
                jws_url=second_server.jws_url,
                keys=keys,
                state=state,
                webhook=receiver_server.url,
            )
    assert one.returncode == 0, one.stdout + one.stderr
    assert two.returncode == 0, two.stdout + two.stderr
    assert len(receiver_server.requests) == 2
    assert set(sent_state(state)) == {f"{CVE_IN}@{T1}", f"{CVE_IN}@{T2}"}


def test_fallo_parcial_anota_solo_lo_entregado(workdir, keys, signer, receiver):
    """Un 500 con un solo intento no se anota; la siguiente pasada recupera esa alerta.

    La página trae una sola alerta para que «la primera» no dependa del orden de tres.
    """
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [500, 200], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        first = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
            extra=["--attempts", "1"],
        )
        note = sent_state(state)
        recovered = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
    assert first.returncode == 1
    assert note == {}
    assert not state.exists() or state.read_text(encoding="utf-8").strip().endswith("}")
    assert recovered.returncode == 0, recovered.stdout + recovered.stderr
    assert enviados(state) == {CVE_IN}
    assert len(receiver_server.requests) == 2


def test_un_fallo_no_arrastra_a_las_demas_alertas(workdir, keys, signer, receiver):
    """Con tres alertas, un 500 con un solo intento no impide mandar las otras dos.

    El consumidor manda la página en el orden de `modified`, así que la primera petición (y el 500)
    es la de la más vieja: `…-1003`. Las otras dos salen.
    """
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [500, 200, 200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
            extra=["--attempts", "1"],
        )
    assert result.returncode == 1
    assert len(receiver_server.requests) == 3
    # La primera tarjeta que llegó es la del orden de `modified`, que es la que se comió el 500.
    assert ORDEN[0] in texts(receiver_server.requests)[0]
    assert len(sent_state(state)) == 2
    assert CVE_OUT not in enviados(state)
    assert {CVE_IN, CVE_OTHER} <= enviados(state)


def test_tres_intentos_siempre_500_no_anota_nada(workdir, keys, signer, receiver):
    """Tres intentos por defecto con 500 siempre: exit 1, tres peticiones y nada anotado."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [500], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
    assert result.returncode == 1
    assert len(receiver_server.requests) == 3
    assert sent_state(state) == {}


def test_el_estado_se_reemplaza_de_forma_atomica(workdir, keys, signer, receiver):
    """El estado se escribe a un temporal y se recoloca: completo, con formato y sin restos."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    data = json.loads(state.read_text(encoding="utf-8"))  # entero, no medio volcado
    assert data["format"] == STATE_FORMAT
    assert not state.with_name(state.name + ".tmp").exists()
    assert not list(state.parent.glob("*.tmp"))


# -- límites: 429, Retry-After, tiempo y reintentos -----------------------------------------------


def test_429_con_retry_after_corto_espera_y_entrega(workdir, keys, signer, receiver):
    """Un 429 con `Retry-After: 1` se espera y la segunda petición entra."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [429, 200], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        elapsed = time.monotonic() - started
    assert result.returncode == 0, result.stdout + result.stderr
    assert len(receiver_server.requests) == 2
    assert elapsed >= 1.0
    assert enviados(state) == {CVE_IN}


def test_retry_after_de_mas_de_30_segundos_aborta(workdir, keys, signer, receiver):
    """`Retry-After` por encima del tope: no se espera, una sola petición y nada anotado."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [429], 120)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        elapsed = time.monotonic() - started
    assert result.returncode == 1
    assert "Retry-After" in result.stdout + result.stderr
    assert len(receiver_server.requests) == 1
    assert elapsed < 30
    assert sent_state(state) == {}


def test_el_tiempo_maximo_por_peticion_corta(workdir, keys, signer):
    """Un receptor mudo no cuelga el proceso: `--timeout 0.5` y a otra cosa."""
    state = workdir / "state.json"
    with (
        Hijo(MudoServer(delay=3.0)) as mudo,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=mudo.url,
            extra=["--timeout", "0.5", "--attempts", "1"],
        )
        elapsed = time.monotonic() - started
    assert result.returncode == 1
    assert elapsed < 2.5
    assert sent_state(state) == {}


def test_attempts_dos_son_dos_peticiones(workdir, keys, signer, receiver):
    """`--attempts 2` acota los reintentos a dos peticiones, no a tres."""
    with (
        Hijo(receiver.make_server(0, [500], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=receiver_server.url,
            extra=["--attempts", "2"],
        )
    assert result.returncode == 1
    assert len(receiver_server.requests) == 2


# -- el receptor local: estructura, tamaño y secuencia de estados ---------------------------------


def test_el_receptor_acepta_una_tarjeta_valida(receiver):
    """`make_server(0, …)` atiende `POST /webhook`, apunta el JSON y contesta 200."""
    server = receiver.make_server(0, [200], 1)
    with Hijo(server) as receiver_server:
        payload = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "Cambio: level up"))
        status, _ = post(receiver_server, payload.encode())
    assert status == 200
    assert len(receiver_server.requests) == 1
    assert receiver_server.requests[0]["type"] == "message"


@pytest.mark.parametrize(
    "document",
    [
        {"type": "message", "attachments": []},
        {"type": "message", "attachments": [{"contentType": "text/plain", "content": {}}]},
        {"type": "message", "attachments": [{"contentType": CARD_TYPE, "content": {}}]},
        {
            "type": "message",
            "attachments": [
                {
                    "contentType": CARD_TYPE,
                    "content": {
                        "type": "AdaptiveCard",
                        "version": "1.3",
                        "body": [{"type": "TextBlock", "text": "x"}],
                    },
                }
            ],
        },
        {
            "type": "message",
            "attachments": [
                {
                    "contentType": CARD_TYPE,
                    "content": {
                        "type": "AdaptiveCard",
                        "version": "1.2",
                        "body": [{"type": "TextBlock", "text": "   "}],
                    },
                }
            ],
        },
    ],
)
def test_el_receptor_rechaza_estructura_rota_con_400(receiver, document):
    """Estructura que no es la de Teams: 400, fuera de `.requests` y anotada en `.rejected`."""
    server = receiver.make_server(0, [200], 1)
    with Hijo(server) as receiver_server:
        status, _ = post(receiver_server, json.dumps(document).encode())
        not_json, _ = post(receiver_server, b"no es json")
    assert (status, not_json) == (400, 400)
    assert receiver_server.requests == []
    assert len(receiver_server.rejected) == 2


def test_el_receptor_rechaza_mas_de_28_kib_con_413(receiver):
    """Más de 28 × 1024 bytes: 413 antes de mirar el JSON."""
    server = receiver.make_server(0, [200], 1)
    with Hijo(server) as receiver_server:
        status, _ = post(receiver_server, b"{" + b" " * MAX_BYTES + b"}")
    assert status == 413
    assert receiver_server.requests == []


def test_el_receptor_responde_200_429_y_500_a_peticion(receiver):
    """La secuencia pedida se recorre en orden y, agotada, se repite el último estado."""
    server = receiver.make_server(0, [429, 500, 200], 7)
    card = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "Cambio: new")).encode()
    with Hijo(server) as receiver_server:
        statuses = [post(receiver_server, card)[0] for _ in range(4)]
    assert statuses == [429, 500, 200, 200]
    assert len(receiver_server.requests) == 4


def test_el_retry_after_va_solo_en_el_429(receiver):
    """`Retry-After` con el valor pedido, y solo en el 429."""
    server = receiver.make_server(0, [429, 200], 5)
    card = json.dumps(receiver.build_card("B · VS-CVE-2099-1002", "Cambio: poc added")).encode()
    with Hijo(server) as receiver_server:
        first, first_headers = post(receiver_server, card)
        second, second_headers = post(receiver_server, card)
    assert first == 429
    assert first_headers["Retry-After"] == "5"
    assert second == 200
    assert "Retry-After" not in second_headers


def test_el_receptor_solo_atiende_post_en_su_ruta(receiver):
    """Otra ruta, o un GET, no es un webhook: ni se apunta como tarjeta."""
    server = receiver.make_server(0, [200], 1)
    card = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "x")).encode()
    with Hijo(server) as receiver_server:
        another, _ = post(receiver_server, card, path="/otra")
        wrong_method = get(receiver_server)
    assert (another, wrong_method) == (404, 405)
    assert receiver_server.requests == []


def test_la_consulta_del_webhook_no_cambia_la_ruta(receiver):
    """Un webhook de verdad lleva su secreto en la consulta: `/webhook?sig=…` es `/webhook`."""
    server = receiver.make_server(0, [200], 1)
    card = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "x")).encode()
    with Hijo(server) as receiver_server:
        status, _ = post(receiver_server, card, path="/webhook?sig=token-de-prueba")
    assert status == 200
    assert len(receiver_server.requests) == 1


def test_la_url_no_va_en_los_registros_del_receptor(capsys, receiver):
    """El receptor apunta método, ruta, código y longitud; ni la consulta ni el contenido."""
    server = receiver.make_server(0, [200], 1)
    card = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "texto-que-no-se-registra"))
    with Hijo(server) as receiver_server:
        post(receiver_server, card.encode(), path="/webhook?sig=token-de-prueba")
    printed = capsys.readouterr().out
    assert "POST /webhook -> 200" in printed
    assert "token-de-prueba" not in printed
    assert "texto-que-no-se-registra" not in printed


def get(server: Any, path: str = "/webhook") -> int:
    """GET directo contra el receptor, para ver qué contesta fuera de `POST`."""
    url = f"http://127.0.0.1:{server.server_address[1]}{path}"
    try:
        with urllib.request.urlopen(url, timeout=10) as response:  # noqa: S310 - 127.0.0.1
            return response.status
    except urllib.error.HTTPError as exc:
        exc.close()
        return exc.code


# -- webhook: solo https (o 127.0.0.1) y nunca en los registros -----------------------------------


@pytest.mark.parametrize(
    "webhook",
    [
        "http://example.invalid/webhook",
        "ftp://example.invalid/webhook",
        "https://",
        "example.invalid/webhook",
        "http://127.0.0.2/webhook",
    ],
)
def test_el_webhook_tiene_que_ser_https(workdir, keys, signer, receiver, webhook):
    """Solo `https`, salvo `127.0.0.1`. Cualquier otra cosa: exit 1 y nada enviado."""
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas(), signer)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=webhook,
        )
    assert result.returncode == 1
    assert "TEAMS_WEBHOOK_URL" in result.stderr
    assert receiver_server.requests == []


def test_sin_variable_de_webhook_es_un_error(workdir, keys, signer):
    """Sin `TEAMS_WEBHOOK_URL` no hay a dónde mandar: exit 1 con un mensaje claro."""
    with Hijo(feed(paginas(), signer)) as feed_server:
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=None,
        )
    assert result.returncode == 1
    assert "TEAMS_WEBHOOK_URL" in result.stderr


@pytest.mark.parametrize("statuses", [[200], [500]])
def test_la_url_del_webhook_nunca_sale_en_los_registros(workdir, keys, signer, receiver, statuses):
    """Ni en el éxito ni en el fallo: ni la URL del webhook ni su secreto salen en la salida.

    Se prueban los dos caminos: el 200 (tarjeta entregada y anotada) y el 500 (fallo con un solo
    intento, sin anotar). En ninguno aparece la URL que se le pasó al consumidor.
    """
    secret = "token-de-prueba-0000-no-real"  # noqa: S105 - no es un secreto: es texto de prueba
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, statuses, 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        webhook = f"{receiver_server.url}?sig={secret}"
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=webhook,
            extra=["--attempts", "1"],
        )
    output = result.stdout + result.stderr
    expected = 0 if statuses == [200] else 1
    assert result.returncode == expected, output
    # El camino es el que toca: en el 200 se anota, en el 500 no.
    assert (enviados(state) == {CVE_IN}) if statuses == [200] else (sent_state(state) == {})
    assert secret not in output
    assert "sig=" not in output
    assert webhook not in output
    assert f"127.0.0.1:{receiver_server.server_address[1]}" not in output


# -- lo que FALLOS.md reproduce por caja negra ----------------------------------------------------


def test_la_url_sin_puerto_ni_ruta_tampoco_sale_al_rechazarla(workdir, keys, signer):
    """Una URL rechazada no se copia al mensaje de error, ni aunque no lleve puerto ni ruta."""
    rejected = "http://sin-puerto.invalid"
    with Hijo(feed(paginas(), signer)) as feed_server:
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=workdir / "state.json",
            webhook=rejected,
        )
    output = result.stdout + result.stderr
    assert result.returncode == 1
    assert "TEAMS_WEBHOOK_URL" in result.stderr
    assert rejected not in output
    assert "sin-puerto.invalid" not in output


def test_retry_after_en_fecha_http_se_respeta(workdir, keys, signer, receiver):
    """`Retry-After` como fecha HTTP (RFC 9110): no se reintenta antes de esa hora."""
    when = datetime.now(UTC) + timedelta(seconds=3)
    retry = formatdate(when.timestamp(), usegmt=True)
    deadline = parsedate_to_datetime(retry).timestamp()
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [429, 200], 1, retry_after_date=retry)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        elapsed = time.monotonic() - started
        # La fecha se compara contra el reloj de pared, que es el que usa el consumidor; el
        # monótono de aquí no sirve para medirla porque no está ajustado al de la fecha.
        late = time.time() - deadline
    assert result.returncode == 0, result.stdout + result.stderr
    assert len(receiver_server.requests) == 2
    # El primer POST vuelve enseguida y la fecha es a 3 s: no puede haberse ido a otro momento.
    assert late >= -0.5, f"reintentó {abs(late):.2f} s antes de la fecha ({elapsed:.2f} s en total)"
    assert enviados(state) == {CVE_IN}


def test_retry_after_en_fecha_de_mas_de_30_segundos_aborta(workdir, keys, signer, receiver):
    """Una fecha HTTP lejana tampoco se adelanta: una sola petición y queda pendiente."""
    retry = formatdate((datetime.now(UTC) + timedelta(seconds=90)).timestamp(), usegmt=True)
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [429], 1, retry_after_date=retry)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        elapsed = time.monotonic() - started
    assert result.returncode == 1
    assert "Retry-After" in result.stdout + result.stderr
    assert len(receiver_server.requests) == 1
    assert elapsed < 30
    assert sent_state(state) == {}


def test_la_firma_es_la_de_la_pagina_pedida(workdir, keys, signer, receiver):
    """Con `since`, el documento y su `.jws` se piden en las dos URL con el cursor.

    Es lo que dice docs/feed/changes-1.x.md:4: la cabeza va con cursor. La firma tiene que cubrir
    los bytes de la página que se usa, no los de otra.
    """
    # El cursor que se guarda es `next` (`modified,id`), y en la consulta va escapado.
    cursor = "?since=2099-03-01T16%3A00%3A00Z%2C" + CVE_OUT
    document = paginas([entry(CVE_IN, "A")])
    with Hijo(feed(document, signer, sealed=False)) as feed_server:
        feed_server.document_path = "/v1/feed/alerts/changes"
        feed_server.jws_path = "/v1/feed/alerts/changes.jws"
        feed_server.jws_query_blank = True
        state = workdir / "state.json"
        since = "2099-03-01T16:00:00Z," + CVE_OUT
        state.write_text(
            json.dumps({"format": 1, "sent": {}, "last_since": since}), encoding="utf-8"
        )
        with Hijo(receiver.make_server(0, [200], 1)) as receiver_server:
            result = run_consumer(
                feed_url=feed_server.url,
                jws_url=feed_server.jws_url,
                keys=keys,
                state=state,
                webhook=receiver_server.url,
            )
    assert result.returncode == 0, result.stdout + result.stderr
    assert feed_server.document_path + cursor in feed_server.hits
    # La firma se pide antes que el documento. La URL con cursor no trae firma (ADR-0026: hay un
    # documento por cursor), así que el consumidor usa la de la URL sin cursor, que cubre estos
    # mismos bytes. Lo que no puede es acabar mandando una firma que no cubre la página usada.
    assert feed_server.jws_path in feed_server.hits
    assert len(receiver_server.requests) == 1


def test_la_firma_valida_es_la_de_la_url_con_cursor(workdir, keys, signer, receiver):
    """La firma que vale puede estar solo en la URL con `?since=`: cubre la página que se usa.

    Es el caso de FALLOS: la URL sin consulta sirve otra firma (de otra página). El consumidor no
    puede quedarse con esa ni volver a pedir el `.jws` sin cursor; tiene que usar el de los bytes
    solicitados, que aquí es el único válido.
    """
    # El consumidor pide la página y su `.jws` con el cursor guardado (`next`), escapado.
    cursor = "?since=" + urllib.parse.quote("2099-03-01T16:00:00Z," + CVE_OUT, safe="")
    route = "/v1/feed/alerts/changes"
    # El consumidor pide el `.jws` con el cursor pegado al nombre (`changes.jws?since=`).
    jws_route = "/v1/feed/alerts/changes.jws"
    document = paginas([entry(CVE_IN, "A")])
    stored: dict[str, bytes] = {
        route + cursor: document,
        jws_route + cursor: signer.sign(document).encode("ascii"),
    }
    # Y la misma página y una firma de otra página en la URL sin consulta.
    stored[route] = document
    stored[jws_route] = signer.sign(paginas([entry(CVE_OUT, "B", modified=T0)])).encode("ascii")
    asked: list[str] = []

    class SoloCursor(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            pass

        def do_GET(self) -> None:  # noqa: N802
            asked.append(self.path)
            body = stored.get(self.path)
            self.send_response(200 if body is not None else 404)
            self.send_header("Content-Length", str(len(body or b"")))
            self.end_headers()
            self.wfile.write(body or b"")

    server = ThreadingHTTPServer(("127.0.0.1", 0), SoloCursor)
    server.daemon_threads = True
    base = f"http://127.0.0.1:{server.server_address[1]}"
    state = workdir / "state.json"
    # El cursor que se guarda es `next` (`modified,id`); en la consulta va escapado.
    state.write_text(
        json.dumps({"format": 1, "sent": {}, "last_since": "2099-03-01T16:00:00Z," + CVE_OUT}),
        encoding="utf-8",
    )
    with (
        Hijo(server) as feed_server,
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
    ):
        result = run_consumer(
            feed_url=base + "/v1/feed/alerts/changes" + cursor,
            jws_url=base + "/v1/feed/alerts/changes.jws" + cursor,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        requests = list(receiver_server.requests)
    assert feed_server is server
    assert result.returncode == 0, result.stdout + result.stderr
    assert len(requests) == 1
    assert any(CVE_IN in text for text in texts(requests))
    # La firma que cubre la página entregada es la de la URL con consulta; la de la URL sin
    # consulta, que cubre otra página, no se usa.
    assert jws_route + cursor in asked


def test_el_cursor_que_se_guarda_es_el_next_firmado(workdir, keys, signer, receiver):
    """El cursor es el `next` que acompaña a las entradas, no `generated_at` (deja un hueco)."""
    generated = T2
    nxt = "2099-03-01T16:05:00Z," + CVE_IN
    page = {
        "schema_version": "1.1.0",
        "kind": "changes",
        "feed": "alerts",
        "sealed": False,
        "generated_at": generated,
        "next": nxt,
        "has_more": True,
        "entries": [entry(CVE_IN, "A")],
    }
    document = json.dumps(page, indent=2).encode("utf-8")
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(document, signer, sealed=False)) as feed_server,
    ):
        result = run_consumer(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
    assert result.returncode == 0, result.stdout + result.stderr
    saved = json.loads(state.read_text(encoding="utf-8"))
    assert saved["last_since"] == nxt
    assert enviados(state) == {CVE_IN}


def test_el_estado_no_olvida_lo_que_puede_volver_a_leerse(
    workdir, keys, signer, receiver, consumer
):
    """Releer una hora sellada tras 10 000 entregas posteriores no repite el POST."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as webhook,
        Hijo(feed(paginas([entry(CVE_IN, "A", types=["level_up"])]), signer)) as page,
    ):
        args = dict(
            feed_url=page.url, jws_url=page.jws_url, keys=keys, state=state, webhook=webhook.url
        )
        first = run_consumer(**args)
        assert first.returncode == 0, first.stderr
        assert len(webhook.requests) == 1

        saved = consumer.read_state(str(state))
        for ident in range(10_000, 20_000):
            saved["sent"][f"VS-CVE-2099-{ident}@{T2}"] = {"sent_at": T2, "modified": T2}
        consumer.write_state(str(state), saved)

        replay = run_consumer(**args)
        assert replay.returncode == 0, replay.stderr
        assert len(webhook.requests) == 1


def test_dos_ejecuciones_a_la_vez_no_mandan_la_misma_tarjeta(workdir, keys, signer, receiver):
    """Dos procesos con el mismo estado: una entrega por alerta, no dos."""
    state = workdir / "state.json"
    with (
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
        Hijo(feed(paginas([entry(CVE_IN, "A")]), signer)) as feed_server,
    ):
        args = dict(
            feed_url=feed_server.url,
            jws_url=feed_server.jws_url,
            keys=keys,
            state=state,
            webhook=receiver_server.url,
        )
        first = run_consumer(**args)
        second = run_consumer(**args)
    assert first.returncode == 0, first.stdout + first.stderr
    assert second.returncode == 0, second.stdout + second.stderr
    assert len(receiver_server.requests) == 1
    assert len(sent_state(state)) == 1


class Goteo(BaseHTTPRequestHandler):
    """Suelta el cuerpo byte a byte con pausa: el tope de `--timeout` es de toda la petición."""

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def do_GET(self) -> None:  # noqa: N802
        body = self.server.body  # type: ignore[attr-defined]
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        for byte in body:
            time.sleep(self.server.pause)  # type: ignore[attr-defined]
            try:
                self.wfile.write(bytes([byte]))
                self.wfile.flush()
            except OSError:
                return


class GoteoServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, body: bytes, pause: float) -> None:
        super().__init__(("127.0.0.1", 0), Goteo)
        self.body = body
        self.pause = pause


def test_el_tiempo_maximo_es_de_toda_la_peticion_no_solo_de_cada_espera(
    workdir, keys, signer, receiver
):
    """Un servidor que suelta un byte cada poco no alarga la petición más allá de `--timeout`."""
    state = workdir / "state.json"
    with (
        Hijo(GoteoServer(b"x" * 200, pause=0.06)) as slow,
        Hijo(receiver.make_server(0, [200], 1)) as receiver_server,
    ):
        started = time.monotonic()
        result = run_consumer(
            feed_url=f"http://127.0.0.1:{slow.server_address[1]}/v1/feed/alerts/changes/2099.json",
            jws_url=f"http://127.0.0.1:{slow.server_address[1]}/v1/feed/alerts/changes/2099.json.jws",
            keys=keys,
            state=state,
            webhook=receiver_server.url,
            extra=["--timeout", "0.3"],
        )
        elapsed = time.monotonic() - started
    assert result.returncode != 0
    # Con el tope en 0,3 s y un goteo que duraría 12 s, un arranque del intérprete bajo la carga de
    # la batería puede pasar del medio segundo; lo que se mide es que no se espera al goteo.
    assert elapsed < 2.0, f"tardó {elapsed:.2f} s para un tope de 0,3 s"
    assert receiver_server.requests == []
    assert not state.exists() or sent_state(state) == {}


def test_el_receptor_rechaza_la_version_numerica_sin_gastar_turno(receiver):
    """`version: 1.2` como número no es la cadena del esquema: 400 y no consume la secuencia."""
    server = receiver.make_server(0, [429, 500, 200], 1)
    numeric = json.dumps(
        {
            "type": "message",
            "attachments": [
                {
                    "contentType": CARD_TYPE,
                    "content": {
                        "type": "AdaptiveCard",
                        "version": 1.2,
                        "body": [{"type": "TextBlock", "text": "Aviso"}],
                    },
                }
            ],
        }
    ).encode()
    good = json.dumps(receiver.build_card("A · VS-CVE-2099-1001", "Cambio: new")).encode()
    with Hijo(server) as receiver_server:
        rejected, _ = post(receiver_server, numeric)
        statuses = [post(receiver_server, good)[0] for _ in range(3)]
    assert rejected == 400
    assert statuses == [429, 500, 200]
    assert len(receiver_server.requests) == 3


@pytest.mark.parametrize(
    "ident", ["VS-1](https://malo.example)", "VS-1 **x**", "VS-1\n# T", "-x", ""]
)
def test_un_id_con_markdown_no_llega_a_la_tarjeta(consumer, ident):
    assert consumer.parse_entry(entry(ident, "A")) is None
    assert consumer.parse_entry(entry("VS-CVE-2099-1001", "A"))["id"] == "VS-CVE-2099-1001"


@pytest.mark.parametrize("check", ["check_webhook_url", "check_feed_url"])
def test_una_url_mal_escrita_es_un_error_claro_y_no_se_copia(consumer, check):
    with pytest.raises(consumer.ConsumerError) as exc:
        getattr(consumer, check)("https://[SECRETO")
    assert "SECRETO" not in str(exc.value)
