import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// D2: las páginas se cargan con `lazy()` y los datos llegan por un `fetch` simulado, así que cada
// `findBy*` espera a que la importación del módulo y el pintado terminen. Con el tope por defecto
// (1 s), con la máquina cargada (un build en paralelo) la importación sola pasaba de 1 s y el test
// fallaba sin que nada estuviera mal. La espera sigue siendo por estado: termina en cuanto el
// elemento aparece, así que en verde no tarda más; el tope solo corta un cuelgue de verdad. Va con
// `testTimeout` en vite.config.ts, que tiene que ser mayor.
configure({ asyncUtilTimeout: 15_000 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// jsdom no trae ResizeObserver; Recharts (ResponsiveContainer) lo necesita.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
