import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Prueba de humo de las 5 pantallas contra la API real (T6) con fixtures: cada pantalla carga,
 * muestra sus datos y axe no encuentra violaciones graves (serious/critical), en tema oscuro (por
 * defecto) y en claro. Ninguna petición sale de 127.0.0.1.
 */

/**
 * Hoy con la escena forzada (parámetro de prueba, T8d). El Chromium de Playwright no tiene GPU: con
 * WebGL por software Hoy se queda en SVG, y los tests de la escena la fuerzan para poder probarla.
 */
const FORCED = "/hoy?escena=forzar";
const HOME_H1 = "Qué vulnerabilidades piden actuar hoy y qué hacer con ellas";

const SCREENS = [
  { name: "Portada", h1: HOME_H1, path: "/", ready: (p: Page) => expect(p.getByTestId("plan-summary")).toBeVisible() },
  { name: "Portada (ejemplo)", h1: HOME_H1, path: "/?ejemplo", ready: (p: Page) => expect(p.getByTestId("river")).toBeVisible() },
  { name: "Hoy", path: "/hoy", ready: (p: Page) => expect(p.getByTestId("level-A").getByText("VS-CVE-2099-1001")).toBeVisible() },
  {
    name: "Detalle de alerta",
    path: "/alertas/VS-CVE-2099-1001",
    ready: (p: Page) => expect(p.getByTestId("timeline")).toBeVisible(),
  },
  { name: "Tendencias", path: "/tendencias", ready: (p: Page) => expect(p.getByTestId("year-summary")).toBeVisible() },
  { name: "Tendencias (ejemplo)", h1: "Tendencias", path: "/tendencias?ejemplo", ready: (p: Page) => expect(p.getByTestId("sankey")).toBeVisible() },
  { name: "Métricas", path: "/metricas", ready: (p: Page) => expect(p.locator(".recharts-surface").first()).toBeVisible() },
  { name: "Fuentes", path: "/fuentes", ready: (p: Page) => expect(p.getByTestId("access-notice")).toBeVisible() },
  { name: "Administración", path: "/gestion", ready: (p: Page) => expect(p.getByTestId("access-notice")).toBeVisible() },
  { name: "En vivo", h1: "Hoy en vivo", path: "/en-vivo", ready: (p: Page) => expect(p.getByTestId("flow-notice")).toBeVisible() },
  {
    name: "En vivo (ejemplo)",
    h1: "Hoy en vivo",
    path: "/en-vivo?ejemplo",
    ready: (p: Page) => expect(p.getByTestId("example-tag")).toBeVisible(),
  },
];

const GRAVE = new Set(["serious", "critical"]);

async function graveViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations
    .filter((v) => GRAVE.has(v.impact ?? ""))
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

/** Peticiones fuera de 127.0.0.1 y errores de JavaScript de la página. */
function watch(page: Page) {
  const foreign: string[] = [];
  const errors: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).hostname !== "127.0.0.1") foreign.push(req.url());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return { foreign, errors };
}

