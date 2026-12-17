import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Prueba de humo de las 5 pantallas contra la API real (T6) con fixtures: cada pantalla carga,
 * muestra sus datos y axe no encuentra violaciones graves (serious/critical), en tema oscuro (por
 * defecto) y en claro. Ninguna petición sale de 127.0.0.1.
 */

const HOME_H1 = "Vulnerabilidades explotadas: qué priorizar hoy";

/** Las gráficas se montan al entrar en pantalla (VS-PERF-1): se baja hasta la primera y debe pintarse. */
async function firstChart(p: Page) {
  await p.getByTestId("chart-slot").first().scrollIntoViewIfNeeded();
  await expect(p.locator(".recharts-surface").first()).toBeVisible();
}

const SCREENS = [
  { name: "Portada", h1: HOME_H1, path: "/", ready: (p: Page) => expect(p.locator('[data-chart="embudo"]')).toBeVisible() },
  { name: "Portada (ejemplo)", h1: HOME_H1, path: "/?ejemplo", ready: (p: Page) => expect(p.locator('[data-chart="embudo"]')).toBeVisible() },
  { name: "Hoy", path: "/hoy", ready: (p: Page) => expect(p.getByTestId("level-A").getByRole("link", { name: "VS-CVE-2099-1001" })).toBeVisible() },
  { name: "Hoy (ejemplo)", h1: "Hoy", path: "/hoy?ejemplo", ready: (p: Page) => expect(p.getByTestId("radar-ratio")).toBeVisible() },
  { name: "Alertas", path: "/alertas", ready: (p: Page) => expect(p.getByTestId("alerts-table")).toBeVisible() },
  {
    name: "Detalle de alerta",
    path: "/alertas/VS-CVE-2099-1001",
    ready: (p: Page) => expect(p.getByTestId("timeline")).toBeVisible(),
  },
  { name: "Tendencias", path: "/tendencias", ready: (p: Page) => expect(p.getByTestId("year-summary")).toBeVisible() },
  { name: "Tendencias (ejemplo)", h1: "Tendencias", path: "/tendencias?ejemplo", ready: (p: Page) => expect(p.getByTestId("year-summary")).toBeVisible() },
  { name: "Transparencia", path: "/transparencia", ready: firstChart },
  { name: "Cómo funciona", path: "/como-funciona", ready: (p: Page) => expect(p.getByTestId("howto")).toBeVisible() },
  { name: "Referencia", h1: "Referencia de la API", path: "/docs/referencia", ready: (p: Page) => expect(p.getByTestId("reference")).toBeVisible() },
  { name: "Reference (en)", h1: "API reference", path: "/en/docs/reference", ready: (p: Page) => expect(p.getByTestId("reference")).toBeVisible() },
  {
    name: "Ficha inexistente",
    h1: "VS-CVE-2099-9999",
    path: "/alertas/VS-CVE-2099-9999",
    ready: (p: Page) => expect(p.getByTestId("alert-not-found")).toBeVisible(),
  },
  { name: "Página no encontrada", path: "/no-existe", ready: (p: Page) => expect(p.getByTestId("not-found")).toBeVisible() },
  // `/fuentes` redirige a la sección Fuentes de En vivo (VS-NAV-1). Gestión ya no está en el build
  // público: su 404 lo comprueba `navegacion.spec.ts`.
  { name: "Fuentes", h1: "En vivo", path: "/fuentes", ready: (p: Page) => expect(p.getByTestId("sources-table")).toBeVisible() },
  { name: "Documentación", path: "/docs", ready: (p: Page) => expect(p.getByTestId("docs-status")).toBeVisible() },
  { name: "En vivo", h1: "En vivo", path: "/en-vivo", ready: (p: Page) => expect(p.getByTestId("flow-notice")).toBeVisible() },
  {
    name: "En vivo (ejemplo)",
    h1: "En vivo",
    path: "/en-vivo?ejemplo",
    ready: (p: Page) => expect(p.getByTestId("example-tag")).toBeVisible(),
  },
  // Inglés bajo /en/ (VS-I18N-1): las mismas pantallas, con sus slugs y su texto.
  { name: "Home (en)", h1: "Exploited vulnerabilities: what to prioritize today", path: "/en", ready: (p: Page) => expect(p.locator('[data-chart="embudo"]')).toBeVisible() },
  { name: "Today (en)", h1: "Today", path: "/en/today", ready: (p: Page) => expect(p.getByTestId("level-A").getByRole("link", { name: "VS-CVE-2099-1001" })).toBeVisible() },
  { name: "Alerts (en)", h1: "Alerts", path: "/en/alerts", ready: (p: Page) => expect(p.getByTestId("alerts-table")).toBeVisible() },
  { name: "Alert record (en)", h1: "VS-CVE-2099-1001", path: "/en/alerts/VS-CVE-2099-1001", ready: (p: Page) => expect(p.getByTestId("timeline")).toBeVisible() },
  { name: "Live (en)", h1: "Live", path: "/en/live?ejemplo", ready: (p: Page) => expect(p.getByTestId("example-tag")).toBeVisible() },
  { name: "Trends (en)", h1: "Trends", path: "/en/trends", ready: (p: Page) => expect(p.getByTestId("year-summary")).toBeVisible() },
  { name: "Transparency (en)", h1: "Transparency", path: "/en/transparency", ready: firstChart },
  { name: "How it works (en)", h1: "How it works", path: "/en/how-it-works", ready: (p: Page) => expect(p.getByTestId("howto")).toBeVisible() },
  { name: "Sources (en)", h1: "Live", path: "/en/sources", ready: (p: Page) => expect(p.getByTestId("sources-table")).toBeVisible() },
  { name: "Documentation (en)", h1: "Documentation", path: "/en/docs", ready: (p: Page) => expect(p.getByTestId("docs-status")).toBeVisible() },
];

