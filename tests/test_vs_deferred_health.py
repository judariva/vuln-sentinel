"""Aplazamiento frente a fallo en la salud de las fuentes, con reloj inyectado.

Una fuente saltada por cadencia o aplazada no aparece caída ni rompe la racha que ya tenía; una
que falla de verdad, sí. Una fuente que lleva aplazada más que su umbral de frescura se ve, y el
`since` de esa caída es el vencimiento del umbral, no el comienzo del aplazamiento.

Convenio de estos casos: T0 es el instante cero; `run(nombre, m, estado)` sitúa la ejecución a los
`m` minutos de T0 (dura 3 s) y `at(m)` devuelve ese mismo instante. `mapa(inicio, umbral)`
describe un aplazamiento que empieza `inicio` minutos después de T0, con un umbral de frescura de
`umbral` minutos (None = sin umbral).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from vs.feed.osv import ts
from vs.sources.health import Deferred, SourceHealth, source_health, unknown_sources
from vs.sources.run import RunStatus, SourceRunResult

T0 = datetime(2099, 3, 1, 12, 0, tzinfo=UTC)
DURACION = timedelta(seconds=3)


def run(source: str, minutes: float, status: RunStatus) -> SourceRunResult:
    at = T0 + timedelta(minutes=minutes)
    return SourceRunResult(source, at, at + DURACION, status)


def at(minutes: float) -> datetime:
    return T0 + timedelta(minutes=minutes)


def mapa(inicio: float, umbral: float | None, *, source: str = "epss") -> dict:
    """Aplazamiento desde `inicio` minutos, con umbral de frescura de `umbral` minutos."""
    threshold_s = None if umbral is None else umbral * 60
    return {source: {"deferred_since": ts(at(inicio)), "threshold_s": threshold_s}}


def health_of(runs, *, now=None, **kw) -> dict[str, SourceHealth]:
    return {h.source: h for h in source_health(runs, now=now, **kw)}


# -- sin mapa: el comportamiento de siempre --------------------------------------------------------


def test_sin_mapa_no_cambia_nada():
    runs = [run("epss", 0, RunStatus.OK), run("epss", 5, RunStatus.UNKNOWN)]
    ahora = at(10)
    assert source_health(runs, now=ahora) == source_health(runs, now=ahora, deferred=None)
    h = health_of(runs, now=ahora)["epss"]
    assert h.status is RunStatus.UNKNOWN
    assert h.since == at(5)
    assert h.last_ok_at == at(0) + DURACION


def test_mapa_vacio_es_como_no_pasarlo():
    runs = [run("epss", 0, RunStatus.UNKNOWN), run("cvelistv5", 0, RunStatus.OK)]
    assert source_health(runs, now=at(1), deferred={}) == source_health(runs, now=at(1))


def test_inventario_sin_ejecuciones_y_sin_mapa_sigue_siendo_unknown_ahora():
    health = health_of([], now=at(30), expected=["epss"])
    assert health["epss"].status is RunStatus.UNKNOWN
    assert health["epss"].since == at(30)


def test_inventario_sin_mapa_ni_reloj_sigue_fallando():
    with pytest.raises(ValueError):
        source_health([], expected=["epss"])


# -- aplazamiento sin historial -------------------------------------------------------------------


def test_aplazada_sin_historial_no_aparece_caida_mientras_vigente():
    """Sin ejecuciones no hay nada que publicar como caído: se omite, no se inventa una fila."""
    assert health_of([], now=at(30), expected=["epss"], deferred=mapa(0, 60)) == {}


def test_aplazada_sin_historial_sin_umbral_se_omite():
    assert health_of([], now=at(300), expected=["epss"], deferred=mapa(0, None)) == {}


def test_aplazada_sin_historial_con_umbral_vencido_es_unknown_desde_el_vencimiento():
    health = health_of([], now=at(120), expected=["epss"], deferred=mapa(0, 60))
    assert list(health) == ["epss"]
    assert health["epss"].status is RunStatus.UNKNOWN
    assert health["epss"].since == at(60)  # vence a los 60 min; no se cuenta desde el inicio
    assert health["epss"].last_ok_at is None


def test_aplazada_sin_historial_justo_en_el_umbral_todavia_no_se_ve():
    # Límite exacto: en el instante del vencimiento aún está vigente.
    assert health_of([], now=at(60), expected=["epss"], deferred=mapa(0, 60)) == {}
    tarde = at(60) + timedelta(microseconds=1)
    health = health_of([], now=tarde, expected=["epss"], deferred=mapa(0, 60))
    assert health["epss"].status is RunStatus.UNKNOWN
    assert health["epss"].since == at(60)


def test_aplazada_sin_historial_umbral_cero():
    health = health_of([], now=at(10), expected=["epss"], deferred=mapa(0, 0))
    assert health["epss"].since == at(0)


def test_otras_fuentes_del_inventario_siguen_saliendo():
    health = health_of(
        [run("cvelistv5", 0, RunStatus.OK)],
        now=at(1),
        expected=["epss", "cvelistv5"],
        deferred=mapa(0, 60),
    )
    assert list(health) == ["cvelistv5"]
    assert health["cvelistv5"].status is RunStatus.OK


# -- con OK previo: mantiene estado ---------------------------------------------------------------


def test_aplazada_con_ok_vigente_sigue_ok_y_no_rompe_la_racha():
    runs = [run("epss", 0, RunStatus.OK)]
    health = health_of(runs, now=at(30), deferred=mapa(10, 120))["epss"]
    assert health.status is RunStatus.OK
    assert not health.unknown
    assert health.since == at(0)  # la racha, no el aplazamiento
    assert health.last_ok_at == at(0) + DURACION
    assert unknown_sources([health]) == []


def test_aplazada_con_ok_y_umbral_vencido_se_ve_desde_el_vencimiento():
    """El dato está sano pero lleva aplazado más que su umbral: se publica UNKNOWN desde ahí."""
    runs = [run("epss", 0, RunStatus.OK)]
    health = health_of(runs, now=at(180), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(70)  # 10 + 60: el vencimiento, no el inicio del aplazamiento
    assert health.last_ok_at == at(0) + DURACION  # se conserva la última ejecución buena


def test_aplazamiento_vigente_no_caduca_el_ok_por_la_ventana_de_dos_dias():
    runs = [run("epss", 0, RunStatus.OK)]
    ahora = at(60 * 24 * 3)  # 3 días después: el OK queda fuera de la ventana de 2 días
    # El aplazamiento empezó en el minuto 10 y su umbral es de 4 días: sigue vigente a las 72 h,
    # así que la fuente se sigue publicando sana aunque su último OK quede fuera de la ventana.
    vigente = health_of(runs, now=ahora, deferred=mapa(10, 60 * 24 * 4))["epss"]
    assert vigente.status is RunStatus.OK
    assert vigente.since == at(0)
    # Con un umbral de 2 días ya vencido a las 72 h, el dato se ve seco desde el vencimiento.
    tarde = health_of(runs, now=ahora, deferred=mapa(10, 60 * 24 * 2))["epss"]
    assert tarde.status is RunStatus.UNKNOWN
    assert tarde.since == at(10 + 60 * 24 * 2)


# -- conserva fallos reales y rachas --------------------------------------------------------------


def test_fallo_real_previo_al_aplazamiento_se_conserva():
    runs = [run("epss", 0, RunStatus.UNKNOWN), run("epss", 5, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(20), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(0)  # la racha real, no el aplazamiento
    assert [h.source for h in unknown_sources([health])] == ["epss"]


def test_fallo_previo_al_aplazamiento_no_se_retrasa_por_el_vencimiento():
    runs = [run("epss", 0, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(120), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    # La racha empezó en 0 y el umbral vence en 70 (más tarde): manda la racha.
    assert health.since == at(0)


def test_vencimiento_posterior_no_reescribe_una_racha_de_fallo():
    runs = [run("epss", 0, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(200), deferred=mapa(5, 180))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(0)  # el fallo empezó en 0; el vencimiento (185) es posterior


def test_fallo_posterior_al_inicio_del_aplazamiento_conserva_su_racha():
    """Una ejecución real fallida dentro del aplazamiento es un fallo de verdad."""
    runs = [run("epss", 15, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(20), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(15)  # el umbral vence en 70, posterior: manda la racha


def test_umbral_vencido_desde_vencimiento_y_no_desde_el_inicio():
    """El `since` de una fuente que lleva aplazada más que su umbral es el vencimiento."""
    health = health_of([], now=at(90), expected=["epss"], deferred=mapa(0, 30))
    assert health["epss"].since == at(30)
    assert health["epss"].since != at(0)


def test_partial_con_ok_previo_conserva_el_partial_con_aplazamiento_vigente():
    runs = [run("epss", -1, RunStatus.OK), run("epss", 0, RunStatus.PARTIAL)]
    health = health_of(runs, now=at(1), deferred=mapa(-5, 60))["epss"]
    assert health.status is RunStatus.PARTIAL
    assert health.unknown  # partial nunca cuenta como sano
    assert health.since == at(0)  # la racha del partial, no el aplazamiento
    assert health.last_ok_at == at(-1) + DURACION


def test_partial_superado_por_ejecucion_ok_posterior_no_es_caida():
    runs = [run("epss", 0, RunStatus.PARTIAL), run("epss", 5, RunStatus.OK)]
    health = health_of(runs, now=at(6), deferred=mapa(-1, 60))["epss"]
    assert health.status is RunStatus.OK
    assert health.since == at(5)


# -- fallo de más de 2 h y recuperación -----------------------------------------------------------


def test_fallo_de_mas_de_dos_horas_cuenta_aunque_haya_aplazamiento():
    runs = [run("epss", -200, RunStatus.UNKNOWN)]
    ahora = at(0)
    health = health_of(runs, now=ahora, deferred=mapa(-190, 48 * 60))["epss"]
    assert health.unknown
    assert health.since == at(-200)  # la racha del fallo, anterior al aplazamiento
    assert health.since < ahora - timedelta(hours=2)


def test_fallo_de_mas_de_dos_horas_sin_aplazamiento_no_cambia():
    runs = [run("epss", -200, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(0))["epss"]
    assert health.unknown
    assert health.since == at(-200)


def test_recuperacion_tras_aplazamiento_vuelve_a_ok():
    antes = [run("epss", -200, RunStatus.OK)]
    aplazada = health_of(antes, now=at(-100), deferred=mapa(-190, 48 * 60))["epss"]
    assert aplazada.status is RunStatus.OK
    despues = [*antes, run("epss", 0, RunStatus.OK)]
    recuperada = health_of(despues, now=at(1))["epss"]
    assert recuperada.status is RunStatus.OK
    # Ambos OK son la misma racha: `since` es el de la primera, no el de la última.
    assert recuperada.since == at(-200)
    assert recuperada.last_ok_at == at(0) + DURACION
    assert not recuperada.unknown


def test_recuperacion_tras_umbral_vencido_limpia_la_caida():
    runs = [run("epss", -200, RunStatus.UNKNOWN), run("epss", 5, RunStatus.OK)]
    health = health_of(runs, now=at(6), deferred=mapa(-190, 10))["epss"]
    assert health.status is RunStatus.OK
    assert health.since == at(5)
    assert not health.unknown


# -- marca superada por ejecución real ------------------------------------------------------------


def test_marca_anterior_a_la_ultima_ejecucion_se_ignora():
    runs = [run("epss", 0, RunStatus.UNKNOWN)]
    # La marca (en -30) es anterior al último fallo: ya está superada y no se aplica.
    con_marca = health_of(runs, now=at(200), deferred=mapa(-30, 10))["epss"]
    sin_marca = health_of(runs, now=at(200))["epss"]
    assert con_marca == sin_marca
    assert con_marca.status is RunStatus.UNKNOWN
    assert con_marca.since == at(0)


def test_marca_superada_por_ok_posterior_no_cambia_la_salud():
    runs = [run("epss", -30, RunStatus.OK), run("epss", 0, RunStatus.OK)]
    sin = health_of(runs, now=at(10))["epss"]
    con = health_of(runs, now=at(10), deferred=mapa(-1, 120))["epss"]
    assert con == sin
    assert con.status is RunStatus.OK
    assert con.since == at(-30)


def test_marca_posterior_no_reescribe_la_racha_de_un_fallo_real():
    """Un fallo de verdad manda: el vencimiento del aplazamiento no retrasa su `since`."""
    runs = [run("epss", 0, RunStatus.UNKNOWN)]
    health = health_of(runs, now=at(100), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(0)  # la racha real, no el vencimiento (70)


def test_marca_posterior_si_cuenta_cuando_el_dato_estaba_sano():
    """Sin fallo, el aplazamiento vencido fija el `since` en el vencimiento."""
    runs = [run("epss", 0, RunStatus.OK)]
    health = health_of(runs, now=at(100), deferred=mapa(10, 60))["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(70)  # 10 + 60


# -- entradas del mapa ---------------------------------------------------------------------------


def test_acepta_datetime_y_deferred_ademas_de_texto():
    runs = [run("epss", 0, RunStatus.OK)]
    ahora = at(100)
    texto = health_of(runs, now=ahora, deferred=mapa(10, 60))["epss"]
    objeto = health_of(runs, now=ahora, deferred={"epss": Deferred(at(10), timedelta(minutes=60))})[
        "epss"
    ]
    directo = health_of(
        runs, now=ahora, deferred={"epss": {"deferred_since": at(10), "threshold_s": 3600}}
    )["epss"]
    assert texto == objeto == directo
    assert texto.since == at(70)


def test_mapa_sin_threshold_s_equivale_a_null():
    runs = [run("epss", 0, RunStatus.UNKNOWN)]
    ahora = at(1000)
    sin = health_of(runs, now=ahora, deferred={"epss": {"deferred_since": ts(at(10))}})["epss"]
    nulo = health_of(runs, now=ahora, deferred=mapa(10, None))["epss"]
    assert sin == nulo
    assert sin.since == at(0)  # sin umbral no hay vencimiento que adelante el `since`


def test_umbral_fraccionario_en_segundos():
    runs = [run("epss", 0, RunStatus.OK)]
    # La marca empieza después de la última ejecución: no está superada.
    marca = {"epss": {"deferred_since": ts(at(0.1)), "threshold_s": 90}}
    health = health_of(runs, now=at(5), deferred=marca)["epss"]
    assert health.status is RunStatus.UNKNOWN
    assert health.since == at(0.1) + timedelta(seconds=90)


@pytest.mark.parametrize(
    "marca",
    [
        {"deferred_since": "2099-03-01T12:00:00", "threshold_s": 60},  # sin zona
        {"deferred_since": "ayer", "threshold_s": 60},
        {"deferred_since": None, "threshold_s": 60},
        {"threshold_s": 60},
        {"deferred_since": "2099-03-01T12:00:00Z", "threshold_s": "60"},
        {"deferred_since": "2099-03-01T12:00:00Z", "threshold_s": -1},
        {"deferred_since": "2099-03-01T12:00:00Z", "threshold_s": True},
        {"deferred_since": "2099-03-01T12:00:00Z", "threshold_s": float("nan")},
        "epss",  # no es un mapa
    ],
)
def test_marcas_invalidas_fallan(marca):
    with pytest.raises(ValueError):
        source_health([run("epss", 0, RunStatus.OK)], now=at(1), deferred={"epss": marca})


def test_nombre_de_fuente_vacio_en_el_mapa_falla():
    with pytest.raises(ValueError, match="fuente"):
        source_health([], now=at(1), deferred={"": {"deferred_since": ts(at(0))}})


def test_mapa_invalido_falla():
    with pytest.raises(ValueError):
        source_health([], now=at(1), deferred=["epss"])


def test_resultado_ordenado_por_nombre_con_aplazamientos():
    runs = [run("osv", 0, RunStatus.OK), run("cvelistv5", 0, RunStatus.OK)]
    health = source_health(
        runs,
        now=at(10),
        expected=["epss", "osv", "cvelistv5"],
        deferred=mapa(0, 60),
    )
    assert [h.source for h in health] == ["cvelistv5", "osv"]
