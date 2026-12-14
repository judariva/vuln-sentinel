import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import reference from "virtual:api-reference";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "@/App";
import { setLang } from "@/i18n";
import { buildModel, hash, readSpec, thumbprint as buildThumbprint } from "../../scripts/api-reference.mjs";

/**
 * Referencia de la API (VS-DOCREF-1): la página lista todo lo del OpenAPI y ningún texto se queda sin
 * su inglés ni su descripción. Que cada código sea cierto lo comprueba `e2e/referencia.spec.ts`.
 */

const spec = readSpec();
const catalog = JSON.parse(readFileSync(resolve(process.cwd(), "reference/catalog.json"), "utf8")) as {
  text: Record<string, { src: string; en: string }>;
  fields: Record<string, [string, string]>;
  override?: Record<string, { src: string; why: string; es: string; en: string }>;
};
const { sources, fieldKeys } = buildModel();

async function paint(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return screen.findByTestId("reference", {}, { timeout: 15_000 });
}

afterEach(async () => {
  await setLang("es");
});

describe("la página lista todo lo del OpenAPI", () => {
  it.each(["/docs/referencia", "/en/docs/reference"])("%s: cada ruta, con sus códigos", async (path) => {
    const root = await paint(path);
    const painted = Object.fromEntries(
      [...root.querySelectorAll("[data-route]")].map((s) => [s.getAttribute("data-route"), [...s.querySelectorAll("[data-code]")].map((r) => r.getAttribute("data-code"))]),
    );
    const expected = Object.fromEntries(Object.entries(spec.paths).map(([route, item]) => [route, Object.keys(item.get.responses)]));
    expect(painted).toEqual(expected);
  });

  it("una ruta nueva en el OpenAPI entra sola en el modelo, con su inglés pendiente", () => {
    const changed = structuredClone(spec);
    changed.paths["/v1/ruta-nueva.json"] = { get: { ...changed.paths["/v1/feed/alerts/latest.json"].get, operationId: "getNueva", summary: "Ruta nueva" } as never };
    const route = buildModel({ spec: changed }).model.routes.find((r) => r.path === "/v1/ruta-nueva.json");
    expect(route?.summary).toEqual({ es: "Ruta nueva", en: null });
  });

  it("una traducción de un texto que ha cambiado no se usa", () => {
    const changed = structuredClone(spec) as unknown as { paths: Record<string, { get: { summary: string } }> };
    changed.paths["/v1/feed/alerts/latest.json"].get.summary = "Otra cosa";
    const route = buildModel({ spec: changed }).model.routes.find((r) => r.path === "/v1/feed/alerts/latest.json");
    expect(route?.summary).toEqual({ es: "Otra cosa", en: null });
  });
});

describe("lo que se deriva de los esquemas", () => {
  it("tipo, obligatoriedad, versión y esquema anterior", () => {
    const { model } = buildModel();
    const doc = (key: string) => model.documents.find((d) => d.key === key);
    const route = (id: string) => model.routes.find((r) => r.id === id);
    expect(doc("changes")?.version).toBe("1.1.0");
    const fields = Object.fromEntries((doc("changes")?.fields ?? []).map((f) => [f.path, f]));
    expect(fields["entries[].types"].required).toBe(false);
    expect(fields["entries[].types"].type).toMatch(/^\("new" \| "withdrawn" \| .*\)\[\]$/);
    expect(fields.schema_version).toMatchObject({ required: true, type: '"1.1.0"' });
    expect(route("getChanges")?.params.find((p) => p.name === "limit")).toMatchObject({ in: "query", type: "integer", required: false });
    expect(route("getSealedHour")?.responses[0].olderSchema).toBe("feed-1.0.0.json#/$defs/changes_page");
  });
});

describe("cabeceras", () => {
  it("una cabecera opcional enseña su condición aunque tenga valor", async () => {
    const root = await paint("/docs/referencia");
    const notModified = root.querySelector('[data-route="/v1/vulns/{id}.json"] [data-code="304"]');
    expect(notModified?.textContent).toContain("el registro de una CVE no");
  });

  it("dos textos con la misma clave paran el build en vez de pisarse", () => {
    const changed = structuredClone(spec) as unknown as { paths: Record<string, { get: { responses: Record<string, Record<string, string>> } }> };
    changed.paths["/v1/vulns/{id}.json"].get.responses["404"].description = "Otro texto";
    expect(() => buildModel({ spec: changed })).toThrow("clave de texto repetida: response.NotFound");
  });
});

