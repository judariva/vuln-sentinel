import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { altPath } from "@/routes";
import { fakeFetch, RECORD } from "./data";

/** Avisos menores de la navegación (VS-NAV-2). */

function renderAt(path: string | { pathname: string; state: unknown }) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const stubApi = (routes: Record<string, unknown> = {}) => {
  const fetch = vi.fn(fakeFetch(routes));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("menú móvil: Escape (WCAG 2.1.2)", () => {
  it.each([
    ["el botón «Menú» recién pulsado", () => screen.getByRole("button", { name: "Menú" })],
    ["el indicador de fuentes, entre el botón y el menú", () => screen.getByTestId("sources-indicator")],
    ["un enlace del menú", () => within(screen.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Alertas" })],
  ])("con el foco en %s, cierra y devuelve el foco al botón", (_where, target) => {
    stubApi();
    renderAt("/hoy");
    const button = screen.getByRole("button", { name: "Menú" });
    fireEvent.click(button);
    const el = target();
    el.focus();
    expect(el).toHaveFocus();
    fireEvent.keyDown(el, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });

  it("con el menú cerrado, Escape no mueve el foco", () => {
    stubApi();
    renderAt("/hoy");
    const lang = screen.getByTestId("lang-switch");
    lang.focus();
    fireEvent.keyDown(lang, { key: "Escape" });
    expect(lang).toHaveFocus();
  });
});

describe("selector de idioma desde la 404 de Gestión", () => {
  it("en producción lleva a la portada del otro idioma; en desarrollo, a la propia Gestión", () => {
    expect(altPath("/gestion", "en", false)).toBe("/en");
    expect(altPath("/gestion/", "en", false)).toBe("/en");
    expect(altPath("/gestion", "es", false)).toBe("/");
    expect(altPath("/gestion", "en", true)).toBe("/gestion");
  });

  it("el selector y los hreflang usan el entorno del build", () => {
    vi.stubEnv("DEV", false);
    stubApi();
    renderAt("/gestion");
    expect(screen.getByTestId("lang-switch")).toHaveAttribute("href", "/en");
    const alternates = [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')];
    expect(alternates.map((l) => [l.getAttribute("hreflang"), new URL(l.getAttribute("href")!).pathname])).toEqual([
      ["es", "/"],
      ["en", "/en"],
      ["x-default", "/"],
    ]);
  });
});

/** La pregunta bajo el H1 de cada página (mapa §5): texto literal, no solo «acaba en ?». */
const PURPOSE: [string, string][] = [
  ["/", "¿Qué es y qué me resuelve?"],
  ["/como-funciona", "¿Con qué criterio decide y qué no hace?"],
  ["/en-vivo", "¿Qué está haciendo ahora mismo y con qué controles?"],
  ["/transparencia", "¿Funciona el monitor, qué se le escapa y cuánto cuesta?"],
  ["/hoy", "¿Qué pide atención hoy?"],
  ["/alertas", "¿Qué alertas hay vigentes? Busca una."],
  ["/alertas/VS-CVE-2099-1001", "¿Qué es esta CVE, qué hago y para cuándo?"],
  ["/tendencias", "¿Cómo evoluciona y dónde se concentra?"],
  ["/docs", "¿Cómo me conecto al feed, lo consumo y compruebo su firma?"],
  ["/en", "What is it and what does it solve for me?"],
  ["/en/how-it-works", "What criteria does it use, and what does it not do?"],
  ["/en/live", "What is it doing right now, and with what controls?"],
  ["/en/transparency", "Does the monitor work, what does it miss and what does it cost?"],
  ["/en/today", "What needs attention today?"],
  ["/en/alerts", "Which alerts are current? Search for one."],
  ["/en/alerts/VS-CVE-2099-1001", "What is this CVE, what should I do and by when?"],
  ["/en/trends", "How is it evolving and where is it concentrated?"],
  ["/en/docs", "How do I connect to the feed, consume it and check its signature?"],
];

describe("pregunta de cabecera de cada página", () => {
  it.each(PURPOSE)("%s → %s", async (path, question) => {
    stubApi({ "/v1/vulns/VS-CVE-2099-1001.json": RECORD });
    renderAt(path);
    await waitFor(() => expect(screen.getByTestId("page-purpose").textContent).toBe(question), { timeout: 15_000 });
  });
});

describe("/en/live?ejemplo", () => {
  it("rotula el ejemplo en inglés, no pide el documento del día y enlaza al estado real", async () => {
    const fetch = stubApi();
    renderAt("/en/live?ejemplo");
    // Solo sondeo por intervalo: la repetición animada de En vivo muta el DOM sin parar y, con el
    // observador de mutaciones de `findBy*`, la comprobación se repetía en cada cambio hasta agotar la espera.
    const note = await waitFor(() => screen.getByTestId("sources-example"), { timeout: 25_000, interval: 500, mutationObserverOptions: { attributes: true, attributeFilter: ["data-ninguno"] } });
    expect(note).toHaveTextContent("With example data, source status is not queried.");
    expect(within(note).getByRole("link", { name: "View their real status" })).toHaveAttribute("href", "/en/live#fuentes");
    expect(await screen.findByTestId("example-tag")).toHaveTextContent("Example data");
    expect(screen.getByRole("heading", { level: 1, name: "Today, live" })).toBeInTheDocument();
    expect(fetch.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("/v1/today/flow.json"))).toEqual([]);
  });
});

describe("«Volver» de la ficha con from=/gestion", () => {
  const from = { pathname: "/alertas/VS-CVE-2099-1001", state: { from: "/gestion" } };

  it("en producción Gestión no es una pantalla: vuelve a Hoy", async () => {
    vi.stubEnv("DEV", false);
    stubApi();
    renderAt(from);
    expect(await screen.findByRole("link", { name: "← Hoy" }, { timeout: 15_000 })).toHaveAttribute("href", "/hoy");
    expect(screen.queryByRole("link", { name: /Administración/ })).not.toBeInTheDocument();
  });

  it("en desarrollo sí: vuelve a Gestión", async () => {
    stubApi();
    renderAt(from);
    expect(await screen.findByRole("link", { name: "← Volver a Administración" }, { timeout: 15_000 })).toHaveAttribute("href", "/gestion");
  });
});
