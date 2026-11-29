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


def test_macrovector_maxima_are_the_table():
    """El vector máximo de cada macrovector puntúa exactamente lo que dice la tabla de FIRST."""
    eq1 = {"0": "AV:N/PR:N/UI:N", "1": "AV:A/PR:N/UI:N", "2": "AV:P/PR:N/UI:N"}
    eq2 = {"0": "AC:L/AT:N", "1": "AC:H/AT:N"}
    eq3 = {"0": "VC:H/VI:H/VA:H", "1": "VC:L/VI:H/VA:H", "2": "VC:L/VI:L/VA:L"}
    eq4 = {"0": "SC:H/SI:H/SA:H/MSI:S/MSA:S", "1": "SC:H/SI:H/SA:H", "2": "SC:L/SI:L/SA:L"}
    eq5 = {"0": "E:A", "1": "E:P", "2": "E:U"}
    checked = 0
    for macro, expected in cvss._LOOKUP.items():
        a, b, c, d, e, f = macro
        if f == "1" and c != "2":  # eq6 = 1 necesita bajar los requisitos (CR/IR/AR)
            continue
        parts = [eq1[a], eq2[b], eq3[c], eq4[d], eq5[e]]
        if c == "1":
            parts.append("CR:H/IR:H/AR:H")
        vector = "CVSS:4.0/" + "/".join(parts)
        assert cvss._macro_vector(dict(p.split(":") for p in vector[9:].split("/"))) == macro
        assert cvss.base_score(vector)[1] == float(expected), vector
        checked += 1
    assert checked > 50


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
