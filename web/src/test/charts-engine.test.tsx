import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartFrame } from "@/charts/ChartFrame";
import { LiveCanvas } from "@/charts/LiveCanvas";
import { levelFill, readPalette } from "@/charts/palette";
import { MAX_ERRORS, type Frame } from "@/charts/useLiveCanvas";

/** Contexto 2D falso: jsdom no pinta. Basta con que los métodos existan. */
function fakeContext() {
  const noop = () => {};
  return new Proxy({} as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : noop),
    set: (target, key, value) => {
      target[key as string] = value;
      return true;
    },
  });
}

function reduceMotion(on: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => ({ matches: on && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })),
  );
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => fakeContext() as never);
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 300,
    height: 150,
    top: 0,
    left: 0,
    right: 300,
    bottom: 150,
    x: 0,
    y: 0,
    toJSON() {},
  } as DOMRect);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("paleta de los gráficos", () => {
  it("lee los colores de las variables de tokens.css", () => {
    const el = document.createElement("div");
    el.style.setProperty("--signal", "#123456");
    el.style.setProperty("--level-a", "#fb2c36");
    document.body.append(el);
    const p = readPalette(el);
    expect(p.signal).toBe("#123456");
    expect(levelFill(p, "A")).toBe("#fb2c36");
    el.remove();
  });

  it("sin variables, un gris visible (nunca transparente ni vacío)", () => {
    const p = readPalette(document.createElement("div"));
    expect(p.fg).toBe("gray");
    expect(levelFill(p, "otro")).toBe(p.levelNone);
  });
});

describe("motor de gráficos vivos", () => {
  it("con movimiento reducido pinta un fotograma quieto y completo", () => {
    reduceMotion(true);
    const frames: Frame[] = [];
    render(<LiveCanvas draw={(f) => frames.push(f)} options={{ duration: 3 }} />);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((f) => f.still && f.t === 3)).toBe(true);
    expect(frames[0].w).toBe(300);
    expect(frames[0].h).toBe(150);
  });

  it("el lienzo es decorativo (aria-hidden)", () => {
    reduceMotion(true);
    const { container } = render(<LiveCanvas draw={() => {}} />);
    expect(container.querySelector("canvas")).toHaveAttribute("aria-hidden", "true");
  });

  it(`tras ${MAX_ERRORS} fotogramas con error se para y lo dice en SU recuadro; el otro sigue`, () => {
    reduceMotion(true);
    let good = 0;
    const bad = () => {
      throw new Error("roto");
    };
    const ui = (n: number) => (
      <>
        <LiveCanvas testId="malo" draw={bad} options={{ duration: n }} />
        <LiveCanvas testId="bueno" draw={() => good++} />
      </>
    );
    const { rerender } = render(ui(1));
    // Cada render con datos nuevos repinta el fotograma quieto.
    for (let i = 0; i < MAX_ERRORS; i++) rerender(ui(1));
    expect(screen.getByTestId("malo")).toHaveAttribute("data-failed", "true");
    expect(screen.getByTestId("bueno")).not.toHaveAttribute("data-failed");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(good).toBeGreaterThan(0);
  });

  it("con `finite`, la entrada acaba en su fotograma quieto y el bucle se para (VS-PERF-HOY)", () => {
    reduceMotion(false);
    vi.useFakeTimers();
    try {
      const frames: Frame[] = [];
      let live = 0;
      render(
        <>
          <LiveCanvas draw={(f) => frames.push(f)} options={{ duration: 0.5, finite: true }} />
          <LiveCanvas draw={() => live++} options={{ duration: 0.5 }} />
        </>,
      );
      vi.advanceTimersByTime(3000);
      const n = frames.length;
      expect(frames.some((f) => !f.still)).toBe(true);
      expect(frames.at(-1)).toMatchObject({ still: true, t: 0.5 });
      const before = live;
      vi.advanceTimersByTime(2000);
      expect(frames.length).toBe(n);
      // El gráfico sin `finite` sigue animando.
      expect(live).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sin canvas 2D (navegador sin soporte) no falla: el dato sigue en el HTML", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const draw = vi.fn();
    render(
      <ChartFrame id="x" title="Gráfico" data="algo" source="/v1/x">
        <LiveCanvas draw={draw} />
        <p>Cifra: 3</p>
      </ChartFrame>,
    );
    expect(draw).not.toHaveBeenCalled();
    expect(screen.getByText("Cifra: 3")).toBeInTheDocument();
  });
});

describe("recuadro de gráfico", () => {
  function Boom(): never {
    throw new Error("al pintar");
  }

  it("dice qué datos usa y de qué vía salen", () => {
    render(<ChartFrame id="b" title="Pulso" data="avisos por hora" source="/v1/feed/all/changes" />);
    expect(screen.getByRole("figure", { name: "Pulso" })).toBeInTheDocument();
    expect(screen.getByText("Datos: avisos por hora")).toBeInTheDocument();
    expect(screen.getByText("/v1/feed/all/changes")).toBeInTheDocument();
  });

  it("un gráfico que falla al pintar no tumba al de al lado", () => {
    render(
      <>
        <ChartFrame id="a" title="Roto" data="x" source="/v1/a">
          <Boom />
        </ChartFrame>
        <ChartFrame id="b" title="Sano" data="y" source="/v1/b">
          <p>ok</p>
        </ChartFrame>
      </>,
    );
    expect(screen.getByTestId("chart-error")).toHaveTextContent("desconocido");
    expect(screen.getByText("ok")).toBeInTheDocument();
  });

  it("previsto: dice qué falta y no pinta nada inventado", () => {
    render(
      <ChartFrame id="p" title="Radar" data="tipos" source="—" status="planned" missing="la API no publica el tipo de equipo">
        <p>no debe salir</p>
      </ChartFrame>,
    );
    expect(screen.getByTestId("planned-tag")).toHaveTextContent("previsto");
    expect(screen.getByTestId("chart-planned")).toHaveTextContent("la API no publica el tipo de equipo");
    expect(screen.queryByText("no debe salir")).toBeNull();
  });

  it("ejemplo: rotulado en la cabecera y en la fuente", () => {
    render(<ChartFrame id="e" title="Río" data="x" source="fixtures/todayFlow.ts" status="example" />);
    expect(screen.getByTestId("chart-example-tag")).toHaveTextContent("ejemplo");
    expect(screen.getByText(/Datos de ejemplo, no reales/)).toBeInTheDocument();
  });
});
