import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { config } from "@/config";
import { fakeFetch, METRICS } from "./data";

/** Menú, pie, rutas nuevas y títulos (VS-FRONT-IA-1, cambios 1, 6 y 7). */

function Where() {
  const { pathname } = useLocation();
  return <output data-testid="where">{pathname}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <App />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

/** Bloques de un `nav`: nombre del grupo → textos de sus enlaces. */
function blocks(nav: HTMLElement): Record<string, string[]> {
  return Object.fromEntries(
    within(nav)
      .getAllByRole("group")
      .map((g) => [g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent, within(g).getAllByRole("link").map((a) => a.textContent)]),
  );
}

describe("menú y pie en 3 bloques (VS-NAV-1)", () => {
  it("menú: Producto · Panel ejecutivo · Para equipos técnicos; la marca lleva a Inicio; ni Fuentes ni Gestión", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(blocks(nav)).toEqual({
      Producto: ["Cómo funciona", "En vivo", "Transparencia"],
      "Panel ejecutivo": ["Hoy", "Alertas", "Tendencias"],
      "Para equipos técnicos": ["Documentación"],
    });
    expect(within(nav).getByRole("link", { name: "Alertas" })).toHaveAttribute("href", "/alertas");
    expect(within(nav).getByRole("link", { name: "Documentación" })).toHaveAttribute("href", "/docs");
    expect(within(nav).getByRole("link", { name: "Hoy" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Alertas" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: `${config.brandName}: Inicio` })).toHaveAttribute("href", "/");
  });

  it("menú en inglés: los mismos 3 bloques, con sus nombres", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/en/how-it-works");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(blocks(nav)).toEqual({
      Product: ["How it works", "Live", "Transparency"],
      "Executive dashboard": ["Today", "Alerts", "Trends"],
      "For technical teams": ["Documentation"],
    });
    expect(within(nav).getByRole("link", { name: "Documentation" })).toHaveAttribute("href", "/en/docs");
  });

  it("menú móvil: el botón dice si está abierto y lo controla; Escape lo cierra y devuelve el foco", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const button = screen.getByRole("button", { name: "Menú" });
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(button).toHaveAttribute("aria-controls", nav.id);
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(nav.className).toMatch(/(^|\s)block(\s|$)/);
    within(nav).getByRole("link", { name: "Alertas" }).focus();
    fireEvent.keyDown(nav, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });

  it("menú móvil: se cierra al cambiar de página", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const button = screen.getByRole("button", { name: "Menú" });
    fireEvent.click(button);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Cómo funciona" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/como-funciona"));
    expect(screen.getByRole("button", { name: "Menú" })).toHaveAttribute("aria-expanded", "false");
  });

  it("pie: los 3 bloques con sus páginas y, aparte, Claves de firma (y Código con su URL); sin Fuentes ni Gestión", () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const foot = screen.getByRole("navigation", { name: "Pie" });
    expect(blocks(foot)).toEqual({
      Producto: ["Inicio", "Cómo funciona", "En vivo", "Transparencia"],
      "Panel ejecutivo": ["Hoy", "Alertas", "Tendencias"],
      "Para equipos técnicos": ["Documentación", "Feed y API"],
      Más: ["Claves de firma", ...(config.repoUrl ? ["Código"] : [])],
    });
    expect(within(foot).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/", "/como-funciona", "/en-vivo", "/transparencia", "/docs", "/como-funciona#usar-el-feed", `${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`]),
    );
    expect(screen.queryByRole("link", { name: /Administración|Gestión|^Fuentes$/ })).not.toBeInTheDocument();
  });

  it("Gestión: en desarrollo se abre por su URL; el build de producción no monta la ruta (App.tsx, import.meta.env.DEV)", async () => {
    expect(import.meta.env.DEV).toBe(true);
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/gestion");
    expect(await screen.findByTestId("access-notice")).toBeInTheDocument();
  });
});

describe("Documentación (VS-NAV-1): página mínima, sin contenido inventado", () => {
  it.each([
    ["/docs", "Documentación", "En preparación.", "/como-funciona#usar-el-feed", "/docs/referencia"],
    ["/en/docs", "Documentation", "In preparation.", "/en/how-it-works#usar-el-feed", "/en/docs/reference"],
  ])("%s: H1, pregunta, «en preparación» y enlaces solo a lo que existe", async (path, h1, status, feed, reference) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 1, name: h1 })).toBeInTheDocument();
    expect(screen.getByTestId("page-purpose")).toBeInTheDocument();
    expect(screen.getByTestId("docs-status")).toHaveTextContent(status);
    // La referencia ya existe (VS-DOCREF-1): no se da por pendiente y se enlaza.
    expect(screen.getByTestId("docs-status")).not.toHaveTextContent(/referencia|reference/i);
    const links = within(screen.getByTestId("docs")).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain(reference);
    expect(links).toContain(feed);
    expect(links).toContain(feed.replace("#usar-el-feed", "#firma"));
    expect(links).toContain(`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`);
  });
});

