#!/usr/bin/env node
/**
 * Lector del subconjunto de YAML que usa `schema/openapi.yaml`: mapas y listas por sangría, mapas y
 * listas en línea (`{…}`, `[…]`), cadenas con comillas, bloques `|` y comentarios.
 *
 * No es un lector de YAML general. Ante lo que no entiende (anclas, alias, etiquetas, `>`, varios
 * documentos, tabuladores) lanza un error con la línea: el build falla en vez de publicar otra cosa.
 * `tests/test_api_reference.py` comprueba que da lo mismo que PyYAML con el fichero real.
 *
 * Uso como orden: `node scripts/yaml-subset.mjs fichero.yaml` escribe el JSON.
 */
import { readFileSync } from "node:fs";
import { isMain } from "./is-main.mjs";

const fail = (n, why) => {
  throw new Error(`YAML línea ${n + 1}: ${why}`);
};

/** Escalar sin comillas → null, booleano, número o la cadena tal cual. */
function plain(s, n) {
  if (/^[&*!>|%@`]/.test(s)) fail(n, `«${s[0]}» no está admitido`);
  if (s === "" || s === "~" || s === "null") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

/** Cadena con comillas que empieza en `i`: devuelve el valor y dónde termina. */
function quoted(s, i, n) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (q === '"' && s[j] === "\\") j++;
    else if (s[j] === q) {
      if (q === "'" && s[j + 1] === "'") j++;
      else {
        const raw = s.slice(i, j + 1);
        return [q === '"' ? JSON.parse(raw) : raw.slice(1, -1).replaceAll("''", "'"), j + 1];
      }
    }
  }
  return fail(n, "comillas sin cerrar");
}

/** Valor en línea (`{a: 1, b: [x]}`) desde `i`: devuelve el valor y dónde termina. */
function flow(s, i, n) {
  const skip = () => {
    while (s[i] === " ") i++;
  };
  skip();
  if (s[i] === '"' || s[i] === "'") return quoted(s, i, n);
  if (s[i] === "[" || s[i] === "{") {
    const isMap = s[i] === "{";
    const close = isMap ? "}" : "]";
    const out = isMap ? {} : [];
    i++;
    skip();
    while (s[i] !== close) {
      if (i >= s.length) fail(n, `falta «${close}»`);
      if (isMap) {
        let key;
        if (s[i] === '"' || s[i] === "'") [key, i] = quoted(s, i, n);
        else {
          const colon = s.indexOf(":", i);
          if (colon < 0) fail(n, "falta «:» en un mapa en línea");
          key = s.slice(i, colon).trim();
          i = colon;
        }
        skip();
        if (s[i] !== ":") fail(n, "falta «:» en un mapa en línea");
        [out[key], i] = flow(s, i + 1, n);
      } else {
        let item;
        [item, i] = flow(s, i, n);
        out.push(item);
      }
      skip();
      if (s[i] === ",") i++;
      else if (s[i] !== close) fail(n, `se esperaba «,» o «${close}»`);
      skip();
    }
    return [out, i + 1];
  }
  let j = i;
  while (j < s.length && !",]}".includes(s[j])) j++;
  return [plain(s.slice(i, j).trim(), n), j];
}

/** Valor que sigue a `clave:` o a `- ` en la misma línea. */
function inline(s, n) {
  if (/^["'[{]/.test(s)) {
    const [value, end] = flow(s, 0, n);
    const rest = s.slice(end).trim();
    if (rest && !rest.startsWith("#")) fail(n, `sobra «${rest}»`);
    return value;
  }
  return plain(s.replace(/(^|\s)#.*$/, "").trim(), n);
}

const KEY = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s#'"[{][^:]*?|[^\s#'"[{][^\s]*?)\s*:(?:\s+(.*))?$/;

export function parseYaml(text) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  let pos = 0;
  const indentOf = (l) => l.length - l.trimStart().length;
  /** Siguiente línea con contenido (salta vacías y comentarios). */
  const peek = () => {
    while (pos < lines.length && /^\s*(#.*)?$/.test(lines[pos])) pos++;
    if (pos >= lines.length) return null;
    if (lines[pos].includes("\t")) fail(pos, "tabulador");
    return { indent: indentOf(lines[pos]), body: lines[pos].trim() };
  };

  function block(indent) {
    const out = [];
    let width = null;
    while (pos < lines.length && (lines[pos].trim() === "" || indentOf(lines[pos]) > indent)) {
      const l = lines[pos++];
      if (l.trim() !== "") width ??= indentOf(l);
      out.push(l.trim() === "" ? "" : l.slice(width));
    }
    while (out.length && out.at(-1) === "") out.pop();
    return out.length ? `${out.join("\n")}\n` : "";
  }

  function value(rest, indent) {
    if (rest === "|" || rest === "|-") {
      const s = block(indent);
      return rest === "|-" ? s.replace(/\n$/, "") : s;
    }
    if (rest && !rest.startsWith("#")) return inline(rest, pos - 1);
    const next = peek();
    // Una lista puede ir a la misma sangría que su clave.
    if (next && (next.indent > indent || (next.indent === indent && /^-( |$)/.test(next.body)))) return node(next.indent);
    return null;
  }

  function node(indent) {
    const first = peek();
    if (/^-( |$)/.test(first.body)) {
      const list = [];
      for (let l = peek(); l && l.indent === indent && /^-( |$)/.test(l.body); l = peek()) {
        const rest = l.body.slice(1).trim();
        if (KEY.test(rest)) {
          // `- clave: valor`: el guion cuenta como sangría del mapa.
          lines[pos] = lines[pos].replace("-", " ");
          list.push(node(indentOf(lines[pos])));
        } else {
          pos++;
          list.push(value(rest, indent));
        }
      }
      return list;
    }
    const map = {};
    for (let l = peek(); l && l.indent === indent && !/^-( |$)/.test(l.body); l = peek()) {
      const m = KEY.exec(l.body);
      if (!m) fail(pos, `no se entiende «${l.body}»`);
      const key = /^["']/.test(m[1]) ? quoted(m[1], 0, pos)[0] : m[1];
      if (Object.hasOwn(map, key)) fail(pos, `clave repetida «${key}»`);
      pos++;
      map[key] = value(m[2]?.trim() ?? "", indent);
    }
    return map;
  }

  const start = peek();
  const doc = start ? node(start.indent) : null;
  if (peek()) fail(pos, "sangría inesperada");
  return doc;
}

if (isMain(import.meta.url)) process.stdout.write(JSON.stringify(parseYaml(readFileSync(process.argv[2], "utf8"))));
