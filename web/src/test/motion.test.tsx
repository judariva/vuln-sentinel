import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ChangeEntry, ChangesPage } from "@/api/types";
import { App } from "@/App";
import { getAllChanges } from "@/api/client";
import { LevelBadge } from "@/components/LevelBadge";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { SourceBeams } from "@/components/SourceBeams";
import { SOURCES } from "@/fixtures/restricted";
import { afterLoadIdle, canUseWebGL, prefersReducedMotion } from "@/lib/capabilities";
import { CHANGES, DAY, LATEST, fakeFetch } from "./data";

const sha = "f".repeat(64);
const entry = (id: string, modified: string, level: ChangeEntry["level"], type = "new"): ChangeEntry => ({
  id,
  modified,
  level,
  type,
  sha256: sha,
});

/** Feed completo de prueba: 2 CVE sin nivel hoy, la de A (con dos cambios), la de C y una de ayer. */
const ALL: ChangesPage = {
  ...CHANGES,
  feed: "all",
  entries: [
    entry("VS-CVE-2099-0001", "2099-02-28T23:00:00Z", "C"),
    entry("VS-CVE-2099-1001", `${DAY}T13:05:00Z`, "C"),
    entry("VS-CVE-2099-1001", `${DAY}T16:05:00Z`, "A", "level_up"),
    entry("VS-CVE-2099-1002", `${DAY}T13:05:00Z`, "none"),
    entry("VS-CVE-2099-1003", `${DAY}T13:06:00Z`, "none"),
    entry("VS-CVE-2099-1004", `${DAY}T13:05:00Z`, "C"),
  ],
};

describe("feed por páginas", () => {
  it("getAllChanges marca `complete` falso si quedan páginas", async () => {
    const page: ChangesPage = { ...ALL, entries: [], has_more: true, next: "cursor" };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": page })));
    const r = await getAllChanges("all");
    expect(r.complete).toBe(false);
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": ALL })));
    expect((await getAllChanges("all")).complete).toBe(true);
  });
});

describe("carga de la escena 3D: después de `load` y con el navegador libre (T8c)", () => {
  function fakeWindow() {
    const listeners: Record<string, () => void> = {};
    const frames: (() => void)[] = [];
    const win = {
      addEventListener: (t: string, fn: () => void) => (listeners[t] = fn),
      removeEventListener: (t: string) => delete listeners[t],
      requestAnimationFrame: (fn: () => void) => frames.push(fn),
      cancelAnimationFrame: () => undefined,
    } as unknown as Window;
    const flushFrames = () => {
      while (frames.length) frames.shift()!();
    };
    return { win, listeners, flushFrames };
  }

  it("con la página aún cargando, espera a `load`, a dos fotogramas y al reposo", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    try {
      const { win, listeners, flushFrames } = fakeWindow();
      const fn = vi.fn();
      afterLoadIdle(fn, { readyState: "loading" } as Document, win);
      flushFrames();
      vi.runAllTimers();
      expect(fn).not.toHaveBeenCalled();
      listeners.load();
      flushFrames();
      expect(fn).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(fn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("si la página ya cargó, no espera a nadie; y se puede cancelar", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    try {
      const { win, flushFrames } = fakeWindow();
      const fn = vi.fn();
      afterLoadIdle(fn, { readyState: "complete" } as Document, win);
      flushFrames();
      vi.runAllTimers();
      expect(fn).toHaveBeenCalledTimes(1);
      const later = vi.fn();
      const cancel = afterLoadIdle(later, { readyState: "complete" } as Document, win);
      flushFrames();
      cancel();
      vi.runAllTimers();
      expect(later).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("contadores de KPI", () => {
  it("la cifra real está en el DOM desde el principio (lectores de pantalla y data-value)", () => {
    render(<NumberTicker value={1234} data-testid="kpi" />);
    const kpi = screen.getByTestId("kpi");
    expect(kpi).toHaveAttribute("data-value", "1234");
    expect(within(kpi).getByText("1234")).toHaveClass("sr-only");
  });
});

describe("Hoy sin documento del día (VS-FRONT-5, tramo 3)", () => {
  const ROUTES = {
    "/v1/feed/alerts/changes": CHANGES,
    "/v1/feed/alerts/latest.json": LATEST,
  };

  it("las alertas salen del feed de alertas, y F y L van simulados y lo dicen", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES, calls)));
    render(
      <MemoryRouter initialEntries={["/hoy"]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("flow-missing")).toHaveTextContent("Las alertas salen del feed de alertas");
    expect(within(await screen.findByTestId("level-A")).getByRole("link", { name: /ficha de VS-CVE-2099-1001/ })).toBeInTheDocument();
    expect(within(screen.getByTestId("level-C")).getByRole("link", { name: /ficha de VS-CVE-2099-1004/ })).toBeInTheDocument();
    expect(document.querySelector('[data-chart="radar"]')).toHaveAttribute("data-status", "simulated");
    expect(document.querySelector('[data-chart="bloques"]')).toHaveAttribute("data-status", "simulated");
    // Nada del feed completo: el número del día solo sale del documento del día (D-6).
    expect(calls.some((u) => u.includes("/v1/feed/all/"))).toBe(false);
  });
});

describe("haces de Fuentes", () => {
  it("una fuente sin datos (UNKNOWN) sale cortada, y el texto accesible lo dice", () => {
    render(<SourceBeams sources={SOURCES} />);
    const beams = screen.getByTestId("source-beams");
    expect(beams.getAttribute("aria-label")).toContain("1 sin datos");
    expect(beams.getAttribute("aria-label")).toContain("exploits: Sin datos");
    expect(beams.querySelector('[data-status="unknown"]')).toHaveTextContent("exploits");
  });
});

describe("cambio de nivel", () => {
  it("la insignia sigue al nivel nuevo", () => {
    const { rerender } = render(<LevelBadge level="B" />);
    expect(screen.getByLabelText("B · Exploit público")).toHaveAttribute("data-level", "B");
    rerender(<LevelBadge level="A" />);
    expect(screen.getByLabelText("A · Explotada")).toHaveAttribute("data-level", "A");
  });
});

describe("capacidades", () => {
  it("sin matchMedia no se asume movimiento reducido; sin WebGL no hay 3D", () => {
    expect(prefersReducedMotion(undefined)).toBe(false);
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: true }) as MediaQueryList })).toBe(true);
    const doc = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    expect(canUseWebGL(doc)).toBe(false);
  });
});
