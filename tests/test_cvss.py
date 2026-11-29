"""Puntuación base CVSS (`vs.feed.cvss`): vectores de referencia y propiedades.

`tests/fixtures/cvss/vectors.json` es también el test cruzado del front: el mismo fichero tiene que
dar las mismas puntuaciones con su cálculo (VS-FRONT-5).
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from vs.feed import cvss

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "cvss" / "vectors.json").read_text("utf-8"))


@pytest.mark.parametrize("case", FIXTURE["vectors"], ids=lambda c: c["vector"])
def test_reference_vectors(case):
    assert cvss.base_score(case["vector"]) == (case["version"], case["score"])


@pytest.mark.parametrize("vector", FIXTURE["invalid"])
def test_invalid_vectors_are_none_never_zero(vector):
    ver, score = cvss.base_score(vector)
    assert score is None
    assert ver in (*cvss.VERSIONS, None)


@pytest.mark.parametrize("value", [None, "", 0, "CVSS:9.9/AV:N", "x" * 400, ["AV:N"]])
def test_not_a_vector(value):
    assert cvss.base_score(value) == (None, None)


def test_published_fixture_scores_match():
    """Todo par (vectorString, baseScore) publicado en los fixtures da la misma puntuación."""
    pairs = set()

    def walk(node):
        if isinstance(node, dict):
            vec, score = node.get("vectorString"), node.get("baseScore")
            if isinstance(vec, str) and isinstance(score, int | float):
                pairs.add((vec, float(score)))
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    for path in (ROOT / "tests" / "fixtures").rglob("*.json"):
        walk(json.loads(path.read_text(encoding="utf-8")))
    assert len(pairs) >= 5
    for vec, score in sorted(pairs):
        assert cvss.base_score(vec)[1] == score, vec


# Valores copiados a mano de `cvss_lookup.js` de FIRST (cvss-v4-calculator, commit c5b0d409ae9f).
# No se leen de `cvss._LOOKUP`: si alguien cambia la tabla local, este test lo detecta.
FIRST_TABLE = {
    "000000": 10.0,
    "000200": 9.3,
    "001100": 9.3,
    "000021": 9.2,
    "100000": 9.8,
    "111111": 5.7,
    "202221": 0.4,
    "212221": 0.1,
}

_EQ1 = {"0": "AV:N/PR:N/UI:N", "1": "AV:A/PR:N/UI:N", "2": "AV:P/PR:N/UI:N"}
_EQ2 = {"0": "AC:L/AT:N", "1": "AC:H/AT:N"}
_EQ3 = {"0": "VC:H/VI:H/VA:H", "1": "VC:L/VI:H/VA:H", "2": "VC:L/VI:L/VA:L"}
_EQ4 = {"0": "SC:H/SI:H/SA:H/MSI:S/MSA:S", "1": "SC:H/SI:H/SA:H", "2": "SC:L/SI:L/SA:L"}
_EQ5 = {"0": "E:A", "1": "E:P", "2": "E:U"}


def _max_vector(macro: str) -> dict[str, str]:
    """Vector en el máximo de `macro` (`max_composed.js`); eq6 = 1 baja requisitos a M."""
    a, b, c, d, e, f = macro
    parts = [_EQ1[a], _EQ2[b], _EQ3[c], _EQ4[d], _EQ5[e]]
    if f == "1" and c == "0":
        parts.append("CR:M/IR:M/AR:M")
    elif f == "1" and c == "1":
        parts.append("CR:H/IR:M/AR:M")
    return dict(p.split(":") for p in "/".join(parts).split("/"))


def test_macrovector_maxima_are_the_first_table():
    """El máximo de cada macrovector puntúa lo que dice la tabla de FIRST, escrita a mano."""
    for macro, expected in FIRST_TABLE.items():
        sel = _max_vector(macro)
        assert cvss._macro_vector(sel) == macro
        assert cvss._v4_score(sel) == expected, macro


def test_local_lookup_matches_first_samples():
    assert {k: float(cvss._LOOKUP[k]) for k in FIRST_TABLE} == FIRST_TABLE


V4_BASE_VECTOR = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"


@pytest.mark.parametrize(
    "suffix",
    ["", "/E:U", "/MAV:P", "/E:P/CR:L/IR:L/AR:L", "/MVC:N/MVI:N/MVA:N/MSI:S", "/S:P/AU:Y/U:Red"],
)
def test_v4_score_is_base_only(suffix):
    """`cvss_score` es la base (CVSS-B): amenaza, entorno y suplementarias no lo mueven."""
    assert cvss.base_score(V4_BASE_VECTOR + suffix) == ("4.0", 9.3)


def test_v4_threat_and_environment_do_change_the_full_score():
    """Control: el algoritmo completo sí cambia con E y M*; el descarte lo hace `_v4`."""
    base = dict(p.split(":") for p in V4_BASE_VECTOR[9:].split("/"))
    assert cvss._v4_score(base) == 9.3
    assert cvss._v4_score({**base, "E": "U"}) < 9.3
    assert cvss._v4_score({**base, "MAV": "P"}) < 9.3


def test_v4_invalid_extra_metric_still_rejects():
    assert cvss.base_score(V4_BASE_VECTOR + "/E:Z") == ("4.0", None)
    assert cvss.base_score(V4_BASE_VECTOR + "/XX:Y") == ("4.0", None)


@pytest.mark.parametrize("ver,base", [("3.1", 9.8), ("3.0", 9.8)])
@pytest.mark.parametrize(
    "suffix",
    ["", "/E:U/RL:O/RC:U", "/CR:L/IR:L/AR:L", "/MAV:P/MAC:H/MPR:H/MUI:R/MS:U/MC:N/MI:N/MA:N"],
)
def test_v3_score_ignores_temporal_and_environmental(ver, base, suffix):
    vector = f"CVSS:{ver}/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H{suffix}"
    assert cvss.base_score(vector) == (ver, base)


V4_METRICS = {k: v for k, v in cvss._V4_VALUES.items() if k in cvss._V4_BASE}


@settings(max_examples=300, deadline=None)
@given(st.fixed_dictionaries({k: st.sampled_from(v) for k, v in V4_METRICS.items()}))
def test_v4_score_is_bounded_and_one_decimal(metrics):
    vector = "CVSS:4.0/" + "/".join(f"{k}:{metrics[k]}" for k in cvss._V4_BASE)
    ver, score = cvss.base_score(vector)
    assert ver == "4.0" and score is not None
    assert 0 <= score <= 10 and round(score, 1) == score


V3_METRICS = {"AV": "NALP", "AC": "LH", "PR": "NLH", "UI": "NR", "S": "UC", "C": "HLN",
              "I": "HLN", "A": "HLN"}  # fmt: skip


@settings(max_examples=300, deadline=None)
@given(
    st.fixed_dictionaries({k: st.sampled_from(list(v)) for k, v in V3_METRICS.items()}),
    st.sampled_from(["3.0", "3.1"]),
)
def test_v3_score_is_bounded_and_zero_only_without_impact(metrics, ver):
    vector = f"CVSS:{ver}/" + "/".join(f"{k}:{v}" for k, v in metrics.items())
    got_ver, score = cvss.base_score(vector)
    assert got_ver == ver and score is not None and 0 <= score <= 10
    no_impact = metrics["C"] == metrics["I"] == metrics["A"] == "N"
    assert (score == 0) == no_impact
