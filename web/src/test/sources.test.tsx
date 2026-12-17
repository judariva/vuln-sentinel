import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { sourceRows, toStates } from "@/lib/sourcesHealth";
import { CHANGES, DAY, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/** Fuentes pública e indicador de la cabecera (VS-FRONT-IA-2, punto 10). Todo ficticio. */

const SOURCES_DOWN = [
  { name: "cvelistv5", status: "ok", since: `${DAY}T13:05:00Z` },
  { name: "ghsa", status: "unknown", since: `${DAY}T13:25:00Z` },
];
const HEAD_DOWN = { ...CHANGES, feed: "all", modified: `${DAY}T17:46:00Z`, sources: SOURCES_DOWN };
const HEAD_OK = { ...CHANGES, feed: "all", modified: `${DAY}T17:46:00Z`, sources: [SOURCES_DOWN[0], { ...SOURCES_DOWN[1], status: "ok" }] };
const FLOW_RUNS = [
  { source: "cvelistv5", status: "ok", started_at: `${DAY}T13:05:00Z`, finished_at: `${DAY}T13:05:40Z`, error_class: null },
  { source: "cvelistv5", status: "ok", started_at: `${DAY}T17:45:00Z`, finished_at: `${DAY}T17:45:40Z`, error_class: null },
  { source: "ghsa", status: "ok", started_at: `${DAY}T13:05:00Z`, finished_at: `${DAY}T13:05:30Z`, error_class: null },
  { source: "ghsa", status: "unknown", started_at: `${DAY}T13:25:00Z`, finished_at: `${DAY}T13:25:30Z`, error_class: "network", error: "NetworkError: texto que no se publica" },
];

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("datos (puro)", () => {
  it("última lectura correcta por fuente, y sin documento, «sin datos» (null)", () => {
    const rows = sourceRows(toStates(SOURCES_DOWN), FLOW_RUNS);
    expect(rows.map((r) => [r.name, r.ok, r.lastOk, r.runs])).toEqual([
      ["cvelistv5", true, `${DAY}T17:45:40Z`, 2],
      ["ghsa", false, `${DAY}T13:05:30Z`, 2],
    ]);
    expect(sourceRows(toStates(SOURCES_DOWN), null)[1]).toMatchObject({ lastOk: null, runs: null });
  });
});

describe("indicador de la cabecera", () => {
  it("todas con datos: «● Fuentes 2/2», sin aviso", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_OK })));
    renderAt("/como-funciona");
    const ind = await screen.findByRole("link", { name: /^Fuentes 2\/2: 2 de 2 fuentes con datos\. Ver el estado de las fuentes$/ });
    // Fuentes es una sección de En vivo (VS-NAV-1).
    expect(ind).toHaveAttribute("href", "/en-vivo#fuentes");
    expect(ind).toHaveTextContent("●Fuentes 2/2");
    expect(screen.queryByTestId("sources-banner")).not.toBeInTheDocument();
  });

  it("una fuente caída: «▲ Fuentes 1/2» y el aviso, con texto, en cualquier página", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_DOWN })));
    renderAt("/como-funciona");
    const ind = await screen.findByRole("link", { name: /^Fuentes 1\/2: 1 de 2 fuentes con datos\. Ver el estado de las fuentes$/ });
    expect(ind).toHaveTextContent("▲Fuentes 1/2");
    const banner = await screen.findByTestId("sources-banner");
    expect(banner).toHaveTextContent("ghsa no da datos desde el 2099-03-01 13:25 UTC. Los datos de hoy pueden estar incompletos. Ver el estado de las fuentes.");
  });

  it("si la API falla, «Fuentes ?», nunca «todo bien»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/como-funciona");
    expect(await screen.findByRole("link", { name: /^Fuentes \?: sin datos de su estado/ })).toBeInTheDocument();
  });
});

