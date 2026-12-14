#!/usr/bin/env node
/**
 * Referencia de la API, generada en el build (VS-DOCREF-1).
 *
 * Lee `../schema/openapi.yaml` y los esquemas que referencia, y da el módulo `virtual:api-reference`
 * que pinta `src/pages/Reference.tsx`. Rutas, parámetros, códigos, cabeceras, tipos y obligatorios
 * salen de ahí: si el OpenAPI cambia, la página cambia sola.
 *
 * La descripción de un campo es la de su esquema (`description`), que es la fuente (VS-DOCREF-2).
 *
 * Lo que no se puede generar va en `reference/`:
 * - `catalog.json`: `text`, el inglés de los textos del OpenAPI y de las descripciones de los
 *   esquemas (`field.<documento>/<campo>`; el español es el del propio fichero), y `fields`, la
 *   descripción en los dos idiomas de los campos que el esquema no describe. Cada traducción de
 *   `text` guarda el hash (`src`) del texto que traduce: si el original cambia, la página enseña el
 *   español y el test falla. `override`: la descripción en los dos idiomas de un campo cuyo texto
 *   del esquema rompe el glosario del portal, con el hash (`src`) de ese texto y el motivo (`why`);
 *   si el esquema cambia, deja de aplicarse y vuelve el texto del esquema.
 * - `examples.json`: respuestas reales de la API (`scripts/gen_api_examples.py`).
 *
 * `node scripts/api-reference.mjs --stamp` actualiza los `src` tras revisar las traducciones, y
 * `--spec` escribe el OpenAPI tal como lo lee el build (el test lo compara con PyYAML).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { isMain } from "./is-main.mjs";

const WEB = path.resolve(import.meta.dirname, "..");
const SCHEMA_DIR = path.resolve(WEB, "..", "schema");
const CATALOG = path.join(WEB, "reference", "catalog.json");
const EXAMPLES = path.join(WEB, "reference", "examples.json");
const VIRTUAL = "virtual:api-reference";

export const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 12);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

export function readSpec() {
  return parse(readFileSync(path.join(SCHEMA_DIR, "openapi.yaml"), "utf8"));
}

/** Resuelve `#/…` y `fichero.json#/…` desde el documento `base`. */
function resolver(spec) {
  const files = new Map([["", spec]]);
  const load = (name) => {
    if (!files.has(name)) files.set(name, readJson(path.join(SCHEMA_DIR, name)));
    return files.get(name);
  };
  return function deref(node, base = "") {
    let name = "";
    while (node && typeof node === "object" && typeof node.$ref === "string") {
      const [file, frag = ""] = node.$ref.split("#");
      const next = file || base;
      let target = load(next);
      for (const part of frag.split("/").filter(Boolean)) target = target?.[part.replaceAll("~1", "/").replaceAll("~0", "~")];
      if (target === undefined) throw new Error(`$ref sin destino: ${node.$ref}`);
      name = frag.split("/").at(-1) || "";
      const { $ref: _ref, ...rest } = node;
      node = { ...target, ...rest };
      base = next;
    }
    return { node, base, name };
  };
}

/** `changes-1.1.0.json` → `changes`; `…#/$defs/jwks` → `jwks`; `#/components/schemas/Cost` → `cost`. */
export function documentKey(ref) {
  const [file, frag = ""] = ref.split("#");
  const leaf = frag.split("/").filter(Boolean).at(-1);
  if (leaf) return leaf.toLowerCase().replaceAll("_", "-");
  return file.replace(/-\d+\.\d+\.\d+\.json$/, "");
}

/** Tipo legible de un esquema: `"A" | "B"`, `string (timestamp) | null`, `object[]`… */
function typeOf(deref, schema, base, depth = 0) {
  const { node, base: b, name } = deref(schema, base);
  if (node === false) return "never";
  if ("const" in node) return JSON.stringify(node.const);
  if (node.enum) return node.enum.map((v) => JSON.stringify(v)).join(" | ");
  const alts = node.anyOf ?? node.oneOf;
  if (alts) return [...new Set(alts.map((a) => typeOf(deref, a, b, depth + 1)))].join(" | ");
  const types = [node.type ?? (node.properties ? "object" : "any")].flat();
  return types
    .map((t) => {
      if (t === "array") {
        const prefix = node.prefixItems;
        if (prefix && node.items === false) return `[${prefix.map((i) => typeOf(deref, i, b, depth + 1)).join(", ")}]`;
        const inner = node.items && depth < 4 ? typeOf(deref, node.items, b, depth + 1) : "any";
        return inner.includes(" | ") ? `(${inner})[]` : `${inner}[]`;
      }
      const hint = node.format ?? (["timestamp", "day", "sha256", "alert_id", "product_name", "source_name"].includes(name) ? name : null);
      return t === "string" && hint ? `string (${hint})` : t;
    })
    .join(" | ");
}

