import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Referencia de la API (VS-DOCREF-1 y 2): cada ruta que lista la página responde en el montaje local
 * con cada código que la página dice, y con las cabeceras `ETag`, `Cache-Control` y `X-VS-Schema`
 * que la página dice. Rutas, códigos y cabeceras se leen de lo pintado; un código sin caso hace
 * fallar la prueba. Cuatro montajes (`playwright.data.config.ts`): el de datos, con documento del
 * día; uno sin documento (404 del día); uno como la API en Azure (`--unsigned`: sin clave, con lo
 * que guardó publish; 503 solo en la cabeza y en lo sellado después de la última publicación) y uno
 * sin ninguna firma guardada (`--no-signatures`: 503 de las demás firmas y del JWKS).
 */

const port = (name: string, or: number) => Number(process.env[name] ?? or);
const NO_DOC = `http://127.0.0.1:${port("VS_REF_NODOC_PORT", 8791)}`;
const AZURE = `http://127.0.0.1:${port("VS_REF_NOKEY_PORT", 8792)}`;
const NO_SIG = `http://127.0.0.1:${port("VS_REF_NOSIG_PORT", 8793)}`;
/** Sellada después de la última publicación del montaje (`tests/portal_fixture.py`, `LATE_HOUR`). */
const LATE_HOUR = "/v1/feed/all/changes/2099-03-01T16.json";

const examples = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "..", "reference", "examples.json"), "utf8")) as Record<string, { request: string }>;
/** La URL del ejemplo de una operación: la que la propia página enseña. */
const ex = (op: string) => examples[op].request;

const OLD_CURSOR = "since=2099-01-01T00:00:00Z,VS-CVE-2099-0001";
const NOPE = "VS-CVE-2099-999999";
/** El resumen solo existe de un día cerrado; en el montaje de datos, «hoy» es el 2099-03-01. */
const DIGEST = "/v1/digest/2099-02-28.json";
const jws = (url: string) => (url.includes("?") ? url.replace("?", ".jws?") : `${url}.jws`);

type Case = string | { url: string; base: string };
const azure = (url: string): Case => ({ url, base: AZURE });
const noSig = (url: string): Case => ({ url, base: NO_SIG });
const noDoc = (url: string): Case => ({ url, base: NO_DOC });

/** Ruta de la página → código → petición que lo provoca. El 304 sale de repetir el 200 con su ETag. */
function cases(): Record<string, Record<string, Case>> {
  const changes = ex("getChanges");
  const hour = ex("getSealedHour");
  const latest = ex("getAlertsLatest");
  const vuln = ex("getVuln");
  const today = ex("getTodayFlow");
  const day = ex("getDayFlow");
  const keys = ex("getKeys");
  const daily = ex("getMetricsDaily");
  const cost = ex("getMetricsCost");
  return {
    "/v1/feed/{feed}/changes": { 200: changes, 304: changes, 400: `${changes}?limit=0`, 404: "/v1/feed/otro/changes", 410: `${changes}?${OLD_CURSOR}` },
    "/v1/feed/{feed}/changes.jws": { 200: jws(changes), 400: `${jws(changes)}?limit=0`, 404: "/v1/feed/otro/changes.jws", 410: `${jws(changes)}?${OLD_CURSOR}`, 503: azure(jws(changes)) },
    "/v1/feed/{feed}/changes/{hour}.json": { 200: hour, 304: hour, 400: "/v1/feed/all/changes/no-es-una-hora.json", 404: "/v1/feed/all/changes/2099-03-02T10.json", 410: "/v1/feed/all/changes/2099-01-01T00.json" },
    "/v1/feed/{feed}/changes/{hour}.json.jws": { 200: jws(hour), 400: "/v1/feed/all/changes/no-es-una-hora.json.jws", 404: "/v1/feed/all/changes/2099-03-02T10.json.jws", 410: "/v1/feed/all/changes/2099-01-01T00.json.jws", 503: azure(jws(LATE_HOUR)) },
    "/v1/feed/alerts/latest.json": { 200: latest, 304: latest },
    "/v1/feed/alerts/latest.json.jws": { 200: jws(latest), 503: noSig(jws(latest)) },
    "/v1/vulns/{id}.json": { 200: vuln, 304: vuln, 404: `/v1/vulns/${NOPE}.json` },
    "/v1/vulns/{id}.json.jws": { 200: jws(vuln), 404: `/v1/vulns/${NOPE}.json.jws`, 503: noSig(jws(vuln)) },
    "/v1/digest/{day}.json": { 200: DIGEST, 304: DIGEST, 400: "/v1/digest/no-es-un-dia.json", 404: "/v1/digest/2099-03-02.json", 410: "/v1/digest/2099-01-01.json" },
    "/v1/digest/{day}.json.jws": { 200: jws(DIGEST), 400: "/v1/digest/no-es-un-dia.json.jws", 404: "/v1/digest/2099-03-02.json.jws", 410: "/v1/digest/2099-01-01.json.jws", 503: noSig(jws(DIGEST)) },
    "/v1/today/flow.json": { 200: today, 304: today, 404: noDoc(today) },
    "/v1/today/flow.json.jws": { 200: jws(today), 404: noDoc(jws(today)), 503: noSig(jws(today)) },
    "/v1/days/{day}/flow.json": { 200: day, 304: day, 400: "/v1/days/no-es-un-dia/flow.json", 404: "/v1/days/2099-01-01/flow.json" },
    "/v1/days/{day}/flow.json.jws": { 200: jws(day), 400: "/v1/days/no-es-un-dia/flow.json.jws", 404: "/v1/days/2099-01-01/flow.json.jws", 503: noSig(jws(day)) },
    "/.well-known/vuln-sentinel/keys.json": { 200: keys, 304: keys, 503: noSig(keys) },
    "/v1/metrics/daily.json": { 200: daily, 304: daily, 400: "/v1/metrics/daily.json?from=ayer", 404: "/v1/metrics/daily.json?metric=donations.sats" },
    "/v1/metrics/cost.json": { 200: cost, 304: cost, 400: "/v1/metrics/cost.json?from=2099-1" },
  };
}

