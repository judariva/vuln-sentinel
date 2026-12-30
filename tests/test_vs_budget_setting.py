"""Presupuesto de tiempo de una ejecución de la ingesta (`VS_INGEST_BUDGET_SECONDS`).

Sin la variable, 240 s. Un valor que no sea un entero positivo para el arranque con error de
configuración (código 2), nunca con un valor inventado.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from vs.jobs import settings as settings_mod
from vs.jobs.settings import DEFAULT_INGEST_BUDGET_SECONDS, Settings, SettingsError

ROOT = Path(__file__).resolve().parents[1]

BASE_ENV = {
    "VS_DATABASE_URL": "postgresql://u:p@127.0.0.1:1/nada",
    "VS_CONFIG_DIR": str(ROOT / "config"),
    "VS_BRAND": str(ROOT / "config" / "brand.example.yaml"),
    "VS_SIGNING_KEY": str(Path(".cache") / "signing" / "dev-es256.pem"),
}


def env(**extra: str) -> dict[str, str]:
    return {**BASE_ENV, **extra}


# -- ausencia y valor explícito ---------------------------------------------------------------


def test_absent_setting_is_240_by_default():
    s = Settings.from_env(env())
    assert s.ingest_budget_seconds == 240
    assert DEFAULT_INGEST_BUDGET_SECONDS == 240


def test_absent_setting_with_empty_and_blank_values_is_240():
    assert Settings.from_env(env(VS_INGEST_BUDGET_SECONDS="")).ingest_budget_seconds == 240
    assert Settings.from_env(env(VS_INGEST_BUDGET_SECONDS="   ")).ingest_budget_seconds == 240


@pytest.mark.parametrize(("raw", "expected"), [("1", 1), ("240", 240), (" 90 ", 90), ("300", 300)])
def test_explicit_value_is_used(raw, expected):
    s = Settings.from_env(env(VS_INGEST_BUDGET_SECONDS=raw))
    assert s.ingest_budget_seconds == expected
    assert isinstance(s.ingest_budget_seconds, int)


def test_setting_does_not_change_the_rest_of_the_configuration():
    """El ajuste es aditivo: llamar a `from_env` como siempre sigue funcionando igual."""
    plain = Settings.from_env(env())
    tuned = Settings.from_env(env(VS_INGEST_BUDGET_SECONDS="120"))
    assert tuned.database_url == plain.database_url
    assert tuned.config_dir == plain.config_dir
    assert tuned.brand_path == plain.brand_path
    assert tuned.connectors == plain.connectors
    assert tuned.agent_enabled == plain.agent_enabled


def test_direct_construction_without_the_field_keeps_working(tmp_path):
    """Quien construye `Settings` a mano (pruebas, herramientas) no tiene que tocar nada."""
    s = Settings(
        database_url=None,
        config_dir=ROOT / "config",
        instance_path=ROOT / "config" / "instance.public.yaml",
        brand_path=ROOT / "config" / "brand.example.yaml",
        signing_key=tmp_path / "signing" / "dev.pem",
        feed_dir=tmp_path / "feed",
        web_dist=None,
        connectors=None,
        agent_enabled=False,
    )
    assert s.ingest_budget_seconds == 240


# -- valores no válidos -----------------------------------------------------------------------


@pytest.mark.parametrize("raw", ["0", "00", " 0 ", "-1", "-240", "a", "240s", "2.5", "1e3", "0x10"])
def test_invalid_values_raise_a_configuration_error(raw):
    with pytest.raises(SettingsError):
        Settings.from_env(env(VS_INGEST_BUDGET_SECONDS=raw))


def test_error_message_names_the_variable_and_never_silently_defaults():
    with pytest.raises(SettingsError) as exc:
        Settings.from_env(env(VS_INGEST_BUDGET_SECONDS="cero"))
    assert "VS_INGEST_BUDGET_SECONDS" in str(exc.value)


def test_invalid_value_stops_the_job_with_exit_code_2(capsys):
    """Lo que ve el operador: código 2 y `config_error`, sin ejecutar el job."""

    def job(_settings: Settings) -> int:
        raise AssertionError("el job no debería arrancar con una configuración no válida")

    code = settings_mod.run_main(job, env=env(VS_INGEST_BUDGET_SECONDS="-5"))
    assert code == 2
    assert "config_error" in capsys.readouterr().out


def test_a_valid_budget_reaches_the_job(capsys):
    seen: list[int] = []

    def job(settings: Settings) -> int:
        seen.append(settings.ingest_budget_seconds)
        return 0

    assert settings_mod.run_main(job, env=env(VS_INGEST_BUDGET_SECONDS="300")) == 0
    assert seen == [300]