/** `description` de un esquema (la suya o la del `$ref` que sigue), o `null`. */
function descriptionOf(deref, schema, base) {
  const { node } = deref(schema, base);
  return node && typeof node === "object" && typeof node.description === "string" ? node.description : null;
}

/** Campos de un documento: `a.b[].c`, con tipo, si es obligatorio en su objeto y su descripción. */
function fieldsOf(deref, schema, base) {
  const out = new Map();
  const walk = (sch, from, prefix, depth) => {
    const { node, base: b } = deref(sch, from);
    if (!node || typeof node !== "object" || depth > 7) return;
    for (const alt of [...(node.anyOf ?? []), ...(node.oneOf ?? [])]) walk(alt, b, prefix, depth);
    if (node.items && typeof node.items === "object") walk(node.items, b, `${prefix}[]`, depth);
    for (const [key, value] of Object.entries(node.properties ?? {})) {
      const field = prefix ? `${prefix}.${key}` : key;
      if (!out.has(field)) {
        out.set(field, { path: field, type: typeOf(deref, value, b), required: (node.required ?? []).includes(key), schemaDesc: descriptionOf(deref, value, b) });
      }
      walk(value, b, field, depth + 1);
    }
    if (node.additionalProperties && typeof node.additionalProperties === "object") {
      const field = `${prefix}.*`;
      if (!out.has(field)) {
        out.set(field, { path: field, type: typeOf(deref, node.additionalProperties, b), required: false, schemaDesc: descriptionOf(deref, node.additionalProperties, b) });
      }
      walk(node.additionalProperties, b, field, depth + 1);
    }
  };
  walk(schema, base, "", 0);
  return [...out.values()];
}

/** Huella RFC 7638 de una clave EC: SHA-256 de `{crv,kty,x,y}` (en ese orden), en base64url. */
export const thumbprint = (k) => createHash("sha256").update(JSON.stringify({ crv: k.crv, kty: k.kty, x: k.x, y: k.y })).digest("base64url");

/** ¿Cada `kid` del JWKS del ejemplo es la huella de su clave, como en producción? `null` sin ejemplo. */
function kidIsThumbprint(jwks) {
  const keys = jwks?.keys;
  return Array.isArray(keys) && keys.length ? keys.every((k) => k.kid === thumbprint(k)) : null;
}

/**
 * @returns {{ model: object, sources: Record<string, string>, fieldKeys: string[] }} el modelo de la
 * página, los textos del OpenAPI que necesitan inglés y los campos que necesitan descripción.
 */
