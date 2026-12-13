import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest, ChangesPage, MetricsDaily } from "@/api/types";
import { App } from "@/App";
import { buildModel } from "@/engine/adapter";
import { isTodayFlow, type TodayFlow } from "@/engine/contract";
import { beatsFromFlow } from "@/lib/liveCharts";
import { summarizeToday } from "@/lib/today";
import { CHANGES, DAY, LATEST, METRICS, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-2B (ronda del PR #80): lo que seguía afirmando de más. Todo ficticio (CVE-2099-*).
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

const stub = (routes: Record<string, unknown>) => vi.stubGlobal("fetch", vi.fn(fakeFetch(routes)));

/** Sin ningún cambio hoy, con una alerta vigente de ayer. */
const QUIET_CHANGES: ChangesPage = { ...CHANGES, entries: CHANGES.entries.filter((e) => !e.modified.startsWith(DAY)) };
const QUIET_LATEST: AlertsLatest = { ...LATEST, alerts: LATEST.alerts.filter((a) => !a.modified.startsWith(DAY)) };

/** Documento del día sin ninguna alerta: solo la CVE de carga inicial del fixture. */
function quietDoc() {
  const d = structuredClone(flow11) as unknown as Record<string, unknown> & { cves: { level_final: string }[] };
  d.cves = d.cves.filter((c) => c.level_final === "none");
  d.counts = { ingested: 1, eligible: 0, candidates: 0, A: 0, B: 0, C: 0, none: 1 };
  d.discard_counts = { alerted: 0, rejected: 0, not_eligible_baseline: 1, not_eligible_old: 0, no_product: 0, not_exposed: 0, no_impact: 0, no_exploit_evidence: 0, other: 0 };
  return d;
}

describe("R1 · el plano de Inicio tiene en cuenta las alertas vigentes de días anteriores", () => {
  const summary = () => screen.getByTestId("plan-summary");

  it("con documento sin alertas y una vigente: no dice «Ningún equipo afectado hoy»", async () => {
    stub({ "/v1/today/flow.json": quietDoc(), "/v1/feed/alerts/latest.json": QUIET_LATEST });
    renderAt("/");
    await waitFor(() => expect(summary()).toHaveTextContent("1 alerta vigente de días anteriores"));
    expect(summary()).not.toHaveTextContent("Ningún equipo afectado");
  });

  it("sin documento y sin cambios hoy, con una vigente: tampoco", async () => {
    stub({ "/v1/feed/alerts/changes": QUIET_CHANGES, "/v1/feed/alerts/latest.json": QUIET_LATEST });
    renderAt("/");
    await waitFor(() => expect(summary()).toHaveTextContent("1 alerta vigente de días anteriores"));
    expect(summary()).not.toHaveTextContent("Ningún equipo afectado");
  });

  it("sin poder leer latest.json: no lo afirma", async () => {
    stub({ "/v1/today/flow.json": quietDoc() });
    renderAt("/");
    await waitFor(() => expect(summary()).toHaveTextContent("no sabemos si quedan alertas vigentes"));
    expect(summary()).not.toHaveTextContent("Ningún equipo afectado");
  });

  it("mutante: sin ninguna vigente, sí", async () => {
    stub({ "/v1/today/flow.json": quietDoc(), "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [] } });
    renderAt("/");
    await waitFor(() => expect(summary()).toHaveTextContent("Ningún equipo afectado hoy."));
  });
});

describe("R2 · `proposed` y `final` a null (`nullable_level`)", () => {
  function doc() {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    const c = d.cves.find((x) => x.agent)!;
    // Dentro de la ventana de la escena, para que entre en el registro.
    const at = d.generated_at;
    c.observed_at = at;
    c.agent = { ...c.agent!, started_at: at, finished_at: at, proposed: null, final: null, blocked_downgrade: true };
    return d;
  }

  it("el documento se lee", () => {
    expect(isTodayFlow(doc())).toBe(true);
  });

  it("mutante: un nivel que no existe lo sigue descartando", () => {
    const d = doc();
    d.cves.find((x) => x.agent)!.agent!.proposed = "Z" as never;
    expect(isTodayFlow(d)).toBe(false);
  });

  it("el registro de En vivo no escribe «null»", () => {
    const m = buildModel({ status: "ok", doc: doc(), example: false }, { status: "error" });
    const txt = m.events.map((e) => e.txt).join(" | ");
    expect(txt).not.toMatch(/null/);
    expect(txt).toContain("no dice qué nivel propuso la IA");
  });
});

describe("R3 · una CVE retirada no es una alerta del día", () => {
  const latest: AlertsLatest = {
    ...LATEST,
    alerts: LATEST.alerts.map((a) => (a.id === "VS-CVE-2099-1001" ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)),
  };

  it("summarizeToday la deja fuera de los niveles (y el cambio sigue en la lista)", () => {
    const s = summarizeToday(CHANGES.generated_at, CHANGES.entries, latest.alerts);
    expect(s.byLevel.A).toHaveLength(0);
    expect(s.byLevel.C.map((a) => a.id)).toEqual(["VS-CVE-2099-1004"]);
    expect(s.changes.some((c) => c.id === "VS-CVE-2099-1001")).toBe(true);
  });

  it("Inicio y Hoy no la cuentan", async () => {
    stub({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": latest });
    const home = renderAt("/");
    await screen.findByTestId("alert-cards");
    const a = within(screen.getByTestId("kpis")).getByText("Nivel A hoy").closest(".vs-kpi")!;
    expect(a.querySelector("[data-value]")).toHaveAttribute("data-value", "0");
    home.unmount();
    renderAt("/hoy");
    expect(await screen.findByRole("heading", { level: 2, name: "Una alerta con novedad hoy" })).toBeInTheDocument();
  });
});

describe("R3 · si lo único de hoy es una retirada, los textos no niegan ese cambio", () => {
  const changes: ChangesPage = {
    ...CHANGES,
    entries: [{ id: "VS-CVE-2099-0001", modified: `${DAY}T10:00:00Z`, level: "C", type: "withdrawn", sha256: "f".repeat(64) }],
  };
  const gone = { ...QUIET_LATEST.alerts[0], withdrawn: true, withdrawn_at: `${DAY}T10:00:00Z` };
  const other = { ...QUIET_LATEST.alerts[0], id: "VS-CVE-2099-0002" };

  it.each(["/", "/hoy"])("%s con otra alerta vigente: habla solo de las vigentes", async (path) => {
    stub({ "/v1/feed/alerts/changes": changes, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [gone, other] } });
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 2, name: "Ninguna alerta vigente con novedad hoy" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/[Nn]inguna alerta (con novedad|nueva ni cambiada)/);
  });

  it("Inicio sin ninguna otra: «ninguna alerta vigente», no «ninguna alerta»", async () => {
    stub({ "/v1/feed/alerts/changes": changes, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [gone] } });
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("El feed de alertas no tiene ninguna alerta vigente");
    expect(screen.getByRole("heading", { level: 2, name: "Ninguna alerta vigente hoy" })).toBeInTheDocument();
  });
});

describe("R4 · sin días con métricas y con el feed cortado no hay media", () => {
  it("el texto para lectores de pantalla no dice «media de 0,0»", async () => {
    stub({});
    renderAt("/");
    await screen.findByTestId("feed-error");
    await screen.findByText(/Hoy: sin datos, no se pudo leer el feed de alertas/);
    expect(document.body).not.toHaveTextContent("media de 0,0");
  });

  it("mutante: con días de métricas, la media sigue saliendo", async () => {
    const metrics: MetricsDaily = { ...METRICS, rows: METRICS.rows.map((r) => ({ ...r, day: r.day.replace(/^2099-02-\d\d/, new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)) })) };
    stub({ "/v1/metrics/daily.json": metrics });
    renderAt("/");
    await screen.findByTestId("feed-error");
    expect(await screen.findByText(/media de 3,0 evaluaciones con alerta al día/)).toBeInTheDocument();
  });
});

describe("R7 · «Lecturas» de En vivo con source_runs en el tope", () => {
  const name = (flow11.sources as { name: string }[])[0].name;
  const runs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ source: name, started_at: new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 60_000).toISOString(), finished_at: null, status: i % 2 ? "partial" : "ok", items_seen: 0, items_new: 0, error_class: i % 2 ? "http" : null }));

  async function cell(n: number) {
    stub({ "/v1/today/flow.json": { ...flow11, source_runs: runs(n) } });
    renderAt("/en-vivo");
    const table = await screen.findByRole("table", { name: "Estado de cada fuente", hidden: true });
    const details = table.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    const row = await waitFor(() => within(table).getByText(name).closest("tr")!);
    return row.querySelectorAll("td")[3];
  }

  it("con 1.000 lecturas: «al menos n»", async () => {
    expect(await cell(1000)).toHaveTextContent(/^al menos 1000$/);
  });

  it("mutante: por debajo del tope, el número solo, contando todas las lecturas como Fuentes", async () => {
    expect(await cell(4)).toHaveTextContent(/^4$/);
  });

  it("beatsFromFlow marca el recorte", () => {
    expect(beatsFromFlow({ ...(flow11 as unknown as TodayFlow), source_runs: runs(1000) as never }).runsCut).toBe(true);
    expect(beatsFromFlow({ ...(flow11 as unknown as TodayFlow), source_runs: runs(999) as never }).runsCut).toBe(false);
  });
});

describe("R8 · las barras por tipo de equipo de Inicio suman el total del día", () => {
  it("«Sin clasificar» sale con las alertas sin tipo", async () => {
    stub({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/");
    await screen.findByTestId("alert-cards");
    const bars = screen.getByTestId("type-bars");
    const row = within(bars).getByText("Sin clasificar").closest(".vs-trow")!;
    // Las dos alertas de hoy del feed no traen tipo.
    expect(row.querySelector("b")).toHaveTextContent("2");
    const total = [...bars.querySelectorAll(".vs-trow b")].reduce((n, b) => n + (Number(b.textContent) || 0), 0);
    expect(total).toBe(2);
  });
});
