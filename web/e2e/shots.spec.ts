import { expect, test } from "@playwright/test";
import path from "node:path";

/**
 * Capturas de las pantallas en oscuro y claro, en escritorio (1280 px) y en móvil (390 px).
 * `npm run shots`. No se versionan: van a `VS_SHOTS_DIR` o a `local/tmp/shots` (ignorado por git).
 *
 * - `VS_SHOTS_ONLY`: expresión regular sobre el nombre corto de la pantalla (p. ej. `^portada`).
 * - `VS_SHOTS_MOTION`: `movimiento` (por defecto), `reducido` o `movimiento,reducido`.
 */
const DIR = process.env.VS_SHOTS_DIR ?? path.resolve(import.meta.dirname, "..", "..", "local", "tmp", "shots");
const ONLY = new RegExp(process.env.VS_SHOTS_ONLY ?? ".");
const MOTIONS = (process.env.VS_SHOTS_MOTION ?? "movimiento").split(",").map((m) => m.trim()) as ("movimiento" | "reducido")[];

const SCREENS = [
  { slug: "portada", path: "/", ready: "funnel-steps" },
  { slug: "portada-ejemplo", path: "/?ejemplo", ready: "funnel-steps" },
  { slug: "hoy", path: "/hoy", ready: "level-A" },
  { slug: "alertas", path: "/alertas", ready: "alerts-table" },
  { slug: "detalle", path: "/alertas/VS-CVE-2099-1001", ready: "timeline" },
  { slug: "tendencias", path: "/tendencias", ready: "year-summary" },
  // El flujo O se fue a En vivo (VS-FRONT-IA-2): Tendencias de ejemplo se da por lista con su año.
  { slug: "tendencias-ejemplo", path: "/tendencias?ejemplo", ready: "year-summary" },
  { slug: "transparencia", path: "/transparencia", ready: null },
  { slug: "como-funciona", path: "/como-funciona", ready: "howto" },
  { slug: "referencia", path: "/docs/referencia", ready: "reference" },
  // Fuentes es una sección de En vivo y Gestión sale del portal público (VS-NAV-1).
  { slug: "fuentes", path: "/fuentes", ready: "sources-table" },
  { slug: "documentacion", path: "/docs", ready: "docs-status" },
  { slug: "en-documentacion", path: "/en/docs", ready: "docs-status" },
  // «En vivo» (ADR-0028): con los datos reales del fixture de la API y con el documento de ejemplo.
  { slug: "en-vivo", path: "/en-vivo", ready: "live-scene" },
  { slug: "en-vivo-ejemplo", path: "/en-vivo?ejemplo", ready: "live-scene" },
  // Inglés (VS-I18N-1).
  { slug: "en-portada", path: "/en", ready: "funnel-steps" },
  { slug: "en-hoy", path: "/en/today", ready: "level-A" },
  { slug: "en-alertas", path: "/en/alerts", ready: "alerts-table" },
  { slug: "en-en-vivo-ejemplo", path: "/en/live?ejemplo", ready: "live-scene" },
].filter((s) => ONLY.test(s.slug));

// `only`: tamaños que valen solo para algunas pantallas. Hoy se mira también a 1280×800, el de un
// portátil (UI-VS-P0b, tarea 8): el panel tiene que caber en esa pantalla.
const VIEWPORTS: { name: string; width: number; height: number; only?: RegExp }[] = [
  { name: "escritorio", width: 1280, height: 900 },
  { name: "390", width: 390, height: 844 },
  { name: "1280x800", width: 1280, height: 800, only: /^hoy$/ },
];

for (const theme of ["dark", "light"] as const) {
  for (const vp of VIEWPORTS) {
    for (const motion of MOTIONS) {
      for (const s of SCREENS.filter((x) => !vp.only || vp.only.test(x.slug))) {
        test(`${s.slug} ${theme} ${vp.name} ${motion}`, async ({ page }) => {
          test.setTimeout(60_000);
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.emulateMedia({ reducedMotion: motion === "reducido" ? "reduce" : "no-preference" });
          await page.addInitScript((t) => window.localStorage.setItem("vs-theme", t), theme);
          // Hoy ya no tiene escena 3D (el embudo R3F salió en VS-FRONT-5, tramo 3): sin `?escena=forzar`.
          await page.goto(s.path);
          if (s.ready) await expect(page.getByTestId(s.ready).first()).toBeVisible();
          else {
            // La primera gráfica no se monta hasta entrar en pantalla (VS-PERF-1).
            await page.getByTestId("chart-slot").first().scrollIntoViewIfNeeded();
            await expect(page.locator(".recharts-surface").first()).toBeVisible();
          }
          // Desplazarse poco a poco monta las gráficas (Métricas) y deja que cada gráfico vivo se
          // anime mientras está en pantalla (fuera de ella se para con su último fotograma).
          for (let i = 0; i < 10; i++) {
            await page.mouse.wheel(0, 450);
            await page.waitForTimeout(450);
          }
          await page.mouse.wheel(0, -10_000);
          await page.waitForTimeout(2500);
          await page.screenshot({ path: path.join(DIR, `${s.slug}-${theme}-${vp.name}-${motion}.png`), fullPage: true });
        });
      }
    }
  }
}