const GRAVE = new Set(["serious", "critical"]);

async function graveViolations(page: Page) {
  // Las tablas se vuelven enfocables cuando su ResizeObserver ve que desbordan (ui/table.tsx): se
  // espera a ese estado para que axe no mida a mitad de camino.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="table-container"]')].every(
      (el) => el.scrollWidth <= el.clientWidth || el.tabIndex === 0,
    ),
  );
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


test("Hoy enseña A, B y C del día y enlaza al detalle", async ({ page }) => {
  await page.goto("/hoy");
  await expect(page.getByTestId("level-A")).toContainText("VS-CVE-2099-1001");
  await expect(page.getByTestId("level-B")).toContainText("VS-CVE-2099-1005");
  await expect(page.getByTestId("level-C")).toContainText("VS-CVE-2099-1004");
  // Las CVE `none` y la de A restringido no son alertas del feed público: no salen en las tarjetas.
  for (const where of [page.getByTestId("level-A"), page.getByTestId("level-B"), page.getByTestId("level-C")]) {
    await expect(where.getByText("VS-CVE-2099-1002")).toHaveCount(0);
    await expect(where.getByText("VS-CVE-2099-1003")).toHaveCount(0);
  }
  await page.getByTestId("level-A").getByRole("link", { name: "VS-CVE-2099-1001" }).click();
  await expect(page).toHaveURL(/\/alertas\/VS-CVE-2099-1001$/);
  await expect(page.getByTestId("timeline")).toContainText("Entra en CISA KEV");
});

test("Hoy (ejemplo): F con sus pestañas (también con el teclado), tarjetas, H y L sin errores", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/hoy?ejemplo&escena=forzar");
  const ratio = page.getByTestId("radar-ratio");
  await expect(ratio).toBeVisible();
  const n = Number(await ratio.getAttribute("data-n"));
  const m = Number(await ratio.getAttribute("data-m"));
  expect(n).toBeGreaterThan(0);
  expect(m).toBeGreaterThan(n);
  // Pestañas: con las flechas se pasa de una a otra y el panel cambia.
  const tab = page.getByRole("tab", { name: "Por qué no alerta" });
  await tab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Por fabricante" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "fab");
  for (const id of ["radar", "abiertas", "bloques"]) await expect(page.locator(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "example");
  // L: ampliar un tipo con el teclado y volver.
  const first = page.getByTestId("block-map-list").getByRole("button").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "← Todos los equipos" }).click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("level-A").locator("img").first()).toBeVisible({ timeout: 10_000 });
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(1200);
  await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

/**
 * Contrato (D-8): con el documento del día servido por la API (fixture con `--flow`) y SIN
 * `?ejemplo`, ninguna pieza de portada, Hoy ni En vivo sale «simulado» salvo esta lista, con el
 * campo que le falta a cada una. Si alguien rompe la lectura de un campo, este test falla.
 * Mientras el fixture no sirva el documento (sin `--flow`), se salta.
 */
const ALLOWED_SIMULATED: Record<string, Record<string, string>> = {
  // Inicio (UI-VS-P2): un solo gráfico y real; ninguna pieza puede salir «simulado».
  "/": {},
  "/hoy": {},
  "/en-vivo": {},
};

