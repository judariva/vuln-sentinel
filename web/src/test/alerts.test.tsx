import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest } from "@/api/types";
import { App } from "@/App";
import { filterAlerts, normQuery, normVendor, parseFilters, sortAlerts, withFilter } from "@/lib/alertsList";
import { titleFor } from "@/routes";
import { DAY, fakeFetch, RECORD } from "./data";

/** Página Alertas (VS-FRONT-IA-2, punto 12). Todo ficticio (CVE-2099-*). */

const LATEST_11: AlertsLatest = {
  schema_version: "1.1.0",
  generated_at: `${DAY}T18:00:00Z`,
  alerts: [
    {
      id: "VS-CVE-2099-1004",
      modified: `${DAY}T13:05:00Z`,
      level: "C",
      sha256: "e".repeat(64),
      vendor: "example corp",
      product: "edge router",
      device_type: "router",
      cvss_score: 9.1,
      kev_due_date: null,
      first_alerted_at: `${DAY}T13:05:00Z`,
      level_changed_at: `${DAY}T13:05:00Z`,
      withdrawn: false,
      withdrawn_at: null,
    },
    {
      id: "VS-CVE-2099-1001",
      modified: `${DAY}T16:05:00Z`,
      level: "A",
      sha256: "d".repeat(64),
      vendor: "examplesoft",
      product: "exampled",
      device_type: "server",
      cvss_score: 9.8,
      kev_due_date: "2099-03-22",
      first_alerted_at: `${DAY}T13:05:00Z`,
      level_changed_at: `${DAY}T16:05:00Z`,
      withdrawn: false,
      withdrawn_at: null,
    },
    {
      id: "VS-CVE-2099-1013",
      modified: `${DAY}T15:05:00Z`,
      level: "A",
      sha256: "f".repeat(64),
      vendor: "examplesoft",
      product: "exampled",
      device_type: "server",
      cvss_score: null,
      kev_due_date: "2099-03-22",
      first_alerted_at: `${DAY}T13:05:00Z`,
      level_changed_at: `${DAY}T13:05:00Z`,
      withdrawn: true,
      withdrawn_at: `${DAY}T15:05:00Z`,
    },
  ],
};

function Where() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="where">{`${pathname}${search}${hash}`}</output>;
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

describe("lista y filtros (puro)", () => {
  it("ordena A, B, C y, dentro del nivel, el cambio más reciente primero", () => {
    expect(sortAlerts(LATEST_11.alerts).map((a) => a.id)).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-1013", "VS-CVE-2099-1004"]);
  });

  it("lee los filtros de la URL; lo que no entiende no filtra y se avisa", () => {
    const p = parseFilters("?nivel=a&tipo=router&fabricante=Example%20Corp&q=cve-2099-1004");
    expect(p.filters).toEqual({ nivel: "A", tipo: "router", fabricante: "example corp", q: "CVE-2099-1004" });
    expect(p.ignored).toEqual([]);
    const bad = parseFilters("?nivel=Z&tipo=nevera");
    expect(bad.filters.nivel).toBeNull();
    expect(bad.filters.tipo).toBeNull();
    expect(bad.ignored).toEqual(["nivel", "tipo"]);
  });

  it("filtra por nivel, tipo, fabricante (sin acentos ni mayúsculas) y CVE", () => {
    const f = (s: string) => filterAlerts(LATEST_11.alerts, parseFilters(s).filters).map((a) => a.id);
    expect(f("?nivel=A")).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-1013"]);
    expect(f("?tipo=router")).toEqual(["VS-CVE-2099-1004"]);
    expect(f("?fabricante=ExampleSoft")).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-1013"]);
    expect(f("?q=2099-1004")).toEqual(["VS-CVE-2099-1004"]);
    expect(f("?nivel=C&tipo=server")).toEqual([]);
    expect(normVendor(" Telefónica  Tech ")).toBe("telefonica tech");
    expect(normQuery(" cve-2099-1 ")).toBe("CVE-2099-1");
  });

  it("cambiar un filtro conserva los demás; quitarlo lo borra de la URL", () => {
    expect(withFilter("?nivel=A&q=1", "tipo", "router")).toBe("?nivel=A&q=1&tipo=router");
    expect(withFilter("?nivel=A", "nivel", null)).toBe("");
  });

  it("título propio", () => {
    expect(titleFor("/alertas", "vs")).toBe("Alertas · vs");
    expect(titleFor("/alertas/", "vs")).toBe("Alertas · vs");
  });
});