describe("descripciones de campo (VS-DOCREF-2)", () => {
  const changesSchema = JSON.parse(readFileSync(resolve(process.cwd(), "../schema/changes-1.1.0.json"), "utf8"));
  const typesDesc: string = changesSchema.$defs?.change_entry?.properties?.types?.description ?? changesSchema.properties.entries.items.properties.types.description;
  const field = (model: ReturnType<typeof buildModel>["model"], key: string, path: string) =>
    model.documents.find((d) => d.key === key)?.fields.find((f) => f.path === path);

  it("si el esquema describe el campo, la página usa esa descripción y no la del catálogo", () => {
    expect(typesDesc).toBeTruthy();
    expect(field(buildModel().model, "changes", "entries[].types")?.desc?.es).toBe(typesDesc);
    expect(fieldKeys).not.toContain("changes/entries[].types");
  });

  it("si la descripción del esquema cambia, su inglés caduca", () => {
    const stale = { ...catalog, text: { ...catalog.text, "field.changes/entries[].types": { src: hash("otro texto"), en: "x" } } };
    expect(field(buildModel({ catalog: stale }).model, "changes", "entries[].types")?.desc).toEqual({ es: typesDesc, en: null });
  });

  it("el inglés de un campo descrito en el esquema está al día", () => {
    expect(field(buildModel().model, "changes", "entries[].types")?.desc?.en).toBeTruthy();
  });

  it("también lee la descripción de `additionalProperties`", () => {
    const desc = field(buildModel().model, "cost", "months[].donations_by_channel.*")?.desc;
    const cost = (spec as unknown as { components: { schemas: Record<string, { properties: Record<string, { items: { properties: Record<string, { additionalProperties: { description: string } }> } }> }> } }).components.schemas.Cost;
    expect(desc?.es).toBe(cost.properties.months.items.properties.donations_by_channel.additionalProperties.description);
    expect(fieldKeys).not.toContain("cost/months[].donations_by_channel.*");
  });

  it("una sustitución del catálogo se aplica solo mientras el texto del esquema es el mismo", () => {
    const id = "today-flow/device_type_counts";
    const schemaText = sources[`field.${id}`];
    const fix = { src: hash(schemaText), why: "prueba", es: "Texto sustituto", en: "Replacement text" };
    const applied = { ...catalog, override: { [id]: fix } };
    expect(field(buildModel({ catalog: applied }).model, "today-flow", "device_type_counts")?.desc).toEqual({ es: fix.es, en: fix.en });
    const stale = { ...catalog, override: { [id]: { ...fix, src: hash("otro texto") } } };
    expect(field(buildModel({ catalog: stale }).model, "today-flow", "device_type_counts")?.desc?.es).toBe(schemaText);
  });

  it("ninguna sustitución sobra: cada una se aplica de verdad, porque su hash es el del texto actual del esquema", () => {
    // Con la sustitución puesta, el texto del esquema no pasa por `sources`: se lee sin ellas.
    const { sources: schemaTexts } = buildModel({ catalog: { ...catalog, override: {} } });
    const overrides = catalog.override ?? {};
    const notApplied = Object.entries(overrides)
      .filter(([id, o]) => o.src !== hash(schemaTexts[`field.${id}`] ?? ""))
      .map(([id]) => id);
    expect(notApplied).toEqual([]);
  });

  it("los cuatro textos que se tapaban ya salen del esquema, sin sustitución", () => {
    const ids = [
      "feed/database_specific.vuln_sentinel.signals.fix.first_fixed_at",
      "feed/database_specific.vuln_sentinel.signals.kev.due_date",
      "alerts-latest/alerts[].kev_due_date",
      "today-flow/device_type_counts",
    ];
    for (const id of ids) {
      expect(catalog.override?.[id], id).toBeUndefined();
      expect(catalog.text[`field.${id}`]?.en, id).toBeTruthy();
      expect(sources[`field.${id}`], id).toBeTruthy();
    }
  });
});

