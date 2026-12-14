import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MetricsView } from "@/pages/Metrics";
import type { ChartSpec } from "@/pages/MetricsCharts";
import { METRICS } from "./data";

// El bloque de Recharts se sustituye por uno que escribe lo que recibe: aquí importa cuándo se monta
// y con qué datos, no el dibujo.
vi.mock("@/pages/MetricsCharts", () => ({
  default: ({ spec }: { spec: ChartSpec }) => <div data-testid={`chart-${spec.kind}`}>{JSON.stringify(spec.data)}</div>,
}));

/** Una gráfica montada (el hueco vacío es `chart-slot`). */
const MOUNTED = /^chart-(?!slot)/;

/** `IntersectionObserver` falso: apunta el margen pedido y deja decidir cuándo entra el elemento. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly margin: string | undefined;
  private readonly cb: IntersectionObserverCallback;
  constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.cb = cb;
    this.margin = options?.rootMargin;
    FakeObserver.all.push(this);
  }
  observe() {}
  disconnect() {}
  enter() {
    this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

describe("Transparencia: las gráficas esperan a entrar en pantalla (VS-PERF-1)", () => {
  beforeEach(() => {
    FakeObserver.all = [];
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sin margen de anticipo: fuera de pantalla no se monta ninguna; al entrar, con los mismos datos", async () => {
    render(
      <MemoryRouter>
        <MetricsView doc={METRICS} />
      </MemoryRouter>,
    );
    expect(FakeObserver.all.length).toBeGreaterThan(0);
    expect(FakeObserver.all.map((o) => o.margin)).toEqual(FakeObserver.all.map(() => "0px"));

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByTestId(MOUNTED)).not.toBeInTheDocument();
    // Las tablas con las cifras no esperan a nada.
    expect(screen.getByText("35")).toBeInTheDocument();

    // Entra la primera («Alertas por día»): solo ella se monta.
    // Dos `act`: el temporizador de `whenIdle` se programa al aplicar el estado, al salir del primero.
    act(() => FakeObserver.all[0].enter());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    vi.useRealTimers();
    const chart = await screen.findByTestId("chart-perDay");
    expect(JSON.parse(chart.textContent ?? "null")).toEqual([{ day: "2099-02-28", A: 1, B: 0, C: 2 }]);
    expect(screen.getAllByTestId(MOUNTED)).toHaveLength(1);
  });
});
