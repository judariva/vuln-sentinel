import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { ApiError, getAlertsLatest, getMetricsDaily, getVuln } from "@/api/client";
import { ErrorBoundary, isChunkError } from "@/components/ErrorBoundary";
import { LoadError } from "@/components/States";
import { CHANGES, LATEST, METRICS, fakeFetch } from "./data";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("cliente: cada fallo tiene su tipo", () => {
  it("sin respuesta → network", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(getAlertsLatest()).rejects.toMatchObject({ kind: "network" });
  });

  it("HTML con 200 (página de inicio de sesión del proxy) → session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>login</html>", { status: 200, headers: { "Content-Type": "text/html" } })),
    );
    await expect(getAlertsLatest()).rejects.toMatchObject({ kind: "session" });
  });

  it("5xx → server; 404 → notfound", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 503 })));
    await expect(getMetricsDaily()).rejects.toMatchObject({ kind: "server", status: 503 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 404 })));
    await expect(getMetricsDaily()).rejects.toMatchObject({ kind: "notfound" });
  });

  it("JSON con otra forma → shape, sin llegar a pintar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    await expect(getAlertsLatest()).rejects.toMatchObject({ kind: "shape" });
    await expect(getMetricsDaily()).rejects.toMatchObject({ kind: "shape" });
    await expect(getVuln("VS-CVE-2099-1001")).rejects.toMatchObject({ kind: "shape" });
    vi.stubGlobal("fetch", vi.fn(async () => json({ id: "x", database_specific: { vuln_sentinel: { level: "A" } } })));
    await expect(getVuln("VS-CVE-2099-1001")).rejects.toMatchObject({ kind: "shape" });
  });

  it("los documentos buenos pasan", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(LATEST)));
    await expect(getAlertsLatest()).resolves.toEqual(LATEST);
    vi.stubGlobal("fetch", vi.fn(async () => json(METRICS)));
    await expect(getMetricsDaily()).resolves.toEqual(METRICS);
  });
});

describe("aviso de error", () => {
  it("dice qué pasó en lenguaje de usuario y no enseña el mensaje técnico", () => {
    render(<LoadError error={new ApiError(200, "Llegó HTML en vez de JSON en /v1/x", "session")} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Tu sesión ha caducado");
    expect(alert).toHaveTextContent("Recarga la página para volver a entrar.");
    expect(alert).toHaveTextContent("Mientras tanto, no sabemos si hay alertas: no significa que no las haya.");
    expect(alert).not.toHaveTextContent("JSON");
    expect(within(alert).getByRole("button", { name: /Recargar la página/ })).toBeInTheDocument();
  });

  it("«Reintentar» vuelve a pedir y, si la API ya responde, muestra los datos", async () => {
    let up = false;
    const ok = fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => (up ? ok(input) : Promise.reject(new TypeError("Failed to fetch")))),
    );
    renderAt("/hoy");
    const alert = (await screen.findAllByRole("alert"))[0];
    expect(alert).toHaveTextContent("No hay conexión con la API");
    up = true;
    await userEvent.click(within(alert).getByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByTestId("level-A")).toBeInTheDocument();
  });

  it("Métricas con JSON de otra forma: aviso, no pantalla en negro", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderAt("/metricas");
    expect(await screen.findByRole("alert")).toHaveTextContent("La API devolvió datos que el portal no entiende");
    expect(screen.getByRole("navigation", { name: "Principal" })).toBeInTheDocument();
  });
});

function Boom({ error }: { error: Error }): never {
  throw error;
}

describe("ErrorBoundary", () => {
  it("reconoce los fallos de carga de bloques de los navegadores", () => {
    expect(isChunkError(new TypeError("Failed to fetch dynamically imported module: /assets/M.js"))).toBe(true);
    expect(isChunkError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
  });

  it("una excepción al pintar muestra un aviso y se vacía al cambiar de pantalla", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    const { rerender } = render(
      <ErrorBoundary resetKey="/a" reload={reload}>
        <Boom error={new Error("Cannot read properties of undefined")} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Esta pantalla no se pudo mostrar");
    expect(reload).not.toHaveBeenCalled();
    rerender(
      <ErrorBoundary resetKey="/b" reload={reload}>
        <p>otra pantalla</p>
      </ErrorBoundary>,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("otra pantalla")).toBeInTheDocument();
  });

  it("si falla un bloque, recarga sola una vez; la segunda vez solo avisa (sin bucle)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.sessionStorage.clear();
    const reload = vi.fn();
    const chunk = new TypeError("Failed to fetch dynamically imported module: /assets/M.js");
    const first = render(
      <ErrorBoundary reload={reload}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Hay una versión nueva del portal");
    first.unmount();
    render(
      <ErrorBoundary reload={reload}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    window.sessionStorage.clear();
  });
});
