import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { dayFromFlow } from "@/lib/day";
import { fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * Portada (VS-FRONT-5, tramo 2). En jsdom no hay canvas ni WebGL: se prueba lo que es HTML (las
 * cifras, los rótulos «simulado», las tarjetas y las tablas de datos), que es lo que leen los
 * lectores de pantalla.
 */

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

const doc = flow11 as unknown as TodayFlow;

afterEach(() => vi.unstubAllGlobals());

describe("portada", () => {
  it("sin documento del día: la portada entera es simulada, lo dice arriba y en cada pieza", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, calls)));
    renderAt("/");
    expect(await screen.findByTestId("flow-missing")).toHaveTextContent("Lo que ves debajo es simulado");
    expect(screen.getByTestId("simulated-page-tag")).toBeInTheDocument();
    for (const id of ["plano", "rio", "gravedad", "tuberia", "dias"]) {
      expect(document.querySelector(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "simulated");
    }
    // Las cifras simuladas son las de la demo, y cuadran entre sí.
    const steps = within(screen.getByTestId("funnel-steps")).getAllByText(/^\d/).map((b) => Number(b.getAttribute("data-value")));
    expect(steps).toEqual([1180, 412, 38, 6, 2]);
    // Las tarjetas simuladas no enlazan a ninguna ficha.
    expect(within(screen.getByTestId("alert-cards")).queryAllByRole("link")).toHaveLength(0);
    // Solo se pidió a la API pública (documento del día y clave), con GET.
    for (const u of calls) expect(u).toMatch(/\/v1\/today\/flow\.json|\/\.well-known\/vuln-sentinel\/keys\.json/);
  });

  it("con el documento 1.1.0: el total y las alertas son los de flow.json, en todas las piezas", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    const d = dayFromFlow(doc);
    const steps = within(funnel).getAllByText(/^\d/).map((b) => Number(b.getAttribute("data-value")));
    expect(steps[0]).toBe(d.total);
    expect(steps[3]).toBe(d.alerted);
    expect(screen.queryByTestId("flow-missing")).not.toBeInTheDocument();
    for (const id of ["plano", "rio"]) expect(document.querySelector(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "real");
    // La única CVE sin alerta del fixture no trae nota ni EPSS: la nube sale simulada y lo dice.
    expect(document.querySelector('[data-chart="gravedad"]')).toHaveAttribute("data-status", "simulated");
    // KPI: avisos de hoy y descartados, del mismo número.
    const values = [...screen.getByTestId("kpis").querySelectorAll("[data-value]")].map((e) => Number(e.getAttribute("data-value")));
    expect(values).toEqual([d.total, d.total - d.alerted, d.byLevel.A, d.byLevel.B, d.byLevel.C]);
    // Una tarjeta por alerta, enlazada a su ficha.
    const cards = screen.getByTestId("alert-cards");
    for (const a of d.alerts) expect(within(cards).getByRole("link", { name: a.id })).toHaveAttribute("href", `/alertas/${a.id}`);
    expect(screen.getByRole("heading", { level: 2, name: /Dos alertas, ordenadas por urgencia/ })).toBeInTheDocument();
  });

  it("con ?ejemplo: datos de ejemplo rotulados, sin pedir nada a la API salvo la clave", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, calls)));
    renderAt("/?ejemplo");
    expect(await screen.findByTestId("example-tag")).toBeInTheDocument();
    expect(document.querySelector('[data-chart="rio"]')).toHaveAttribute("data-status", "example");
    for (const u of calls) expect(u).toMatch(/keys\.json/);
  });

  it("cada escena tiene su tabla «Ver los datos» y los lienzos van ocultos a los lectores", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    await screen.findByTestId("funnel-steps");
    expect(screen.getAllByText("Ver los datos").length).toBeGreaterThanOrEqual(2);
    for (const c of document.querySelectorAll("canvas")) expect(c).toHaveAttribute("aria-hidden", "true");
  });
});
