import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Datos correctos (VS-DATA-2, CA-8): contra el montaje local con volumen y documento del día
 * (`playwright.data.config.ts`), cada cifra corregida del portal es la que da la API. Donde hace
 * falta un caso que el fixture no tiene (feed cortado, `observed_at: null`, una CVE retirada), la
 * respuesta de la API se altera en el navegador con `page.route`: el portal no sabe la diferencia.
 */

type Json = Record<string, unknown>;
type Run = { source: string; status: string; started_at: string; finished_at: string | null };
type Row = { day: string; metric: string; dimension: string; value: number };

async function api<T = Json>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(path);
  expect(res.ok(), path).toBe(true);
  return (await res.json()) as T;
}

/** Solo las cifras: el formato de miles depende del idioma. */
const digits = (s: string | null) => (s ?? "").replace(/\D/g, "");
const utc = (iso: string) => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`;

async function openData(page: Page, caption: string) {
  const details = page.locator("details", { has: page.locator("caption", { hasText: caption }) });
  await details.locator("summary").click();
  return details.locator("table");
}

test("Alertas: el contador de activas es el de latest.json sin las retiradas (CA-5)", async ({ page, request }) => {
  const latest = await api<{ alerts: { withdrawn?: boolean }[] }>(request, "/v1/feed/alerts/latest.json");
  const active = latest.alerts.filter((a) => a.withdrawn !== true).length;
  await page.goto("/alertas");
  await expect(page.getByTestId("alerts-count")).toContainText(`${active} alerta${active === 1 ? "" : "s"} vigente${active === 1 ? "" : "s"}.`);
});

test("Alertas: con una retirada, el contador la deja fuera y lo dice (CA-5)", async ({ page, request }) => {
  const latest = await api<{ alerts: Json[] }>(request, "/v1/feed/alerts/latest.json");
  expect(latest.alerts.length).toBeGreaterThan(1);
  const withdrawn = { ...latest, alerts: latest.alerts.map((a, i) => (i === 0 ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)) };
  await page.route("**/v1/feed/alerts/latest.json", (r) => r.fulfill({ json: withdrawn }));
  await page.goto("/alertas");
  const n = latest.alerts.length - 1;
  await expect(page.getByTestId("alerts-count")).toContainText(`${n} alerta${n === 1 ? "" : "s"} vigente${n === 1 ? "" : "s"}. Y 1 retirada`);
});

test("Fuentes: lecturas y última lectura correcta, las de source_runs del documento del día (CA-4)", async ({ page, request }) => {
  const flow = await api<{ source_runs: Run[] }>(request, "/v1/today/flow.json");
  const runs = flow.source_runs;
  expect(runs.length).toBeGreaterThan(0);
  await page.goto("/fuentes");
  const table = page.getByTestId("sources-table");
  await expect(table).toBeVisible();
  for (const name of new Set(runs.map((r) => r.source))) {
    const mine = runs.filter((r) => r.source === name);
    const oks = mine.filter((r) => r.status === "ok").map((r) => r.finished_at ?? r.started_at).sort((a, b) => Date.parse(a) - Date.parse(b));
    const row = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
    await expect(row.getByTestId("source-runs")).toHaveText(runs.length >= 1000 ? `al menos ${mine.length}` : String(mine.length));
    if (oks.length) await expect(row).toContainText(utc(oks.at(-1)!));
  }
});

test("Fuentes: una lectura correcta con finished_at: null cuenta como última lectura correcta (CA-4)", async ({ page, request }) => {
  const flow = await api<Json & { source_runs: Run[] }>(request, "/v1/today/flow.json");
  const last = [...flow.source_runs].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at)).at(-1)!;
  const late = new Date(Date.parse(last.started_at) + 60_000).toISOString().replace(".000Z", "Z");
  const extra: Run = { ...last, status: "ok", started_at: late, finished_at: null };
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ json: { ...flow, source_runs: [...flow.source_runs, extra] } }));
  await page.goto("/fuentes");
  const row = page.getByTestId("sources-table").getByRole("row").filter({ has: page.getByRole("rowheader", { name: last.source, exact: true }) });
  await expect(row).toContainText(utc(late));
});

/**
 * Alertas por nivel tras restar las retiradas (CVE Program), como las publica el portal (cifra 1).
 * Un documento anterior a 1.2.0 no dice cuáles son: `counts` tal cual.
 */
function levelsMinusWithdrawn(flow: { schema_version?: string; counts: Record<string, number>; cves?: { level_final: string; withdrawn?: boolean }[] }): Record<string, number> {
  const withdrawnAware = !["1.0.0", "1.1.0"].includes(flow.schema_version ?? "1.0.0");
  const out: Record<string, number> = { A: flow.counts.A, B: flow.counts.B, C: flow.counts.C };
  if (withdrawnAware) for (const c of flow.cves ?? []) if (c.withdrawn === true && c.level_final in out) out[c.level_final]--;
  return out;
}

test("Inicio con el feed de alertas cortado: «Sin datos», nunca 0 ni «ningún equipo afectado» (CA-1)", async ({ page }) => {
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.route("**/v1/feed/alerts/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByTestId("feed-error")).toBeVisible();
  const kpis = page.getByTestId("kpis");
  for (const lv of ["A", "B", "C"]) await expect(kpis.locator(".vs-kpi", { hasText: `Nivel ${lv} hoy` }).locator("b")).toHaveText(`${lv}Sin datos`);
  await expect(page.getByTestId("plan-summary")).not.toContainText("Ningún equipo afectado");
  await expect(page.getByTestId("river-summary")).toContainText("sin datos");
});

test("Inicio con el documento del día: A, B y C son los de flow.json (mutante de CA-1)", async ({ page, request }) => {
  const flow = await api<Parameters<typeof levelsMinusWithdrawn>[0]>(request, "/v1/today/flow.json");
  const want = levelsMinusWithdrawn(flow);
  await page.goto("/");
  const kpis = page.getByTestId("kpis");
  for (const lv of ["A", "B", "C"]) {
    await expect(kpis.locator(".vs-kpi", { hasText: `Nivel ${lv} hoy` }).locator("[data-value]")).toHaveAttribute("data-value", String(want[lv]));
  }
});

test("Hoy carga un documento con observed_at y since a null (CA-3)", async ({ page, request }) => {
  const flow = await api<Json & { cves: Json[]; sources: Json[] }>(request, "/v1/today/flow.json");
  const doc = { ...flow, cves: flow.cves.map((c, i) => (i === 0 ? { ...c, observed_at: null } : c)), sources: flow.sources.map((s, i) => (i === 0 ? { ...s, since: null } : s)) };
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ json: doc }));
  await page.goto("/hoy");
  await expect(page.locator('[data-chart="radar"]')).toHaveAttribute("data-status", "real");
  await expect(page.getByTestId("flow-missing")).toHaveCount(0);
});

test("Tendencias: revisados por tipo y «Sin clasificar», los de /v1/metrics/daily.json; la suma por tipo es el total (CA-6, CA-7)", async ({ page, request }) => {
  const m = await api<{ from: string; to: string; rows: Row[] }>(request, "/v1/metrics/daily.json");
  const sum = (metric: string, dim: (d: string) => boolean) => m.rows.filter((r) => r.metric === metric && dim(r.dimension)).reduce((n, r) => n + r.value, 0);
  const reviewedServer = sum("ingested.by_device_type", (d) => d === "server");
  const reviewedUnknown = sum("ingested.by_device_type", (d) => d === "unknown");
  const alertedUnknown = sum("alerts.by_device_type", (d) => d.endsWith(":unknown"));
  const alerted = sum("funnel.alerted", () => true);
  expect(reviewedServer).toBeGreaterThan(0);
  await page.goto("/tendencias");
  await expect(page.getByTestId("radar-links")).toBeVisible();
  // La serie de revisados por tipo es la real: el pie lo dice y la nota de «simulados» no está.
  await expect(page.locator("body")).toContainText("y las CVE revisadas por tipo en los últimos 30.");
  await expect(page.locator("body")).not.toContainText("Las CVE revisadas por tipo de equipo van simuladas");
  const table = await openData(page, "Evaluaciones con alerta por tipo de equipo");
  const row = (label: string) => table.locator("tr", { hasText: label });
  await expect(row("Servidor")).toBeVisible();
  expect(digits(await row("Servidor").locator("td").nth(3).textContent())).toBe(String(reviewedServer));
  await expect(row("Sin clasificar").locator("td").nth(1)).toHaveText(String(alertedUnknown));
  expect(digits(await row("Sin clasificar").locator("td").nth(3).textContent())).toBe(String(reviewedUnknown));
  await expect(row("Total").locator("td").nth(1)).toHaveText(String(alerted));
});

test("En vivo: «Decisiones» con el número de flow.json y en singular si es una (es y en)", async ({ page, request }) => {
  const flow = await api<Parameters<typeof levelsMinusWithdrawn>[0] & { counts: Record<string, number> }>(request, "/v1/today/flow.json");
  const lv = levelsMinusWithdrawn(flow);
  const n = lv.A + lv.B + lv.C;
  await page.goto("/en-vivo");
  await expect(page.locator("#bay-dec")).toContainText(n === 1 ? /(^|\D)1 alerta(?!s)/ : `${n} alertas`);
  const one = { ...flow, counts: { ...flow.counts, A: 1, B: 0, C: 0, none: flow.counts.none + n - 1, candidates: 0 } };
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ json: one }));
  await page.goto("/en/live");
  await expect(page.locator("#bay-dec")).toContainText(/(^|\D)1 alert(?!s)/);
});

/** El documento del día sin ninguna alerta: las CVE sin nivel y sus recuentos, de la propia API. */
async function quietFlow(request: APIRequestContext) {
  const flow = await api<Json & { cves: { level_final: string }[]; counts: Record<string, number> }>(request, "/v1/today/flow.json");
  const none = flow.counts.none;
  const counts = { ...flow.counts, ingested: none, eligible: Math.min(flow.counts.eligible, none), candidates: 0, A: 0, B: 0, C: 0 };
  return { ...flow, counts, cves: flow.cves.filter((c) => c.level_final === "none"), discard_counts: undefined, device_type_counts: undefined };
}

test("Inicio y Hoy sin alertas del día: «siguen n alertas vigentes» con las de latest.json (CA-2)", async ({ page, request }) => {
  const latest = await api<{ alerts: { level: string; withdrawn?: boolean }[] }>(request, "/v1/feed/alerts/latest.json");
  const n = latest.alerts.filter((a) => a.withdrawn !== true && ["A", "B", "C"].includes(a.level)).length;
  expect(n).toBeGreaterThan(1);
  const doc = await quietFlow(request);
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ json: doc }));
  await page.goto("/");
  await expect(page.getByTestId("cards-empty")).toContainText(`siguen ${n} alertas vigentes de días anteriores`);
  await expect(page.getByTestId("plan-summary")).toContainText(`siguen ${n} alertas vigentes de días anteriores`);
  await page.goto("/hoy");
  await expect(page.getByTestId("today-active")).toContainText(`Siguen ${n} alertas vigentes de días anteriores.`);
});

test("Fuentes con `sources: []` en la cabeza: las del documento del día (CA-4)", async ({ page, request }) => {
  const flow = await api<{ sources: { name: string }[]; source_runs: Run[] }>(request, "/v1/today/flow.json");
  expect(flow.sources.length).toBeGreaterThan(0);
  const head = await api(request, "/v1/feed/all/changes?limit=1");
  await page.route(/\/v1\/feed\/all\/changes/, (r) => r.fulfill({ json: { ...head, sources: [] } }));
  await page.goto("/fuentes");
  const table = page.getByTestId("sources-table");
  await expect(table.getByRole("rowheader")).toHaveCount(flow.sources.length);
  for (const { name } of flow.sources) {
    const row = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
    await expect(row.getByTestId("source-runs")).toHaveText(String(flow.source_runs.filter((r) => r.source === name).length));
  }
});

test("Ficha que la API no tiene: el texto dice que no está en el feed (CA-6)", async ({ page, request }) => {
  expect((await request.get("/v1/vulns/VS-CVE-2099-999999.json")).status()).toBe(404);
  await page.goto("/alertas/VS-CVE-2099-999999");
  const nf = page.getByTestId("alert-not-found");
  await expect(nf).toContainText("no está en el feed completo");
});

// -- VS-DATA-3 -------------------------------------------------------------------------------------

test("Hoy con las fichas caídas: «sin ficha», nunca «hay versión corregida» (D3-1)", async ({ page }) => {
  await page.route("**/v1/vulns/**", (r) => r.abort());
  await page.goto("/hoy");
  const table = await openData(page, "Cuánto llevan abiertas las alertas con novedad hoy");
  await expect(table).toContainText("sin ficha: no se sabe si hay versión corregida");
  await expect(table).not.toContainText("hay versión corregida; fecha desconocida");
});

/** El índice de cambios de alertas con una página más de las que lee el portal (`complete: false`). */
async function cutAlertChanges(page: Page, request: APIRequestContext) {
  const head = await api<Json>(request, "/v1/feed/alerts/changes");
  await page.route(/\/v1\/feed\/alerts\/changes/, (r) => r.fulfill({ json: { ...head, has_more: true, next: "2000-01-01T00:00:00Z,VS-CVE-2000-0001" } }));
  return head as Json & { entries: { id: string; modified: string }[] };
}

test("Hoy sin documento y con el feed de alertas a medias: ni «ninguna» ni cifra exacta (D3-5)", async ({ page, request }) => {
  await cutAlertChanges(page, request);
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.goto("/hoy");
  await expect(page.getByTestId("today-cut")).toContainText("El feed de alertas no se ha leído entero");
  await expect(page.locator("#hoy-alertas")).not.toContainText("Ninguna");
  await expect(page.locator("#hoy-alertas")).toHaveText(/^(Al menos \d+ alertas? con novedad hoy|Alertas con novedad hoy)/);
});

test("En vivo sin documento ni latest.json: «Decisiones» no reparte por nivel (D3-5)", async ({ page }) => {
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.route("**/v1/feed/alerts/latest.json", (r) => r.abort());
  await page.goto("/en-vivo");
  const bay = page.locator("#bay-dec").locator("..");
  await expect(bay).toContainText("Sin latest.json no se sabe cuáles están retiradas");
  await expect(bay.getByTestId("bay-levels")).toHaveCount(0);
});

test("Inicio con el feed cortado: el embudo no da cifra de alertas y la media es la de /v1/metrics/daily.json (CA-1)", async ({ page, request }) => {
  const m = await api<{ to: string; rows: Row[] }>(request, "/v1/metrics/daily.json");
  // «Hoy» es el día siguiente al último con métricas: así hay días anteriores que promediar.
  const today = new Date(Date.parse(`${m.to}T12:00:00Z`) + 86_400_000);
  const day = today.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  const rows = m.rows.filter((r) => (r.metric === "funnel.alerted" || r.metric === "funnel.ingested") && r.day >= from && r.day < day);
  const n = new Set(rows.map((r) => r.day)).size;
  expect(n).toBeGreaterThan(0);
  const alerted = rows.filter((r) => r.metric === "funnel.alerted" && ["A", "B", "C"].includes(r.dimension)).reduce((s, r) => s + r.value, 0);
  const avg = (alerted / n).toFixed(1).replace(".", ",");
  await page.clock.setFixedTime(today);
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.route("**/v1/feed/alerts/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByTestId("feed-error")).toBeVisible();
  const steps = page.getByTestId("funnel-steps").locator(".vs-frow b");
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(3)).toHaveText("Sin datos");
  await expect(steps.nth(4)).toHaveText("Sin datos");
  await expect(page.locator("#cifras")).toContainText(`media de ${avg} evaluaciones con alerta al día. Hoy: sin datos`);
});

// -- VS-DATA-3B ------------------------------------------------------------------------------------

/** El montaje con CVE_C retirada (`--withdrawn`): misma máquina que `baseURL`, otro puerto. */
function withdrawnOrigin(baseURL: string | undefined) {
  const u = new URL(baseURL!);
  u.port = String(Number(process.env.VS_DATA_WITHDRAWN_PORT ?? 8794));
  return u.origin;
}

type FlowCve = { id: string; level_final: string; withdrawn?: boolean };
type Flow = { schema_version: string; complete: boolean; counts: Record<string, number>; cves: FlowCve[] };

test("Retirada con documento 1.2.0: Inicio y En vivo la restan de su nivel y lo dicen (D3-4)", async ({ page, request, baseURL }) => {
  const origin = withdrawnOrigin(baseURL);
  const flow = await api<Flow>(request, `${origin}/v1/today/flow.json`);
  expect(flow.schema_version).toBe("1.2.0");
  expect(flow.complete).toBe(true);
  const gone = flow.cves.filter((c) => c.withdrawn === true && c.level_final !== "none");
  expect(gone.length).toBeGreaterThan(0);
  // `counts` es del día entero: la retirada sigue en su nivel (el portal es quien la resta).
  const minus = (lv: string) => flow.counts[lv] - gone.filter((c) => c.level_final === lv).length;
  expect(minus("C")).toBeLessThan(flow.counts.C);
  await page.goto(`${origin}/`);
  const kpis = page.getByTestId("kpis");
  for (const lv of ["A", "B", "C"]) {
    await expect(kpis.locator(".vs-kpi", { hasText: `Nivel ${lv} hoy` }).locator("[data-value]")).toHaveAttribute("data-value", String(minus(lv)));
  }
  await page.goto(`${origin}/en-vivo`);
  const bay = page.locator("#bay-dec").locator("..");
  await expect(bay.getByTestId("bay-levels")).toContainText(`${gone.length} retirada`);
});

test("Retirada con documento 1.1.0 (sin withdrawn): los niveles, los de counts tal cual (mutante de D3-4)", async ({ page, request, baseURL }) => {
  const origin = withdrawnOrigin(baseURL);
  const flow = await api<Flow>(request, `${origin}/v1/today/flow.json`);
  const old = { ...flow, schema_version: "1.1.0", cves: flow.cves.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== "withdrawn"))) };
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ json: old }));
  await page.goto(`${origin}/`);
  const kpis = page.getByTestId("kpis");
  await expect(kpis.locator(".vs-kpi", { hasText: "Nivel C hoy" }).locator("[data-value]")).toHaveAttribute("data-value", String(flow.counts.C));
  // Cifra 1: con 1.1.0 no se sabe cuáles están retiradas, y Hoy lo rotula.
  await page.goto(`${origin}/hoy`);
  await expect(page.getByTestId("today-withdrawn")).toContainText("sin comprobar retiradas");
});

test("En vivo sin documento y con el feed completo cortado: «Decisiones» da mínimos, nunca cifra exacta (VS-DATA-3B)", async ({ page, request }) => {
  const head = await api<Json>(request, "/v1/feed/all/changes");
  await page.route("**/v1/today/flow.json", (r) => r.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.route(/\/v1\/feed\/all\/changes/, (r) => r.fulfill({ json: { ...head, has_more: true, next: "2000-01-01T00:00:00Z,VS-CVE-2000-0001" } }));
  await page.goto("/en-vivo");
  const bay = page.locator("#bay-dec").locator("..");
  await expect(bay.getByTestId("bay-levels")).toHaveAttribute("data-partial", "true");
  await expect(bay.getByTestId("bay-dec-cut")).toContainText("cada nivel es un mínimo");
  for (const b of await bay.getByTestId("bay-levels").locator("b").allTextContents()) expect(b).toMatch(/^(al menos \d+|Sin datos)$/);
});
