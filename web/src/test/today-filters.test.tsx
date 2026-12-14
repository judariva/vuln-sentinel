import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest } from "@/api/types";
import { App } from "@/App";
import { CHANGES, DAY, fakeFetch } from "./data";

/** Hoy: filtros `?nivel=` y `?tipo=` en la URL (VS-FRONT-IA-2, punto 9). Todo ficticio. */

const LATEST: AlertsLatest = {
  schema_version: "1.1.0",
  generated_at: `${DAY}T18:00:00Z`,
  alerts: [
    { id: "VS-CVE-2099-1001", modified: `${DAY}T16:05:00Z`, level: "A", sha256: "d".repeat(64), vendor: "examplesoft", product: "exampled", device_type: "server", cvss_score: 9.8 },
    { id: "VS-CVE-2099-1004", modified: `${DAY}T13:05:00Z`, level: "C", sha256: "e".repeat(64), vendor: "example corp", product: "edge router", device_type: "router", cvss_score: 9.1 },
  ],
};

const ROUTES = { "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST };

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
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

const cards = () => screen.getAllByRole("article").map((a) => a.getAttribute("data-alert"));

afterEach(() => vi.unstubAllGlobals());

describe("Hoy con filtros en la URL", () => {
  it("sin filtros, todas; el tipo de la tarjeta sale de latest.json 1.1.0 y enlaza a /hoy?tipo=", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/hoy");
    await waitFor(() => expect(cards()).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-1004"]));
    const card = screen.getAllByRole("article")[0];
    expect(within(card).getByRole("link", { name: /^Servidor ?\(Ver las alertas con novedad hoy de este tipo de equipo\)$/ })).toHaveAttribute("href", "/hoy?tipo=server");
  });

  it("?nivel=A deja solo el grupo A, y el enlace del nivel se ve elegido", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/hoy?nivel=A");
    await waitFor(() => expect(cards()).toEqual(["VS-CVE-2099-1001"]));
    expect(screen.queryByTestId("level-C")).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Filtrar por nivel" });
    expect(within(nav).getByRole("link", { current: true })).toHaveTextContent("A · Explotada");
    expect(screen.getByTestId("today-filter-count")).toHaveTextContent("Alertas listadas con estos filtros: 1 de 2.");
  });

  it("?tipo=router filtra por tipo, y «Quitar el filtro de tipo» lo borra de la URL", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/hoy?tipo=router");
    await waitFor(() => expect(cards()).toEqual(["VS-CVE-2099-1004"]));
    expect(screen.getByTestId("level-A")).toHaveTextContent("Ninguna con estos filtros.");
    fireEvent.click(screen.getByRole("button", { name: "Quitar el filtro de tipo" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/hoy$/));
    await waitFor(() => expect(cards()).toHaveLength(2));
  });

  it("los botones del mapa de bloques escriben el tipo en la URL", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/hoy?nivel=C");
    const group = await screen.findByTestId("block-map-list");
    const first = within(group).getAllByRole("button")[0];
    fireEvent.click(first);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/hoy\?nivel=C&tipo=[a-z_]+$/));
    expect(first).toHaveAttribute("aria-pressed", "true");
  });

  it("un filtro que no se entiende no vacía la lista y se avisa", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/hoy?nivel=Z");
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(screen.getByText(/No se entiende el filtro nivel de la dirección\. No se aplica\./)).toBeInTheDocument();
  });
});
