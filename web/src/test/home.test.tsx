import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { dayEs } from "@/lib/alertDo";
import { dayFromFlow } from "@/lib/day";
import { addDays } from "@/lib/trends";
import { CHANGES, LATEST, METRICS, RECORD, fakeFetch } from "./data";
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
  it("sin documento del día: las tarjetas son las alertas reales del feed, nunca simuladas (VS-FRONT-IA-1, cambio 2)", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST, "/v1/vulns/VS-CVE-2099-1001.json": RECORD }, calls)),
    );
    renderAt("/");
    expect(await screen.findByTestId("flow-missing")).toHaveTextContent("Las alertas salen del feed de alertas firmado");
    const cards = await screen.findByTestId("alert-cards");
    expect(cards).toHaveAttribute("data-source", "feed");
    // Las del día en el feed (1001 en A y 1004 en C), cada una enlazada a su ficha.
    for (const id of ["VS-CVE-2099-1001", "VS-CVE-2099-1004"]) {
      expect(within(cards).getByRole("link", { name: new RegExp(`ficha de ${id}`) })).toHaveAttribute("href", `/alertas/${id}`);
    }
    expect(within(cards).queryByText(/simulad/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/simulada-\d|fabricante \d/);
    expect(screen.getByRole("heading", { level: 2, name: /Dos alertas con novedad hoy, por urgencia/ })).toBeInTheDocument();
// El recuento del día sigue simulado y rotulado; las alertas y A cuadran con las tarjetas (D-6).
    expect(screen.getByTestId("simulated-page-tag")).toBeInTheDocument();
    for (const id of ["rio", "tuberia"]) expect(document.querySelector(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "simulated");
    const steps = within(screen.getByTestId("funnel-steps")).getAllByText(/^\d/).map((b) => Number(b.getAttribute("data-value")));
    expect(steps).toEqual([1180, 412, 38, 2, 1]);
    // Solo se pidió a la API pública, con GET.
    for (const u of calls) expect(u).toMatch(/\/v1\/(today\/flow|feed\/alerts\/|vulns\/|metrics\/daily)|\/\.well-known\/vuln-sentinel\/keys\.json/);
  });

  it("sin documento del día y sin feed: ni tarjetas ni «ninguna alerta» (fail-closed)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/");
    expect(await screen.findByTestId("feed-error")).toHaveTextContent("no sabemos qué alertas hay hoy");
    expect(screen.queryByTestId("alert-cards")).not.toBeInTheDocument();
    expect(screen.queryByText(/Ninguna alerta (con novedad|vigente)/)).not.toBeInTheDocument();
  });

  it("las series de 30 días solo pintan días reales y dicen dónde empiezan (decisión 5)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc, "/v1/metrics/daily.json": { ...METRICS, rows: METRICS.rows.map((r) => ({ ...r, day: r.day === "2099-02-27" ? addDays(doc.day, -2) : addDays(doc.day, -1) })) } })));
    renderAt("/");
    const start = await screen.findByTestId("series-start");
    await waitFor(() => expect(document.querySelector('[data-chart="dias"]')).toHaveAttribute("data-days", "3"));
    expect(start).toHaveTextContent(`La serie empieza el ${dayEs(addDays(doc.day, -2))}.`);
    expect(document.querySelector('[data-chart="dias"]')).toHaveAttribute("data-status", "real");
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
    for (const a of d.alerts) expect(within(cards).getByRole("link", { name: new RegExp(`ficha de ${a.id}`) })).toHaveAttribute("href", `/alertas/${a.id}`);
    expect(screen.getByRole("heading", { level: 2, name: /Dos alertas con novedad hoy, por urgencia/ })).toBeInTheDocument();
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
