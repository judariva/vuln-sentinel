import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Referencia de la API (VS-DOCREF-1): cada ruta que lista la página responde en el montaje local con
 * cada código que la página dice. Rutas y códigos se leen de lo pintado; un código sin caso hace
 * fallar la prueba. Tres montajes (`playwright.data.config.ts`): el de datos, con documento del día;
 * uno sin documento (404 del día) y uno sin clave, como la API en Azure (503 de las firmas).
 */

const port = (name: string, or: number) => Number(process.env[name] ?? or);
const NO_DOC = `http://127.0.0.1:${port("VS_REF_NODOC_PORT", 8791)}`;
const NO_KEY = `http://127.0.0.1:${port("VS_REF_NOKEY_PORT", 8792)}`;

const examples = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "..", "reference", "examples.json"), "utf8")) as Record<string, { request: string }>;
/** La URL del ejemplo de una operación: la que la propia página enseña. */
const ex = (op: string) => examples[op].request;

const OLD_CURSOR = "since=2099-01-01T00:00:00Z,VS-CVE-2099-0001";
const NOPE = "VS-CVE-2099-999999";
/** El resumen solo existe de un día cerrado; en el montaje de datos, «hoy» es el 2099-03-01. */
const DIGEST = "/v1/digest/2099-02-28.json";
const jws = (url: string) => (url.includes("?") ? url.replace("?", ".jws?") : `${url}.jws`);

type Case = string | { url: string; base: string };
const unsigned = (url: string): Case => ({ url, base: NO_KEY });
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
    "/v1/feed/{feed}/changes.jws": { 200: jws(changes), 400: `${jws(changes)}?limit=0`, 404: "/v1/feed/otro/changes.jws", 410: `${jws(changes)}?${OLD_CURSOR}`, 503: unsigned(jws(changes)) },
    "/v1/feed/{feed}/changes/{hour}.json": { 200: hour, 304: hour, 400: "/v1/feed/all/changes/no-es-una-hora.json", 404: "/v1/feed/all/changes/2099-03-02T10.json", 410: "/v1/feed/all/changes/2099-01-01T00.json" },
    "/v1/feed/{feed}/changes/{hour}.json.jws": { 200: jws(hour), 400: "/v1/feed/all/changes/no-es-una-hora.json.jws", 404: "/v1/feed/all/changes/2099-03-02T10.json.jws", 410: "/v1/feed/all/changes/2099-01-01T00.json.jws", 503: unsigned(jws(hour)) },
    "/v1/feed/alerts/latest.json": { 200: latest, 304: latest },
    "/v1/feed/alerts/latest.json.jws": { 200: jws(latest), 503: unsigned(jws(latest)) },
    "/v1/vulns/{id}.json": { 200: vuln, 304: vuln, 404: `/v1/vulns/${NOPE}.json` },
    "/v1/vulns/{id}.json.jws": { 200: jws(vuln), 404: `/v1/vulns/${NOPE}.json.jws`, 503: unsigned(jws(vuln)) },
    "/v1/digest/{day}.json": { 200: DIGEST, 304: DIGEST, 400: "/v1/digest/no-es-un-dia.json", 404: "/v1/digest/2099-03-02.json", 410: "/v1/digest/2099-01-01.json" },
    "/v1/digest/{day}.json.jws": { 200: jws(DIGEST), 400: "/v1/digest/no-es-un-dia.json.jws", 404: "/v1/digest/2099-03-02.json.jws", 410: "/v1/digest/2099-01-01.json.jws", 503: unsigned(jws(DIGEST)) },
    "/v1/today/flow.json": { 200: today, 304: today, 404: noDoc(today) },
    "/v1/today/flow.json.jws": { 200: jws(today), 404: noDoc(jws(today)), 503: unsigned(jws(today)) },
    "/v1/days/{day}/flow.json": { 200: day, 304: day, 400: "/v1/days/no-es-un-dia/flow.json", 404: "/v1/days/2099-01-01/flow.json" },
    "/v1/days/{day}/flow.json.jws": { 200: jws(day), 400: "/v1/days/no-es-un-dia/flow.json.jws", 404: "/v1/days/2099-01-01/flow.json.jws", 503: unsigned(jws(day)) },
    "/.well-known/vuln-sentinel/keys.json": { 200: keys, 304: keys },
    "/v1/metrics/daily.json": { 200: daily, 304: daily, 400: "/v1/metrics/daily.json?from=ayer", 404: "/v1/metrics/daily.json?metric=donations.sats" },
    "/v1/metrics/cost.json": { 200: cost, 304: cost, 400: "/v1/metrics/cost.json?from=2099-1" },
  };
}

async function status(request: APIRequestContext, c: Case, code: string): Promise<number> {
  const url = typeof c === "string" ? c : `${c.base}${c.url}`;
  if (code !== "304") return (await request.get(url)).status();
  const first = await request.get(url);
  const etag = first.headers()["etag"];
  expect(etag, `${url} sin ETag`).toBeTruthy();
  return (await request.get(url, { headers: { "If-None-Match": etag } })).status();
}

test("cada ruta de la página responde con cada código que dice", async ({ page, request }) => {
  await page.goto("/docs/referencia");
  await expect(page.getByTestId("reference")).toBeVisible();
  const listed = await page.locator("[data-route]").evaluateAll((sections) =>
    sections.map((s) => ({ route: s.getAttribute("data-route")!, codes: [...s.querySelectorAll("[data-code]")].map((r) => r.getAttribute("data-code")!) })),
  );
  const table = cases();
  expect(listed.map((l) => l.route).sort()).toEqual(Object.keys(table).sort());
  for (const { route, codes } of listed) {
    expect(codes.length, route).toBeGreaterThan(0);
    for (const code of codes) {
      const c = table[route][code];
      expect(c, `${route}: la página dice ${code} y no hay caso que lo provoque`).toBeDefined();
      expect(await status(request, c, code), `${route} ${code}`).toBe(Number(code));
    }
  }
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
