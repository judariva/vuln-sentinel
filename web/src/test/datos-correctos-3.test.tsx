import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest, ChangesPage } from "@/api/types";
import { App } from "@/App";
import { CHANGES, DAY, LATEST, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-2C (última ronda del PR #80). Todo ficticio (CVE-2099-*).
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

afterEach(() => vi.unstubAllGlobals());

const stub = (routes: Record<string, unknown>) => vi.stubGlobal("fetch", vi.fn(fakeFetch(routes)));

async function openTable(name: RegExp): Promise<HTMLElement> {
  const table = await screen.findByRole("table", { name, hidden: true });
  const details = table.closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return table;
}

describe("S1 · En vivo sin documento: una CVE retirada no cuenta por su nivel", () => {
  const latest: AlertsLatest = {
    ...LATEST,
    alerts: LATEST.alerts.map((a) => (a.id === "VS-CVE-2099-1001" ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)),
  };
  const routes = { "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": latest };

  it("«Decisiones» y el embudo: ninguna A; la retirada queda sin nivel y el total no baja", async () => {
    stub(routes);
    renderAt("/en-vivo");
    const bay = await screen.findByTestId("bay-levels");
    expect(bay).toHaveTextContent(/A0B0C1—1/);
    expect(screen.getByTestId("bay-ingested")).toHaveTextContent(/^2/);
    const table = await openTable(/Recuento por etapa del embudo del día/);
    const row = await waitFor(() => within(table).getByText("Nivel A").closest("tr")!);
    expect(row.querySelectorAll("td")[1]).toHaveTextContent(/^0$/);
  });

  it("el pulso: ni en el resumen ni en las alertas por hora", async () => {
    stub(routes);
    renderAt("/en-vivo");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("2 CVE y 1 con nivel");
    const table = await openTable(/CVE y alertas por hora/);
    await waitFor(() => expect(table).toHaveTextContent("C VS-CVE-2099-1004"));
    expect(table).not.toHaveTextContent("VS-CVE-2099-1001");
  });

  it("con documento del día, el pulso no cambia: sus totales vienen del documento (otra ronda)", async () => {
    stub({ ...routes, "/v1/today/flow.json": flow11 });
    renderAt("/en-vivo");
    const table = await openTable(/CVE y alertas por hora/);
    await waitFor(() => expect(table).toHaveTextContent("A VS-CVE-2099-1001"));
  });

  it("mutante: sin retirada, la A se cuenta", async () => {
    stub({ ...routes, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-levels")).toHaveTextContent(/A1B0C1—0/);
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("2 CVE y 2 con nivel");
  });
});

describe("S2 · En vivo: la lista vacía habla solo de lo nuevo o cambiado hoy", () => {
  const quiet: ChangesPage = { ...CHANGES, entries: CHANGES.entries.filter((e) => !e.modified.startsWith(DAY)) };
  const routes = {
    "/v1/feed/all/changes": { ...quiet, feed: "all" },
    "/v1/feed/alerts/changes": quiet,
    "/v1/feed/alerts/latest.json": { ...LATEST, alerts: LATEST.alerts.filter((a) => !a.modified.startsWith(DAY)) },
  };

  it.each([
    ["/en-vivo", "Ninguna alerta vigente con novedad hoy."],
    ["/en/live", "No current alerts new or changed today."],
  ])("%s, con una vigente de ayer", async (path, text) => {
    stub(routes);
    renderAt(path);
    const panel = await screen.findByTestId("top-panel");
    await waitFor(() => expect(panel).toHaveTextContent(text));
  });
});
