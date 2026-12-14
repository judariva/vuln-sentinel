import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Navegación en 3 bloques (VS-NAV-1; mapa de `docs/producto/00-propuesta-portal.md` §5), contra el
 * montaje local de la prueba de humo (build del portal + API con fixtures, mismo origen):
 *
 * - Cada ruta del mapa, en `es` y en `en`, carga con su H1, su pregunta bajo el H1, un título de
 *   documento único en su idioma y pasa `axe` (WCAG 2.1 A y AA, graves y críticas).
 * - El menú tiene los 3 grupos con sus páginas, en `es` y en `en`; la página abierta lleva
 *   `aria-current="page"`.
 * - En móvil (390 px), el menú se abre con su botón, se recorre con el teclado y Escape lo cierra.
 * - `/fuentes` y `/en/sources` llegan a la sección Fuentes de En vivo.
 * - Gestión no aparece en el menú ni en el pie, y el build público no monta `/gestion`.
 */

const MAP = {
  es: [
    { path: "/", h1: "Exploited vulnerabilities" },
    { path: "/como-funciona", h1: "Cómo funciona" },
    { path: "/en-vivo", h1: "Hoy en vivo" },
    { path: "/transparencia", h1: "Transparencia" },
    { path: "/hoy", h1: "Hoy" },
    { path: "/alertas", h1: "Alertas" },
    { path: "/alertas/VS-CVE-2099-1001", h1: "VS-CVE-2099-1001" },
    { path: "/tendencias", h1: "Tendencias" },
    { path: "/docs", h1: "Documentación" },
  ],
  en: [
    { path: "/en", h1: "Exploited vulnerabilities" },
    { path: "/en/how-it-works", h1: "How it works" },
    { path: "/en/live", h1: "Today, live" },
    { path: "/en/transparency", h1: "Transparency" },
    { path: "/en/today", h1: "Today" },
    { path: "/en/alerts", h1: "Alerts" },
    { path: "/en/alerts/VS-CVE-2099-1001", h1: "VS-CVE-2099-1001" },
    { path: "/en/trends", h1: "Trends" },
    { path: "/en/docs", h1: "Documentation" },
  ],
} as const;

const GROUPS = {
  es: {
    nav: "Principal",
    foot: "Pie",
    menu: "Menú",
    groups: {
      Producto: ["Cómo funciona", "En vivo", "Transparencia"],
      "Panel ejecutivo": ["Hoy", "Alertas", "Tendencias"],
      "Para equipos técnicos": ["Documentación"],
    },
  },
  en: {
    nav: "Main",
    foot: "Footer",
    menu: "Menu",
    groups: {
      Product: ["How it works", "Live", "Transparency"],
      "Executive dashboard": ["Today", "Alerts", "Trends"],
      "For technical teams": ["Documentation"],
    },
  },
} as const;

const GRAVE = new Set(["serious", "critical"]);

async function graveViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return results.violations
    .filter((v) => GRAVE.has(v.impact ?? ""))
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

/** Grupos de un `nav`: nombre visible del grupo → textos de sus enlaces. */
async function groupsOf(page: Page, navName: string): Promise<Record<string, string[]>> {
  const nav = page.getByRole("navigation", { name: navName, exact: true });
  const out: Record<string, string[]> = {};
  for (const g of await nav.getByRole("group").all()) {
    const id = await g.getAttribute("aria-labelledby");
    const name = (await page.locator(`[id="${id}"]`).textContent())?.trim() ?? "";
    out[name] = (await g.getByRole("link").allTextContents()).map((s) => s.trim());
  }
  return out;
}