describe("textos (VS-DOCREF-2)", () => {
  it.each([
    ["/docs/referencia", "CISA KEV (catálogo de vulnerabilidades explotadas)"],
    ["/en/docs/reference", "CISA KEV (the catalog of exploited vulnerabilities)"],
  ])("%s: KEV va desarrollado la primera vez que sale", async (path, expanded) => {
    const text = (await paint(path)).textContent ?? "";
    const first = text.search(/\bKEV\b/);
    expect(first).toBeGreaterThan(-1);
    expect(text.slice(first - "CISA ".length, first - "CISA ".length + expanded.length)).toBe(expanded);
  });

  it("el feed `alerts` son las CVE con alerta, no «las de nivel A, B o C»", () => {
    const feed = sources["param.Feed"];
    expect(feed).not.toMatch(/nivel A, B o C/);
    expect(feed).toMatch(/solo las CVE con alerta, y el cambio con el que una deja de tenerla/);
  });

  it.each([
    ["/docs/referencia", ["rutas", "códigos", "campos"]],
    ["/en/docs/reference", ["routes", "codes", "fields"]],
  ])("%s: la entradilla no repite la lista de rutas, códigos y campos", async (path, words) => {
    const lead = (await paint(path)).querySelector(".vs-lead")?.textContent ?? "";
    for (const word of words) expect(lead.toLowerCase().split(word).length - 1, `«${word}» en «${lead}»`).toBe(1);
  });
});

describe("ejemplos (VS-DOCREF-2)", () => {
  /** Huella RFC 7638 de una clave EC, calculada aquí sin el código del build. */
  const thumbprint = (k: { crv: string; kty: string; x: string; y: string }) =>
    createHash("sha256").update(`{"crv":"${k.crv}","kty":"${k.kty}","x":"${k.x}","y":"${k.y}"}`).digest("base64url");

  it("el build calcula la huella igual que este test", () => {
    const k = { crv: "P-256", kty: "EC", x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" };
    expect(buildThumbprint(k)).toBe(thumbprint(k));
  });

  const keys = reference.routes.find((r) => r.id === "getKeys")?.example?.body as { keys: { crv: string; kty: string; x: string; y: string; kid: string }[] };
  const isThumbprint = keys.keys.every((k) => k.kid === thumbprint(k));

  it("el modelo sabe si el kid del ejemplo es la huella", () => {
    expect(reference.exampleKidIsThumbprint).toBe(isThumbprint);
  });

  it.each([
    ["/docs/referencia", /claves y firmas de desarrollo, no las de producción/, /no es la huella RFC 7638/],
    ["/en/docs/reference", /development keys and signatures, not the production ones/, /not the RFC 7638 thumbprint/],
  ])("%s: la nota dice que claves y firmas son de desarrollo, y que el kid no es la huella solo si no lo es", async (path, dev, notThumb) => {
    const root = await paint(path);
    for (const route of ["/.well-known/vuln-sentinel/keys.json", "/v1/vulns/{id}.json.jws"]) {
      const note = root.querySelector(`[data-route="${route}"] details p`)?.textContent ?? "";
      expect(note, route).toMatch(dev);
      expect(notThumb.test(note), route).toBe(!isThumbprint);
    }
    const plain = root.querySelector('[data-route="/v1/vulns/{id}.json"] details p')?.textContent ?? "";
    expect(plain).toMatch(dev);
    expect(notThumb.test(plain), "un ejemplo sin kid no habla del kid").toBe(false);
  });
});

describe("catálogo: nada sin traducir ni sin describir, y nada de sobra", () => {
  it("cada texto del OpenAPI y cada descripción de los esquemas tiene su inglés al día", () => {
    const pending = Object.entries(sources).filter(([key, es]) => !catalog.text[key]?.en || catalog.text[key].src !== hash(es));
    expect(pending.map(([key]) => key)).toEqual([]);
    expect(Object.keys(catalog.text).filter((key) => !(key in sources))).toEqual([]);
  });

  it("cada campo tiene descripción en los dos idiomas", () => {
    expect(fieldKeys.filter((key) => !catalog.fields[key]?.[0] || !catalog.fields[key]?.[1])).toEqual([]);
    expect(Object.keys(catalog.fields).filter((key) => !fieldKeys.includes(key))).toEqual([]);
  });

  it("cada ruta tiene ejemplo y cada documento con cuerpo, sus campos", () => {
    expect(reference.routes.filter((r) => !r.example).map((r) => r.path)).toEqual([]);
    expect(reference.documents.filter((d) => d.fields.length === 0).map((d) => d.key)).toEqual([]);
  });
});