/** La respuesta del caso; para el 304, la del 200 repetida con su `ETag`. */
async function fetchCase(request: APIRequestContext, c: Case, code: string): Promise<APIResponse> {
  const url = typeof c === "string" ? c : `${c.base}${c.url}`;
  if (code !== "304") return request.get(url);
  const first = await request.get(url);
  const etag = first.headers()["etag"];
  expect(etag, `${url} sin ETag`).toBeTruthy();
  return request.get(url, { headers: { "If-None-Match": etag } });
}

/** Cabeceras de contrato: las que la página lista para cada respuesta. */
const CONTRACT = ["ETag", "Cache-Control", "X-VS-Schema"];
const ETAG = /^"[0-9a-f]{64}"$/;

type Header = { name: string; value: string | null; required: boolean };

/** Lo que la página dice de una cabecera de contrato, frente a lo que llega. */
function checkHeader(where: string, name: string, listed: Header | undefined, got: string | undefined) {
  if (!listed) {
    expect(got, `${where}: llega ${name} y la página no la lista`).toBeUndefined();
    return;
  }
  if (got === undefined) {
    expect(listed.required, `${where}: la página dice que siempre llega ${name}`).toBe(false);
    return;
  }
  if (name === "ETag") expect(got, `${where}: ETag`).toMatch(ETAG);
  // Valor fijo (`const`) o uno de varios (`enum`, pintado «a | b»).
  if (listed.value !== null) expect(listed.value.split(" | "), `${where}: ${name}`).toContain(got);
}

test("cada ruta de la página responde con cada código y cada cabecera que dice", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.goto("/docs/referencia");
  await expect(page.getByTestId("reference")).toBeVisible();
  const listed = await page.locator("[data-route]").evaluateAll((sections) =>
    sections.map((s) => ({
      route: s.getAttribute("data-route")!,
      responses: [...s.querySelectorAll("[data-code]")].map((r) => ({
        code: r.getAttribute("data-code")!,
        headers: [...r.querySelectorAll("[data-header]")].map((h) => ({
          name: h.getAttribute("data-header")!,
          value: h.getAttribute("data-value"),
          required: h.getAttribute("data-required") === "true",
        })),
      })),
    })),
  );
  const table = cases();
  expect(listed.map((l) => l.route).sort()).toEqual(Object.keys(table).sort());
  for (const { route, responses } of listed) {
    expect(responses.length, route).toBeGreaterThan(0);
    for (const { code, headers } of responses) {
      const c = table[route][code];
      expect(c, `${route}: la página dice ${code} y no hay caso que lo provoque`).toBeDefined();
      const resp = await fetchCase(request, c, code);
      const where = `${route} ${code}`;
      expect(resp.status(), where).toBe(Number(code));
      // X-VS-Schema la lista cada respuesta de la página: si faltara en una, también es un fallo.
      expect(headers.map((h) => h.name), where).toContain("X-VS-Schema");
      for (const name of CONTRACT) {
        checkHeader(where, name, headers.find((h) => h.name === name), resp.headers()[name.toLowerCase()]);
      }
    }
  }
});

test("como la API en Azure: sirve las firmas y el JWKS que guardó publish", async ({ request }) => {
  const keys = await request.get(`${AZURE}${ex("getKeys")}`);
  expect(keys.status()).toBe(200);
  const signed = [ex("getSealedHour"), ex("getAlertsLatest"), ex("getVuln"), DIGEST, ex("getTodayFlow"), ex("getDayFlow")];
  for (const url of signed) expect((await request.get(`${AZURE}${jws(url)}`)).status(), url).toBe(200);
  // Lo que Azure no puede firmar: la cabeza del índice y lo sellado tras la última publicación.
  for (const url of [jws(ex("getChanges")), jws(LATE_HOUR)]) expect((await request.get(`${AZURE}${url}`)).status(), url).toBe(503);
});

for (const theme of ["dark", "light"] as const) {
  for (const url of ["/docs/referencia", "/en/docs/reference"]) {
    test(`${url} (${theme}) pasa axe también con todo desplegado, y no desborda a 390 px`, async ({ page }) => {
      test.setTimeout(90_000); // con todas las tablas abiertas, axe recorre miles de nodos
      await page.addInitScript((t) => window.localStorage.setItem("vs-theme", t), theme);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(url);
      await expect(page.getByTestId("reference")).toBeVisible();
      await page.locator("details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  }
}