for (const lang of ["es", "en"] as const) {
  test(`mapa (${lang}): cada ruta carga con su H1, su pregunta, un título único y pasa axe`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const titles = new Map<string, string>();
    for (const r of MAP[lang]) {
      await page.goto(r.path);
      const h1 = page.getByRole("heading", { level: 1 });
      await expect(h1).toBeVisible();
      // Inicio: H1 del mensaje base (lo fija vocabulario.test.tsx); aquí basta con que exista.
      if (r.path !== "/" && r.path !== "/en") await expect(h1).toContainText(r.h1);
      await expect(page.getByTestId("page-purpose")).toBeVisible();
      await expect(page.getByTestId("page-purpose")).toHaveText(/\?|\.$/);
      await expect(page).not.toHaveTitle("Portal");
      titles.set(r.path, await page.title());
      expect(await graveViolations(page), r.path).toEqual([]);
    }
    expect(new Set(titles.values()).size, JSON.stringify([...titles])).toBe(titles.size);
    expect(errors).toEqual([]);
  });

  test(`menú (${lang}): 3 grupos con sus páginas; la abierta, con aria-current; Gestión fuera`, async ({ page }) => {
    const G = GROUPS[lang];
    await page.goto(MAP[lang][5].path); // Alertas
    expect(await groupsOf(page, G.nav)).toEqual(G.groups);
    const nav = page.getByRole("navigation", { name: G.nav, exact: true });
    await expect(nav.locator('[aria-current="page"]')).toHaveText(lang === "es" ? "Alertas" : "Alerts");
    // La ficha cuelga de Alertas: Alertas sigue marcada.
    await page.goto(MAP[lang][6].path);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(lang === "es" ? "Alertas" : "Alerts");
    // Pie: los 3 bloques y, aparte, las claves.
    const foot = await groupsOf(page, G.foot);
    expect(Object.keys(foot)).toEqual([...Object.keys(G.groups), lang === "es" ? "Más" : "More"]);
    await expect(page.getByRole("link", { name: /Gestión|Administración|^Admin$/ })).toHaveCount(0);
  });

  test(`menú móvil (${lang}, 390 px): botón, teclado, Escape y axe con el menú abierto`, async ({ page }) => {
    const G = GROUPS[lang];
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(MAP[lang][4].path); // Hoy
    const nav = page.getByRole("navigation", { name: G.nav, exact: true });
    const button = page.getByRole("button", { name: G.menu, exact: true });
    await expect(nav).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(nav).toBeVisible();
    // Orden del foco = orden visual: botón → indicador de fuentes (su fila, debajo) → menú abierto.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("sources-indicator")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link").first()).toBeFocused();
    expect(await graveViolations(page)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "la página se desborda a lo ancho").toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(nav).toBeHidden();
    await expect(button).toBeFocused();
    // Abrir y elegir una página: llega y el menú se cierra.
    await button.click();
    await nav.getByRole("link", { name: Object.values(G.groups)[0][0] }).click();
    await expect(page).toHaveURL(new RegExp(`${MAP[lang][1].path}$`));
    await expect(nav).toBeHidden();
  });
}

test("menú a 1280 px: una fila de bloques, visible sin botón, sin desbordar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/hoy");
  await expect(page.getByRole("button", { name: "Menú", exact: true })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Principal", exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const [from, to] of [
  ["/fuentes", "/en-vivo#fuentes"],
  ["/en/sources", "/en/live#fuentes"],
] as const) {
  test(`${from} llega a la sección Fuentes de En vivo (${to})`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to}$`));
    const section = page.getByTestId("sources-section");
    await expect(section.getByTestId("sources-table")).toBeVisible();
    await expect(section).toBeInViewport();
  });
}

/**
 * La sección Fuentes no mueve En vivo al llegar (Lighthouse escritorio dio CLS 0,52 cuando se
 * montaba antes que la escena). Mismo cálculo que el CLS: la ventana de sesión con más desplazamiento.
 */
test("En vivo a 1280: la sección Fuentes no provoca desplazamientos de diseño (CLS < 0,1)", async ({ page }) => {
  await page.setViewportSize({ width: 1350, height: 940 });
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { t: number; v: number }[] };
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean }[]) {
        if (!e.hadRecentInput) w.__shifts.push({ t: e.startTime, v: e.value });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/en-vivo");
  await expect(page.getByTestId("sources-section").getByTestId("sources-table")).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(3_000);
  const cls = await page.evaluate(() => {
    const shifts = (window as unknown as { __shifts: { t: number; v: number }[] }).__shifts;
    let best = 0;
    let cur = 0;
    let start = -Infinity;
    let last = -Infinity;
    for (const s of shifts) {
      if (s.t - last > 1000 || s.t - start > 5000) {
        start = s.t;
        cur = 0;
      }
      cur += s.v;
      last = s.t;
      best = Math.max(best, cur);
    }
    return best;
  });
  expect(cls).toBeLessThan(0.1);
});

test("el indicador de fuentes de la cabecera lleva a la misma sección", async ({ page }) => {
  await page.goto("/como-funciona");
  await page.getByTestId("sources-indicator").click();
  await expect(page).toHaveURL(/\/en-vivo#fuentes$/);
  await expect(page.getByTestId("sources-section")).toBeInViewport();
});

test("Gestión fuera del portal público: /gestion no se monta en el build y no aparece en menú ni pie", async ({ page }) => {
  await page.goto("/gestion");
  await expect(page.getByTestId("not-found")).toBeVisible();
  await expect(page).toHaveTitle(/^Página no encontrada · /);
  await expect(page.getByTestId("access-notice")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Gestión|Administración/ })).toHaveCount(0);
});