export function buildModel({ spec = readSpec(), catalog = readJson(CATALOG), examples = readJson(EXAMPLES) } = {}) {
  const deref = resolver(spec);
  const sources = {};
  const fieldKeys = [];
  /** Texto del OpenAPI en los dos idiomas; `en: null` si falta la traducción o está caducada. */
  const tr = (key, es) => {
    if (es === undefined || es === null) return null;
    const text = String(es).trim();
    // Dos textos con la misma clave se pisarían y uno saldría sin traducir sin que fallara nada.
    if (key in sources && sources[key] !== text) throw new Error(`clave de texto repetida: ${key}`);
    sources[key] = text;
    const hit = catalog.text?.[key];
    return { es: text, en: hit && hit.src === hash(text) ? hit.en : null };
  };

  const documents = {};
  const addDocument = (schema) => {
    if (!schema?.$ref) return null;
    const key = documentKey(schema.$ref);
    if (key === "detachedjws") return null;
    if (!documents[key]) {
      const { node, base } = deref(schema);
      const fields = fieldsOf(deref, schema, "").map(({ schemaDesc, ...f }) => {
        const id = `${key}/${f.path}`;
        // El esquema es la fuente; el catálogo, solo su inglés (caduca con su hash). Excepción:
        // `override`, para un texto del esquema que rompe el glosario del portal y que no se puede
        // corregir aquí. Va atado al hash del texto del esquema: si este cambia, deja de aplicarse.
        const fix = catalog.override?.[id];
        if (schemaDesc && fix && fix.src === hash(schemaDesc.trim())) return { ...f, desc: { es: fix.es, en: fix.en } };
        if (schemaDesc) return { ...f, desc: tr(`field.${id}`, schemaDesc) };
        fieldKeys.push(id);
        const d = catalog.fields?.[id];
        return { ...f, desc: d ? { es: d[0], en: d[1] } : null };
      });
      const version = node.properties?.schema_version?.const ?? null;
      documents[key] = { key, file: base || "openapi.yaml", version, fields };
    }
    return key;
  };

  /** `owner`: la respuesta que la define, para las cabeceras escritas en línea. */
  const header = (name, ref, owner) => {
    const { node, name: id } = deref(ref);
    const s = node.schema ?? {};
    const value = s.const ?? (s.enum ? s.enum.join(" | ") : null);
    return { name, value: value === null ? null : String(value), desc: tr(`header.${id || `${owner}.${name}`}`, node.description), required: node.required === true };
  };

  const routes = [];
  for (const [route, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      const params = (op.parameters ?? []).map((p) => {
        const { node, name } = deref(p);
        return {
          name: node.name,
          in: node.in,
          required: node.required === true,
          type: typeOf(deref, node.schema, ""),
          desc: tr(`param.${name || `${op.operationId}.${node.name}`}`, node.description),
        };
      });
      const responses = Object.entries(op.responses).map(([code, ref]) => {
        const { node, name } = deref(ref);
        const [contentType, media] = Object.entries(node.content ?? {})[0] ?? [null, null];
        const schema = media?.schema;
        // `oneOf` (hora sellada): se enseña la versión vigente y se nombra la anterior.
        const main = schema?.oneOf?.[0] ?? schema;
        const owner = name || `${op.operationId}.${code}`;
        return {
          code,
          desc: tr(`response.${owner}`, node.description),
          contentType,
          headers: Object.entries(node.headers ?? {}).map(([h, r]) => header(h, r, owner)),
          document: addDocument(main),
          olderSchema: schema?.oneOf?.[1]?.$ref ?? null,
        };
      });
      routes.push({
        id: op.operationId,
        method: method.toUpperCase(),
        path: route,
        tag: op.tags[0],
        summary: tr(`op.${op.operationId}.summary`, op.summary),
        description: tr(`op.${op.operationId}.description`, op.description),
        params,
        responses,
        example: examples[op.operationId] ?? null,
      });
    }
  }

  const model = {
    version: spec.info.version,
    exampleKidIsThumbprint: kidIsThumbprint(examples.getKeys?.body),
    license: spec.info.license.name,
    info: tr("info.description", spec.info.description),
    tags: spec.tags.map((t) => ({ name: t.name, desc: tr(`tag.${t.name}`, t.description) })),
    routes,
    documents: Object.values(documents),
  };
  return { model, sources, fieldKeys };
}

/** Plugin de Vite: `import reference from "virtual:api-reference"`. */
export function apiReference() {
  const resolved = `\0${VIRTUAL}`;
  return {
    name: "vs-api-reference",
    resolveId: (id) => (id === VIRTUAL ? resolved : null),
    load(id) {
      if (id !== resolved) return null;
      const { model } = buildModel();
      const schemas = new Set([path.join(SCHEMA_DIR, "openapi.yaml"), ...model.documents.map((d) => path.join(SCHEMA_DIR, d.file))]);
      for (const file of [CATALOG, EXAMPLES, ...schemas]) this.addWatchFile(file);
      return `export default ${JSON.stringify(model)};`;
    },
  };
}

if (isMain(import.meta.url) && process.argv.includes("--spec")) {
  process.stdout.write(JSON.stringify(readSpec()));
} else if (isMain(import.meta.url)) {
  const { sources, fieldKeys } = buildModel();
  if (process.argv.includes("--stamp")) {
    const catalog = readJson(CATALOG);
    for (const [key, es] of Object.entries(sources)) if (catalog.text[key]) catalog.text[key].src = hash(es);
    writeFileSync(CATALOG, `${JSON.stringify(catalog, null, 1)}\n`);
  }
  process.stdout.write(JSON.stringify({ sources, fieldKeys }, null, 1));
}
