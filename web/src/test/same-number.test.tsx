import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { dayFromFlow } from "@/lib/day";
import { fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * Un solo número del día (D-2 y D-6 de VS-FRONT-5): con el mismo documento del día, la portada, Hoy y
 * En vivo enseñan el MISMO total (`counts.ingested`), las mismas alertas por nivel y las mismas
 * CVE de alerta. El documento es el que genera la API (fixture 1.1.0 de VS-API-2).
 */

const doc = flow11 as unknown as TodayFlow;
const want = dayFromFlow(doc);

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

/** IDs de las fichas a las que enlazan unos enlaces (los demás, fuera). */
const toDetail = (links: HTMLElement[]) =>
  links.map((a) => a.getAttribute("href") ?? "").filter((h) => h.startsWith("/alertas/")).map((h) => decodeURIComponent(h.slice("/alertas/".length)));

describe("el mismo número del día en portada, Hoy y En vivo", () => {
  it("portada: total, alertas y CVE de las tarjetas", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    const steps = [...(await screen.findByTestId("funnel-steps")).querySelectorAll("[data-value]")].map((e) => Number(e.getAttribute("data-value")));
    expect(steps[0]).toBe(want.total);
    expect(steps[3]).toBe(want.alerted);
    const kpis = [...screen.getByTestId("kpis").querySelectorAll("[data-value]")].map((e) => Number(e.getAttribute("data-value")));
    expect(kpis).toEqual([want.total, want.byLevel.A, want.byLevel.B, want.byLevel.C]);
    expect(kpis.slice(1)).toEqual([want.byLevel.A, want.byLevel.B, want.byLevel.C]);
    // Cada tarjeta enlaza a su ficha (VS-FRONT-IA-1); el otro enlace es el del nivel.
    const ids = toDetail(within(screen.getByTestId("alert-cards")).getAllByRole("link"));
    expect(ids).toEqual(want.alerts.map((a) => a.id));
  });

  it("Hoy: «N de M» y las CVE de cada nivel", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/hoy");
    const ratio = await screen.findByTestId("radar-ratio");
    expect(ratio).toHaveAttribute("data-m", String(want.total));
    expect(ratio).toHaveAttribute("data-n", String(want.alerted));
    for (const lv of ["A", "B", "C"] as const) {
      const links = toDetail(within(screen.getByTestId(`level-${lv}`)).queryAllByRole("link"));
      expect(links).toEqual(want.alerts.filter((a) => a.level === lv).map((a) => a.id));
    }
  });

  it("En vivo: entrada del día y alertas por nivel", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-ingested")).toHaveTextContent(new RegExp(`^${want.total}(?!\\d)`));
    const levels = [...screen.getByTestId("bay-levels").querySelectorAll("b")].map((b) => Number(b.textContent));
    expect(levels.slice(0, 3)).toEqual([want.byLevel.A, want.byLevel.B, want.byLevel.C]);
  });
});
