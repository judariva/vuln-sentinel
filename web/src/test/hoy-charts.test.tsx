import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { VulnRecord } from "@/api/types";
import { App } from "@/App";
import { BlockMap } from "@/charts/BlockMap";
import { blocksByType, blocksByVendor, classify, logDays, openItems, squarify, UNKNOWN_VENDOR } from "@/lib/hoy";
import { CHANGES, LATEST, RECORD, fakeFetch } from "./data";

const NOW = Date.parse("2099-03-01T18:00:00Z");

function rec(over: Partial<VulnRecord> & { reasons?: string[]; kev?: string | null; fix?: string[] } = {}): VulnRecord {
  const vs = RECORD.database_specific.vuln_sentinel;
  return {
    ...RECORD,
    ...over,
    database_specific: {
      vuln_sentinel: {
        ...vs,
        level_reason: over.reasons ?? vs.level_reason,
        signals: {
          ...vs.signals,
          kev: over.kev === undefined ? vs.signals.kev : { cisa: over.kev !== null, date_added: over.kev },
          fix: over.fix ? { available: over.fix.length > 0, versions: over.fix } : vs.signals.fix,
        },
      },
    },
  };
}

describe("H · cuánto llevan abiertas", () => {
  it("edad y KEV medidos con la hora de la API; sin registro, la alerta no se inventa", () => {
    const recs = new Map<string, VulnRecord | "error">([
      ["a", rec({ published: "2099-02-01T18:00:00Z", kev: "2099-02-25", fix: ["1.2.3"] })],
      ["b", rec({ published: "2099-03-01T06:00:00Z", kev: null, fix: [] })],
      ["c", "error"],
    ]);
    const items = openItems(
      [
        { id: "a", level: "A" },
        { id: "b", level: "C" },
        { id: "c", level: "B" },
        { id: "d", level: "B" },
      ],
      recs,
      NOW,
    );
    expect(items.map((i) => i.id)).toEqual(["a", "b"]); // la más antigua primero
    expect(items[0].ageDays).toBe(28);
    expect(items[0].kevDays).toBeCloseTo(4.75);
    expect(items[0]).toMatchObject({ fix: true, fixVersions: ["1.2.3"] });
    expect(items[1]).toMatchObject({ kevDays: null, fix: false });
    expect(items[1].ageDays).toBe(0.5);
  });

  it("escala logarítmica: 0 días → 0 y el máximo → 1, monótona", () => {
    expect(logDays(0, 1000)).toBe(0);
    expect(logDays(1000, 1000)).toBe(1);
    expect(logDays(7, 1000)).toBeLessThan(logDays(30, 1000));
  });
});

describe("L · mapa de bloques", () => {
  it("squarify llena la caja sin solaparse y cada área es proporcional a su valor", () => {
    const values = [6, 6, 4, 3, 2, 2, 1];
    const box = { x: 0, y: 0, w: 600, h: 400 };
    const rs = squarify(values, box);
    const total = values.reduce((a, b) => a + b, 0);
    rs.forEach((r, i) => {
      expect(r.w * r.h).toBeCloseTo((values[i] / total) * 600 * 400, 3);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(600 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(400 + 1e-6);
    });
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
        const overlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        expect(overlap).toBeLessThan(1e-6);
      }
    }
  });

  it("agrupa por tipo y, con zoom, por fabricante; el nivel del bloque es el más urgente", () => {
    const recs = new Map<string, VulnRecord | "error">([
      ["a", rec({ reasons: ["A.kev_cisa"] })],
      ["b", rec({ reasons: ["B.exposed_product:vpn"] })],
      ["c", rec({ reasons: ["C.exposed_product:firewall"], affected: [] })],
      ["x", "error"],
    ]);
    const items = classify(
      [
        { id: "a", level: "A" },
        { id: "b", level: "B" },
        { id: "c", level: "C" },
        { id: "x", level: "A" },
      ],
      recs,
    );
    expect(items).toHaveLength(3); // sin registro no se clasifica
    const types = blocksByType(items);
    expect(types[0]).toMatchObject({ key: "firewall", value: 2, level: "B" });
    expect(types[1]).toMatchObject({ key: "generic", value: 1, level: "A" });
    const vendors = blocksByVendor(items, "firewall");
    expect(vendors.map((v) => v.label).sort()).toEqual(["Examplesoft", UNKNOWN_VENDOR].sort());
  });

  it("el zoom funciona con teclado (botones HTML) y se puede volver", async () => {
    const items = [
      { id: "a", level: "A" as const, device: "firewall" as const, vendor: "Uno" },
      { id: "b", level: "B" as const, device: "firewall" as const, vendor: "Dos" },
      { id: "c", level: "C" as const, device: "server" as const, vendor: "Tres" },
    ];
    render(<BlockMap items={items} />);
    const list = screen.getByTestId("block-map-list");
    await userEvent.click(within(list).getByRole("button", { name: /Cortafuegos y VPN: 2 alertas/ }));
    expect(list).toHaveAttribute("data-zoom", "firewall");
    expect(list).toHaveTextContent("Uno");
    expect(list).toHaveTextContent("Dos");
    await userEvent.click(within(list).getByRole("button", { name: /Todos los tipos/ }));
    expect(list).toHaveAttribute("data-zoom", "");
  });
});

describe("Hoy con registros", () => {
  it("cada alerta lleva su objeto y su producto; H y L dicen su vía", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST, "/v1/vulns/VS-CVE-2099-1001.json": RECORD })),
    );
    render(
      <MemoryRouter initialEntries={["/hoy"]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
    const a = await screen.findByTestId("level-A");
    await waitFor(() => expect(within(a).getByText(/Examplesoft/)).toBeInTheDocument());
    expect(a.querySelector("svg[data-device]")).not.toBeNull();
    // La C no tiene registro en este fixture: se dice, no se inventa.
    expect(within(screen.getByTestId("level-C")).getByText(/Registro no disponible/)).toBeInTheDocument();
    const h = screen.getByRole("figure", { name: "Cuánto llevan abiertas" });
    expect(within(h).getByText("/v1/vulns/{id}.json")).toBeInTheDocument();
    expect(within(h).getByText(/Previsto: la fecha del arreglo y el plazo de KEV/)).toBeInTheDocument();
  });
});
