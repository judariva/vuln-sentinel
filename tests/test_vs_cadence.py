"""Cadencia declarada por cada conector (VS 1a).

Cada conector dice cada cuánto merece la pena volver a leerlo. La decisión de si hay que
reintentar (última ejecución fallida, carga inicial sin terminar, presupuesto) no vive aquí: el
módulo solo declara el intervalo. Sin red: solo se consultan las clases registradas.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from vs.instance import load_instance
from vs.sources import BUILTIN, cisa_kev, cvelistv5, epss
from vs.sources.base import DAILY_CADENCES, DEFAULT_CADENCE, REGISTRY, Connector

ROOT = Path(__file__).resolve().parents[1]
CINCO_MINUTOS = timedelta(minutes=5)
UN_DIA = timedelta(days=1)


class _Sonda(Connector):
    """Conector mínimo para mirar lo que hereda quien no declara nada."""

    name = "sonda"
    license_class = "open"
    licensee = None

    def fetch(self):  # pragma: no cover - no se ejecuta
        return []

    def normalize(self, raw):  # pragma: no cover - no se ejecuta
        return []


class _SondaDiaria(_Sonda):
    name = "sonda_diaria"
    cadence = UN_DIA


class _SondaSinNombreConocido(_Sonda):
    name = "otra_fuente"


# -- lo que declara la base ----------------------------------------------------------------------


def test_la_base_declara_la_cadencia_como_propiedad_heredable_de_cinco_minutos():
    assert DEFAULT_CADENCE == CINCO_MINUTOS
    assert Connector.cadence is None  # sin valor: cada nombre decide por defecto
    assert _Sonda().cadencia() == CINCO_MINUTOS


def test_una_subclase_puede_sobrescribir_la_cadencia():
    assert _SondaDiaria().cadencia() == UN_DIA
    assert issubclass(_SondaDiaria, Connector)


def test_la_cadencia_no_depende_de_la_configuracion_de_la_instancia():
    conn = _Sonda({"freshness_hours": 999, "cadence_days": 7})
    assert conn.cadencia() == CINCO_MINUTOS


# -- lo que declaran los conectores activos ------------------------------------------------------


@pytest.mark.parametrize("nombre", BUILTIN)
def test_todo_conector_activo_declara_una_cadencia_positiva(nombre):
    conn = REGISTRY.get(nombre)(_config_para(nombre))
    assert isinstance(conn.cadencia(), timedelta)
    assert conn.cadencia() > timedelta(0)


def _config_para(nombre: str) -> dict[str, str]:
    """Lo mínimo para instanciar cada conector (tokens por variable de entorno, nunca aquí)."""
    inst = load_instance(ROOT / "config" / "instance.public.yaml")
    for spec in inst.connectors:
        if spec.name == nombre:
            return dict(spec.config)
    raise AssertionError(f"{nombre} no está activo en la instancia pública")


@pytest.mark.parametrize("nombre", ["cvelistv5", "cisa_kev"])
def test_las_fuentes_que_avisan_en_minutos_conservan_los_cinco_minutos(nombre):
    conn = REGISTRY.get(nombre)({})
    assert conn.cadencia() == CINCO_MINUTOS


def test_epss_se_lee_una_vez_al_dia():
    conn = epss.EpssConnector({})
    assert conn.cadencia() == UN_DIA


def test_las_demas_fuentes_conocidas_heredan_los_cinco_minutos():
    for nombre in ("ghsa", "osv", "metasploit", "exploitdb", "nomisec", "github_search"):
        conn = REGISTRY.get(nombre)({})
        assert conn.cadencia() == CINCO_MINUTOS, nombre


def test_la_cadencia_diaria_por_nombre_esta_en_la_base():
    assert DAILY_CADENCES == {"epss": UN_DIA}
    # La clase no la declara a mano: se resuelve por el nombre del conector.
    assert epss.EpssConnector.cadence is None
    assert _SondaSinNombreConocido().cadencia() == CINCO_MINUTOS


# -- separación entre cadencia y umbral de frescura, con reloj fijo ------------------------------


class RelojFijo:
    """Reloj del ejecutor: hora inyectada, nunca la del sistema."""

    def __init__(self, ahora: datetime) -> None:
        self.ahora = ahora

    def __call__(self) -> datetime:
        return self.ahora


def _toca(cadencia: timedelta, desde: datetime, ahora: datetime) -> bool:
    """Regla del ejecutor (no del conector): leer si lo último correcto ya quedó atrás."""
    return ahora - desde >= cadencia


def test_el_reloj_fijo_decide_la_cadencia_sin_hora_real():
    ahora = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
    reloj = RelojFijo(ahora)
    ultima_ok = ahora - timedelta(minutes=4)
    cadencia_kev = cisa_kev.CisaKevConnector({}).cadencia()
    cadencia_epss = epss.EpssConnector({}).cadencia()

    assert reloj() == ahora
    assert not _toca(cadencia_kev, ultima_ok, reloj())
    assert not _toca(cadencia_epss, ultima_ok, reloj())
    # Una hora después, KEV toca otra vez y EPSS no: siguen siendo relojes distintos.
    assert _toca(cadencia_kev, ultima_ok, ahora + timedelta(hours=1))
    assert not _toca(cadencia_epss, ultima_ok, ahora + timedelta(hours=1))


def test_cadencia_y_umbral_de_frescura_son_independientes():
    conn = cvelistv5.CveListV5Connector({})
    # La cadencia dice cuándo leer; el umbral, cuándo el dato leído es demasiado viejo.
    assert conn.cadencia() == CINCO_MINUTOS
    assert conn.threshold() == timedelta(hours=2)
    assert conn.cadencia() != conn.threshold()

    kev = cisa_kev.CisaKevConnector({"freshness_hours": 1})
    assert kev.threshold() == timedelta(hours=1)  # lo mueve la instancia
    assert kev.cadencia() == CINCO_MINUTOS  # la cadencia no cambia con ello

    diaria = epss.EpssConnector({"freshness_hours": 1})
    assert diaria.threshold() == timedelta(hours=1)
    assert diaria.cadencia() == UN_DIA


def test_una_cadencia_vencida_no_implica_un_umbral_vencido():
    ahora = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
    conn = epss.EpssConnector({})
    ultima_ok = ahora - conn.cadencia() - timedelta(minutes=5)
    assert _toca(conn.cadencia(), ultima_ok, ahora)  # hay que leerla
    # Pero el umbral de frescura se mide contra la fecha del dato, no contra la última lectura.
    assert conn.threshold() == timedelta(hours=48)
    assert _toca(conn.cadencia(), ahora, ahora) is False
