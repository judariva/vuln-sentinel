import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest, ChangesPage } from "@/api/types";
import { App } from "@/App";
import { openRows } from "@/hoy/data";
import { type DayAlert } from "@/lib/day";
import type { TodayFlow } from "@/engine/contract";
import { CHANGES, DAY, LATEST, RECORD, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-3: datos que aún decían más de lo que sabían. Todo ficticio (CVE-2099-*). Cada `describe`
 * es un punto del brief (D3-1 … D3-7).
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

async function openTable(name: RegExp): Promise<HTMLElement> {
  const table = await screen.findByRole("table", { name, hidden: true });
  const details = table.closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return table;
}

const now = Date.parse(`${DAY}T18:00:00Z`);
const alert = (patch: Partial<DayAlert> = {}): DayAlert => ({
  id: "VS-CVE-2099-1001",
  level: "A",
  source: "x",
  observedAt: `${DAY}T10:00:00Z`,
  publishedAt: "2099-02-20T00:00:00Z",
  vendor: null,
  product: null,
  device: null,
  cvss: null,
  epss: null,
  ...patch,
});

/** Feed de cambios de alertas con más páginas que las que lee el portal (`complete: false`). */
const CUT: ChangesPage = { ...CHANGES, has_more: true, next: `${DAY}T13:05:00Z,VS-CVE-2099-1004` };

describe("D3-1 · sin ficha, no se sabe si hay versión corregida", () => {
  it("ficha que no se pudo leer: `norecord`, nunca «hay versión corregida»", () => {
    const { rows } = openRows([alert()], new Map([["VS-CVE-2099-1001", "error"]]), now);
    expect(rows[0].fix).toBe("norecord");
  });

  it("lectura de fichas fallida (`null` y `recsFailed`): igual", () => {
    // VS-DATA-3B: `null` sin más es «cargando» (`loading`), no «sin ficha» (datos-3b.test.tsx).
    expect(openRows([alert()], null, now, true).rows[0].fix).toBe("norecord");
  });

  it("mutante: con ficha que dice arreglo sin fecha, sí es «hay versión corregida; fecha desconocida»", () => {
    const r = { ...RECORD, published: "2099-02-20T00:00:00Z" };
    expect(openRows([alert()], new Map([[r.id, r]]), now).rows[0].fix).toBe("unknown");
  });

  it("la tabla de Hoy lo dice con las fichas en 404", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/hoy");
    const table = await openTable(/Cuánto llevan abiertas/);
    await waitFor(() => expect(table).toHaveTextContent("sin ficha: no se sabe si hay versión corregida"));
    expect(table).not.toHaveTextContent("hay versión corregida; fecha desconocida");
  });
});

describe("D3-2 · alertas sin fecha de publicación: se cuentan y se dice", () => {
  it("openRows cuenta las que deja fuera", () => {
    const r = openRows([alert(), alert({ id: "VS-CVE-2099-1004", level: "C", publishedAt: null })], null, now);
    expect(r.rows).toHaveLength(1);
    expect(r.noPubDate).toBe(1);
  });

  it("el pie de Hoy lo dice", async () => {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    const first = d.cves.find((c) => c.level_final !== "none")!;
    first.source_published_at = null;
    stub({ "/v1/today/flow.json": d });
    renderAt("/hoy");
    const chart = await screen.findByTestId("open-age");
    const foot = chart.closest("section")!;
    await waitFor(() => expect(foot).toHaveTextContent("1 alerta sin fecha de publicación: no sale en la línea de tiempo."));
  });

  it("todas sin fecha (sin gráfico: «Sin datos», H11), en plural y en inglés: también lo dice", async () => {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    for (const c of d.cves) c.source_published_at = null;
    const n = d.cves.filter((c) => c.level_final !== "none").length;
    expect(n).toBeGreaterThan(1);
    stub({ "/v1/today/flow.json": d });
    renderAt("/en/today");
    const foot = (await screen.findByTestId("today-open-empty")).closest("section")!;
    await waitFor(() => expect(foot).toHaveTextContent(`${n} alerts without a publication date: they aren't on the timeline.`));
  });
});

