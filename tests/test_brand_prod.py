"""VS-BRAND-1: producción con su marca real, `kid` = huella RFC 7638 y sin vuelta al ejemplo.

Producción es Azure (`IDENTITY_ENDPOINT`). Todo sin red: el origen de las pruebas es ficticio y no
es un dominio reservado, porque la marca real los rechaza.
"""

from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from tests.test_api import NOW
from tests.test_feed import CONFIG, run_day
from vs.feed import brand as brand_mod
from vs.feed import config as config_mod
from vs.feed.config import FeedConfig, FeedConfigError, is_example_host, parse_feed_config
from vs.feed.publish import KEYS_PATH
from vs.feed.sign import (
    KidAlias,
    LocalDevSigner,
    SigningUnavailable,
    jwk_thumbprint,
    sign_detached,
    verify_detached,
)
from vs.jobs.publish import keys_row, presign, signable_documents
from vs.jobs.settings import Settings, SettingsError, run_main

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "config" / "brand.example.yaml"
VERIFY = ROOT / "examples" / "verify"
AZURE = {"IDENTITY_ENDPOINT": "http://localhost:42356/msi/token"}
ORIGIN = "https://portal.instancia-ficticia.dev"  # ficticio, pero no reservado
LEGACY = "example-2026-01"


def _config_dir(tmp_path: Path, *, real: bool = True, example_as_real: bool = False) -> Path:
    d = tmp_path / "config"
    d.mkdir()
    shutil.copy(EXAMPLE, d / "brand.example.yaml")
    if example_as_real:
        shutil.copy(EXAMPLE, d / "brand.yaml")
    elif real:
        (d / "brand.yaml").write_text(
            brand_mod.render(brand_mod.build_brand(ORIGIN, [LEGACY])), encoding="utf-8"
        )
    return d


def _settings(config_dir: Path, **env: str) -> Settings:
    return Settings.from_env({"VS_CONFIG_DIR": str(config_dir), **env})


# -- en producción, nunca la marca de ejemplo ------------------------------------------------------


def test_production_without_vs_brand_fails(tmp_path):
    for real in (False, True):  # ni con brand.yaml en la imagen: tiene que ser explícita
        d = tmp_path / str(real)
        d.mkdir()
        settings = _settings(_config_dir(d, real=real), **AZURE)
        with pytest.raises(SettingsError, match="sin VS_BRAND"):
            settings.feed_config()


def test_production_with_example_brand_fails(tmp_path):
    settings = _settings(_config_dir(tmp_path), **AZURE, VS_BRAND="brand.example.yaml")
    with pytest.raises(SettingsError, match="marca de ejemplo"):
        settings.feed_config()


def test_production_with_example_issuer_under_another_name_fails(tmp_path):
    settings = _settings(
        _config_dir(tmp_path, example_as_real=True), **AZURE, VS_BRAND="brand.yaml"
    )
    with pytest.raises(SettingsError, match="emisor de ejemplo"):
        settings.feed_config()


def test_production_with_missing_brand_fails(tmp_path):
    settings = _settings(_config_dir(tmp_path, real=False), **AZURE, VS_BRAND="brand.yaml")
    with pytest.raises(SettingsError, match="no existe la marca"):
        settings.feed_config()


def test_every_job_stops_with_code_2_in_production_with_the_example(tmp_path, capsys):
    d = _config_dir(tmp_path)
    ran = []
    env = {"VS_CONFIG_DIR": str(d), **AZURE, "VS_BRAND": "brand.example.yaml"}
    assert run_main(lambda s: ran.append(s) or 0, env=env) == 2
    assert not ran  # el job ni empieza
    line = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert line["event"] == "config_error" and "marca de ejemplo" in line["error"]
    assert run_main(lambda s: ran.append(s) or 0, env={**env, "VS_BRAND": "brand.yaml"}) == 0
    assert len(ran) == 1