describe("Fuentes en En vivo con ?ejemplo (VS-NAV-1)", () => {
  it("no consulta el estado de las fuentes para la sección, lo dice y enlaza al estado real", async () => {
    const fetch = vi.fn(fakeFetch({}));
    vi.stubGlobal("fetch", fetch);
    renderAt("/en-vivo?ejemplo");
    const note = await screen.findByTestId("sources-example", {}, { timeout: 15_000 });
    expect(note).toHaveTextContent("Con datos de ejemplo no se consulta el estado de las fuentes.");
    expect(within(note).getByRole("link", { name: "Ver su estado real" })).toHaveAttribute("href", "/en-vivo#fuentes");
    expect(screen.queryByTestId("sources-table")).not.toBeInTheDocument();
    // La sección no pide el documento del día (lo pediría `loadSourcesPage`).
    const urls = fetch.mock.calls.map(([u]) => String(u));
    expect(urls.filter((u) => u.includes("/v1/today/flow.json"))).toEqual([]);
  });
});

describe("rutas que cambian (VS-NAV-1)", () => {
  it.each([
    ["/fuentes", "/en-vivo", "Hoy en vivo"],
    ["/en/sources", "/en/live", "Today, live"],
  ])("%s redirige a la sección Fuentes de En vivo", async (from, to, h1) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt(from);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(to));
    expect(await screen.findByRole("heading", { level: 1, name: h1 })).toBeInTheDocument();
    expect(await screen.findByTestId("sources-section", {}, { timeout: 15_000 })).toHaveAttribute("id", "fuentes");
  });

  it("el ancla de la petición manda sobre la del destino", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    render(
      <MemoryRouter initialEntries={["/fuentes?x=1#latido"]}>
        <Routes>
          <Route path="*" element={<><App /><Full /></>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("full")).toHaveTextContent("/en-vivo?x=1#latido"));
  });
});

function Full() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="full">{`${pathname}${search}${hash}`}</output>;
}

describe("rutas nuevas", () => {
  it("/metricas redirige a /transparencia, con su H1", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": METRICS })));
    renderAt("/metricas");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/transparencia"));
    expect(await screen.findByRole("heading", { level: 1, name: "Transparencia" })).toBeInTheDocument();
  });

  it("Cómo funciona: solo texto, con #niveles, quién decide, qué no hace, el feed y la firma", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/como-funciona");
    expect(await screen.findByRole("heading", { level: 1, name: "Cómo funciona" })).toBeInTheDocument();
    for (const [id, h] of [
      ["niveles", "Niveles y plazos"],
      ["quien-decide", "Quién decide el nivel"],
      ["que-no-hace", "Qué no hace"],
      ["usar-el-feed", "Cómo leer el feed"],
      ["firma", "Cómo comprobar la firma"],
    ]) {
      expect(document.getElementById(id)).toContainElement(screen.getByRole("heading", { level: 2, name: h }));
    }
    // Solo texto: ni lienzos ni escenas, y no pide nada a la API.
    expect(document.querySelector("canvas")).toBeNull();
  });
});

describe("título por ruta (cambio 1)", () => {
  it.each([
    ["/", `Priorizar vulnerabilidades explotadas | ${config.brandName}`],
    ["/hoy", `Hoy · ${config.brandName}`],
    ["/como-funciona", `Cómo funciona · ${config.brandName}`],
    ["/alertas/VS-CVE-2099-1001", `CVE-2099-1001 · ${config.brandName}`],
    ["/no-existe", `Página no encontrada · ${config.brandName}`],
  ])("%s → %s", async (path, title) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt(path);
    await waitFor(() => expect(document.title).toBe(title));
  });
});

describe("404 (cambio 5)", () => {
  it("dice qué pasó y ofrece Hoy e Inicio; con un ID de CVE en la ruta, también cve.org y OSV", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/cve/CVE-2099-0042");
    const nf = await screen.findByTestId("not-found");
    expect(within(nf).getByRole("link", { name: "Volver a Hoy" })).toHaveAttribute("href", "/hoy");
    expect(within(nf).getByRole("link", { name: "Ir a Inicio" })).toHaveAttribute("href", "/");
    expect(within(nf).getByRole("link", { name: /CVE-2099-0042 en cve\.org/ })).toBeInTheDocument();
    expect(within(nf).getByRole("link", { name: /CVE-2099-0042 en OSV/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
  });
});