describe("D3-3 · la tabla oculta de Hoy dice «simulado» si lo es", () => {
  it("sin filas reales (H11): «Sin datos», ni gráfico ni tabla simulados", async () => {
    // Sin documento y sin fichas: las alertas del feed no traen fecha y no hay filas reales.
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/hoy");
    expect(await screen.findByTestId("today-open-empty")).toHaveTextContent("Sin datos");
    expect(screen.queryByRole("table", { name: /Cuánto llevan abiertas/, hidden: true })).toBeNull();
    expect(document.querySelector('[data-chart="abiertas"]')).toBeNull();
  });

  it("el mapa de bloques simulado, igual", async () => {
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/hoy");
    const table = await openTable(/CVE de hoy por tipo de equipo y fabricante/);
    expect(within(table).getByTestId("table-simulated")).toBeInTheDocument();
  });

  it("mutante: con filas reales no hay marca", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/hoy");
    const table = await openTable(/Cuánto llevan abiertas/);
    expect(within(table).queryByTestId("table-simulated")).toBeNull();
  });
});

describe("D3-5 · feed de alertas leído a medias: ni «ninguna» ni cifras exactas", () => {
  const feedRoutes = (alertsChanges: ChangesPage, latest: AlertsLatest | null = LATEST) => ({
    "/v1/feed/all/changes": { ...alertsChanges, feed: "all" },
    "/v1/feed/alerts/changes": alertsChanges,
    ...(latest ? { "/v1/feed/alerts/latest.json": latest } : {}),
  });

  it("Hoy sin documento: «Al menos 2 alertas»", async () => {
    stub(feedRoutes(CUT));
    renderAt("/hoy");
    expect(await screen.findByRole("heading", { level: 2, name: /^Al menos 2 alertas con novedad hoy/ })).toBeInTheDocument();
  });

  it("mutante: con el feed entero, «2 alertas»", async () => {
    stub(feedRoutes(CHANGES));
    renderAt("/hoy");
    expect(await screen.findByRole("heading", { level: 2, name: /^2 alertas con novedad hoy/ })).toBeInTheDocument();
  });

  it("Hoy sin documento y sin ninguna leída: el título no afirma «ninguna»", async () => {
    const quiet: ChangesPage = { ...CUT, entries: CUT.entries.filter((e) => !e.modified.startsWith(DAY)) };
    stub(feedRoutes(quiet));
    renderAt("/hoy");
    const status = await screen.findByTestId("today-cut");
    expect(status).toHaveTextContent("puede haber alertas con novedad hoy que no salen aquí");
    expect(screen.getByRole("heading", { level: 2, name: /^Alertas con novedad hoy$/ })).toBeInTheDocument();
  });

  it("Inicio sin documento: A, B y C son un mínimo y el título también", async () => {
    stub(feedRoutes(CUT));
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    await waitFor(() => expect(within(kpis).getByText("Nivel A hoy").closest(".vs-kpi")).toHaveTextContent("al menos 1"));
    expect(within(kpis).getByText("Nivel B hoy").closest(".vs-kpi")).toHaveTextContent("Sin datos");
    expect(screen.getByRole("heading", { level: 4, name: /^Al menos 2 alertas con novedad hoy/ })).toBeInTheDocument();
  });

  it("Inicio sin documento: el embudo y las revisadas dicen «Sin datos», con el feed entero o a medias", async () => {
    for (const changes of [CUT, CHANGES]) {
      stub(feedRoutes(changes));
      const { unmount } = renderAt("/");
      const steps = [...(await screen.findByTestId("funnel-steps")).querySelectorAll(".vs-frow b")];
      expect(steps).toHaveLength(5);
      for (const b of steps) expect(b).toHaveTextContent("Sin datos");
      expect(within(screen.getByTestId("kpis")).getByText("CVE revisadas hoy").closest(".vs-kpi")).toHaveTextContent("Sin datos");
      unmount();
    }
  });

  it("Inicio sin documento y sin ninguna leída: ni título ni tarjetas afirman «ninguna»", async () => {
    const quiet: ChangesPage = { ...CUT, entries: CUT.entries.filter((e) => !e.modified.startsWith(DAY)) };
    stub(feedRoutes(quiet));
    renderAt("/");
    expect(await screen.findByTestId("cards-empty")).toHaveTextContent("El feed de alertas no se ha leído entero: no sabemos si hay alertas con novedad hoy.");
    expect(screen.getByRole("heading", { level: 4, name: /^Alertas con novedad hoy$/ })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Ningún equipo|Ninguna alerta/);
  });

  it("En vivo sin documento, feed a medias: el chip de «Decisiones» es un mínimo", async () => {
    stub(feedRoutes(CUT));
    renderAt("/en-vivo");
    await waitFor(() => expect(document.getElementById("bay-dec")).toHaveTextContent("al menos 2 alertas con novedad hoy"));
  });

  it("En vivo sin latest.json ni documento: el embudo no usa los niveles del feed", async () => {
    stub(feedRoutes(CHANGES, null));
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    await waitFor(() => expect(document.querySelector('[data-chart="embudo"]')).toHaveAttribute("data-status", "example"));
  });

  it("mutante: con latest.json, el embudo sale del feed", async () => {
    stub(feedRoutes(CHANGES));
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    await waitFor(() => expect(document.querySelector('[data-chart="embudo"]')).not.toHaveAttribute("data-status", "example"));
  });

  it.each([
    ["/en-vivo", "El feed de alertas no se ha leído entero: no sabemos si hay alertas con novedad hoy."],
    ["/en/live", "The alerts feed wasn't read in full: we don't know whether there are alerts new or changed today."],
  ])("En vivo %s, lista vacía con el feed a medias", async (path, text) => {
    const quiet: ChangesPage = { ...CUT, entries: CUT.entries.filter((e) => !e.modified.startsWith(DAY)) };
    stub(feedRoutes(quiet, { ...LATEST, alerts: LATEST.alerts.filter((a) => !a.modified.startsWith(DAY)) }));
    renderAt(path);
    const panel = await screen.findByTestId("top-panel");
    await waitFor(() => expect(panel).toHaveTextContent(text));
    expect(panel).not.toHaveTextContent(/Ninguna alerta|No current alerts/);
  });

  it("En vivo sin latest.json ni documento: no reparte por nivel (no sabe cuáles están retiradas)", async () => {
    stub(feedRoutes(CHANGES, null));
    renderAt("/en-vivo");
    const bay = await screen.findByTestId("bay-ingested");
    expect(bay).toHaveTextContent(/^2/);
    // `#bay-dec` es el título; el cuerpo va en su contenedor.
    const dec = document.getElementById("bay-dec")!.parentElement!;
    await waitFor(() => expect(dec).toHaveTextContent("Sin latest.json no se sabe cuáles están retiradas: no se reparten por nivel."));
    expect(within(dec).queryByTestId("bay-levels")).toBeNull();
  });

  it("En vivo: si solo fallan los cambios de alertas, latest.json sigue restando las retiradas", async () => {
    const latest: AlertsLatest = { ...LATEST, alerts: LATEST.alerts.map((a) => (a.id === "VS-CVE-2099-1001" ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)) };
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/latest.json": latest });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-levels")).toHaveTextContent(/^A0B0C1—1/);
  });
});

describe("D3-6 · nombres del glosario", () => {
  it("«Decisiones»: la retirada se nombra «retirada»", async () => {
    const latest: AlertsLatest = { ...LATEST, alerts: LATEST.alerts.map((a) => (a.id === "VS-CVE-2099-1001" ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)) };
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": latest });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-levels")).toHaveTextContent("1 retirada");
  });

  it("«Decisiones» en inglés: «rejected»", async () => {
    const latest: AlertsLatest = { ...LATEST, alerts: LATEST.alerts.map((a) => (a.id === "VS-CVE-2099-1001" ? { ...a, withdrawn: true, withdrawn_at: a.modified } : a)) };
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": latest });
    renderAt("/en/live");
    expect(await screen.findByTestId("bay-levels")).toHaveTextContent("1 rejected");
  });

  it("mutante: sin retiradas, no sale", async () => {
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-levels")).not.toHaveTextContent("retirada");
  });
});
