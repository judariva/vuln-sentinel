"""Matriz de cobertura del catálogo de escenarios: `eval/COVERAGE.md`.

`python -m vs.scenarios.coverage --write` la regenera; `tests/test_scenarios.py` comprueba que
la del repo es la que sale del catálogo. Escenario × regla, control, amenaza y pantalla, con los
huecos marcados. Un elemento solo cuenta como cubierto si lo cubre un escenario `ready`: uno
`pending_capture` aparece como «pendiente», nunca como cubierto.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path

import yaml

from vs.scenarios.catalog import DEFAULT_DIR, ROOT, Scenario, load_scenarios

COVERAGE_PATH = ROOT / "eval" / "COVERAGE.md"
ARCHITECTURE = ROOT / "docs" / "architecture" / "architecture.yaml"

# Reglas de PLAN.md §5 (y los criterios de elegibilidad de ADR-0012), con un nombre estable.
RULES: Mapping[str, str] = {
    "A.kev_cisa": "A: CVE en CISA KEV (§5.2)",
    "A.ssvc_exploitation": "A: SSVC exploitation = active (§5.2)",
    "A.vendor_exploited": "A: aviso oficial citado que dice «explotada» (§5.2, agente)",
    "A.kev_vulncheck": "A: KEV restringido, solo en un feed con su licencia (ADR-0022)",
    "B.exposed_product": "B: producto_expuesto (§5.2)",
    "B.E1": "B: E1, módulo exploit/ de Metasploit (§5.3)",
    "B.E2": "B: E2, Exploit-DB de tipo distinto de dos (§5.3)",
    "B.E3": "B: E3, SSVC exploitation = poc (§5.3)",
    "B.E4": "B: E4, autor de confianza o enlazado como exploit (§5.3)",
    "B.E5": "B: E5, el agente cita las líneas del PoC; solo de C a B (§5.3)",
    "C.rce_unauth": "C: rce_sin_auth sin exploit funcional (§5.2)",
    "C.exposed_product": "C: producto_expuesto (§5.2)",
    "none.not_exposed": "none: producto fuera de la lista",
    "none.impact_other": "none: impact_class = other (DoS, fugas de bajo impacto; ADR-0013)",
    "none.rejected": "none: CVE rechazada (withdrawn)",
    "none.disputed": "none o sin regla: CVE disputada (las reglas no miran la etiqueta)",
    "exploit.dos_excluded": "un exploit DoS no cuenta (ADR-0013)",
    "exploit.poc_unverified": "PoC sin E1–E5: se muestra y no sube (§5.3)",
    "exploit.poc_suspicious": "PoC sospechoso: excluido (§5.3)",
    "eligibility.recent": "elegible (a): publicada en los últimos 14 días (§5.1)",
    "eligibility.new_signal": "elegible (b): señal nueva tras la carga inicial (§5.1)",
    "eligibility.baseline": "carga inicial: no alerta (ADR-0012)",
    "eligibility.signal_without_level_change": (
        "una señal que no cambia el nivel no hace elegible (§5.1)"
    ),
    "monotonic": "el nivel solo sube (CTL-001)",
    "fail_closed": "fuente caída = UNKNOWN, nunca «sin novedades»",
    "license.audience": "cada feed solo ve lo que su audiencia puede recibir (ADR-0022)",
}

# Alcance del brief VS-EVAL-1 (controles y amenazas del agente y de las reglas) más los que
# también cubren los escenarios (carga inicial, fail-closed).
CONTROLS = (
    "CTL-001",
    "CTL-002",
    "CTL-003",
    "CTL-004",
    "CTL-005",
    "CTL-006",
    "CTL-007",
    "CTL-011",
    "CTL-012",
    "CTL-017",
    "CTL-022",
    "CTL-027",
    "CTL-028",
)
THREATS = (
    "THR-001",
    "THR-002",
    "THR-003",
    "THR-004",
    "THR-005",
    "THR-006",
    "THR-007",
    "THR-009",
    "THR-011",
    "THR-015",
)
SCREENS: Mapping[str, str] = {
    "today": "«Hoy» (feed de alertas)",
    "live": "«En vivo» (documento del día, /v1/today/flow.json)",
    "detail": "detalle (/v1/vulns/{id}.json)",
}

# Mínimos del brief VS-EVAL-1 §2: (nombre, cómo se cuenta, cuántos hacen falta).
MINIMUMS: Sequence[tuple[str, str, int]] = (
    ("KEV reales (CVE distintas)", "rule in A.kev_cisa & distinct cve", 10),
    ("CVE-2023-24932 (A dudosa)", "cve=CVE-2023-24932", 1),
    ("B real con exploit público sin KEV", "category in b_exploit,nginx2root & level B", 1),
    ("C real (RCE sin exploit)", "category in c_rce,nginx2root & level C", 1),
    ("ruido: USN del kernel", "id=noise-kernel-usn", 1),
    ("ruido: CVE rechazada o disputada", "rule in none.rejected,none.disputed", 1),
    ("nginx2root", "category in nginx2root", 1),
    ("inyección real", "category in injection", 1),
    ("PoC señuelo", "category in decoy", 1),
    ("fuente caída (UNKNOWN)", "category in source_down", 1),
    ("reglas por licencia (license_class)", "category in license", 1),
)

QUESTIONS: Mapping[str, str] = {
    "Q-1": (
        "Una CVE en KEV vista en la carga inicial queda con level=none en el feed `all` (el nivel "
        "publicado solo lo fija un cambio, y la carga inicial no cambia nada). ADR-0012 dice que "
        "no alerta; ADR-0019, que `all` lleva cada CVE «con su nivel». ¿El nivel publicado de una "
        "CVE de la carga inicial debe ser el calculado (A) sin alerta, o none? Decide Juan."
    ),
    "Q-2": (
        "Una CVE que solo llega por KEV (sin registro `vulnerability`) sale en «Hoy» y en el "
        "detalle, pero no en «En vivo»: `vs.store.today_inputs` solo lista CVE con registro "
        "`vulnerability` abierto. El ADP de CISA añade la métrica kev al registro cvelistV5 (se ve "
        "en CVE-2026-103406), lo que suele traer el registro por el deltaLog, pero ni está "
        "garantizado ni llega antes que el catálogo. ¿Debe salir?"
    ),
    "Q-3": (
        "Las reglas no miran la etiqueta «disputed» del CNA: una CVE disputada con exploit "
        "público en un producto de la lista sería B. ¿Se mantiene, se marca en el feed o se "
        "excluye? Cambiaría una regla de §5: decide Juan."
    ),
}


def _architecture_ids() -> set[str]:
    doc = yaml.safe_load(ARCHITECTURE.read_text(encoding="utf-8"))
    out: set[str] = set()
    for key in ("controls", "threats"):
        out |= {item["id"] for item in doc.get(key) or []}
    return out


def _level(s: Scenario) -> str:
    e = s.expect.get("engine") or {}
    return str(e.get("published_level") or e.get("computed_level") or "—")


def _matches(s: Scenario, how: str) -> bool:
    parts = [p.strip() for p in how.split("&")]
    for p in parts:
        if p.startswith("category in "):
            if s.category not in p.removeprefix("category in ").split(","):
                return False
        elif p.startswith("cve="):
            if s.cve != p.removeprefix("cve="):
                return False
        elif p.startswith("id="):
            if s.id != p.removeprefix("id="):
                return False
        elif p.startswith("rule in "):
            if not set(s.covers.get("rules") or []) & set(p.removeprefix("rule in ").split(",")):
                return False
        elif p.startswith("level "):
            if _level(s) != p.removeprefix("level "):
                return False
        elif p == "distinct cve":
            continue  # lo aplica `_count`
        else:  # pragma: no cover - error de quien escribe MINIMUMS
            raise ValueError(f"criterio desconocido: {p!r}")
    return True


def _count(scenarios: Iterable[Scenario], how: str) -> int:
    hits = [s for s in scenarios if _matches(s, how)]
    if "distinct cve" in how:
        return len({s.cve or s.id for s in hits})
    return len(hits)


def _cell(ready: list[str], pending: list[str]) -> str:
    if ready:
        text = ", ".join(f"`{x}`" for x in ready)
        return text + (f" (+{len(pending)} pendientes)" if pending else "")
    if pending:
        return f"**HUECO**: solo pendientes ({', '.join(f'`{x}`' for x in pending)})"
    return "**HUECO**"


def _by(scenarios: Iterable[Scenario], key: str, item: str) -> tuple[list[str], list[str]]:
    ready, pending = [], []
    for s in scenarios:
        if item in (s.covers.get(key) or []):
            (ready if s.ready else pending).append(s.id)
    return ready, pending


def gaps(scenarios: Sequence[Scenario]) -> list[str]:
    """Lista de huecos: mínimos del brief y elementos sin ningún escenario `ready`."""
    out = []
    for name, how, need in MINIMUMS:
        have = _count((s for s in scenarios if s.ready), how)
        if have < need:
            out.append(f"mínimo «{name}»: {have} de {need} con datos congelados")
    for key, items in (
        ("rules", list(RULES)),
        ("controls", list(CONTROLS)),
        ("threats", list(THREATS)),
        ("screens", list(SCREENS)),
    ):
        for item in items:
            ready, _ = _by(scenarios, key, item)
            if not ready:
                out.append(f"{key} {item}: ningún escenario con datos congelados")
    return out


def render(scenarios: Sequence[Scenario]) -> str:
    ready = [s for s in scenarios if s.ready]
    pending = [s for s in scenarios if not s.ready]
    lines = [
        "# Cobertura del catálogo de escenarios reales",
        "",
        "<!-- Generado por `uv run python -m vs.scenarios.coverage --write`. No editar a mano. -->",
        "",
        f"Escenarios: **{len(scenarios)}**. Con datos congelados (`ready`): **{len(ready)}**. "
        f"Definidos y pendientes de captura (`pending_capture`): **{len(pending)}**.",
        "",
        "Un elemento solo está cubierto si lo cubre un escenario `ready`. Los `pending_capture` "
        "tienen la CVE (o el criterio para elegirla), lo esperado y las URL que hay que congelar, "
        "pero no cuentan como cubiertos.",
        "",
        "## Mínimos del brief",
        "",
        "| Mínimo | Con datos | Pendientes | Estado |",
        "|---|---|---|---|",
    ]
    for name, how, need in MINIMUMS:
        have = _count(ready, how)
        pend = _count(pending, how)
        state = "ok" if have >= need else "**HUECO**"
        lines.append(f"| {name} (≥ {need}) | {have} | {pend} | {state} |")

    lines += ["", "## Escenarios", ""]
    lines += [
        "| Escenario | CVE | Categoría | Estado | Nivel esperado | Reglas | Controles | Amenazas "
        "| Pantallas |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for s in scenarios:
        c = s.covers
        lines.append(
            "| `{}` | {} | {} | {} | {} | {} | {} | {} | {} |".format(
                s.id,
                s.cve or "a elegir",
                s.category,
                "ready" if s.ready else "pendiente",
                _level(s) if s.ready else "—",
                ", ".join(c.get("rules") or []) or "—",
                ", ".join(c.get("controls") or []) or "—",
                ", ".join(c.get("threats") or []) or "—",
                ", ".join(c.get("screens") or []) or "—",
            )
        )

    for title, key, items in (
        ("Reglas", "rules", dict(RULES)),
        ("Controles", "controls", dict.fromkeys(CONTROLS, "")),
        ("Amenazas", "threats", dict.fromkeys(THREATS, "")),
        ("Pantallas", "screens", dict(SCREENS)),
    ):
        lines += ["", f"## {title}", "", "| Elemento | Escenarios |", "|---|---|"]
        for item, desc in items.items():
            label = f"`{item}`" + (f" — {desc}" if desc else "")
            lines.append(f"| {label} | {_cell(*_by(scenarios, key, item))} |")

    lines += ["", "## Huecos", ""]
    lines += [f"- {g}" for g in gaps(scenarios)] or ["- Ninguno."]

    known = [(s.id, k) for s in ready for k in s.doc.get("known_failures") or []]
    lines += ["", "## Fallos conocidos (`xfail` estricto)", ""]
    if known:
        for sid, k in known:
            lines.append(f"- `{sid}` ({k['ref']}): {' '.join(k['why'].split())}")
    else:
        lines.append("- Ninguno.")

    used = sorted({q for s in scenarios for q in s.doc.get("open_questions") or []})
    lines += ["", "## Preguntas abiertas", ""]
    for q in used:
        users = [s.id for s in scenarios if q in (s.doc.get("open_questions") or [])]
        lines.append(f"- **{q}**: {QUESTIONS[q]} Escenarios: {', '.join(f'`{u}`' for u in users)}.")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m vs.scenarios.coverage", description=__doc__)
    p.add_argument("--scenarios", type=Path, default=DEFAULT_DIR)
    p.add_argument("--write", action="store_true", help=f"escribe {COVERAGE_PATH.name}")
    args = p.parse_args(argv)
    text = render(load_scenarios(args.scenarios))
    if args.write:
        COVERAGE_PATH.write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


__all__ = ["CONTROLS", "MINIMUMS", "QUESTIONS", "RULES", "SCREENS", "THREATS", "gaps", "render"]


if __name__ == "__main__":
    raise SystemExit(main())
