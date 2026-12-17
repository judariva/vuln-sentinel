import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest, ChangesPage, MetricRow } from "@/api/types";
import { App } from "@/App";
import { CHANGES, DAY, LATEST, METRICS, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-2 en las pantallas: sin dato no hay cifra. Todo ficticio (CVE-2099-*).
 */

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

const kpi = (label: string) => within(screen.getByTestId("kpis")).getByText(label).closest(".vs-kpi") as HTMLElement;

describe("I3 · Inicio con el feed de alertas cortado (CA-1)", () => {
  it("A, B y C dicen «Sin datos», nunca 0, y no hay «ningún equipo afectado»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/");
    await screen.findByTestId("feed-error");
    for (const lv of ["A", "B", "C"]) {
      const k = kpi(`Nivel ${lv} hoy`);
      expect(k.querySelector("b")).toHaveTextContent(`${lv}Sin datos`);
      expect(k.querySelector("[data-value]")).toBeNull();
    }
    expect(within(kpi("Descartados con motivo")).queryByText(/^\d/)).toBeNull();
    expect(screen.getByTestId("plan-summary")).not.toHaveTextContent("Ningún equipo afectado");
    expect(screen.getByTestId("plan-summary")).toHaveTextContent(/sin datos/i);
    // Embudo: las dos últimas etapas (alertas y explotadas) no se saben.
    const steps = [...screen.getByTestId("funnel-steps").querySelectorAll(".vs-frow")];
    expect(steps.at(-1)).toHaveTextContent("Sin datos");
    expect(steps.at(-2)).toHaveTextContent("Sin datos");
    expect(screen.getByTestId("river-summary")).not.toHaveTextContent(/A 0|B 0|C 0/);
    expect(document.body.textContent).not.toMatch(/Hoy, alertas con novedad hoy: 0/);
  });

  it("con el feed leído, las cifras siguen saliendo (mutante: no todo es «Sin datos»)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST })));
    renderAt("/");
    await screen.findByTestId("alert-cards");
    expect(kpi("Nivel A hoy").querySelector("[data-value]")).toHaveAttribute("data-value", "1");
  });
});

/** El feed de alertas sin ningún cambio hoy, con una alerta vigente de ayer. */
const QUIET_CHANGES: ChangesPage = { ...CHANGES, entries: CHANGES.entries.filter((e) => !e.modified.startsWith(DAY)) };
const QUIET_LATEST: AlertsLatest = { ...LATEST, alerts: LATEST.alerts.filter((a) => !a.modified.startsWith(DAY)) };

describe("I5 / H9 · «Ninguna alerta» solo sin ninguna vigente (CA-2)", () => {
  it("Inicio: sin cambios hoy pero con una vigente, no dice «Ninguna alerta vigente»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": QUIET_CHANGES, "/v1/feed/alerts/latest.json": QUIET_LATEST })));
    renderAt("/");
    await waitFor(() => expect(screen.getByTestId("cards-empty")).toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 2, name: "Ninguna alerta vigente con novedad hoy" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Ninguna alerta vigente hoy");
    expect(screen.getByTestId("cards-empty")).not.toHaveTextContent(/no tiene ninguna|^Ninguna alerta vigente\./);
    expect(screen.getByTestId("cards-empty")).toHaveTextContent("1 alerta vigente de días anteriores");
  });

  it("Inicio (mutante): sin ninguna vigente, sí dice «Ninguna alerta»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": QUIET_CHANGES, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [] } })));
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("El feed de alertas no tiene ninguna alerta vigente.");
  });

  it("Hoy: sin cambios hoy pero con una vigente, el título no dice «Ninguna alerta hoy»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": QUIET_CHANGES, "/v1/feed/alerts/latest.json": QUIET_LATEST })));
    renderAt("/hoy");
    const h = await screen.findByRole("heading", { level: 2, name: /^Ninguna alerta/ });
    expect(h).not.toHaveTextContent("Ninguna alerta vigente hoy");
    expect(screen.getByTestId("today-active")).toHaveTextContent("1 alerta vigente");
  });
});