describe("Fuentes, sección pública de En vivo (VS-NAV-1)", () => {
  it("sin candado ni «Acceso restringido»; estado, desde cuándo falla y última lectura correcta; sin texto de error", async () => {
    vi.stubGlobal(
      "fetch",
      // El documento del día real (contrato 1.1.0) con estas lecturas: uno inventado no pasa el contrato.
      vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_DOWN, "/v1/today/flow.json": { ...flow11, source_runs: FLOW_RUNS } })),
    );
    renderAt("/fuentes");
    const table = await screen.findByTestId("sources-table", {}, { timeout: 15_000 });
    expect(screen.getByRole("heading", { level: 2, name: "Fuentes" })).toBeInTheDocument();
    expect(screen.queryByTestId("access-notice")).not.toBeInTheDocument();
    const ghsa = table.querySelector('[data-status="unknown"]') as HTMLElement;
    expect(ghsa).toHaveTextContent("Sin datos");
    expect(within(ghsa).getByTestId("failing-since")).toHaveTextContent("Sin datos desde 2099-03-01 13:25 UTC");
    expect(ghsa).toHaveTextContent("2099-03-01 13:05 UTC");
    expect(document.body).not.toHaveTextContent("NetworkError");
    expect(document.body).not.toHaveTextContent("network");
    expect(screen.getByTestId("sources-summary")).toHaveTextContent("Hay fuentes sin datos. Lo que depende de ellas no se puede confirmar.");
    // El pie lleva a En vivo; Fuentes ya no es una entrada propia.
    const foot = screen.getByRole("navigation", { name: "Pie" });
    expect(within(foot).getByRole("link", { name: "En vivo" })).toHaveAttribute("href", "/en-vivo");
    expect(within(foot).queryByRole("link", { name: "Fuentes" })).not.toBeInTheDocument();
  });

  it("sin documento del día, la última lectura correcta dice «sin datos»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_OK })));
    renderAt("/fuentes");
    const table = await screen.findByTestId("sources-table", {}, { timeout: 15_000 });
    expect(within(table).getAllByText("sin datos").length).toBeGreaterThan(0);
  });
});

describe("UI-VS-P6 · Fuentes: de dónde sale cada hora y cada estado", () => {
  // `modified` de la cabeza, `generated_at` del documento y última lectura: tres horas distintas.
  const head = { ...HEAD_OK, modified: `${DAY}T17:46:00Z` };
  const doc = { ...flow11, generated_at: "2099-01-15T12:00:00Z", source_runs: FLOW_RUNS.filter((r) => r.status === "ok") };

  it("«Última publicación» es `modified` de la cabeza, no `generated_at` ni la última lectura", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head, "/v1/today/flow.json": doc })));
    renderAt("/fuentes");
    const summary = await screen.findByTestId("sources-summary", {}, { timeout: 15_000 });
    expect(summary).toHaveTextContent("Última publicación del feed: 2099-03-01 17:46 UTC.");
    expect(summary).not.toHaveTextContent("12:00");
    expect(summary).not.toHaveTextContent("17:45");
  });

  it("el estado es el de la cabeza; si el documento dice otra cosa, la fila lo avisa", async () => {
    // La cabeza dice que ghsa no responde; el documento (flow 1.1.0) lo trae «ok».
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_DOWN, "/v1/today/flow.json": doc })));
    renderAt("/fuentes");
    const table = await screen.findByTestId("sources-table", {}, { timeout: 15_000 });
    const ghsa = table.querySelector('[data-status="unknown"]') as HTMLElement;
    expect(ghsa).toHaveTextContent("Sin datos");
    expect(within(ghsa).getByTestId("source-conflict")).toHaveTextContent("El documento del día dice otro estado");
    // cvelistv5 coincide en los dos: sin aviso.
    expect(table.querySelector('[data-status="ok"] [data-testid="source-conflict"]')).toBeNull();
  });

  it("el título del bloque de rayos ya no usa «núcleo»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": HEAD_OK })));
    renderAt("/fuentes");
    await screen.findByTestId("sources-table", {}, { timeout: 15_000 });
    expect(screen.queryByRole("heading", { name: /núcleo/i })).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Fuentes conectadas" })).toBeInTheDocument();
  });
});

