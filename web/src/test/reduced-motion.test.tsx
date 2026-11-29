import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Movimiento reducido ANTES de cargar Motion: su preferencia se lee una vez por proceso.
vi.hoisted(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
});

const { NumberTicker } = await import("@/components/magicui/number-ticker");
const { Funnel, Kpis } = await import("@/home/Blocks");

describe("prefers-reduced-motion", () => {
  it("los bloques de la portada salen ya en su estado final: barras llenas y cifras quietas (VS-FRONT-5)", () => {
    render(<Funnel steps={[{ n: 100, label: "todo" }, { n: 3, label: "alertas" }]} />);
    expect(screen.getByTestId("funnel-steps")).toHaveClass("vs-in");
    render(<Kpis items={[{ label: "Avisos", value: 1180, note: "", series: [1, 2], color: "--fg" }]} />);
    expect(screen.getByTestId("kpis")).toHaveClass("vs-in");
    expect(screen.getByText("1180")).toHaveAttribute("data-value", "1180");
  });

  it("los contadores pintan la cifra sin animar", () => {
    render(<NumberTicker value={42} data-testid="kpi" />);
    const visible = screen.getByTestId("kpi").querySelector('[aria-hidden="true"]');
    expect(visible).toHaveTextContent("42");
  });
});