/** Documento del día sin ninguna alerta: solo la CVE de carga inicial del fixture. */
function quietDoc() {
  const d = structuredClone(flow11) as unknown as Record<string, unknown> & { cves: { level_final: string }[] };
  d.cves = d.cves.filter((c) => c.level_final === "none");
  d.counts = { ingested: 1, eligible: 0, candidates: 0, A: 0, B: 0, C: 0, none: 1 };
  d.discard_counts = { alerted: 0, rejected: 0, not_eligible_baseline: 1, not_eligible_old: 0, no_product: 0, not_exposed: 0, no_impact: 0, no_exploit_evidence: 0, other: 0 };
  return d;
}

describe("I5 / H9 con documento del día (CA-2)", () => {
  it("Inicio: 0 alertas en el documento y una activa de ayer en latest.json: no dice «Ninguna alerta hoy»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": quietDoc(), "/v1/feed/alerts/latest.json": QUIET_LATEST })));
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("1 alerta vigente de días anteriores");
    expect(screen.queryByText("Ninguna alerta vigente hoy")).not.toBeInTheDocument();
    expect(screen.queryByText("Ninguna alerta vigente.")).not.toBeInTheDocument();
  });

  it("Inicio: sin poder leer latest.json, no afirma que no quede ninguna vigente", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": quietDoc() })));
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("con novedad hoy. No se pudo leer el feed de alertas: no sabemos si quedan alertas vigentes");
    expect(screen.queryByText("Ninguna alerta vigente hoy")).not.toBeInTheDocument();
    expect(screen.queryByText("Ninguna alerta vigente.")).not.toBeInTheDocument();
  });

  it("Inicio (mutante): 0 alertas en el documento y ninguna vigente: «Ninguna alerta vigente»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": quietDoc(), "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [] } })));
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("Ninguna alerta vigente.");
  });

  it("Hoy: 0 alertas en el documento y una activa: el título no dice «Ninguna alerta hoy»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": quietDoc(), "/v1/feed/alerts/latest.json": QUIET_LATEST })));
    renderAt("/hoy");
    expect(await screen.findByTestId("today-active")).toHaveTextContent("1 alerta vigente");
    expect(screen.queryByRole("heading", { level: 2, name: "Ninguna alerta vigente hoy" })).not.toBeInTheDocument();
  });
});

describe("F1 · Fuentes con source_runs en el tope (CA-4)", () => {
  it("cada recuento de lecturas dice «al menos n» y el pie lo explica", async () => {
    const name = (flow11.sources as { name: string }[])[0].name;
    const runs = Array.from({ length: 1000 }, (_, i) => ({ source: name, started_at: new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 60_000).toISOString(), finished_at: null, status: "ok", items_seen: 0, items_new: 0, error_class: null }));
    // Cabeza con `sources: []` (F4): la tabla sale de las fuentes del documento del día.
    const head = { ...CHANGES, feed: "all", modified: `${DAY}T17:46:00Z`, sources: [] };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head, "/v1/today/flow.json": { ...flow11, source_runs: runs } })));
    // `/fuentes` redirige a la sección «Fuentes» de En vivo (VS-NAV-1), que se carga aparte.
    renderAt("/fuentes");
    await screen.findByTestId("sources-table", {}, { timeout: 15_000 });
    const cells = screen.getAllByTestId("source-runs");
    expect(cells[0]).toHaveTextContent("al menos");
    expect(screen.getByTestId("runs-cut")).toBeInTheDocument();
  });
});

describe("I10 · Hoy carga un documento con observed_at y since a null (CA-3)", () => {
  it("la página pinta el documento, no el aviso de documento ilegible", async () => {
    const d = structuredClone(flow11) as unknown as { cves: { observed_at: string | null }[]; sources: { since: string | null }[] };
    d.cves[0].observed_at = null;
    d.sources[0].since = null;
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": d })));
    renderAt("/hoy");
    await waitFor(() => expect(document.querySelector('[data-chart="radar"]')).toHaveAttribute("data-status", "real"));
    expect(screen.queryByTestId("flow-missing")).not.toBeInTheDocument();
  });
});