for (const theme of ["dark", "light"] as const) {
  for (const s of SCREENS) {
    test(`${s.name} (${theme}) carga y pasa axe`, async ({ page }) => {
      const seen = watch(page);
      await page.addInitScript((t) => window.localStorage.setItem("vs-theme", t), theme);
      await page.goto(s.path);
      await s.ready(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        s.name === "Detalle de alerta" ? /VS-CVE-2099-1001/ : ((s as { h1?: string }).h1 ?? s.name),
      );
      const dark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
      expect(dark).toBe(theme === "dark");
      expect(await graveViolations(page)).toEqual([]);
      expect(seen.foreign).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  }
}

/**
 * Móvil a 390 px (VS-FRONT-4): cada pantalla carga, pasa axe en los dos temas y la PÁGINA no se
 * desborda a lo ancho (lo que no cabe se desplaza dentro de su caja, no la página entera).
 */
for (const theme of ["dark", "light"] as const) {
  for (const s of SCREENS) {
    test(`${s.name} (${theme}, 390 px) cabe y pasa axe`, async ({ page }) => {
      const seen = watch(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript((t) => window.localStorage.setItem("vs-theme", t), theme);
      await page.goto(s.path);
      await s.ready(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, "la página se desborda a lo ancho").toBeLessThanOrEqual(0);
      expect(await graveViolations(page)).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  }
}

test("Hoy enseña A, B y C del día y enlaza al detalle", async ({ page }) => {
  await page.goto("/hoy");
  await expect(page.getByTestId("level-A")).toContainText("VS-CVE-2099-1001");
  await expect(page.getByTestId("level-B")).toContainText("VS-CVE-2099-1005");
  await expect(page.getByTestId("level-C")).toContainText("VS-CVE-2099-1004");
  // Las CVE `none` y la de A restringido no son alertas del feed público: no salen en las tarjetas
  // ni en los cambios. (Sí son partículas grises del embudo, que pinta el feed completo, T8b.)
  for (const where of [
    page.getByTestId("level-A"),
    page.getByTestId("level-B"),
    page.getByTestId("level-C"),
    page.getByRole("region", { name: /Cambios del día/ }),
  ]) {
    await expect(where.getByText("VS-CVE-2099-1002")).toHaveCount(0);
    await expect(where.getByText("VS-CVE-2099-1003")).toHaveCount(0);
  }
  await page.getByTestId("level-A").getByRole("link", { name: "VS-CVE-2099-1001" }).click();
  await expect(page).toHaveURL(/\/alertas\/VS-CVE-2099-1001$/);
  await expect(page.getByTestId("timeline")).toContainText("Entra en CISA KEV");
});

/** Lo que el embudo debe enseñar, calculado aquí directamente de la API (no del portal). */
async function expectedFunnel(request: import("@playwright/test").APIRequestContext) {
  const page = await (await request.get("/v1/feed/all/changes")).json();
  const latest = await (await request.get("/v1/feed/alerts/latest.json")).json();
  const day = String(page.generated_at).slice(0, 10);
  const current = new Map<string, string>(latest.alerts.map((a: { id: string; level: string }) => [a.id, a.level]));
  const last = new Map<string, { modified: string; level: string }>();
  for (const e of page.entries as { id: string; modified: string; level: string }[]) {
    if (!e.modified.startsWith(day)) continue;
    const prev = last.get(e.id);
    if (!prev || e.modified >= prev.modified) last.set(e.id, e);
  }
  const levels = [...last.entries()].map(([id, e]) => current.get(id) ?? e.level);
  const byLevel = { A: 0, B: 0, C: 0 };
  for (const l of levels) if (l === "A" || l === "B" || l === "C") byLevel[l] += 1;
  return {
    total: last.size,
    alerts: byLevel.A + byLevel.B + byLevel.C,
    byLevel,
    hasMore: page.has_more,
  };
}

test("Hoy: el embudo enseña las cifras de la API y las alertas no lo esperan", async ({ page, request }) => {
  const want = await expectedFunnel(request);
  expect(want.hasMore).toBe(false);
  expect(want.total).toBeGreaterThan(0);
  await page.goto("/hoy");
  await expect(page.getByTestId("level-A")).toContainText("VS-CVE-2099-1001");
  const funnel = page.getByTestId("funnel");
  await expect(funnel).toHaveAttribute("data-total", String(want.total));
  await expect(funnel).toHaveAttribute("data-complete", "true");
  const label = await funnel.locator('[role="img"]').first().getAttribute("aria-label");
  expect(label).toContain(`${want.total} CVE con cambios`);
  // Los KPI del embudo (en su tarjeta de la rejilla) y las etiquetas de los destinos coinciden con la API.
  const kpi = page.getByTestId("funnel-kpi");
  await expect(kpi.locator("dd").nth(0).locator("[data-value]")).toHaveAttribute("data-value", String(want.total));
  await expect(kpi.locator("dd").nth(1).locator("[data-value]")).toHaveAttribute("data-value", String(want.alerts));
  for (const lv of ["A", "B", "C"] as const) {
    await expect(funnel.getByTestId(`funnel-pad-${lv}`)).toHaveText(`${lv} · ${want.byLevel[lv]}`);
  }
});

test("con prefers-reduced-motion el embudo es SVG estático y la escena 3D no se descarga", async ({ page }) => {
  const scene: string[] = [];
  page.on("request", (r) => {
    if (/FunnelScene/.test(r.url())) scene.push(r.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/hoy");
  await expect(page.getByTestId("funnel-static")).toBeVisible();
  await page.mouse.move(200, 200);
  await page.mouse.move(400, 300);
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("funnel-3d")).toHaveCount(0);
  expect(scene).toEqual([]);
});

test("si el bloque 3D no llega, los datos y el SVG siguen ahí", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let asked = false;
  await page.route(/FunnelScene-.*\.js$/, (route) => {
    asked = true;
    return route.abort();
  });
  // Forzada: sin GPU (CI, WSL) la escena no se pediría y el test no probaría nada.
  await page.goto(FORCED);
  await expect(page.getByTestId("level-A")).toContainText("VS-CVE-2099-1001");
  await page.mouse.move(200, 200);
  await page.mouse.move(400, 300);
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("funnel-static")).toBeVisible();
  await expect(page.getByTestId("level-C")).toContainText("VS-CVE-2099-1004");
  expect(errors).toEqual([]);
  // Solo vale si de verdad se pidió el bloque (con WebGL); sin WebGL, ni se pide.
  const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
  expect(asked).toBe(webgl);
});

test("con WebGL por software (sin GPU) Hoy se queda en SVG y el bloque 3D no se pide", async ({ page }) => {
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  });
  test.skip(!/swiftshader|llvmpipe|software/i.test(renderer), `este Chromium tiene GPU (${renderer}) o no tiene WebGL`);
  const scene: string[] = [];
  page.on("request", (r) => {
    if (/FunnelScene/.test(r.url())) scene.push(r.url());
  });
  await page.goto("/hoy");
  await expect(page.getByTestId("level-A")).toContainText("VS-CVE-2099-1001");
  await page.waitForTimeout(3000);
  await expect(page.getByTestId("funnel-static")).toBeVisible();
  await expect(page.getByTestId("funnel-3d")).toHaveCount(0);
  expect(scene).toEqual([]);
});

test("sin interacción, la escena 3D llega sola, pero después de cargar la página y los datos", async ({ page }) => {
  const webgl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  });
  test.skip(!webgl, "este Chromium no tiene WebGL: se ve la versión estática (probada arriba)");
  await page.goto(FORCED);
  // Ni ratón ni teclado: la escena aparece sola, y se monta por fases hasta la última (3).
  await expect(page.getByTestId("funnel-3d")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("funnel-3d")).toHaveAttribute("data-stage", "3", { timeout: 10_000 });
  const order = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const scene = res.find((r) => /FunnelScene/.test(r.name));
    const data = res.filter((r) => r.name.includes("/v1/feed/"));
    return {
      load: nav.loadEventEnd,
      scene: scene?.startTime ?? -1,
      lastData: Math.max(...data.map((r) => r.responseEnd)),
    };
  });
  expect(order.scene).toBeGreaterThan(0);
  expect(order.scene).toBeGreaterThanOrEqual(order.load);
  expect(order.scene).toBeGreaterThanOrEqual(order.lastData);
});

