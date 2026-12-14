import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import reference from "virtual:api-reference";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "@/App";
import { setLang } from "@/i18n";
import { buildModel, hash, readSpec } from "../../scripts/api-reference.mjs";

/**
 * Referencia de la API (VS-DOCREF-1): la página lista todo lo del OpenAPI y ningún texto se queda sin
 * su inglés ni su descripción. Que cada código sea cierto lo comprueba `e2e/referencia.spec.ts`.
 */

const spec = readSpec();
const catalog = JSON.parse(readFileSync(resolve(process.cwd(), "reference/catalog.json"), "utf8")) as {
  text: Record<string, { src: string; en: string }>;
  fields: Record<string, [string, string]>;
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

describe("catálogo: nada sin traducir ni sin describir, y nada de sobra", () => {
  it("cada texto del OpenAPI tiene su inglés al día", () => {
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