describe("A9 · el contador de activas no suma las retiradas (CA-5)", () => {
  it("dos vigentes y una retirada: «2 alertas vigentes», y dice la retirada", async () => {
    const latest: AlertsLatest = {
      schema_version: "1.1.0",
      generated_at: `${DAY}T18:00:00Z`,
      alerts: [
        ...LATEST.alerts.slice(0, 2).map((a) => ({ ...a, withdrawn: false, withdrawn_at: null })),
        { ...LATEST.alerts[2], withdrawn: true, withdrawn_at: `${DAY}T15:05:00Z` },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/latest.json": latest })));
    renderAt("/alertas");
    await screen.findByRole("table");
    const count = screen.getByTestId("alerts-count");
    expect(count).toHaveTextContent("2 alertas vigentes");
    expect(count).toHaveTextContent("1 retirada");
  });
});

describe("A10 · la ficha inexistente dice la verdad (CA-6)", () => {
  it("no sugiere que falte por no tener alerta: la API sirve ficha de toda CVE del feed", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/alertas/VS-CVE-2099-9999");
    const nf = await screen.findByTestId("alert-not-found");
    expect(nf).toHaveTextContent("no está en el feed");
    expect(nf).toHaveTextContent("Toda CVE del feed completo tiene ficha, tenga alerta o no.");
  });
});

describe("T5 · Tendencias pinta los revisados por tipo si la API los trae (CA-6)", () => {
  it("con ingested.by_device_type: sin «la API no publica esa serie» y con la cifra en la tabla", async () => {
    const rows: MetricRow[] = [
      ...METRICS.rows,
      { day: "2099-02-28", metric: "alerts.by_device_type", dimension: "A:server", value: 1 },
      { day: "2099-02-28", metric: "alerts.by_device_type", dimension: "C:unknown", value: 2 },
      { day: "2099-02-28", metric: "ingested.by_device_type", dimension: "server", value: 412 },
      { day: "2099-02-28", metric: "ingested.by_device_type", dimension: "unknown", value: 188 },
    ];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    renderAt("/tendencias");
    await screen.findByTestId("radar-links");
    expect(document.body).toHaveTextContent("y las CVE revisadas por tipo en los últimos 30.");
    // Ni la nota ni el pie de «simuladas» (`trends.devices.simNote` y `caption`).
    expect(document.body).not.toHaveTextContent(/CVE revisadas por tipo[^.]*simuladas/i);
    expect(document.body).not.toHaveTextContent("CVE revisadas (simulado)");
    const table = screen.getByRole("table", { name: "Evaluaciones con alerta por tipo de equipo, últimos 30 días y los 30 anteriores" });
    const details = table.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    const rowOf = (label: string) => within(table).getByText(label).closest("tr")!;
    await waitFor(() => expect(rowOf("Servidor")).toHaveTextContent("412"));
    expect(rowOf("Sin clasificar")).toHaveTextContent("188");
    // T6: «Sin clasificar» cuenta y el total por tipo es funnel.alerted del periodo (1 A + 2 C).
    expect(rowOf("Sin clasificar")).toHaveTextContent(/^Sin clasificar2/);
    expect(rowOf("Total")).toHaveTextContent(/^Total3/);
  });
});

describe("En vivo · singular en «Decisiones»", () => {
  it("una alerta: «1 alerta», no «1 alertas»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": { ...CHANGES, entries: CHANGES.entries.filter((e) => e.id !== "VS-CVE-2099-1004") }, "/v1/feed/alerts/latest.json": LATEST })));
    renderAt("/en-vivo");
    await waitFor(() => expect(document.getElementById("bay-dec")).toHaveTextContent(/\b1 alerta\b/));
    expect(document.getElementById("bay-dec")).not.toHaveTextContent("1 alertas");
  });
});