test("con WebGL, la escena 3D se carga aparte y enseña la CVE al pasar el ratón", async ({ page }) => {
  const webgl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  });
  test.skip(!webgl, "este Chromium no tiene WebGL: se ve la versión estática (probada arriba)");
  await page.goto(FORCED);
  const scene = page.getByTestId("funnel-3d");
  await expect(scene).toBeVisible({ timeout: 15_000 });
  await expect(scene.locator("canvas")).toBeVisible();
  // La etiqueta de cada destino, en HTML bajo el lienzo, lleva la cifra de la API.
  const label = page.getByTestId("funnel").getByTestId("funnel-pad-A");
  await expect(label).toHaveText("A · 1");
  // La alerta de A acaba sobre su plataforma, justo encima de su etiqueta: se busca con el ratón.
  test.setTimeout(120_000);
  await page.waitForTimeout(14_000);
  const pad = (await label.boundingBox())!;
  let seen = "";
  for (let y = pad.y - 90; y < pad.y && !seen; y += 4) {
    for (let x = pad.x - 70; x < pad.x + pad.width + 70 && !seen; x += 4) {
      await page.mouse.move(x, y);
      seen = await page.evaluate(() => document.querySelector('[data-testid="funnel-tooltip"]')?.textContent ?? "");
    }
  }
  expect(seen).toBe("VS-CVE-2099-1001 · Nivel A · explotación activa");
});

test("En vivo sin documento del día: ninguna estación que dependa de él sale activa", async ({ page }) => {
  await page.goto("/en-vivo");
  await expect(page.getByTestId("flow-notice")).toHaveAttribute("data-flow", "absent");
  for (const k of ["agent", "sign", "watch"]) {
    await expect(page.locator(`[data-station="${k}"]`)).toHaveAttribute("data-state", "planned");
  }
  // Lo que importa hoy sale del feed de alertas real, con la solución de su registro firmado.
  const top = page.getByTestId("top-list");
  await expect(top.getByText("VS-CVE-2099-1001")).toBeVisible();
  await expect(top.getByText("1.4.2, 1.5.3").first()).toBeVisible();
});

