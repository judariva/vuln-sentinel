"""Puntuación base de un vector CVSS (2.0, 3.0, 3.1 y 4.0). Pura y determinista.

Solo **expone** un dato: el nivel de vuln-sentinel nunca sale de aquí (se filtra por peligro, no
por CVSS). Lo usa el documento del día (`vs.feed.today`, campo `cvss_score`).

- Un vector que falta o no se puede leer da `None`, nunca 0. Un 0.0 solo sale si el propio vector
  dice que no hay impacto.
- 2.0: ecuación base de la guía de CVSS v2 (redondeo a un decimal, hacia arriba en el medio).
- 3.0 y 3.1: ecuaciones base de la especificación; cada versión con su `Roundup`. Las métricas
  temporales (`E`, `RL`, `RC`) y ambientales (`CR`, `M*`…) del vector no cuentan.
- 4.0: el algoritmo de referencia de FIRST (macrovector, tabla y distancia de severidad), portado
  de https://github.com/FIRSTdotorg/cvss-v4-calculator (commit c5b0d409ae9f, ficheros
  `cvss_score.js`, `cvss_lookup.js`, `max_composed.js` y `max_severity.js`). Mismo orden de
  operaciones en coma flotante y mismo redondeo (`Math.round`) que el original. Se publica solo
  la puntuación base (CVSS-B): `E`, `CR/IR/AR` y las `M*` se tratan como `X` (sin definir).

Las tablas de CVSS 4.0 son:

    Copyright (c) 2023 FIRST.ORG, Inc., Red Hat, and contributors
    SPDX-License-Identifier: BSD-2-Clause

Redistribution and use in source and binary forms, with or without modification, are permitted
provided that the following conditions are met: 1. Redistributions of source code must retain the
above copyright notice, this list of conditions and the following disclaimer. 2. Redistributions in
binary form must reproduce the above copyright notice, this list of conditions and the following
disclaimer in the documentation and/or other materials provided with the distribution.
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF
THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

VERSIONS = ("2.0", "3.0", "3.1", "4.0")
MAX_VECTOR_LEN = 300


def version(vector: object) -> str | None:
    """Versión del vector por su prefijo (como `vs.feed.osv.osv_severity`), o None."""
    if not isinstance(vector, str) or not vector or len(vector) > MAX_VECTOR_LEN:
        return None
    for v in ("4.0", "3.1", "3.0"):
        if vector.startswith(f"CVSS:{v}/"):
            return v
    if vector.startswith(("AV:", "(AV:", "CVSS:2.0/")):
        return "2.0"
    return None


def _metrics(body: str) -> dict[str, str] | None:
    out: dict[str, str] = {}
    for part in body.strip("()").split("/"):
        key, sep, value = part.partition(":")
        if not sep or not key or not value or key in out:
            return None
        out[key] = value
    return out


def base_score(vector: object) -> tuple[str | None, float | None]:
    """(versión, puntuación) del vector. (None, None) si no es un vector CVSS conocido."""
    ver = version(vector)
    if ver is None or not isinstance(vector, str):
        return None, None
    body = vector.split("/", 1)[1] if vector.startswith("CVSS:") else vector
    metrics = _metrics(body)
    if metrics is None:
        return ver, None
    if ver == "2.0":
        return ver, _v2(metrics)
    if ver in ("3.0", "3.1"):
        return ver, _v3(metrics, ver)
    return ver, _v4(metrics)


# -- 2.0 ---------------------------------------------------------------------------------------

_V2 = {
    "AV": {"L": 0.395, "A": 0.646, "N": 1.0},
    "AC": {"H": 0.35, "M": 0.61, "L": 0.71},
    "Au": {"M": 0.45, "S": 0.56, "N": 0.704},
    "C": {"N": 0.0, "P": 0.275, "C": 0.660},
    "I": {"N": 0.0, "P": 0.275, "C": 0.660},
    "A": {"N": 0.0, "P": 0.275, "C": 0.660},
}


def _round1(x: float) -> float:
    """Un decimal, el medio hacia arriba (como `Math.round` de JavaScript)."""
    return math.floor(x * 10 + 0.5) / 10


def _v2(m: Mapping[str, str]) -> float | None:
    try:
        w = {k: _V2[k][m[k]] for k in _V2}
    except KeyError:
        return None
    impact = 10.41 * (1 - (1 - w["C"]) * (1 - w["I"]) * (1 - w["A"]))
    exploitability = 20 * w["AV"] * w["AC"] * w["Au"]
    f = 0.0 if impact == 0 else 1.176
    return _round1(((0.6 * impact) + (0.4 * exploitability) - 1.5) * f)


# -- 3.0 y 3.1 ---------------------------------------------------------------------------------

_V3 = {
    "AV": {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2},
    "AC": {"L": 0.77, "H": 0.44},
    "UI": {"N": 0.85, "R": 0.62},
    "C": {"H": 0.56, "L": 0.22, "N": 0.0},
    "I": {"H": 0.56, "L": 0.22, "N": 0.0},
    "A": {"H": 0.56, "L": 0.22, "N": 0.0},
}
_V3_PR = {"U": {"N": 0.85, "L": 0.62, "H": 0.27}, "C": {"N": 0.85, "L": 0.68, "H": 0.5}}


def _roundup_31(x: float) -> float:
    """`Roundup` de CVSS 3.1 (apéndice A): sin error de coma flotante."""
    i = round(x * 100000)
    if i % 10000 == 0:
        return i / 100000.0
    return (math.floor(i / 10000) + 1) / 10.0


def _roundup_30(x: float) -> float:
    return math.ceil(x * 10) / 10


def _v3(m: Mapping[str, str], ver: str) -> float | None:
    scope = m.get("S")
    if scope not in ("U", "C"):
        return None
    try:
        w = {k: _V3[k][m[k]] for k in _V3}
        pr = _V3_PR[scope][m["PR"]]
    except KeyError:
        return None
    roundup = _roundup_31 if ver == "3.1" else _roundup_30
    iss = 1 - ((1 - w["C"]) * (1 - w["I"]) * (1 - w["A"]))
    changed = 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15
    impact = 6.42 * iss if scope == "U" else changed
    exploitability = 8.22 * w["AV"] * w["AC"] * pr * w["UI"]
    if impact <= 0:
        return 0.0
    if scope == "U":
        return roundup(min(impact + exploitability, 10))
    return roundup(min(1.08 * (impact + exploitability), 10))


# -- 4.0 (FIRST, BSD-2-Clause: ver el docstring del módulo) ------------------------------------

_V4_VALUES: Mapping[str, tuple[str, ...]] = {
    "AV": ("N", "A", "L", "P"),
    "AC": ("L", "H"),
    "AT": ("N", "P"),
    "PR": ("N", "L", "H"),
    "UI": ("N", "P", "A"),
    "VC": ("H", "L", "N"),
    "VI": ("H", "L", "N"),
    "VA": ("H", "L", "N"),
    "SC": ("H", "L", "N"),
    "SI": ("H", "L", "N"),
    "SA": ("H", "L", "N"),
    "E": ("X", "A", "P", "U"),
    "CR": ("X", "H", "M", "L"),
    "IR": ("X", "H", "M", "L"),
    "AR": ("X", "H", "M", "L"),
    "MAV": ("X", "N", "A", "L", "P"),
    "MAC": ("X", "L", "H"),
    "MAT": ("X", "N", "P"),
    "MPR": ("X", "N", "L", "H"),
    "MUI": ("X", "N", "P", "A"),
    "MVC": ("X", "H", "L", "N"),
    "MVI": ("X", "H", "L", "N"),
    "MVA": ("X", "H", "L", "N"),
    "MSC": ("X", "H", "L", "N"),
    "MSI": ("X", "S", "H", "L", "N"),
    "MSA": ("X", "S", "H", "L", "N"),
    "S": ("X", "N", "P"),
    "AU": ("X", "N", "Y"),
    "R": ("X", "A", "U", "I"),
    "V": ("X", "D", "C"),
    "RE": ("X", "L", "M", "H"),
    "U": ("X", "Clear", "Green", "Amber", "Red"),
}
_V4_BASE = ("AV", "AC", "AT", "PR", "UI", "VC", "VI", "VA", "SC", "SI", "SA")

# cvss_lookup.js
_LOOKUP: Mapping[str, float] = {
    "000000": 10, "000001": 9.9, "000010": 9.8, "000011": 9.5, "000020": 9.5, "000021": 9.2,
    "000100": 10, "000101": 9.6, "000110": 9.3, "000111": 8.7, "000120": 9.1, "000121": 8.1,
    "000200": 9.3, "000201": 9, "000210": 8.9, "000211": 8, "000220": 8.1, "000221": 6.8,
    "001000": 9.8, "001001": 9.5, "001010": 9.5, "001011": 9.2, "001020": 9, "001021": 8.4,
    "001100": 9.3, "001101": 9.2, "001110": 8.9, "001111": 8.1, "001120": 8.1, "001121": 6.5,
    "001200": 8.8, "001201": 8, "001210": 7.8, "001211": 7, "001220": 6.9, "001221": 4.8,
    "002001": 9.2, "002011": 8.2, "002021": 7.2, "002101": 7.9, "002111": 6.9, "002121": 5,
    "002201": 6.9, "002211": 5.5, "002221": 2.7,
    "010000": 9.9, "010001": 9.7, "010010": 9.5, "010011": 9.2, "010020": 9.2, "010021": 8.5,
    "010100": 9.5, "010101": 9.1, "010110": 9, "010111": 8.3, "010120": 8.4, "010121": 7.1,
    "010200": 9.2, "010201": 8.1, "010210": 8.2, "010211": 7.1, "010220": 7.2, "010221": 5.3,
    "011000": 9.5, "011001": 9.3, "011010": 9.2, "011011": 8.5, "011020": 8.5, "011021": 7.3,
    "011100": 9.2, "011101": 8.2, "011110": 8, "011111": 7.2, "011120": 7, "011121": 5.9,
    "011200": 8.4, "011201": 7, "011210": 7.1, "011211": 5.2, "011220": 5, "011221": 3,
    "012001": 8.6, "012011": 7.5, "012021": 5.2, "012101": 7.1, "012111": 5.2, "012121": 2.9,
    "012201": 6.3, "012211": 2.9, "012221": 1.7,
    "100000": 9.8, "100001": 9.5, "100010": 9.4, "100011": 8.7, "100020": 9.1, "100021": 8.1,
    "100100": 9.4, "100101": 8.9, "100110": 8.6, "100111": 7.4, "100120": 7.7, "100121": 6.4,
    "100200": 8.7, "100201": 7.5, "100210": 7.4, "100211": 6.3, "100220": 6.3, "100221": 4.9,
    "101000": 9.4, "101001": 8.9, "101010": 8.8, "101011": 7.7, "101020": 7.6, "101021": 6.7,
    "101100": 8.6, "101101": 7.6, "101110": 7.4, "101111": 5.8, "101120": 5.9, "101121": 5,
    "101200": 7.2, "101201": 5.7, "101210": 5.7, "101211": 5.2, "101220": 5.2, "101221": 2.5,
    "102001": 8.3, "102011": 7, "102021": 5.4, "102101": 6.5, "102111": 5.8, "102121": 2.6,
    "102201": 5.3, "102211": 2.1, "102221": 1.3,
    "110000": 9.5, "110001": 9, "110010": 8.8, "110011": 7.6, "110020": 7.6, "110021": 7,
    "110100": 9, "110101": 7.7, "110110": 7.5, "110111": 6.2, "110120": 6.1, "110121": 5.3,
    "110200": 7.7, "110201": 6.6, "110210": 6.8, "110211": 5.9, "110220": 5.2, "110221": 3,
    "111000": 8.9, "111001": 7.8, "111010": 7.6, "111011": 6.7, "111020": 6.2, "111021": 5.8,
    "111100": 7.4, "111101": 5.9, "111110": 5.7, "111111": 5.7, "111120": 4.7, "111121": 2.3,
    "111200": 6.1, "111201": 5.2, "111210": 5.7, "111211": 2.9, "111220": 2.4, "111221": 1.6,
    "112001": 7.1, "112011": 5.9, "112021": 3, "112101": 5.8, "112111": 2.6, "112121": 1.5,
    "112201": 2.3, "112211": 1.3, "112221": 0.6,
    "200000": 9.3, "200001": 8.7, "200010": 8.6, "200011": 7.2, "200020": 7.5, "200021": 5.8,
    "200100": 8.6, "200101": 7.4, "200110": 7.4, "200111": 6.1, "200120": 5.6, "200121": 3.4,
    "200200": 7, "200201": 5.4, "200210": 5.2, "200211": 4, "200220": 4, "200221": 2.2,
    "201000": 8.5, "201001": 7.5, "201010": 7.4, "201011": 5.5, "201020": 6.2, "201021": 5.1,
    "201100": 7.2, "201101": 5.7, "201110": 5.5, "201111": 4.1, "201120": 4.6, "201121": 1.9,
    "201200": 5.3, "201201": 3.6, "201210": 3.4, "201211": 1.9, "201220": 1.9, "201221": 0.8,
    "202001": 6.4, "202011": 5.1, "202021": 2, "202101": 4.7, "202111": 2.1, "202121": 1.1,
    "202201": 2.4, "202211": 0.9, "202221": 0.4,
    "210000": 8.8, "210001": 7.5, "210010": 7.3, "210011": 5.3, "210020": 6, "210021": 5,
    "210100": 7.3, "210101": 5.5, "210110": 5.9, "210111": 4, "210120": 4.1, "210121": 2,
    "210200": 5.4, "210201": 4.3, "210210": 4.5, "210211": 2.2, "210220": 2, "210221": 1.1,
    "211000": 7.5, "211001": 5.5, "211010": 5.8, "211011": 4.5, "211020": 4, "211021": 2.1,
    "211100": 6.1, "211101": 5.1, "211110": 4.8, "211111": 1.8, "211120": 2, "211121": 0.9,
    "211200": 4.6, "211201": 1.8, "211210": 1.7, "211211": 0.7, "211220": 0.8, "211221": 0.2,
    "212001": 5.3, "212011": 2.4, "212021": 1.4, "212101": 2.4, "212111": 1.2, "212121": 0.5,
    "212201": 1, "212211": 0.3, "212221": 0.1,
}  # fmt: skip

# max_composed.js
_MAX_COMPOSED: Mapping[str, Mapping] = {
    "eq1": {
        0: ["AV:N/PR:N/UI:N/"],
        1: ["AV:A/PR:N/UI:N/", "AV:N/PR:L/UI:N/", "AV:N/PR:N/UI:P/"],
        2: ["AV:P/PR:N/UI:N/", "AV:A/PR:L/UI:P/"],
    },
    "eq2": {0: ["AC:L/AT:N/"], 1: ["AC:H/AT:N/", "AC:L/AT:P/"]},
    "eq3": {
        0: {
            "0": ["VC:H/VI:H/VA:H/CR:H/IR:H/AR:H/"],
            "1": ["VC:H/VI:H/VA:L/CR:M/IR:M/AR:H/", "VC:H/VI:H/VA:H/CR:M/IR:M/AR:M/"],
        },
        1: {
            "0": ["VC:L/VI:H/VA:H/CR:H/IR:H/AR:H/", "VC:H/VI:L/VA:H/CR:H/IR:H/AR:H/"],
            "1": [
                "VC:L/VI:H/VA:L/CR:H/IR:M/AR:H/",
                "VC:L/VI:H/VA:H/CR:H/IR:M/AR:M/",
                "VC:H/VI:L/VA:H/CR:M/IR:H/AR:M/",
                "VC:H/VI:L/VA:L/CR:M/IR:H/AR:H/",
                "VC:L/VI:L/VA:H/CR:H/IR:H/AR:M/",
            ],
        },
        2: {"1": ["VC:L/VI:L/VA:L/CR:H/IR:H/AR:H/"]},
    },
    "eq4": {0: ["SC:H/SI:S/SA:S/"], 1: ["SC:H/SI:H/SA:H/"], 2: ["SC:L/SI:L/SA:L/"]},
    "eq5": {0: ["E:A/"], 1: ["E:P/"], 2: ["E:U/"]},
}

# max_severity.js
_MAX_SEVERITY: Mapping[str, Mapping] = {
    "eq1": {0: 1, 1: 4, 2: 5},
    "eq2": {0: 1, 1: 2},
    "eq3eq6": {0: {0: 7, 1: 6}, 1: {0: 8, 1: 8}, 2: {1: 10}},
    "eq4": {0: 6, 1: 5, 2: 4},
}

_LEVELS: Mapping[str, Mapping[str, float]] = {
    "AV": {"N": 0.0, "A": 0.1, "L": 0.2, "P": 0.3},
    "PR": {"N": 0.0, "L": 0.1, "H": 0.2},
    "UI": {"N": 0.0, "P": 0.1, "A": 0.2},
    "AC": {"L": 0.0, "H": 0.1},
    "AT": {"N": 0.0, "P": 0.1},
    "VC": {"H": 0.0, "L": 0.1, "N": 0.2},
    "VI": {"H": 0.0, "L": 0.1, "N": 0.2},
    "VA": {"H": 0.0, "L": 0.1, "N": 0.2},
    "SC": {"H": 0.1, "L": 0.2, "N": 0.3},
    "SI": {"S": 0.0, "H": 0.1, "L": 0.2, "N": 0.3},
    "SA": {"S": 0.0, "H": 0.1, "L": 0.2, "N": 0.3},
    "CR": {"H": 0.0, "M": 0.1, "L": 0.2},
    "IR": {"H": 0.0, "M": 0.1, "L": 0.2},
    "AR": {"H": 0.0, "M": 0.1, "L": 0.2},
}
_DISTANCE_ORDER = ("AV", "PR", "UI", "AC", "AT", "VC", "VI", "VA", "SC", "SI", "SA", "CR", "IR",
                   "AR")  # fmt: skip


def _m(sel: Mapping[str, str], metric: str) -> str:
    """`m()` de `cvss_score.js`: valor efectivo (ambientales y valores por defecto)."""
    selected = sel.get(metric, "X")
    if metric == "E" and selected == "X":
        return "A"
    if metric in ("CR", "IR", "AR") and selected == "X":
        return "H"
    modified = sel.get("M" + metric)
    if modified is not None and modified != "X":
        return modified
    return selected


def _macro_vector(sel: Mapping[str, str]) -> str:
    av, pr, ui = _m(sel, "AV"), _m(sel, "PR"), _m(sel, "UI")
    if av == "N" and pr == "N" and ui == "N":
        eq1 = 0
    elif (av == "N" or pr == "N" or ui == "N") and av != "P":
        eq1 = 1
    else:
        eq1 = 2
    eq2 = 0 if _m(sel, "AC") == "L" and _m(sel, "AT") == "N" else 1
    vc, vi, va = _m(sel, "VC"), _m(sel, "VI"), _m(sel, "VA")
    if vc == "H" and vi == "H":
        eq3 = 0
    elif vc == "H" or vi == "H" or va == "H":
        eq3 = 1
    else:
        eq3 = 2
    if _m(sel, "MSI") == "S" or _m(sel, "MSA") == "S":
        eq4 = 0
    elif _m(sel, "SC") == "H" or _m(sel, "SI") == "H" or _m(sel, "SA") == "H":
        eq4 = 1
    else:
        eq4 = 2
    eq5 = {"A": 0, "P": 1, "U": 2}[_m(sel, "E")]
    high = (
        (_m(sel, "CR") == "H" and vc == "H")
        or (_m(sel, "IR") == "H" and vi == "H")
        or (_m(sel, "AR") == "H" and va == "H")
    )
    eq6 = 0 if high else 1
    return f"{eq1}{eq2}{eq3}{eq4}{eq5}{eq6}"


def _parse_max(vector: str) -> dict[str, str]:
    return dict(p.split(":", 1) for p in vector.strip("/").split("/"))


def _v4(raw: Mapping[str, str]) -> float | None:
    """Puntuación **base** (CVSS-B): se valida el vector entero, pero solo puntúan las 11 base.

    Amenaza (`E`), requisitos (`CR/IR/AR`), modificadas (`M*`) y suplementarias se descartan: es
    lo mismo que dejarlas en `X` (sin definir), como hace la calculadora de FIRST para CVSS-B.
    """
    for key, value in raw.items():
        if key not in _V4_VALUES or value not in _V4_VALUES[key]:
            return None
    if any(k not in raw for k in _V4_BASE):
        return None
    return _v4_score({k: raw[k] for k in _V4_BASE})


def _v4_score(sel: Mapping[str, str]) -> float:
    """Algoritmo de FIRST sobre las métricas que reciba (base, amenaza y entorno)."""
    if all(_m(sel, k) == "N" for k in ("VC", "VI", "VA", "SC", "SI", "SA")):
        return 0.0

    macro = _macro_vector(sel)
    value = float(_LOOKUP[macro])
    eq1, eq2, eq3, eq4, eq5, eq6 = (int(c) for c in macro)

    def score(*eqs: int) -> float:
        found = _LOOKUP.get("".join(str(e) for e in eqs))
        return math.nan if found is None else float(found)

    s_eq1 = score(eq1 + 1, eq2, eq3, eq4, eq5, eq6)
    s_eq2 = score(eq1, eq2 + 1, eq3, eq4, eq5, eq6)
    if eq3 == 0 and eq6 == 0:
        left = _LOOKUP.get(f"{eq1}{eq2}{eq3}{eq4}{eq5}{eq6 + 1}")
        right = _LOOKUP.get(f"{eq1}{eq2}{eq3 + 1}{eq4}{eq5}{eq6}")
        # En JavaScript `undefined > x` es falso: gana la derecha salvo que las dos existan.
        pick = left if left is not None and right is not None and left > right else right
        s_eq3eq6 = math.nan if pick is None else float(pick)
    elif eq3 == 1 and eq6 == 1 or eq3 == 0 and eq6 == 1:
        s_eq3eq6 = score(eq1, eq2, eq3 + 1, eq4, eq5, eq6)
    elif eq3 == 1 and eq6 == 0:
        s_eq3eq6 = score(eq1, eq2, eq3, eq4, eq5, eq6 + 1)
    else:
        s_eq3eq6 = score(eq1, eq2, eq3 + 1, eq4, eq5, eq6 + 1)
    s_eq4 = score(eq1, eq2, eq3, eq4 + 1, eq5, eq6)
    s_eq5 = score(eq1, eq2, eq3, eq4, eq5 + 1, eq6)

    mc = _MAX_COMPOSED
    max_vectors = [
        a + b + c + d + e
        for a in mc["eq1"][eq1]
        for b in mc["eq2"][eq2]
        for c in mc["eq3"][eq3][str(eq6)]
        for d in mc["eq4"][eq4]
        for e in mc["eq5"][eq5]
    ]
    dist: dict[str, float] = {}
    for mv in max_vectors:
        top = _parse_max(mv)
        dist = {k: _LEVELS[k][_m(sel, k)] - _LEVELS[k][top[k]] for k in _DISTANCE_ORDER}
        if any(d < 0 for d in dist.values()):
            continue
        break  # basta el primero que se alcanza (como el original)

    d = dist
    cur_eq1 = d["AV"] + d["PR"] + d["UI"]
    cur_eq2 = d["AC"] + d["AT"]
    cur_eq3eq6 = d["VC"] + d["VI"] + d["VA"] + d["CR"] + d["IR"] + d["AR"]
    cur_eq4 = d["SC"] + d["SI"] + d["SA"]

    step = 0.1
    avail_eq1 = value - s_eq1
    avail_eq2 = value - s_eq2
    avail_eq3eq6 = value - s_eq3eq6
    avail_eq4 = value - s_eq4
    avail_eq5 = value - s_eq5

    ms = _MAX_SEVERITY
    max_eq1 = ms["eq1"][eq1] * step
    max_eq2 = ms["eq2"][eq2] * step
    max_eq3eq6 = ms["eq3eq6"][eq3][eq6] * step
    max_eq4 = ms["eq4"][eq4] * step

    n = 0
    norm_eq1 = norm_eq2 = norm_eq3eq6 = norm_eq4 = norm_eq5 = 0.0
    if not math.isnan(avail_eq1):
        n += 1
        norm_eq1 = avail_eq1 * (cur_eq1 / max_eq1)
    if not math.isnan(avail_eq2):
        n += 1
        norm_eq2 = avail_eq2 * (cur_eq2 / max_eq2)
    if not math.isnan(avail_eq3eq6):
        n += 1
        norm_eq3eq6 = avail_eq3eq6 * (cur_eq3eq6 / max_eq3eq6)
    if not math.isnan(avail_eq4):
        n += 1
        norm_eq4 = avail_eq4 * (cur_eq4 / max_eq4)
    if not math.isnan(avail_eq5):
        n += 1
        norm_eq5 = avail_eq5 * 0

    mean = 0.0 if n == 0 else (norm_eq1 + norm_eq2 + norm_eq3eq6 + norm_eq4 + norm_eq5) / n
    value -= mean
    value = min(max(value, 0.0), 10.0)
    return _round1(value)


__all__ = ["VERSIONS", "base_score", "version"]