def test_outside_production_the_example_is_still_the_default(tmp_path):
    only_example = _settings(_config_dir(tmp_path, real=False))
    assert only_example.brand_path.name == "brand.example.yaml"
    assert only_example.feed_config().key_id == CONFIG.key_id
    run_main(lambda s: 0, env={"VS_CONFIG_DIR": str(only_example.config_dir)})
    with_real = tmp_path / "b"
    with_real.mkdir()
    assert _settings(_config_dir(with_real)).brand_path.name == "brand.yaml"


def test_repo_default_and_fixtures_keep_the_example():
    # En el repo no hay brand.yaml (está en .gitignore): pruebas y fixtures siguen con el ejemplo.
    assert not (ROOT / "config" / "brand.yaml").exists()
    assert Settings.from_env({}).brand_path == EXAMPLE
    assert "config/brand.yaml" in (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()


@pytest.mark.parametrize(
    ("host", "example"),
    [
        ("api.vuln.example.org", True),
        ("example.com", True),
        ("a.b.example.net", True),
        ("feed.test", True),
        ("x.invalid", True),
        ("localhost", True),
        ("portal.instancia-ficticia.dev", False),
        ("example.org.instancia-ficticia.dev", False),
        ("notexample.org", False),
    ],
)
def test_example_hosts(host, example):
    assert is_example_host(host) is example
    assert brand_mod._is_example_host(host) is example


def test_generator_and_config_share_reserved_names():
    assert brand_mod._EXAMPLE_LABEL == config_mod.EXAMPLE_LABEL
    assert brand_mod._EXAMPLE_LABEL_TLDS == config_mod.EXAMPLE_LABEL_TLDS
    assert brand_mod._EXAMPLE_TLDS == config_mod.EXAMPLE_TLDS


# -- la marca real -------------------------------------------------------------------------------


def test_real_brand_loads_in_production(tmp_path):
    d = _config_dir(tmp_path)
    cfg = _settings(d, **AZURE, VS_BRAND="brand.yaml").feed_config()
    assert cfg.api_base == ORIGIN
    assert cfg.key_id is None  # el kid sale de la clave
    assert cfg.legacy_key_ids == (LEGACY,)
    doc = yaml.safe_load((d / "brand.yaml").read_text(encoding="utf-8"))
    host = ORIGIN.removeprefix("https://")
    assert doc["hosts"] == {"front": host, "api": host}  # portal y API en el mismo origen
    assert doc["feed"]["issuer"] == ORIGIN
    assert doc["social"]["alert_url_template"] == ORIGIN + "/alertas/{alert_id}"
    assert "key_id" not in doc["feed"]


def test_alert_path_is_the_portal_route():
    routes = (ROOT / "web" / "src" / "routes.ts").read_text(encoding="utf-8")
    m = re.search(r'^\s*detail:\s*"([^"]+)"', routes, re.MULTILINE)
    assert m, "PATHS.detail no encontrado en web/src/routes.ts"
    assert m.group(1) + "/{alert_id}" == brand_mod.ALERT_PATH_TEMPLATE


@pytest.mark.parametrize(
    "origin",
    [
        "http://portal.instancia-ficticia.dev",
        "https://portal.instancia-ficticia.dev/v1",
        "https://portal.instancia-ficticia.dev/?a=1",
        "https://portal.instancia-ficticia.dev:8443",
        "https://user@portal.instancia-ficticia.dev",
        "https://vuln.example.org",
        "https://api.vuln.example.org",
        "https://feed.test",
        "",
    ],
)
def test_generator_rejects_non_real_origins(origin):
    with pytest.raises(brand_mod.BrandError):
        brand_mod.build_brand(origin)


def test_generator_rejects_bad_legacy_kids():
    for kids in (["a", "a"], [""], [" "]):
        with pytest.raises(brand_mod.BrandError):
            brand_mod.build_brand(ORIGIN, kids)


def test_generator_runs_isolated_with_the_stdlib(tmp_path):
    out = tmp_path / "brand.yaml"
    ok = subprocess.run(  # noqa: S603 - intérprete y script del propio repo
        [sys.executable, "-I", str(ROOT / "src" / "vs" / "feed" / "brand.py"),
         "--origin", ORIGIN + "/", "--legacy-kid", LEGACY, "--out", str(out)],
        capture_output=True, text=True, check=False,
    )  # fmt: skip
    assert ok.returncode == 0, ok.stderr
    assert parse_feed_config(yaml.safe_load(out.read_text(encoding="utf-8"))).api_base == ORIGIN
    bad = subprocess.run(  # noqa: S603
        [sys.executable, "-I", str(ROOT / "src" / "vs" / "feed" / "brand.py"),
         "--origin", "https://secreto.example.org", "--out", str(tmp_path / "x.yaml")],
        capture_output=True, text=True, check=False,
    )  # fmt: skip
    assert bad.returncode == 2
    assert "secreto" not in bad.stderr + bad.stdout  # el origen viene de un secreto: no se imprime
    assert not (tmp_path / "x.yaml").exists()


def test_feed_config_legacy_kids_validation():
    with pytest.raises(FeedConfigError):
        FeedConfig(api_base=ORIGIN, key_id=None, legacy_key_ids=("a", "a"))
    with pytest.raises(FeedConfigError):
        FeedConfig(api_base=ORIGIN, key_id="a", legacy_key_ids=("a",))
    with pytest.raises(FeedConfigError):
        parse_feed_config({"feed": {"issuer": ORIGIN, "legacy_key_ids": "a"}})
    assert parse_feed_config({"feed": {"issuer": ORIGIN}}).key_id is None


# -- kid = huella ----------------------------------------------------------------------------------


def test_signer_without_kid_uses_the_thumbprint():
    signer = LocalDevSigner.generate()
    assert signer.kid == jwk_thumbprint(signer.public_jwk())
    assert signer.public_jwk()["kid"] == signer.kid
    assert LocalDevSigner.generate("etiqueta").kid == "etiqueta"  # pruebas y desarrollo


def test_settings_signer_with_real_brand_signs_with_the_thumbprint(tmp_path):
    d = _config_dir(tmp_path)
    settings = _settings(d, VS_BRAND="brand.yaml", VS_SIGNING_KEY=str(tmp_path / "k.pem"))
    cfg = settings.feed_config()
    signer = settings.signer(cfg)
    thumb = jwk_thumbprint(signer.public_jwk())
    assert signer.kid == thumb
    doc = b'{"id":"VS-CVE-2099-0001"}'
    pinned = [thumb]
    keys = {"keys": [signer.public_jwk()]}
    assert verify_detached(sign_detached(doc, signer), doc, keys, pinned) == thumb


def test_alias_never_signs():
    alias = KidAlias(LocalDevSigner.generate(), LEGACY)
    assert alias.public_jwk()["kid"] == LEGACY
    with pytest.raises(SigningUnavailable):
        alias.sign(b"x")


# -- compatibilidad: lo ya sellado no cambia -------------------------------------------------------


def _rekeyed(pub):
    """El mismo publicador tras VS-BRAND-1: misma clave, kid derivado y el anterior como alias."""
    pub.signer = LocalDevSigner(pub.signer._key)  # la clave de Key Vault no cambia
    pub.config = FeedConfig(api_base=CONFIG.api_base, key_id=None, legacy_key_ids=(CONFIG.key_id,))
    return pub


def _kid(jws: str) -> str:
    head = jws.split(".")[0]
    return json.loads(base64.urlsafe_b64decode(head + "=" * (-len(head) % 4)))["kid"]


def test_sealed_hours_keep_their_kid_and_bytes():
    _, pub = run_day()  # como producción antes: la clave real con el kid de ejemplo
    before = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    rows = [row for _d, _j, row, _e in before]
    sealed = [(d, j) for d, j, _r, _e in before if "/changes/" in d.path]
    assert sealed
    pub = _rekeyed(pub)
    thumb = pub.signer.kid
    assert thumb == jwk_thumbprint(pub.signer.public_jwk()) != CONFIG.key_id

    # El job no vuelve a firmar nada de lo que ya tiene firma de los mismos bytes.
    already = {r.path: r.sha256 for r in rows}
    again = presign(pub, signable_documents(pub, pub.published_records(), NOW), already)
    assert not [d.path for d, _j, _r, _e in again if "/changes/" in d.path]

    pub.load_signatures(rows)
    keys_doc = pub.keys()
    keys = json.loads(keys_doc.body)
    assert [k["kid"] for k in keys["keys"]] == [thumb, CONFIG.key_id]  # la activa, la primera
    assert {jwk_thumbprint(k) for k in keys["keys"]} == {thumb}  # una sola clave
    for doc, jws in sealed:
        feed, hour = doc.path.split("/")[3], doc.path.rsplit("/", 1)[1].removesuffix(".json")
        now_doc = pub.sealed_page(feed, hour, NOW)
        assert now_doc.body == doc.body, doc.path
        served = pub.signature(now_doc).body
        assert served == jws.body, doc.path  # mismo .jws, mismo kid
        assert _kid(served.decode()) == CONFIG.key_id
        assert verify_detached(served.decode(), doc.body, keys, [thumb]) == CONFIG.key_id

    # Lo nuevo sale con el kid derivado y verifica con la misma huella fijada.
    head = pub.changes_head("all", None, NOW)
    new = pub.signature(head).body.decode()
    assert _kid(new) == thumb
    assert verify_detached(new, head.body, keys, [thumb]) == thumb
    # El JWKS guardado para la API cambia (lleva la entrada nueva).
    row = keys_row(pub, {**already, KEYS_PATH: "0" * 64})
    assert row is not None and row[0].body == keys_doc.body


def _py(*args) -> subprocess.CompletedProcess:
    return subprocess.run(  # noqa: S603 - intérprete y script del propio repo
        [sys.executable, str(VERIFY / "verify.py"), *map(str, args)],
        capture_output=True,
        text=True,
        check=False,
    )


def test_examples_verify_with_the_pinned_thumbprint(tmp_path):
    _, pub = run_day()
    before = presign(pub, signable_documents(pub, pub.published_records(), NOW), {})
    old_doc, old_jws = next((d, j) for d, j, _r, _e in before if "/changes/" in d.path)
    pub = _rekeyed(pub)
    thumb = pub.signer.kid
    head = pub.changes_head("all", None, NOW)
    files = {
        "keys.json": pub.keys().body,
        "old.json": old_doc.body,
        "old.json.jws": old_jws.body,
        "new.json": head.body,
        "new.json.jws": pub.signature(head).body,
    }
    for name, body in files.items():
        (tmp_path / name).write_bytes(body)
    listed = _py("--list-thumbprints", tmp_path / "keys.json")
    assert listed.returncode == 0
    assert listed.stdout.splitlines() == [f"{thumb}\t{thumb}", f"{CONFIG.key_id}\t{thumb}"]
    for name, kid in (("old", CONFIG.key_id), ("new", thumb)):
        ok = _py("--expected-thumbprint", thumb, tmp_path / f"{name}.json",
                 tmp_path / f"{name}.json.jws", tmp_path / "keys.json")  # fmt: skip
        assert ok.returncode == 0, ok.stdout + ok.stderr
        assert f"kid={kid}" in ok.stdout
        other = _py("--expected-thumbprint", "A" * 43, tmp_path / f"{name}.json",
                    tmp_path / f"{name}.json.jws", tmp_path / "keys.json")  # fmt: skip
        assert other.returncode != 0


def test_keys_md_lists_the_production_key_before_signing_with_its_new_kid():
    text = (ROOT / "docs" / "feed" / "keys.md").read_text(encoding="utf-8")
    assert "Aún no hay clave de producción" not in text
    prod = "0uhk8W3A5X3lIqBYKbN7ZnCk112KeW5J8bDysUtwTRY"
    lines = text.splitlines()
    current = [x for x in lines if x.startswith(f"| `{prod}` | `{prod}` |")]  # kid = huella
    alias = [x for x in lines if x.startswith(f"| `{LEGACY}` (alias) | `{prod}` |")]
    assert len(current) == 1 and len(alias) == 1
    assert all("Vigente" in x for x in current + alias)