test("En vivo (ejemplo): la vuelta entera sin errores y las estaciones se abren con el teclado", async ({ page }) => {
  const seen = watch(page);
  await page.addInitScript(() => window.localStorage.setItem("vs-hoy-recorrido-v1", "1"));
  await page.goto("/en-vivo?ejemplo");
  await expect(page.getByTestId("example-tag")).toBeVisible();
  // K va arriba (VS-FRONT-5): la escena de controles queda debajo y solo corre a la vista.
  await page.getByTestId("live-scene").scrollIntoViewIfNeeded();
  // ×60: 6 s son 6 min de datos; la escena tiene que seguir moviéndose y sin errores.
  const c1 = await page.getByTestId("live-clock").textContent();
  await page.waitForTimeout(6000);
  expect(await page.getByTestId("live-clock").textContent()).not.toBe(c1);
  expect(await page.locator('[data-testid="live-scene"] circle[visibility="visible"]').count()).toBeGreaterThan(0);
  const station = page.locator('[data-station="agent"]');
  await station.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("detail")).toContainText("Cómo se valida lo que dice la IA, en orden");
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("Portada: el plano y «N de M» enseñan las cifras de la API, cada una con su vía", async ({ page, request }) => {
  const want = await expectedFunnel(request);
  // Tipo esperado, leído aquí de la API: solo la categoría `exposed_product` de las reglas da tipo.
  const latest = await (await request.get("/v1/feed/alerts/latest.json")).json();
  let typed = 0;
  for (const a of latest.alerts as { id: string }[]) {
    const rec = await (await request.get(`/v1/vulns/${a.id}.json`)).json();
    if ((rec.database_specific.vuln_sentinel.level_reason as string[]).some((r) => /^[BC]\.exposed_product:/.test(r))) typed++;
  }
  await page.goto("/");
  const plan = page.getByTestId("plan-summary");
  await expect(plan).toBeVisible();
  const counts = (await plan.locator("li").allTextContents()).map((t) => Number(t.split(":")[1]));
  expect(counts.reduce((n, c) => n + c, 0)).toBe(want.alerts);
  const generic = Number(((await plan.locator("li", { hasText: "Equipo sin clasificar" }).textContent()) ?? ":0").split(":")[1]);
  expect(generic).toBe(want.alerts - typed);
  // Sin documento del día (el fixture no lo publica), F sale del feed completo y lo rotula.
  const nofm = page.getByTestId("n-of-m");
  await expect(nofm).toHaveAttribute("data-via", "feed");
  await expect(nofm).toHaveAttribute("data-m", String(want.total));
  await expect(nofm).toHaveAttribute("data-n", String(want.alerts));
  await expect(page.locator('[data-chart="rio"]')).toHaveAttribute("data-status", "planned");
  await expect(page.getByTestId("example-tag")).toHaveCount(0);
});

test("Portada (ejemplo): los gráficos vivos se pintan sin errores y van rotulados", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/?ejemplo");
  for (const id of ["plano", "n-de-m", "rio", "gravedad"]) {
    await expect(page.locator(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "example");
  }
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

for (const width of [1280, 390]) {
  test(`Hoy (${width} px): objeto por alerta, H y L con los registros de la API, sin errores y pasando axe`, async ({ page }) => {
    const seen = watch(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/hoy");
    await expect(page.getByTestId("open-age")).toBeVisible();
    await expect(page.getByTestId("block-map")).toBeVisible();
    await expect(page.getByTestId("level-A").locator("svg[data-device]")).toHaveCount(1);
    // Zoom del mapa de bloques con teclado: el primer tipo y vuelta.
    const list = page.getByTestId("block-map-list");
    await list.getByRole("button").first().focus();
    await page.keyboard.press("Enter");
    await expect(list).not.toHaveAttribute("data-zoom", "");
    await page.mouse.wheel(0, 2500);
    await page.waitForTimeout(1200);
    await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(await graveViolations(page)).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
}

test("En vivo: latido de las fuentes de la cabeza del índice y pulso del feed completo, con sus vías", async ({ page, request }) => {
  const head = await (await request.get("/v1/feed/all/changes")).json();
  const seen = watch(page);
  await page.goto("/en-vivo");
  const latido = page.locator('[data-chart="latido"]');
  const pulso = page.locator('[data-chart="pulso"]');
  await expect(latido).toHaveAttribute("data-status", "real");
  await expect(latido.getByText("/v1/feed/all/changes (cabeza)")).toBeVisible();
  if (Array.isArray(head.sources)) {
    // Cada fuente de la API, con su estado en texto (sr-only) y nunca «OK» si no lo está.
    for (const s of head.sources as { name: string; status: string }[]) {
      const ok = s.status.toLowerCase() === "ok";
      await expect(latido.getByText(new RegExp(`^${s.name}: ${ok ? "OK" : `${s.status}, desconocido`}`))).toHaveCount(1);
    }
  } else {
    // Si la API no publica la salud de las fuentes, es desconocida: nunca «todo bien».
    await expect(latido.getByRole("status")).toContainText("desconocido");
    await expect(latido.getByText(/✓|: OK/)).toHaveCount(0);
  }
  await expect(pulso.getByText("/v1/feed/all/changes", { exact: true })).toBeVisible();
  await expect(page.getByTestId("pulse-summary")).toContainText("(UTC)");
  // K sin documento del día: total y niveles reales del feed, las etapas del medio «simulado».
  const want = await expectedFunnel(request);
  const embudo = page.locator('[data-chart="embudo"]');
  await expect(embudo).toHaveAttribute("data-status", "simulated");
  await embudo.getByText("Ver los datos").click();
  await expect(embudo.locator("tbody tr").first()).toContainText(String(want.total));
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(1200);
  // Sin WebGL, K lo dice en su recuadro (fallo aislado); lo demás no puede fallar.
  const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
  await expect(page.locator(webgl ? '[data-failed="true"]' : '[data-failed="true"]:not([data-testid="funnel-k"])')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("En vivo (ejemplo): K, J y B del documento de ejemplo, rotulados y sin errores", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/en-vivo?ejemplo");
  for (const id of ["embudo", "latido", "pulso"]) await expect(page.locator(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "example");
  await expect(page.getByTestId("funnel-k")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("heartbeat")).toBeVisible();
  await expect(page.getByTestId("pulse-24")).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("Tendencias: E y N con las métricas de la API (el «ayer» de la API, no del navegador); Q, P y O nunca vacíos", async ({ page, request }) => {
  const recent = await (await request.get("/v1/metrics/daily.json")).json();
  const alerted = (recent.rows as { day: string; metric: string; dimension: string; value: number }[]).filter((r) => r.metric === "funnel.alerted");
  const days = new Set(alerted.map((r) => r.day));
  const sum = (lv: string) => alerted.filter((r) => r.dimension === lv).reduce((n, r) => n + r.value, 0);
  const seen = watch(page);
  await page.goto("/tendencias");
  const waves = page.getByTestId("waves-summary");
  await expect(waves).toContainText(`al ${recent.to}:`);
  await expect(waves).toContainText(`A ${sum("A")} · B ${sum("B")} · C ${sum("C")}`);
  await expect(waves).toContainText(`Días con dato: ${days.size} de 30`);
  // Q y P: reales si la API publica alerts.by_vendor / alerts.by_device_type; si no, «simulado».
  const has = (m: string) => (recent.rows as { metric: string }[]).some((r) => r.metric === m);
  await expect(page.locator('[data-chart="ranking"]')).toHaveAttribute("data-status", has("alerts.by_vendor") ? "real" : "simulated");
  await expect(page.locator('[data-chart="radar"]')).toHaveAttribute("data-status", has("alerts.by_device_type") ? "real" : "simulated");
  // Sin documento del día en el fixture: el flujo sale como en la demo, «simulado» (nunca vacío).
  await expect(page.locator('[data-chart="flujo"]')).toHaveAttribute("data-status", "simulated");
  for (const id of ["waves", "year-grid", "ranking-q", "radar-p", "sankey"]) await expect(page.getByTestId(id)).toBeVisible();
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(1200);
  await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("Geist y Geist Mono cargan del propio build, sin pedir nada fuera (VS-FRONT-5)", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/?ejemplo");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const fonts = await page.evaluate(async () => {
    const code = document.createElement("code");
    code.textContent = "CVE-2099-0001";
    document.body.append(code);
    await document.fonts.load('16px "Geist Variable"');
    await document.fonts.load('16px "Geist Mono Variable"');
    await document.fonts.ready;
    return {
      body: getComputedStyle(document.body).fontFamily,
      geist: document.fonts.check('16px "Geist Variable"'),
      mono: document.fonts.check('16px "Geist Mono Variable"'),
      loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")),
    };
  });
  expect(fonts.body).toMatch(/^"?Geist Variable/);
  expect(fonts.geist && fonts.mono).toBe(true);
  expect(fonts.loaded).toEqual(expect.arrayContaining(["Geist Variable", "Geist Mono Variable"]));
  expect(seen.foreign).toEqual([]);
});

test("la API con fixtures no sirve datos restringidos al portal", async ({ request }) => {
  const resp = await request.get("/v1/feed/alerts/latest.json");
  expect(resp.ok()).toBe(true);
  expect(await resp.text()).not.toContain("RESTRICTED-PAYLOAD-DO-NOT-PUBLISH");
});