describe("página /alertas", () => {
  it("menú: Alertas, en el Panel ejecutivo, marcada como la página abierta (VS-NAV-1)", () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas");
    const panel = within(screen.getByRole("navigation", { name: "Principal" })).getByRole("group", { name: "Panel ejecutivo" });
    expect(within(panel).getAllByRole("link").map((a) => a.textContent)).toEqual(["Hoy", "Alertas", "Tendencias"]);
    expect(within(panel).getByRole("link", { name: "Alertas" })).toHaveAttribute("aria-current", "page");
  });

  it("tabla con cabeceras reales; la retirada lo dice con texto", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Alerta",
      "Nivel",
      "Tipo de equipo",
      "Fabricante y producto",
      "Fecha límite de KEV",
      "Primera alerta (UTC)",
      "Último cambio (UTC)",
    ]);
    expect(within(table).getAllByRole("rowheader")).toHaveLength(3);
    const withdrawn = table.querySelector('[data-alert="VS-CVE-2099-1013"]')!;
    expect(withdrawn).toHaveTextContent("Retirada el 01-03-2099");
    expect(table).not.toHaveTextContent("9.8"); // la nota CVSS ya no es columna (A2)
    // A9 (VS-DATA-2): la retirada sale en la tabla, marcada, pero no suma en «vigentes».
    expect(screen.getByTestId("alerts-count")).toHaveTextContent("2 alertas vigentes. Y 1 retirada, marcada en la tabla.");
  });

  it("filtro en la URL: ?nivel=A&fabricante=examplesoft", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas?nivel=A&fabricante=examplesoft");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("rowheader").map((r) => r.querySelector("a")?.textContent)).toEqual([
      "VS-CVE-2099-1001: abrir la ficha",
      "VS-CVE-2099-1013: abrir la ficha",
    ]);
    expect(screen.getByTestId("alerts-count")).toHaveTextContent("Coincidencias con estos filtros: 2 de 3.");
    expect(screen.getByLabelText("Nivel")).toHaveValue("A");
  });

  it("buscador: escribe una CVE y la URL lleva ?q=", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas");
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Buscar por CVE"), { target: { value: "cve-2099-1004" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/alertas?q=cve-2099-1004"));
    expect(within(screen.getByRole("table")).getAllByRole("rowheader")).toHaveLength(1);
  });

  it("la fila enlaza a la ficha; tipo y fabricante, a la lista filtrada; último cambio, a #historia", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas?nivel=C");
    const table = await screen.findByRole("table");
    const row = table.querySelector('[data-alert="VS-CVE-2099-1004"]') as HTMLElement;
    const hrefs = within(row).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/alertas/VS-CVE-2099-1004", "/alertas?nivel=C&tipo=router", "/alertas?nivel=C&fabricante=example+corp", "/alertas/VS-CVE-2099-1004#historia"]);
  });

  it("vacío: «Ninguna alerta vigente.»; con filtros sin resultado, lo dice aparte", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": { generated_at: `${DAY}T18:00:00Z`, alerts: [] } })));
    renderAt("/alertas");
    expect(await screen.findByTestId("alerts-empty")).toHaveTextContent("Ninguna alerta vigente.");
  });

  it("con filtros sin resultado: «Ninguna alerta con estos filtros.» y enlace para quitarlos", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": LATEST_11 })));
    renderAt("/alertas?nivel=B");
    expect(await screen.findByTestId("alerts-empty-filtered")).toHaveTextContent("Ninguna alerta con estos filtros.");
    expect(screen.getByRole("link", { name: "Quitar los filtros" })).toHaveAttribute("href", "/alertas");
  });

  it("un 1.0.0 (sin tipo ni fabricante) se lee y lo dice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": { generated_at: `${DAY}T18:00:00Z`, alerts: [{ id: "VS-CVE-2099-1001", modified: `${DAY}T16:05:00Z`, level: "A", sha256: "d".repeat(64) }] } })),
    );
    renderAt("/alertas");
    await screen.findByRole("table");
    expect(screen.getByText("Este feed 1.0.0 no incluye todos los datos de esta tabla.")).toBeInTheDocument();
    expect(screen.getByLabelText("Tipo de equipo")).toBeDisabled();
  });
});

describe("enlaces hacia Alertas", () => {
  it("la ficha enlaza su tipo y su fabricante a la lista filtrada", async () => {
    const rec = structuredClone(RECORD);
    rec.database_specific.vuln_sentinel.device_type = "server";
    (rec.database_specific.vuln_sentinel as { vendor?: string }).vendor = "examplesoft";
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/vulns/VS-CVE-2099-1001.json": rec })));
    renderAt("/alertas/VS-CVE-2099-1001");
    const line = await screen.findByTestId("alert-device");
    expect(within(line).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/alertas?tipo=server", "/alertas?fabricante=examplesoft"]);
  });

  it("la 404 y la ficha inexistente ofrecen buscar en Alertas", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/no-existe/CVE-2099-7777");
    expect(await screen.findByRole("link", { name: "Buscar CVE-2099-7777 en Alertas" })).toHaveAttribute("href", "/alertas?q=CVE-2099-7777");
  });

  it("ficha inexistente: buscar en Alertas", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/alertas/VS-CVE-2099-7777");
    expect(await screen.findByRole("link", { name: "Buscar CVE-2099-7777 en Alertas" })).toHaveAttribute("href", "/alertas?q=CVE-2099-7777");
  });
});
