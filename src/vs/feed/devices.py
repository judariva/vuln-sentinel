"""Tipo de equipo de una CVE (`device_type`) y nombres normalizados de fabricante y producto.

Solo **expone** datos para el portal (plano de equipos, gráficos L, P, G y Q): no entra en las
reglas ni en el nivel. Puro y determinista.

`device_type` es de una taxonomía cerrada (`DEVICE_TYPES`). Se decide **por el producto**, no por
una palabra suelta, y en este orden (gana la primera fase que casa):

1. la **categoría** del producto expuesto (`config/exposed-products.yaml`, la misma que usan las
   reglas) → tipo, con la tabla `categories` de `config/device-types.yaml`;
2. el **par exacto** fabricante/producto de una regla o, si no, de la tabla de productos
   (`config/device-products.yaml`);
3. el **CPE**, el **purl** o el `target_sw` de una regla, o la **colección** de la que sale el
   paquete (`collections`: `https://wordpress.org/plugins`);
4. la **familia** de producto del fabricante (`families`: patrón sobre el nombre del producto);
5. una **palabra específica** entera en el nombre del producto;
6. una **palabra genérica** en el nombre;
7. el **fabricante** de una regla o, si no, de la tabla de productos;
8. un **patrón** sobre el nombre del producto (`names`: `...cms`, `...-sdk`);
9. el **tipo de fallo** (`cwes`): el XSS o la inyección SQL de un producto que nadie más sitúa
   son casi siempre de una aplicación web.

Si el nombre es un marcador vacío, solo cuenta el fabricante declarado de un solo tipo.
En «Multiple Routers» y nombres análogos, el plural identifica el tipo por su término de tabla.

Dentro de cada fase, el orden de la tabla: desempate estable. Una palabra **genérica** (`web`,
`mail`, `server`, `switch`, `office`, `for`) nunca gana a una regla más concreta: solo clasifica si
ninguna regla concreta ha casado, y nunca gana a una palabra específica. Dentro de las palabras gana
el término con más palabras (el más específico). Si nada casa, `unknown`. Se cuenta
(`device_type_counts` del documento del día), no se adivina.

La tabla (`config/device-types.yaml`) declara:
- `families`: lista de `{vendor, pattern}`. El patrón es una expresión regular (no distingue
  mayúsculas) sobre el **nombre del producto** normalizado, y solo cuenta si el fabricante de la CVE
  es exactamente `vendor`. Una regla la usa listándola en sus `families`;
- `purls` por regla: lista de prefijos `pkg:` con ecosistema (`pkg:npm/`, `pkg:wordpress/plugins`);
  el purl de la CVE tiene que caer bajo el prefijo, sin versión, calificadores ni subruta.

`classify(explain=True)` devuelve además el criterio del primer voto del tipo ganador:
`clase:criterio` o `unknown` si no hubo coincidencia. Es para diagnóstico; no se publica.

`normalize_name`: minúsculas, sin acentos, sin espacios repetidos y solo caracteres de una lista
fija. Los marcadores vacíos de CVE 5 (`n/a`, `unknown`…) son `None`. Así un nombre nunca es texto
libre de terceros sin forma (lista blanca de ADR-0029).
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import yaml

DEVICE_TYPES = (
    "firewall_vpn",
    "router",
    "server",
    "database",
    "endpoint",
    "mobile",
    "cloud",
    "web_app",
    "library",
    "iot_ot",
    "os",
    "unknown",
)
MAX_NAME = 64
NAME_RE = re.compile(r"[a-z0-9][a-z0-9 ._+&/,()'-]{0,63}")
_NOT_ALLOWED = re.compile(r"[^a-z0-9 ._+&/,()'-]+")
_PLACEHOLDERS = frozenset(
    {"n/a", "na", "-", "*", "unknown", "unspecified", "none", "not applicable", "null"}
)
_WORD_SPLIT = re.compile(r"[^a-z0-9]+")
_CPE_ESCAPES = {"\\:": ":", "\\/": "/", "\\!": "!", "\\-": "-", "\\.": "."}

# Palabras que no sitúan un producto por sí solas: las usan muchos tipos de equipo. Solo deciden
# si ninguna regla concreta (par, CPE, purl, familia o término específico) ha casado, y nunca por
# delante de un término específico.
GENERIC_TERMS = frozenset({"web", "mail", "server", "switch", "office", "for", "smtp", "httpd"})


def normalize_name(value: object) -> str | None:
    """Fabricante o producto normalizado, o None si no hay nombre o no cabe en la forma fija."""
    text = classification_name(value)
    return text if text and NAME_RE.fullmatch(text) else None


def classification_name(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    text = unicodedata.normalize("NFKD", value)
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    text = " ".join(_NOT_ALLOWED.sub(" ", text).split())
    text = text.lstrip(" ._+&/,()'-")
    return text if text and text not in _PLACEHOLDERS else None


def _words(value: str | None) -> tuple[str, ...]:
    return tuple(w for w in _WORD_SPLIT.split((value or "").lower()) if w)


def _has_term(words: tuple[str, ...], term: tuple[str, ...]) -> bool:
    n = len(term)
    return any(words[i : i + n] == term for i in range(len(words) - n + 1))


def _plural(word: str) -> str:
    if word.endswith(("ch", "sh", "s", "x", "z")):
        return word + "es"
    if word.endswith("y") and len(word) > 1 and word[-2] not in "aeiou":
        return word[:-1] + "ies"
    return word + "s"


def _unescape_cpe(value: str) -> str:
    for escaped, plain in _CPE_ESCAPES.items():
        value = value.replace(escaped, plain)
    return value


def _purl_prefix_match(purl: str, prefix: str) -> bool:
    """¿El purl cae bajo el prefijo? `pkg:wordpress/plugins/x` cae bajo `pkg:wordpress/plugins`."""
    return purl == prefix or purl.startswith(prefix + "/") or purl.startswith(prefix + "@")


@dataclass(frozen=True)
class DeviceRule:
    device_type: str
    cpe: tuple[str, ...] = ()  # prefijos cpe:2.3:<part>:<vendor>:<product>
    target_sw: tuple[str, ...] = ()  # campo target_sw del CPE 2.3
    pairs: tuple[tuple[str, str], ...] = ()  # (fabricante, producto) normalizados
    vendors: tuple[str, ...] = ()  # fabricante normalizado
    terms: tuple[tuple[tuple[str, ...], int], ...] = ()  # (palabras, peso = cuántas son)
    purls: tuple[str, ...] = ()  # prefijos pkg: (sin versión)
    families: tuple[tuple[str, str], ...] = ()  # (fabricante normalizado, producto normalizado)

    def pair_hit(self, vendors: Iterable[str], products: Iterable[str]) -> bool:
        return any((v, p) in self.pairs for v in vendors for p in products)

    def _cpe_reason(self, cpes: Iterable[str]) -> str | None:
        for c in cpes:
            for prefix in self.cpe:
                if c == prefix or c.startswith(prefix + ":"):
                    return f"cpe:{prefix}"
            parts = _cpe_parts(c)
            if len(parts) > 10 and parts[10] in self.target_sw:
                return f"target_sw:{parts[10]}"
        return None

    def cpe_hit(self, cpes: Iterable[str]) -> bool:
        return self._cpe_reason(cpes) is not None

    def _purl_reason(self, purls: Iterable[str]) -> str | None:
        for u in purls:
            for prefix in self.purls:
                if _purl_prefix_match(u, prefix):
                    return f"purl:{prefix}"
        return None

    def purl_hit(self, purls: Iterable[str]) -> bool:
        return self._purl_reason(purls) is not None

    def term_hit(self, products: Iterable[str]) -> tuple[tuple[str, ...], int] | None:
        """El término más específico que casa (más palabras; a igual peso, el primero), o None."""
        best: tuple[tuple[str, ...], int] | None = None
        for p in products:
            words = _words(p)
            for term, weight in self.terms:
                if not _has_term(words, term):
                    continue
                generic = " ".join(term) in GENERIC_TERMS
                if generic and words == term:
                    continue
                if best is None or (not generic, weight) > (
                    " ".join(best[0]) not in GENERIC_TERMS,
                    best[1],
                ):
                    best = (term, weight)
        return best


def _cpe_parts(cpe: str) -> list[str]:
    return [_unescape_cpe(m[1]) for m in re.finditer(r"(?:^|:)((?:\\.|[^:\\])*)", cpe.lower())]


@dataclass(frozen=True)
class ProductFamily:
    """Familia de producto de un fabricante: patrón (regex) sobre el nombre del producto."""

    vendor: str
    pattern: str
    regex: re.Pattern[str] = field(compare=False, repr=False)

    def matches(self, vendor: str | None, product: str | None) -> bool:
        if not vendor or not product or vendor != self.vendor:
            return False
        return self.regex.search(product) is not None


@dataclass(frozen=True)
class NameRule:
    type: str
    pattern: re.Pattern[str]


@dataclass(frozen=True)
class DeviceTypes:
    """Tabla de `config/device-types.yaml`. La vacía da siempre `unknown`."""

    categories: Mapping[str, str] = field(default_factory=dict)
    rules: tuple[DeviceRule, ...] = ()
    version: int = 0
    families: tuple[ProductFamily, ...] = ()
    names: tuple[NameRule, ...] = ()
    collections: Mapping[str, str] = field(default_factory=dict)  # prefijo de URL → tipo
    cwes: Mapping[str, str] = field(default_factory=dict)
    products: Mapping[tuple[str, str], str] = field(default_factory=dict)  # tabla de productos
    vendors: Mapping[str, str] = field(default_factory=dict)

    # -- entrada: normalización común a todas las fases ------------------------------------------

    @staticmethod
    def _inputs(
        vendors: Iterable[object],
        products: Iterable[object],
        cpes: Iterable[object],
        purls: Iterable[object],
    ) -> tuple[list[str], list[str], list[str], list[str]]:
        vs = [n for n in (normalize_name(v) for v in vendors) if n]
        ps = [n for n in (classification_name(p) for p in products) if n]
        cs = [c.lower() for c in cpes if isinstance(c, str) and c.lower().startswith("cpe:2.3:")]
        us = [u for p in purls if isinstance(p, str) and (u := _purl_base(p)).startswith("pkg:")]
        return vs, ps, cs, us

    def _concrete_hit(
        self, vs: list[str], ps: list[str], cs: list[str], us: list[str], ecosystem: str | None
    ) -> tuple[str, str] | None:
        """Fases 2 a 4: par, CPE o purl o `target_sw`, y familia. Todo ello es «regla concreta»."""
        for rule in self.rules:
            if rule.pair_hit(vs, ps):  # Solo hay un producto y un fabricante en este voto.
                return rule.device_type, f"pair:{vs[0]}/{ps[0]}"
        if vs and ps and (kind := self.products.get((vs[0], ps[0]))):
            return kind, f"product:{vs[0]}/{ps[0]}"
        for rule in self.rules:
            reason = rule._cpe_reason(cs) or rule._purl_reason(us)
            if reason is not None:
                return rule.device_type, reason
        if not us and ecosystem:
            for rule in self.rules:
                if f"pkg:{ecosystem}" in rule.purls:
                    return rule.device_type, f"ecosystem:{ecosystem}"
        hits = [(i, r) for i, r in enumerate(self.rules) if _family_hit(r, vs, ps)]
        if hits:
            # La primera familia declarada en la tabla manda; si comparten familia, la regla
            # más específica (la que casa con un término) antes que la que solo la declara.
            order = {(f.vendor, f.pattern): n for n, f in enumerate(self.families)}
            index, rule = min(
                hits,
                key=lambda h: (
                    order[_family_of(h[1], vs, ps)],
                    -_family_term_weight(h[1], ps),
                    h[0],
                ),
            )
            vendor, pattern = _family_of(rule, vs, ps)
            return rule.device_type, f"family:{vendor}/{pattern}"
        return None

    def _classify_product(self, item: Mapping[str, Any]) -> tuple[str, str] | None:
        category = item.get("category")
        if isinstance(category, str) and category in self.categories:
            return self.categories[category], f"category:{category}"
        vs, ps, cs, us = self._inputs(
            (item.get("vendor"),),
            (item.get("product"),),
            _links(item.get("cpes")),
            _links(item.get("purls")),
        )
        concrete = self._concrete_hit(vs, ps, cs, us, item.get("ecosystem"))
        if concrete is not None:
            return concrete
        collection = item.get("collection")
        if isinstance(collection, str):
            url = collection.lower().rstrip("/")
            for prefix, kind in self.collections.items():
                if url == prefix or url.startswith(prefix + "/"):
                    return kind, f"collection:{prefix}"
        if not ps or ps[0] == "multiple products" or re.fullmatch(r"unknown\s*/\s*plugin", ps[0]):
            if vs:
                kinds = {r.device_type for r in self.rules if vs[0] in r.vendors}
                if not kinds and vs[0] in self.vendors:
                    kinds = {self.vendors[vs[0]]}
                if len(kinds) == 1:
                    return kinds.pop(), f"vendor:{vs[0]}"
            # Sin nombre, fabricante ni identificadores no hay voto.
            return ("unknown", "unknown") if vs or cs or us else None

        words = _words(ps[0])
        if words[:1] == ("multiple",):
            for rule in self.rules:
                for term, _ in rule.terms:
                    if words[1:] == (*term[:-1], _plural(term[-1])):
                        return rule.device_type, f"term:{' '.join(term)}"

        # Una palabra genérica nunca gana a una regla concreta: aquí ya no queda ninguna.
        best: tuple[int, int, int, str, str] | None = None
        for index, rule in enumerate(self.rules):
            hit = rule.term_hit(ps)
            if hit is None:
                continue
            term, weight = hit
            generic = " ".join(term) in GENERIC_TERMS
            candidate = (0 if generic else 1, weight, -index, rule.device_type, " ".join(term))
            if best is None or _term_key(candidate) > _term_key(best):
                best = candidate
        if best is not None:
            return best[3], f"term:{best[4]}"
        for rule in self.rules:
            for vendor in vs:
                if vendor in rule.vendors:
                    return rule.device_type, f"vendor:{vendor}"
        if vs and vs[0] in self.vendors:
            return self.vendors[vs[0]], f"vendor:{vs[0]}"
        for name in self.names:
            if name.pattern.search(ps[0]):
                return name.type, f"name:{name.pattern.pattern}"
        for cwe in _links(item.get("cwes")):
            if cwe in self.cwes:
                return self.cwes[cwe], f"cwe:{cwe}"
        return "unknown", "unknown"

    def _vote(
        self,
        category: str | None = None,
        vendors: Iterable[object] = (),
        products: Iterable[object] = (),
        cpes: Iterable[object] = (),
        purls: Iterable[object] = (),
        *,
        items: Iterable[Mapping[str, Any]] | None = None,
    ) -> tuple[str, str]:
        """Un voto por producto; en empate decide la primera aparición del tipo.

        `items` sustituye las listas antiguas y aporta la categoría y los enlaces de cada
        producto. El motivo corresponde al primer producto del tipo ganador.
        """
        if items is None:
            if category in self.categories:
                return self.categories[category], f"category:{category}"
            items = _legacy_items(vendors, products, cpes, purls)
        votes: dict[str, int] = {}
        first_reason: dict[str, str] = {}
        for item in items:
            vote = self._classify_product(item)
            if vote is None:
                continue
            kind, reason = vote
            votes[kind] = votes.get(kind, 0) + item.get("version_count", 1)
            first_reason.setdefault(kind, reason)
        if not votes:
            return "unknown", "unknown"
        winner = max(votes, key=votes.__getitem__)
        return winner, first_reason[winner]

    def classify_rule(
        self,
        category: str | None = None,
        vendors: Iterable[object] = (),
        products: Iterable[object] = (),
        cpes: Iterable[object] = (),
        purls: Iterable[object] = (),
        *,
        items: Iterable[Mapping[str, Any]] | None = None,
    ) -> tuple[str, str | None]:
        """Interfaz anterior: conserva las etiquetas abreviadas de diagnóstico."""
        kind, reason = self._vote(category, vendors, products, cpes, purls, items=items)
        phase, _, criterion = reason.partition(":")
        if phase == "term":
            return kind, f"term_generic:{criterion}" if criterion in GENERIC_TERMS else reason
        if phase == "unknown":
            return kind, None
        return kind, "cpe" if phase == "target_sw" else phase

    def classify(
        self,
        category: str | None = None,
        vendors: Iterable[object] = (),
        products: Iterable[object] = (),
        cpes: Iterable[object] = (),
        purls: Iterable[object] = (),
        *,
        items: Iterable[Mapping[str, Any]] | None = None,
        explain: bool = False,
    ) -> str | tuple[str, str]:
        result = self._vote(category, vendors, products, cpes, purls, items=items)
        return result if explain else result[0]


def _links(value: object) -> Iterable[object]:
    if isinstance(value, str):
        return (value,)
    return value if isinstance(value, Iterable) else ()


def _legacy_items(vendors, products, cpes, purls):
    """Alinear antes de normalizar: un hueco no desplaza al resto de la lista.

    Si solo hay un producto (o solo enlaces), todos los identificadores son evidencias
    de una sola clasificación. Con varios productos solo se asocia por índice.
    """
    vs, ps = list(vendors), list(products)
    size = max(len(vs), len(ps))
    if size <= 1:
        yield {
            "vendor": next(iter(vs), None),
            "product": next(iter(ps), None),
            "cpes": cpes,
            "purls": purls,
        }
        return
    cs, us = list(cpes), list(purls)
    for i in range(size):
        vendor = vs[0] if len(vs) == 1 else vs[i] if i < len(vs) else None
        product = ps[i] if i < len(ps) else None
        cpe = cs[i] if i < len(cs) else ()
        purl = us[i] if i < len(us) else ()
        # El resumen vacío de una CVE puede preceder al producto de respaldo de KEV.
        # Conserva su posición al asociar los enlaces, pero no inventes un producto.
        if normalize_name(vendor) or classification_name(product) or cpe or purl:
            yield {"vendor": vendor, "product": product, "cpes": cpe, "purls": purl}


def _term_key(candidate: tuple[int, int, int, str, str]) -> tuple[int, int, int, int]:
    """Orden de las palabras: las específicas antes que las genéricas, las de más palabras y la
    primera de la tabla (el índice va negado). El desempate es estable."""
    specific, weight, neg_index = candidate[0], candidate[1], candidate[2]
    return (specific, weight, -len(str(neg_index)), neg_index)


def _family_of(rule: DeviceRule, vs: list[str], ps: list[str]) -> tuple[str, str]:
    """La familia de la regla que casa. `_family_hit` ya garantiza que hay una."""
    own = [(v, p) for v in vs for p in ps]
    for vendor, pattern in rule.families:
        if any(v == vendor and re.search(pattern, p, re.IGNORECASE) is not None for v, p in own):
            return vendor, pattern
    return rule.families[0]


def _family_hit(rule: DeviceRule, vs: list[str], ps: list[str]) -> bool:
    """¿La regla casa por alguna de sus familias? Fabricante exacto y patrón sobre el producto."""
    if not rule.families:
        return False
    own = [(v, p) for v in vs for p in ps]
    return any(
        v == vendor and re.search(pattern, p, re.IGNORECASE) is not None
        for vendor, pattern in rule.families
        for v, p in own
    )


def _family_term_weight(rule: DeviceRule, ps: list[str]) -> int:
    hit = rule.term_hit(ps)
    return hit[1] if hit else 0


EMPTY_DEVICE_TYPES = DeviceTypes()


def _strings(raw: Any, what: str) -> tuple[str, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list) or not all(isinstance(x, str) and x.strip() for x in raw):
        raise ValueError(f"device-types: '{what}' tiene que ser una lista de cadenas")
    return tuple(raw)


def _purl_base(purl: str | None) -> str:
    """`pkg:npm/%40scope/x@1.2?a=b#c` → `pkg:npm/%40scope/x`: sin versión, calificadores ni ruta."""
    if not purl:
        return ""
    base = purl.split("#", 1)[0].split("?", 1)[0].strip()
    head, sep, _version = base.rpartition("@")
    if sep and "/" in head:  # la versión va tras la última `@`
        base = head
    return base.casefold()


def _purl_prefixes(raw: Any, i: int) -> tuple[str, ...]:
    """Prefijos `pkg:` de una regla: con ecosistema, sin versión, calificadores ni ruta."""
    out = []
    for p in _strings(raw, "purls"):
        if not p.lower().startswith("pkg:") or any(ch in p for ch in " \t\r\n?#@"):
            raise ValueError(f"device-types: regla {i}: prefijo purl no válido {p!r}")
        base = _purl_base(p)
        ecosystem = base[len("pkg:") :].split("/", 1)[0] if base.startswith("pkg:") else ""
        if not ecosystem:
            raise ValueError(f"device-types: regla {i}: prefijo purl sin ecosistema {p!r}")
        out.append(base)
    return tuple(out)


def parse_device_types(doc: Mapping[str, Any]) -> DeviceTypes:
    """Valida la tabla: tipos de la taxonomía cerrada, sin claves desconocidas."""
    if not isinstance(doc, Mapping):
        raise ValueError("device-types: el documento no es un objeto")
    declared = tuple(doc.get("device_types") or ())
    if declared != DEVICE_TYPES:
        raise ValueError(f"device-types: la taxonomía tiene que ser {list(DEVICE_TYPES)}")
    categories = doc.get("categories") or {}
    if not isinstance(categories, Mapping):
        raise ValueError("device-types: 'categories' tiene que ser un objeto")
    for cat, dt in categories.items():
        if dt not in DEVICE_TYPES or dt == "unknown":
            raise ValueError(f"device-types: categoría {cat!r} con tipo no válido {dt!r}")
    families = _parse_families(doc.get("families"))
    known = {(f.vendor, f.pattern) for f in families}
    rules = []
    allowed = {
        "device_type",
        "cpe",
        "target_sw",
        "pairs",
        "vendors",
        "terms",
        "purls",
        "families",
        "why",
    }
    for i, raw in enumerate(doc.get("rules") or []):
        if not isinstance(raw, Mapping) or set(raw) - allowed:
            raise ValueError(f"device-types: regla {i} con claves no válidas")
        dt = raw.get("device_type")
        if dt not in DEVICE_TYPES or dt == "unknown":
            raise ValueError(f"device-types: regla {i} con tipo no válido {dt!r}")
        pairs = []
        for pair in raw.get("pairs") or []:
            if not isinstance(pair, Mapping) or set(pair) != {"vendor", "product"}:
                raise ValueError(f"device-types: regla {i}: cada par lleva vendor y product")
            v, p = normalize_name(pair["vendor"]), normalize_name(pair["product"])
            if not v or not p:
                raise ValueError(f"device-types: regla {i}: par no normalizable {dict(pair)}")
            pairs.append((v, p))
        vendors = []
        for v in _strings(raw.get("vendors"), "vendors"):
            n = normalize_name(v)
            if not n:
                raise ValueError(f"device-types: regla {i}: fabricante no normalizable {v!r}")
            vendors.append(n)
        terms = []
        for t in _strings(raw.get("terms"), "terms"):
            w = _words(t)
            if not w:
                raise ValueError(f"device-types: regla {i}: término vacío")
            terms.append((w, len(w)))
        cpe = tuple(c.lower() for c in _strings(raw.get("cpe"), "cpe"))
        if any(not c.startswith("cpe:2.3:") or len(c.split(":")) != 5 for c in cpe):
            raise ValueError(f"device-types: regla {i}: prefijo CPE no válido")
        rule_families = []
        seen_families: set[tuple[str, str]] = set()
        for fam in raw.get("families") or []:
            if not isinstance(fam, Mapping) or set(fam) != {"vendor", "pattern"}:
                raise ValueError(f"device-types: regla {i}: cada familia lleva vendor y pattern")
            key = (normalize_name(fam["vendor"]), _pattern(fam["pattern"], i))
            if key not in known:
                raise ValueError(f"device-types: regla {i}: familia no declarada en 'families'")
            if key in seen_families:
                raise ValueError(f"device-types: regla {i}: familia repetida {key[0]!r}")
            seen_families.add(key)
            rule_families.append(key)
        rules.append(
            DeviceRule(
                device_type=dt,
                cpe=cpe,
                target_sw=tuple(t.lower() for t in _strings(raw.get("target_sw"), "target_sw")),
                pairs=tuple(pairs),
                vendors=tuple(vendors),
                terms=tuple(terms),
                purls=_purl_prefixes(raw.get("purls"), i),
                families=tuple(rule_families),
            )
        )
    return DeviceTypes(
        categories=dict(categories),
        rules=tuple(rules),
        version=int(doc["version"]),
        families=families,
        names=_parse_names(doc.get("names", [])),
        collections=_type_map(doc.get("collections"), "collections"),
        cwes=_type_map(doc.get("cwes"), "cwes"),
    )


def _type_map(raw: Any, what: str) -> dict[str, str]:
    """`{tipo: [valores]}` → `{valor: tipo}`; un valor solo puede tener un tipo."""
    if raw is not None and not isinstance(raw, Mapping):
        raise ValueError(f"device-types: '{what}' tiene que ser un objeto")
    out: dict[str, str] = {}
    for kind, values in (raw or {}).items():
        if kind not in DEVICE_TYPES or kind == "unknown":
            raise ValueError(f"device-types: '{what}' con tipo no válido {kind!r}")
        for value in _strings(values, what):
            if value in out:
                raise ValueError(f"device-types: '{what}' repite {value!r}")
            out[value] = kind
    return out


def _parse_names(raw: Any) -> tuple[NameRule, ...]:
    if not isinstance(raw, list):
        raise ValueError("device-types: 'names' tiene que ser una lista")
    out = []
    for i, rule in enumerate(raw):
        if not isinstance(rule, Mapping) or set(rule) != {"type", "pattern"}:
            raise ValueError(f"device-types: names[{i}]: lleva type y pattern y nada más")
        if rule["type"] not in DEVICE_TYPES or rule["type"] == "unknown":
            raise ValueError(f"device-types: names[{i}]: tipo no válido {rule['type']!r}")
        out.append(NameRule(rule["type"], re.compile(_pattern(rule["pattern"], i), re.IGNORECASE)))
    return tuple(out)


def parse_device_products(
    doc: Mapping[str, Any],
) -> tuple[dict[tuple[str, str], str], dict[str, str]]:
    """Tabla de productos: `products` (tipo → fabricante → productos) y `vendors` (tipo → lista).

    Los nombres van ya normalizados: uno que no lo esté no casaría nunca, y es un error.
    """
    if not isinstance(doc, Mapping) or set(doc) != {"version", "products", "vendors"}:
        raise ValueError("device-products: lleva version, products y vendors y nada más")
    products: dict[tuple[str, str], str] = {}
    for kind, by_vendor in (doc["products"] or {}).items():
        if kind not in DEVICE_TYPES or kind == "unknown" or not isinstance(by_vendor, Mapping):
            raise ValueError(f"device-products: tipo no válido {kind!r}")
        for vendor, names in by_vendor.items():
            for name in _strings(names, f"products.{kind}"):
                if normalize_name(vendor) != vendor or classification_name(name) != name:
                    raise ValueError(f"device-products: sin normalizar {vendor!r} / {name!r}")
                if (vendor, name) in products:
                    raise ValueError(f"device-products: repetido {vendor!r} / {name!r}")
                products[vendor, name] = kind
    vendors = _type_map(doc["vendors"], "vendors")
    if bad := [v for v in vendors if normalize_name(v) != v]:
        raise ValueError(f"device-products: fabricante sin normalizar {bad[0]!r}")
    return products, vendors


def _pattern(raw: Any, i: int) -> str:
    """El patrón tal cual (regex, compilado sin distinguir mayúsculas al usarlo)."""
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError(f"device-types: familia {i}: 'pattern' tiene que ser una cadena no vacía")
    try:
        return re.compile(raw, re.IGNORECASE).pattern
    except re.error as exc:
        raise ValueError(f"device-types: familia {i}: expresión no válida {raw!r}") from exc


def _parse_families(raw: Any) -> tuple[ProductFamily, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise ValueError("device-types: 'families' tiene que ser una lista")
    out = []
    seen: set[tuple[str, str]] = set()
    for i, fam in enumerate(raw):
        if not isinstance(fam, Mapping) or set(fam) != {"vendor", "pattern"}:
            raise ValueError(f"device-types: familia {i}: lleva vendor y pattern y nada más")
        vendor = normalize_name(fam["vendor"])
        if not vendor:
            raise ValueError(f"device-types: familia {i}: fabricante no normalizable")
        pattern = _pattern(fam["pattern"], i)
        if (vendor, pattern) in seen:
            raise ValueError(f"device-types: familia {i}: repetida {vendor!r} / {pattern!r}")
        seen.add((vendor, pattern))
        out.append(
            ProductFamily(vendor=vendor, pattern=pattern, regex=re.compile(pattern, re.IGNORECASE))
        )
    return tuple(out)


def load_device_types(path: Path) -> DeviceTypes:
    """La tabla del fichero; si no existe, la vacía (todo `unknown`, nunca un tipo inventado)."""
    if not path.is_file():
        return EMPTY_DEVICE_TYPES
    table = parse_device_types(yaml.safe_load(path.read_text(encoding="utf-8")))
    extra = path.with_name("device-products.yaml")
    if not extra.is_file():
        return table
    products, vendors = parse_device_products(yaml.safe_load(extra.read_text(encoding="utf-8")))
    return replace(table, products=products, vendors=vendors)


def first_name(*candidates: object) -> str | None:
    """El primer nombre que se puede normalizar, en el orden dado."""
    for c in candidates:
        n = normalize_name(c)
        if n:
            return n
    return None


__all__ = [
    "DEVICE_TYPES",
    "EMPTY_DEVICE_TYPES",
    "GENERIC_TERMS",
    "NAME_RE",
    "DeviceRule",
    "DeviceTypes",
    "ProductFamily",
    "first_name",
    "load_device_types",
    "normalize_name",
    "parse_device_products",
    "parse_device_types",
]
