// Test de contrato del documento del día (ADR-0029), lado web.
//
// La fixture la genera `tests/test_today_flow.py` con el mismo código que usa `job-publish` y el
// test de Python comprueba que sigue al día. Aquí se valida contra `schema/today-flow-1.0.0.json`
// con un validador mínimo (solo las palabras del esquema; cualquier otra hace fallar el test), sin
// dependencias nuevas. Si el portal y el contrato divergen, este test lo dice.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Schema = { [key: string]: unknown } | boolean;

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (rel: string) => JSON.parse(readFileSync(here + rel, "utf-8"));
const SCHEMA = read("../../../schema/today-flow-1.0.0.json") as Record<string, unknown>;
const FIXTURE = read("fixtures/today-flow.json") as Record<string, unknown>;

const KNOWN = new Set([
  "$schema", "$id", "title", "description", "$defs", "$ref", "type", "const", "enum", "pattern",
  "required", "properties", "additionalProperties", "items", "prefixItems", "minItems", "maxItems",
  "minimum", "anyOf",
]);

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function resolve(ref: string): Schema {
  const name = ref.replace(/^#\/\$defs\//, "");
  const defs = SCHEMA.$defs as Record<string, Schema>;
  if (!(name in defs)) throw new Error(`$ref desconocida: ${ref}`);
  return defs[name];
}

/** Errores de `value` frente a `schema` (lista vacía = válido). */
function validate(value: unknown, schema: Schema, at = "$"): string[] {
  if (schema === true) return [];
  if (schema === false) return [`${at}: no admitido`];
  for (const key of Object.keys(schema)) {
    if (!KNOWN.has(key)) throw new Error(`palabra del esquema sin soporte: ${key}`);
  }
  if (typeof schema.$ref === "string") return validate(value, resolve(schema.$ref), at);
  const errors: string[] = [];
  if (Array.isArray(schema.anyOf)) {
    const ok = (schema.anyOf as Schema[]).some((s) => validate(value, s, at).length === 0);
    if (!ok) errors.push(`${at}: no cumple ninguna opción de anyOf`);
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const t = typeOf(value);
    if (!types.includes(t) && !(t === "integer" && types.includes("number"))) {
      return [...errors, `${at}: tipo ${t}, se esperaba ${types.join("|")}`];
    }
  }
  if ("const" in schema && value !== schema.const) {
    errors.push(`${at}: no es ${String(schema.const)}`);
  }
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) {
    errors.push(`${at}: ${JSON.stringify(value)} fuera de la enumeración`);
  }
  if (typeof schema.pattern === "string" && typeof value === "string") {
    if (!new RegExp(schema.pattern, "u").test(value)) errors.push(`${at}: no cumple el patrón`);
  }
  if (typeof schema.minimum === "number" && typeof value === "number" && value < schema.minimum) {
    errors.push(`${at}: menor que ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${at}: menos de ${schema.minItems} elementos`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      errors.push(`${at}: más de ${schema.maxItems} elementos`);
    }
    const prefix = (schema.prefixItems as Schema[] | undefined) ?? [];
    value.forEach((item, i) => {
      const s = i < prefix.length ? prefix[i] : (schema.items as Schema | undefined);
      if (s !== undefined) errors.push(...validate(item, s, `${at}[${i}]`));
    });
  }
  if (typeOf(value) === "object") {
    const obj = value as Record<string, unknown>;
    const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (!(key in obj)) errors.push(`${at}: falta ${key}`);
    }
    for (const [key, v] of Object.entries(obj)) {
      if (key in props) errors.push(...validate(v, props[key], `${at}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${at}: campo no permitido ${key}`);
    }
  }
  return errors;
}

describe("contrato today-flow 1.0.0", () => {
  it("la fixture generada por publish cumple el esquema", () => {
    expect(validate(FIXTURE, SCHEMA as Schema)).toEqual([]);
  });

  it("el validador rechaza lo que el esquema prohíbe", () => {
    const cves = FIXTURE.cves as Record<string, unknown>[];
    const broken = [
      { ...FIXTURE, extra: 1 }, // campo fuera de la lista blanca
      { ...FIXTURE, kind: "changes" },
      { ...FIXTURE, cves: [{ ...cves[0], url: "https://example.invalid/x" }] },
      { ...FIXTURE, cves: [{ ...cves[0], level_final: "Z" }] },
      { ...FIXTURE, cves: [{ ...cves[0], id: "<script>" }] },
      { ...FIXTURE, controls: [{ id: "CTL-001", state: "on", events: 0, evidence: "x" }] },
    ];
    for (const doc of broken) expect(validate(doc, SCHEMA as Schema)).not.toEqual([]);
  });

  it("la fixture cubre agente, traza ordenada y controles", () => {
    const cves = FIXTURE.cves as { agent: { trace: unknown[] | null } | null }[];
    const withAgent = cves.find((c) => c.agent !== null);
    expect(withAgent?.agent?.trace?.length).toBeGreaterThan(0);
    const states = (FIXTURE.controls as { state: string }[]).map((c) => c.state);
    expect(new Set(states)).toEqual(new Set(["active", "blocked", "degraded", "planned"]));
  });

  it("ninguna cadena de la fixture parece una URL, un host o HTML", () => {
    const text = JSON.stringify(FIXTURE);
    expect(text).not.toMatch(/https?:|:\/\/|[<>]|www\.|\.(com|org|gov|dev)\b/u);
  });
});
