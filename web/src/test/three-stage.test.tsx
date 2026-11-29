import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Motor de escenas three (VS-FRONT-5, tramo 1): comportamiento, no aspecto. jsdom no tiene WebGL,
 * así que el renderizador se sustituye por uno que cuenta fotogramas.
 */

const renders = vi.hoisted(() => ({ n: 0, fail: false, throwOnCreate: false }));

vi.mock("three", async (orig) => {
  const real = await orig<typeof import("three")>();
  class FakeRenderer {
    constructor() {
      if (renders.throwOnCreate) throw new Error("sin WebGL");
    }
    setPixelRatio() {}
    setSize() {}
    dispose() {}
    render() {
      renders.n += 1;
      if (renders.fail) throw new Error("fotograma roto");
    }
  }
  return { ...real, WebGLRenderer: FakeRenderer };
});

const { createStage, startStage, MAX_ERRORS } = await import("@/three/stage");
const { Stage3D } = await import("@/three/Stage3D");
const { addLabel } = await import("@/three/overlay");
const { readColors, levelColor } = await import("@/three/colors");
const { glowDot, seeded, ease } = await import("@/charts/fx");

function host(w = 400, h = 200) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w });
  Object.defineProperty(el, "clientHeight", { value: h });
  document.body.append(el);
  return el;
}

let rafQueue: FrameRequestCallback[] = [];
beforeEach(() => {
  renders.n = 0;
  renders.fail = false;
  renders.throwOnCreate = false;
  rafQueue = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => (rafQueue.push(cb), rafQueue.length));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function frames(n: number, stepMs = 40) {
  let now = 1000;
  for (let i = 0; i < n; i++) {
    const q = rafQueue;
    rafQueue = [];
    now += stepMs;
    q.forEach((cb) => cb(now));
  }
}

describe("motor three", () => {
  it("pinta un fotograma al montarse y anima mientras tiene `update`", () => {
    const s = createStage(host(), document.createElement("canvas"), null);
    const update = vi.fn();
    s.update = update;
    startStage(s);
    expect(renders.n).toBe(1);
    frames(5);
    expect(update).toHaveBeenCalled();
    expect(s.time).toBeGreaterThan(0);
    s.dispose();
  });

  it("con movimiento reducido: un fotograma quieto, sin bucle ni `update`", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const s = createStage(host(), document.createElement("canvas"), null);
    const update = vi.fn();
    s.update = update;
    startStage(s);
    frames(5);
    expect(s.still).toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect(renders.n).toBe(1);
    s.dispose();
  });

  it(`una escena que falla ${MAX_ERRORS} veces seguidas se para y avisa; las demás siguen`, () => {
    const onError = vi.fn();
    const bad = createStage(host(), document.createElement("canvas"), null, {}, onError);
    bad.update = () => {
      throw new Error("roto");
    };
    const good = createStage(host(), document.createElement("canvas"), null);
    const goodUpdate = vi.fn();
    good.update = goodUpdate;
    startStage(bad);
    startStage(good);
    frames(MAX_ERRORS + 3);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(goodUpdate.mock.calls.length).toBeGreaterThan(MAX_ERRORS);
    bad.dispose();
    good.dispose();
  });

  it("sin WebGL, la escena lo dice en su recuadro y no tumba la pantalla", async () => {
    renders.throwOnCreate = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Stage3D build={() => {}} testId="escena" />);
    expect(await screen.findByRole("status")).toHaveTextContent(/no se pudo mostrar/);
    expect(screen.getByTestId("escena")).toHaveAttribute("data-failed", "true");
    expect(screen.getByTestId("escena").querySelector("canvas")).toHaveAttribute("aria-hidden", "true");
  });

  it("se monta por pasos: el trabajo previo va en lotes y nada se pinta hasta acabarlo (VS-FRONT-6)", async () => {
    let left = 3;
    const order: string[] = [];
    const build = (s: import("@/three/stage").Stage) => {
      s.prewarm = () => {
        order.push(`lote:${renders.n}`);
        left -= 1;
        return left === 0;
      };
    };
    render(<Stage3D build={build} testId="escena" />);
    // Nada en la misma tarea del montaje de React: ni lotes ni fotograma.
    expect(order).toEqual([]);
    // Al arrancar pide un fotograma (en jsdom el recuadro no tiene tamaño y lo pinta el bucle).
    await vi.waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    expect(order).toEqual(["lote:0", "lote:0", "lote:0"]);
    frames(1);
    expect(renders.n).toBe(1);
  });

  it("si se desmonta a mitad del montaje, no pinta ni avisa de error", async () => {
    const build = vi.fn();
    const { unmount } = render(<Stage3D build={build} testId="escena" />);
    unmount();
    await new Promise((r) => setTimeout(r, 30));
    expect(build).not.toHaveBeenCalled();
    expect(renders.n).toBe(0);
  });

  it("los rótulos se escriben como texto, nunca como HTML", () => {
    const ov = document.createElement("div");
    addLabel(ov, "<img src=x onerror=alert(1)>", { strong: "A" });
    expect(ov.querySelector("img")).toBeNull();
    expect(ov.textContent).toBe("A <img src=x onerror=alert(1)>");
  });

  it("colores: sin CSS, gris visible; lo que no es A, B ni C es desconocido", () => {
    const c = readColors();
    expect(c["lvl-a"].getHexString()).toBe("808080");
    expect(levelColor(c, "Z")).toBe(c.unknown);
    expect(levelColor(c, "B")).toBe(c["lvl-b"]);
  });
});

describe("brillo y estela", () => {
  it("el brillo no se queda puesto tras pintar el punto", () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), shadowBlur: 0 } as unknown as CanvasRenderingContext2D;
    glowDot(ctx, 1, 1, 2, "red", 12);
    expect(ctx.save).toHaveBeenCalled();
    expect(ctx.restore).toHaveBeenCalled();
  });

  it("azar con semilla repetible y entrada acotada", () => {
    const a = seeded(42);
    const b = seeded(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(ease(-1)).toBe(0);
    expect(ease(2)).toBe(1);
  });
});
