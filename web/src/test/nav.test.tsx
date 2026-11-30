import { render, screen, waitFor, within } from "@testing-library/react";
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

describe("menú y pie", () => {
  it("menú: Hoy · Tendencias · En vivo; la marca lleva a Inicio; ni Portada, ni Métricas, ni Gestión", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Hoy", "Tendencias", "En vivo"]);
    expect(screen.getByRole("link", { name: `${config.brandName}: Inicio` })).toHaveAttribute("href", "/");
    // «Alertas» no entra hasta que exista su página (fase 2): ningún enlace a /alertas suelto.
    expect(within(nav).queryByRole("link", { name: "Alertas" })).not.toBeInTheDocument();
  });

  it("pie: Cómo funciona · Transparencia · Fuentes · Feed y API · Claves de firma (Código solo con su URL configurada); sin Gestión", () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const foot = screen.getByRole("navigation", { name: "Pie" });
    const links = within(foot).getAllByRole("link");
    expect(links.map((a) => a.textContent?.replace("(con acceso restringido)", "").trim())).toEqual([
      "Cómo funciona",
      "Transparencia",
      "Fuentes",
      "Feed y API",
      "Claves de firma",
      ...(config.repoUrl ? ["Código"] : []),
    ]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/como-funciona", "/transparencia", "/fuentes", "/como-funciona#usar-el-feed", `${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`]),
    );
    expect(screen.queryByRole("link", { name: /Administración|Gestión/ })).not.toBeInTheDocument();
  });

  it("Gestión sigue abriéndose por su URL", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/gestion");
    expect(await screen.findByTestId("access-notice")).toBeInTheDocument();
  });
});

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