test("contrato: con flow.json y sin ?ejemplo, solo sale «simulado» lo que la API no da (D-8)", async ({ page, request }) => {
  const flow = await request.get("/v1/today/flow.json");
  test.skip(flow.status() === 404, "el fixture no sirve el documento del día (falta `--flow`, VS-API-2)");
  for (const [path, allowed] of Object.entries(ALLOWED_SIMULATED)) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const simulated = await page.locator('[data-status="simulated"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-chart") ?? e.getAttribute("data-tab") ?? "?"));
    expect(simulated.filter((id) => !(id in allowed)), `${path}: piezas «simulado» no permitidas`).toEqual([]);
    await expect(page.getByTestId("flow-missing")).toHaveCount(0);
  }
});

test("En vivo sin documento del día: ninguna estación que dependa de él sale activa", async ({ page }) => {
  await page.goto("/en-vivo");
  await expect(page.getByTestId("flow-notice")).toHaveAttribute("data-flow", "absent");
  for (const k of ["sign", "watch"]) {
    await expect(page.locator(`[data-station="${k}"]`)).toHaveAttribute("data-state", "planned");
  }
  // El agente de IA está apagado: su estación no se dibuja.
  await expect(page.locator('[data-station="agent"]')).toHaveCount(0);
  // En vivo enseña el motor y sus controles, no una lista de alertas (brief 12): esa lista vive en Hoy.
  await expect(page.getByTestId("top-list")).toHaveCount(0);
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
  await expect(page.getByTestId("detail")).toContainText("Cómo se validará lo que diga el agente de IA, en orden");
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("Inicio sin documento del día: alertas reales del feed, «Sin datos» en las revisadas y el embudo, nada simulado (VS-FRONT-IA-1, UI-VS-P2)", async ({ page, request }) => {
  // El fixture sin `--flow` responde 404 en /v1/today/flow.json (el de VS-API-2 lo añade).
  const flow = await request.get("/v1/today/flow.json");
  test.skip(flow.status() !== 404, "el fixture sirve el documento del día");
  const want = await expectedFunnel(request);
  const seen = watch(page);
  await page.goto("/");
  await expect(page.getByTestId("flow-missing")).toBeVisible();
  // Las tarjetas son las alertas del día del feed, con enlace a su ficha; nada simulado en ellas.
  const cards = page.getByTestId("alert-cards");
  await expect(cards).toHaveAttribute("data-source", "feed");
  await expect(cards.locator("article")).toHaveCount(Math.min(6, want.alerts));
  await expect(cards.getByRole("link", { name: /ficha de VS-CVE-2099-1001/ })).toBeVisible();
  await expect(cards.getByText(/simulad/i)).toHaveCount(0);
  await expect(page.getByText(/^simulada-\d|Alerta simulada/)).toHaveCount(0);
  // Sin documento no hay recuento de revisadas: «Sin datos», nunca una cifra de demo.
  const kpis = page.getByTestId("kpis");
  await expect(kpis.locator(".vs-kpi", { hasText: "CVE revisadas hoy" }).locator("b")).toHaveText("Sin datos");
  // A, B y C salen del feed de alertas real (D-6).
  for (const lv of ["A", "B", "C"] as const) {
    await expect(kpis.locator(".vs-kpi", { hasText: `Nivel ${lv} hoy` }).locator("[data-value]")).toHaveAttribute("data-value", String(want.byLevel[lv]));
  }
  // Un solo gráfico, el embudo, sin etapas inventadas: «no disponible» y todas «Sin datos».
  const embudo = page.locator('[data-chart="embudo"]');
  await expect(embudo).toHaveAttribute("data-status", "unavailable");
  const stepTexts = await page.getByTestId("funnel-steps").locator(".vs-frow b").allTextContents();
  expect(stepTexts.length).toBeGreaterThan(0);
  expect(stepTexts.every((x) => x === "Sin datos")).toBe(true);
  await expect(page.locator('[data-status="simulated"]')).toHaveCount(0);
  await expect(page.getByTestId("example-tag")).toHaveCount(0);
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("título único por ruta (VS-FRONT-IA-1, cambio 1)", async ({ page }) => {
  const titles = new Map<string, string>();
  for (const path of ["/", "/hoy", "/alertas", "/en-vivo", "/tendencias", "/transparencia", "/como-funciona", "/docs", "/alertas/VS-CVE-2099-1001", "/no-existe"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page).not.toHaveTitle("Portal");
    titles.set(path, await page.title());
  }
  expect(titles.get("/hoy")).toMatch(/^Hoy · /);
  expect(titles.get("/alertas/VS-CVE-2099-1001")).toMatch(/^CVE-2099-1001 · /);
  expect(titles.get("/")).toMatch(/^Priorizar vulnerabilidades explotadas \| /);
  expect(new Set(titles.values()).size).toBe(titles.size);
});

test("la tarjeta entera lleva a la ficha, y la ficha vuelve a su origen (cambios 3 y 8)", async ({ page }) => {
  await page.goto("/hoy");
  const card = page.getByTestId("level-A").locator('[data-alert="VS-CVE-2099-1001"]');
  // Hoy reordena las tarjetas cuando llegan las fichas firmadas (fecha límite de KEV): se mide la
  // miniatura cuando la tarjeta ya no se mueve.
  await expect(async () => {
    const a = await card.boundingBox();
    await page.waitForTimeout(200);
    expect(await card.boundingBox()).toEqual(a);
  }).toPass();
  // Un clic en la zona de la miniatura (no en el título) también abre la ficha.
  const thumb = await card.locator("[data-thumb]").boundingBox();
  const box = await card.boundingBox();
  await card.click({ position: { x: thumb!.x - box!.x + 20, y: thumb!.y - box!.y + 20 } });
  await expect(page).toHaveURL(/\/alertas\/VS-CVE-2099-1001$/);
  await expect(page.getByTestId("alert-do")).toBeVisible();
  await page.getByRole("link", { name: "← Volver a Hoy" }).click();
  await expect(page).toHaveURL(/\/hoy$/);
  // Con el teclado (Tab desde el enlace del nivel): el enlace de la tarjeta tiene foco visible, y
  // el contorno rodea la tarjeta entera (lo pinta su `::after`).
  await page.getByTestId("level-A").getByRole("link", { name: /qué significa el nivel A/ }).first().focus();
  // Nivel → tipo de equipo (filtra Hoy, VS-FRONT-IA-2) → título de la tarjeta.
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("level-A").getByRole("link", { name: /Ver las alertas con novedad hoy de este tipo de equipo/ }).first()).toBeFocused();
  await page.keyboard.press("Tab");
  const link = page.getByTestId("level-A").getByRole("link", { name: /ficha de VS-CVE-2099-1001/ });
  await expect(link).toBeFocused();
  const outline = await link.evaluate((el) => getComputedStyle(el, "::after").outlineStyle);
  expect(outline).not.toBe("none");
});

test("404 y ficha inexistente con salida, sin «Reintentar» (cambio 5)", async ({ page }) => {
  await page.goto("/alertas/VS-CVE-2099-9999");
  const nf = page.getByTestId("alert-not-found");
  await expect(nf).toContainText("CVE-2099-9999 no tiene ficha");
  await expect(nf.getByRole("link", { name: "Ver las alertas con novedad hoy" })).toHaveAttribute("href", "/hoy");
  await expect(nf.getByRole("link", { name: "Ir a Inicio" })).toHaveAttribute("href", "/");
  await expect(nf.getByRole("link", { name: /cve\.org/ })).toHaveAttribute("href", "https://www.cve.org/CVERecord?id=CVE-2099-9999");
  await expect(nf.getByRole("link", { name: /OSV/ })).toHaveAttribute("href", "https://osv.dev/vulnerability/CVE-2099-9999");
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await page.goto("/no-existe");
  const p404 = page.getByTestId("not-found");
  await expect(p404.getByRole("link", { name: "Volver a Hoy" })).toBeVisible();
  await p404.getByRole("link", { name: "Ir a Inicio" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("Alertas con filtro en la URL: solo las de ese nivel, y el filtro se ve elegido (VS-FRONT-IA-2, 12)", async ({ page, request }) => {
  const latest = await (await request.get("/v1/feed/alerts/latest.json")).json();
  const wantA = (latest.alerts as { id: string; level: string }[]).filter((a) => a.level === "A").map((a) => a.id);
  expect(wantA.length).toBeGreaterThan(0);
  await page.goto("/alertas?nivel=A");
  const table = page.getByTestId("alerts-table");
  await expect(table).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(wantA.length);
  for (const id of wantA) await expect(table.locator(`[data-alert="${id}"]`)).toBeVisible();
  await expect(page.getByLabel("Nivel", { exact: true })).toHaveValue("A");
  // El tipo de una fila filtra además por tipo, sin perder el nivel.
  await table.locator("tbody tr").first().getByRole("link", { name: /filtrar por este tipo/ }).click();
  await expect(page).toHaveURL(/\/alertas\?nivel=A&tipo=[a-z_]+$/);
});

test("Alertas: el buscador encuentra una CVE y el Enter basta (VS-FRONT-IA-2, 12)", async ({ page }) => {
  await page.goto("/alertas");
  await expect(page.getByTestId("alerts-table")).toBeVisible();
  const box = page.getByLabel("Buscar por CVE");
  await box.fill("cve-2099-1001");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/alertas\?q=cve-2099-1001$/);
  await expect(page.getByTestId("alerts-table").locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("alerts-table")).toContainText("VS-CVE-2099-1001");
});

test("Alertas: un clic en cualquier punto de la fila abre la ficha; con Tab, foco visible (VS-FRONT-IA-2, 12)", async ({ page }) => {
  await page.goto("/alertas");
  const row = page.locator('[data-alert="VS-CVE-2099-1001"]');
  await expect(row).toBeVisible();
  // Clic en la celda de la fecha límite de KEV, que no es un enlace: lo recibe el `::after` del enlace del ID, que cubre
  // la fila (por eso el clic va por coordenadas, como el de una persona).
  const cell = await row.locator("td").nth(3).boundingBox();
  await page.mouse.click(cell!.x + cell!.width / 2, cell!.y + cell!.height / 2);
  await expect(page).toHaveURL(/\/alertas\/VS-CVE-2099-1001$/);
  await expect(page.getByTestId("alert-do")).toBeVisible();
  await page.getByRole("link", { name: "← Volver a Alertas" }).click();
  await expect(page).toHaveURL(/\/alertas$/);
  const link = page.locator('[data-alert="VS-CVE-2099-1001"]').getByRole("link", { name: /abrir la ficha/ });
  await page.getByRole("button", { name: "Buscar" }).focus();
  for (let i = 0; i < 20 && !(await link.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  expect(await link.evaluate((el) => getComputedStyle(el, "::after").outlineStyle)).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/alertas\/VS-CVE-2099-1001$/);
});

test("Hoy con ?nivel=A&tipo=: solo esas tarjetas; la etiqueta de tipo filtra (VS-FRONT-IA-2, 9)", async ({ page }) => {
  await page.goto("/hoy?nivel=A");
  await expect(page.getByTestId("level-A").locator("article").first()).toBeVisible();
  await expect(page.getByTestId("level-B")).toHaveCount(0);
  await expect(page.getByTestId("level-C")).toHaveCount(0);
  const typeLink = page.getByTestId("level-A").locator("article").first().getByRole("link", { name: /Ver las alertas con novedad hoy de este tipo de equipo/ });
  await typeLink.click();
  await expect(page).toHaveURL(/\/hoy\?tipo=[a-z_]+$/);
  await expect(page.getByTestId("today-filters")).toContainText("Tipo de equipo:");
});

test("Hoy, «Cambios desde ayer»: los números salen de changes?since= de la API (VS-FRONT-IA-2, 13)", async ({ page, request }) => {
  const head = await (await request.get("/v1/feed/alerts/changes?limit=1")).json();
  const since = new Date(Date.parse(head.generated_at) - 24 * 3600_000).toISOString();
  const page1 = await (await request.get(`/v1/feed/alerts/changes?since=${encodeURIComponent(`${since},VS-CVE-0000-0000`)}&limit=1000`)).json();
  const types = new Map<string, Set<string>>();
  for (const x of page1.entries as { id: string; type: string }[]) (types.get(x.id) ?? types.set(x.id, new Set()).get(x.id)!).add(x.type);
  const fresh = [...types.values()].filter((t) => t.has("new")).length;
  const up = [...types.values()].filter((t) => t.has("level_up") && !t.has("new")).length;
  expect(fresh).toBeGreaterThan(0);
  await page.goto("/hoy");
  const block = page.getByTestId("changes-since");
  await expect(block.getByTestId("changes-new")).toContainText(`Nuevas · ${fresh} ${fresh === 1 ? "caso" : "casos"}`);
  await expect(block.getByTestId("changes-up")).toContainText(`Suben de nivel · ${up} ${up === 1 ? "caso" : "casos"}`);
  // VS-CVE-2099-1001 entra en KEV a T3 (dentro de la ventana): sale en su grupo, con enlace a la ficha.
  await expect(block.getByTestId("changes-kev").getByRole("link", { name: /VS-CVE-2099-1001/ })).toBeVisible();
});

test("indicador de fuentes: con todas, «● Fuentes N/N»; con una caída, «▲» y aviso en todas las páginas (VS-FRONT-IA-2, 10)", async ({ page, request }) => {
  const head = await (await request.get("/v1/feed/all/changes?limit=1")).json();
  const n = head.sources.length;
  await page.goto("/como-funciona");
  await expect(page.getByTestId("sources-indicator")).toHaveText(`●Fuentes ${n}/${n}`);
  await expect(page.getByTestId("sources-banner")).toHaveCount(0);
  // La misma cabecera con la primera fuente caída (el fixture se recupera antes del final del día).
  await page.route("**/v1/feed/all/changes?limit=1", async (route) => {
    const resp = await route.fetch();
    const body = await resp.json();
    body.sources[0] = { ...body.sources[0], status: "unknown", since: body.generated_at };
    await route.fulfill({ response: resp, json: body });
  });
  for (const path of ["/hoy", "/alertas", "/tendencias"]) {
    await page.goto(path);
    await expect(page.getByTestId("sources-indicator")).toHaveText(`▲Fuentes ${n - 1}/${n}`);
    await expect(page.getByTestId("sources-banner")).toContainText(`${head.sources[0].name} no da datos desde el `);
  }
  await page.getByTestId("sources-indicator").click();
  // Fuentes es una sección de En vivo (VS-NAV-1).
  await expect(page).toHaveURL(/\/en-vivo#fuentes$/);
  await expect(page.getByTestId("sources-table").locator('[data-status="unknown"]')).toContainText("Sin datos");
  expect(await graveViolations(page)).toEqual([]);
});

test("V9: Alertas, la ficha y Transparencia comprueban la firma en el navegador; un byte cambiado no cuadra (VS-FRONT-IA-2, 14)", async ({ page }) => {
  for (const path of ["/alertas", "/alertas/VS-CVE-2099-1001", "/transparencia"]) {
    await page.goto(path);
    await expect(page.getByTestId("signature-note").first()).toHaveAttribute("data-verdict", "ok", { timeout: 10_000 });
  }
  // La misma lista con un byte cambiado por el camino: la firma no cuadra y se dice alto.
  await page.route("**/v1/feed/alerts/latest.json", async (route) => {
    const resp = await route.fetch();
    const body = (await resp.text()).replace('"level":"A"', '"level":"B"');
    await route.fulfill({ response: resp, body });
  });
  await page.goto("/alertas");
  await expect(page.getByTestId("signature-note")).toHaveAttribute("data-verdict", "signature");
  await expect(page.getByRole("alert")).toContainText("no es válida para los datos que ves");
});

/** Cuenta los `requestAnimationFrame` que se ejecutan en la página. */
async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: number };
    w.__frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => (w.__frames++, cb(t)));
    window.localStorage.setItem("vs-hoy-recorrido-v1", "1");
  });
}
const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
const resetFrames = (page: Page) => page.evaluate(() => ((window as unknown as { __frames: number }).__frames = 0));

test("En vivo deja de animar con document.hidden y vuelve al mostrarse (VS-FRONT-IA-2, rendimiento)", async ({ page }) => {
  await countFrames(page);
  await page.goto("/en-vivo?ejemplo");
  await expect(page.getByTestId("live-scene")).toBeVisible();
  // Fuera de pantalla no anima (también es parte del arreglo): se lleva a la vista.
  await page.getByTestId("live-scene").scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500); // la escena arranca tras la carga
  await resetFrames(page);
  await page.waitForTimeout(500);
  expect(await frames(page), "visible: la escena anima").toBeGreaterThan(5);
  // Pestaña oculta: document.hidden y visibilitychange, como hace el navegador.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(200);
  await resetFrames(page);
  await page.waitForTimeout(1500);
  expect(await frames(page), "oculta: ningún fotograma").toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await resetFrames(page);
  await page.waitForTimeout(500);
  expect(await frames(page), "de nuevo visible: vuelve a animar").toBeGreaterThan(5);
});

test("En vivo con prefers-reduced-motion: ningún bucle de animación (VS-FRONT-IA-2, rendimiento)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await countFrames(page);
  await page.goto("/en-vivo?ejemplo");
  await expect(page.getByTestId("live-scene")).toBeVisible();
  await page.waitForTimeout(2500);
  await resetFrames(page);
  await page.waitForTimeout(1500);
  expect(await frames(page)).toBe(0);
});

test("/metricas redirige a /transparencia (decisión 2)", async ({ page }) => {
  await page.goto("/metricas");
  await expect(page).toHaveURL(/\/transparencia$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Transparencia");
});

test("Portada (ejemplo): cuatro secciones, un solo gráfico y ninguna pieza retirada (UI-VS-P2)", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/?ejemplo&escena=forzar");
  await expect(page.getByTestId("example-tag")).toBeVisible();
  // Un único gráfico y rotulado como ejemplo.
  await expect(page.locator("[data-chart]")).toHaveCount(1);
  await expect(page.locator('[data-chart="embudo"]')).toHaveAttribute("data-status", "example");
  // Cuatro secciones: qué es, el problema, cómo decide, dos salidas.
  await expect(page.locator("article > section")).toHaveCount(4);
  // Retirados a propósito: río, plano, tubería, globo, nube de gravedad, columnas, serie y mapa de fuentes.
  for (const id of ["river", "river-summary", "plan-summary", "hero-plan", "pipe", "globe", "days-3d", "gravity", "sources-map"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
  for (const id of ["rio", "plano", "tuberia", "gravedad", "globo"]) await expect(page.locator(`[data-chart="${id}"]`), id).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.mouse.wheel(0, 6000);
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
  // Las tarjetas de ejemplo siguen, con su miniatura.
  await expect(page.getByTestId("alert-cards")).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test("Portada con movimiento reducido: las cifras del embudo siguen y nada falla", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?ejemplo");
  await expect(page.getByTestId("funnel-steps")).toBeVisible();
  await expect(page.getByTestId("funnel-steps").locator("[data-value]").first()).toBeVisible();
  await expect(page.locator('[data-failed="true"]')).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`Hoy (${width} px): objeto por alerta, H y L con los registros de la API, sin errores y pasando axe`, async ({ page }) => {
    const seen = watch(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/hoy");
    await expect(page.getByTestId("open-age")).toBeVisible();
    await expect(page.getByTestId("block-map")).toBeVisible();
    // Una tarjeta por alerta, cada una con el hueco de su equipo (la miniatura llega con GPU).
    await expect(page.getByTestId("level-A").locator("[data-thumb]")).toHaveCount(1);
    // Zoom del mapa de bloques con teclado: el primer tipo.
    const list = page.getByTestId("block-map-list");
    await list.getByRole("button").first().focus();
    await page.keyboard.press("Enter");
    await expect(list.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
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
  // La cabeza da el estado pero no las lecturas: el latido las dibuja simuladas y lo dice (V7).
  await expect(latido).toHaveAttribute("data-status", "simulated");
  await expect(latido.getByText("/v1/feed/all/changes (cabeza)")).toBeVisible();
  if (Array.isArray(head.sources)) {
    // Cada fuente de la API, con su estado en texto (sr-only) y nunca «OK» si no lo está. El estado
    // va con el nombre del glosario: «Parcial» o «Sin datos», nunca el valor crudo de la API.
    for (const s of head.sources as { name: string; status: string }[]) {
      const st = s.status.toLowerCase();
      const label = st === "ok" ? "OK" : st === "partial" ? "Parcial" : "Sin datos";
      // El nombre viene de la API: se escapa antes de meterlo en una expresión regular.
      const name = s.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      await expect(latido.getByText(new RegExp(`^${name}: ${label}`))).toHaveCount(1);
    }
  } else {
    // Si la API no publica la salud de las fuentes, es desconocida: nunca «todo bien».
    await expect(latido.getByRole("status")).toContainText("no sabemos si hay novedades");
    await expect(latido.getByText(/✓|: OK/)).toHaveCount(0);
  }
  // El pulso sale de las dos vías: avisos de `all` y alertas de `alerts` (ADR-0038).
  await expect(pulso.getByText("/v1/feed/all/changes + /v1/feed/alerts/changes", { exact: true })).toBeVisible();
  await expect(page.getByTestId("pulse-summary")).toContainText("(UTC)");
  // K sin documento del día: total y niveles reales del feed, las etapas del medio «simulado».
  const want = await expectedFunnel(request);
  const embudo = page.locator('[data-chart="embudo"]');
  await expect(embudo).toHaveAttribute("data-status", "simulated");
  await embudo.getByText("Ver los datos").click();
  await expect(embudo.locator("tbody tr").first()).toContainText(String(want.total));
  // Sin documento, el último anillo son CVE con nivel del feed completo, no alertas.
  await expect(embudo.locator("tbody")).toContainText("con nivel A, B o C");
  await expect(embudo.locator("tbody")).not.toContainText("piden actuar");
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(1200);
  // Sin WebGL, K lo dice en su recuadro (fallo aislado); lo demás no puede fallar.
  const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
  await expect(page.locator(webgl ? '[data-failed="true"]' : '[data-failed="true"]:not([data-testid="funnel-k"])')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("En vivo (ejemplo): K, J y B del documento de ejemplo, rotulados y sin errores", async ({ page }) => {
  const seen = watch(page);
  // Con la escena forzada (en CI el WebGL es por software): K se carga y se ve.
  await page.goto("/en-vivo?ejemplo&escena=forzar");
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
  // El flujo O pasó a En vivo (VS-FRONT-IA-2, 11); aquí, frase de resumen, embudo y tipos de cambio.
  await expect(page.locator('[data-chart="flujo"]')).toHaveCount(0);
  await expect(page.getByTestId("trends-summary")).toContainText(`A ${sum("A")} · B ${sum("B")} · C ${sum("C")}`);
  await expect(page.getByTestId("period-cards")).toBeVisible();
  // Q y P reales: sus fabricantes y tipos enlazan a Alertas filtrada.
  if (has("alerts.by_vendor")) await expect(page.getByTestId("ranking-links").getByRole("link").first()).toHaveAttribute("href", /^\/alertas\?fabricante=/);
  if (has("alerts.by_device_type")) await expect(page.getByTestId("radar-links").getByRole("link").first()).toHaveAttribute("href", /^\/alertas\?tipo=/);
  for (const id of ["waves", "ranking-q", "radar-p"]) await expect(page.getByTestId(id)).toBeVisible();
  // El año solo se pinta con 90 días con dato o más; antes, el resumen dice cuántos hay (decisión 17-12).
  await expect(page.getByTestId("year-summary")).toBeVisible();
  if ((await page.getByTestId("year-grid").count()) === 0) {
    await expect(page.getByTestId("year-summary")).toContainText(/90/);
  }
  // En En vivo, el flujo sin documento del día sale como en la demo, «ejemplo» (nunca vacío).
  await page.goto("/en-vivo");
  await expect(page.locator('[data-chart="flujo"]')).toHaveAttribute("data-status", "example");
  await expect(page.locator('[data-chart="flujo"]').getByTestId("example-demo-tag")).toContainText("ejemplo · el flujo de la demo");
  await expect(page.getByTestId("sankey")).toBeVisible();
  await page.goto("/tendencias");
  await expect(page.getByTestId("waves")).toBeVisible();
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

test("En vivo sin GPU: K no carga three y enseña las cifras del embudo quietas", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/en-vivo?ejemplo");
  const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
  test.skip(!webgl, "sin WebGL no aplica");
  await expect(page.getByTestId("funnel-k-static")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("funnel-k")).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("idiomas: /en/ en inglés con <html lang>, hreflang y selector; el selector vuelve a la misma pantalla en español (VS-I18N-1)", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/en/alerts?nivel=A");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Alerts");
  await expect(page.getByTestId("alerts-table")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
  const alt = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => `${l.getAttribute("hreflang")} ${new URL((l as HTMLLinkElement).href).pathname}`),
  );
  expect(alt).toEqual(["es /alertas", "en /en/alerts", "x-default /alertas"]);
  await expect(page).toHaveTitle(/^Alerts · /);
  await page.getByTestId("lang-switch").click();
  await expect(page).toHaveURL(/\/alertas\?nivel=A$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Alertas");
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("es");
  await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Hoy" }).click();
  await expect(page).toHaveURL(/\/hoy$/);
  await page.getByTestId("lang-switch").click();
  await expect(page).toHaveURL(/\/en\/today$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today");
  expect(seen.errors).toEqual([]);
});

test("idiomas: en inglés, el menú y los enlaces se quedan en /en/ (VS-I18N-1)", async ({ page }) => {
  await page.goto("/en/today");
  await expect(page.getByTestId("level-A")).toBeVisible();
  const hrefs = await page.getByRole("navigation", { name: "Main" }).getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  // Menú en 3 bloques (VS-NAV-1): Producto · Panel ejecutivo · Para equipos técnicos.
  expect(hrefs).toEqual(["/en/how-it-works", "/en/live", "/en/transparency", "/en/today", "/en/alerts", "/en/trends", "/en/docs"]);
  await page.getByTestId("level-A").getByRole("link", { name: "VS-CVE-2099-1001" }).first().click();
  await expect(page).toHaveURL(/\/en\/alerts\/VS-CVE-2099-1001$/);
  await expect(page.getByRole("heading", { level: 2, name: "What to do" })).toBeVisible();
});
