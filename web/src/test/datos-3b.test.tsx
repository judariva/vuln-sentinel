import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { funnel } from "@/api/metrics";
import type { AlertsLatest, ChangeEntry, ChangesPage, MetricRow } from "@/api/types";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { openRows } from "@/hoy/data";
import { t } from "@/i18n";
import "@/i18n/transparency";
import { dayFromFlow, type DayAlert } from "@/lib/day";
import { clockFrom, funnelFromFeed, funnelFromFlow } from "@/lib/liveCharts";
import { pulseFromFlow } from "@/lib/pulse";
import { flowLevels, withdrawnOfFlow } from "@/lib/today";
import { flowGraph } from "@/lib/trendCharts";
import { sankeyFromFlow } from "@/lib/trends";
import { CHANGES, DAY, LATEST, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-3B: retiradas en el documento del día (D3-4, today-flow 1.2.0) y cifras que aún sonaban a
 * total con el feed cortado o sin dato. Todo ficticio (CVE-2099-*). Un `describe` por punto del brief.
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

/** El documento 1.1.0 del contrato, pasado a 1.2.0 con `withdrawn` en cada CVE y `gone` retiradas. */
function flow12(gone: string[] = []): TodayFlow {
  const d = structuredClone(flow11) as unknown as TodayFlow;
  d.schema_version = "1.2.0";
  for (const c of d.cves) c.withdrawn = gone.includes(c.id);
  return d;
}

/** VS-CVE-2099-0101 es la B del documento de ejemplo: retirada, conserva su nivel. */
const B_ID = "VS-CVE-2099-0101";

/** Feed de cambios con más páginas que las que lee el portal (`complete: false`). */
const CUT: ChangesPage = { ...CHANGES, has_more: true, next: `${DAY}T13:05:00Z,VS-CVE-2099-1004` };
const cutRoutes = (alerts: ChangesPage = CUT, latest: AlertsLatest | null = LATEST, all: ChangesPage = alerts) => ({
  "/v1/feed/all/changes": { ...all, feed: "all" },
  "/v1/feed/alerts/changes": alerts,
  ...(latest ? { "/v1/feed/alerts/latest.json": latest } : {}),
});

describe("D3-4 · today-flow 1.2.0: el portal resta las retiradas con nivel", () => {
  it("withdrawnOfFlow cuenta la retirada con nivel; flowLevels la pasa a «sin nivel»", () => {
    const w = withdrawnOfFlow(flow12([B_ID]))!;
    expect([...w.ids]).toEqual([B_ID]);
    expect(w.byLevel).toEqual({ A: 0, B: 1, C: 0 });
    expect(flowLevels(flow12([B_ID]))).toEqual({ counts: { A: 1, B: 0, C: 0, none: 2 }, withdrawn: 1, exact: true });
  });

  it("documento 1.1.0 (sin el campo): no se resta nada y no se inventa", () => {
    const d = flow11 as unknown as TodayFlow;
    expect(withdrawnOfFlow(d)).toBeNull();
    expect(flowLevels(d)).toEqual({ counts: { A: 1, B: 1, C: 0, none: 1 }, withdrawn: null, exact: true });
    const day = dayFromFlow(d);
    expect(day.byLevel).toEqual({ A: 1, B: 1, C: 0 });
    expect(day.alerted).toBe(2);
    expect(day.withdrawn).toBeNull();
  });

  it("lista recortada antes de llegar a todas las CVE con nivel: no es exacto (VS-DATA-3C)", () => {
    const d = flow12([B_ID]);
    d.complete = false;
    d.counts.C += 1; // una C del día que no está en la lista
    // Se resta la retirada que se ve; el resto es una cota superior (`datos-3c.test.tsx`).
    expect(withdrawnOfFlow(d)).toMatchObject({ exact: false, total: 1 });
  });

  it("dayFromFlow (Inicio y Hoy): la retirada no es alerta y pasa al motivo «retirada»", () => {
    const day = dayFromFlow(flow12([B_ID]));
    expect(day.byLevel).toEqual({ A: 1, B: 0, C: 0 });
    expect(day.alerted).toBe(1);
    expect(day.discards!.alerted).toBe(1);
    expect(day.discards!.rejected).toBe(1);
    expect(Object.values(day.discards!).reduce((s, n) => s + n, 0)).toBe(day.total);
    expect(day.alerts.map((a) => a.id)).not.toContain(B_ID);
    expect(day.withdrawn).toBe(1);
  });

  it("mutante: 1.2.0 sin retiradas da lo mismo que 1.1.0", () => {
    const day = dayFromFlow(flow12());
    expect(day.byLevel).toEqual({ A: 1, B: 1, C: 0 });
    expect(day.alerted).toBe(2);
    expect(day.withdrawn).toBe(0);
  });

  it("embudo y pulso de En vivo: sin la retirada", () => {
    const k = funnelFromFlow(flow12([B_ID]));
    expect(k.out).toEqual({ A: 1, B: 0, C: 0 });
    expect(k.stages[3].n).toBe(1);
    const p = pulseFromFlow(flow12([B_ID]));
    expect(p.levels).toEqual({ A: 1, B: 0, C: 0 });
    expect(p.hours.flatMap((h) => h.alerts.map((a) => a.id))).not.toContain(B_ID);
    expect(clockFrom(p, flow12([B_ID])).levels).toEqual({ A: 1, B: 0, C: 0 });
  });

  it("Tendencias (Sankey y grafo O): la retirada no llega a su nivel; con 1.1.0, sí (mutante)", () => {
    const levels = (d: TodayFlow) => Object.fromEntries(sankeyFromFlow(d).levels.map((l) => [l.key, l.value]));
    expect(levels(flow12([B_ID]))).toMatchObject({ A: 1, B: 0 });
    expect(levels(flow11 as unknown as TodayFlow)).toMatchObject({ A: 1, B: 1 });
    const into = (d: TodayFlow, id: string) => flowGraph(d).links.filter((l) => l.to === id).reduce((s, l) => s + l.value, 0);
    expect(into(flow12([B_ID]), "l:B")).toBe(0);
    expect(into(flow12([B_ID]), "m:rejected")).toBe(into(flow11 as unknown as TodayFlow, "m:rejected") + 1);
    expect(into(flow11 as unknown as TodayFlow, "l:B")).toBe(1);
  });

  it("En vivo con documento 1.2.0: «Decisiones» resta la retirada y la nombra", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).toHaveTextContent(/^A1B0C0—2/);
    expect(levels).toHaveTextContent("1 retirada");
    expect(document.getElementById("bay-dec")).toHaveTextContent("1 alerta con novedad hoy");
  });

  it("En vivo con documento 1.2.0: «Lo que importa hoy» no lista la retirada", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/en-vivo");
    const panel = await screen.findByTestId("top-panel");
    await waitFor(() => expect(within(panel).getByText("VS-CVE-2099-0100")).toBeInTheDocument());
    expect(panel).not.toHaveTextContent(B_ID);
  });

  it("mutante: con documento 1.1.0, «Decisiones» como hasta ahora", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).toHaveTextContent(/^A1B1C0—1/);
    expect(levels).not.toHaveTextContent("retirada");
  });

  it("Inicio con documento 1.2.0: hoy, 1 alerta (A), no 2; la B retirada no cuenta", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/");
    // El contador de las cifras anima desde 0 (en jsdom no arranca): se lee el texto accesible.
    await waitFor(() => expect(screen.getByText(/Hoy, alertas con novedad hoy:/)).toHaveTextContent("Hoy, alertas con novedad hoy: 1: 1 A, 0 B y 0 C."));
  });

  it("mutante: Inicio con documento 1.1.0, 2 alertas como hasta ahora", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/");
    await waitFor(() => expect(screen.getByText(/Hoy, alertas con novedad hoy:/)).toHaveTextContent("Hoy, alertas con novedad hoy: 2: 1 A, 1 B y 0 C."));
  });
});

describe("«Decisiones» de En vivo con el feed completo cortado: cada nivel es un mínimo", () => {
  it("sin documento y feed a medias: «al menos» y, en un cero, «Sin datos»", async () => {
    stub(cutRoutes());
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).toHaveAttribute("data-partial", "true");
    const cells = [...levels.querySelectorAll("b")].map((b) => b.textContent);
    expect(cells).toEqual(["al menos 1", "Sin datos", "al menos 1", "Sin datos"]);
    expect(screen.getByTestId("bay-dec-cut")).toHaveTextContent("El feed completo no se ha leído entero: cada nivel es un mínimo.");
  });

  it("mutante: con el feed entero, cifras exactas", async () => {
    stub(cutRoutes(CHANGES));
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).not.toHaveAttribute("data-partial");
    expect([...levels.querySelectorAll("b")].map((b) => b.textContent)).toEqual(["1", "0", "1", "0"]);
    expect(screen.queryByTestId("bay-dec-cut")).toBeNull();
  });
});

describe("funnelOf: el embudo del feed cortado no da sus cifras como total", () => {
  it("funnelFromFeed marca `partial` solo con el feed a medias", () => {
    expect(funnelFromFeed(2, { A: 1, B: 0, C: 1 }, false).partial).toBe(true);
    expect(funnelFromFeed(2, { A: 1, B: 0, C: 1 }).partial).toBeUndefined();
  });

  it("En vivo sin documento y feed a medias: la tabla del embudo dice «al menos» y el aviso sale", async () => {
    stub(cutRoutes());
    renderAt("/en-vivo");
    expect(await screen.findByTestId("funnel-partial")).toHaveTextContent("El feed completo no se ha leído entero: las cifras son un mínimo.");
    const table = await openTable(/Recuento por etapa del embudo del día/);
    expect(table).toHaveTextContent("CVE entranal menos 2");
    expect(table).toHaveTextContent("Nivel BSin datos");
  });

  it("mutante: con el feed entero, sin aviso", async () => {
    stub(cutRoutes(CHANGES));
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    expect(screen.queryByTestId("funnel-partial")).toBeNull();
  });
});

describe("TopList: con la lista no vacía y el feed de alertas a medias, lo dice", () => {
  it("«Lo que importa hoy» avisa de que puede haber más", async () => {
    stub(cutRoutes());
    renderAt("/en-vivo");
    const panel = await screen.findByTestId("top-panel");
    await waitFor(() => expect(within(panel).getByTestId("top-list")).toBeInTheDocument());
    expect(within(panel).getByTestId("top-cut")).toHaveTextContent("puede haber alertas con novedad hoy que no salen aquí");
  });

  it("mutante: con el feed entero, sin aviso", async () => {
    stub(cutRoutes(CHANGES));
    renderAt("/en-vivo");
    const panel = await screen.findByTestId("top-panel");
    await waitFor(() => expect(within(panel).getByTestId("top-list")).toBeInTheDocument());
    expect(within(panel).queryByTestId("top-cut")).toBeNull();
  });
});

/** Siete alertas del día (más que las seis tarjetas), con tipo de equipo para el plano. */
function sevenAlerts(): { changes: ChangesPage; latest: AlertsLatest } {
  const ids = Array.from({ length: 7 }, (_, i) => `VS-CVE-2099-${3000 + i}`);
  const entries: ChangeEntry[] = ids.map((id, i) => ({ id, modified: `${DAY}T1${i}:00:00Z`, level: "C", type: "new", sha256: String(i).repeat(64) }));
  const changes: ChangesPage = { ...CHANGES, entries, has_more: true, next: `${DAY}T16:00:00Z,${ids[6]}` };
  const latest: AlertsLatest = { generated_at: `${DAY}T18:00:00Z`, alerts: ids.map((id, i) => ({ id, modified: entries[i].modified, level: "C", sha256: entries[i].sha256, device_type: "server" })) };
  return { changes, latest };
}

describe("Inicio sin documento y feed de alertas a medias: ninguna cifra suena a total", () => {
  it("«Ver las alertas con novedad hoy (al menos 7)»", async () => {
    const { changes, latest } = sevenAlerts();
    stub(cutRoutes(changes, latest));
    renderAt("/");
    expect(await screen.findByRole("link", { name: "Ver las alertas con novedad hoy (al menos 7)" })).toBeInTheDocument();
  });

  it("mutante: con el feed entero, «(7)»", async () => {
    const { changes, latest } = sevenAlerts();
    stub(cutRoutes({ ...changes, has_more: false, next: null }, latest));
    renderAt("/");
    expect(await screen.findByRole("link", { name: "Ver las alertas con novedad hoy (7)" })).toBeInTheDocument();
  });

  it("el plano: «Al menos N equipos afectados»", async () => {
    const { changes, latest } = sevenAlerts();
    stub(cutRoutes(changes, latest));
    renderAt("/");
    await waitFor(() => expect(screen.getByTestId("plan-summary")).toHaveTextContent(/^Al menos \d+ equipos? afectados? hoy en el plano/));
  });

  it("mutante: con el feed entero, sin «Al menos»", async () => {
    const { changes, latest } = sevenAlerts();
    stub(cutRoutes({ ...changes, has_more: false, next: null }, latest));
    renderAt("/");
    await waitFor(() => expect(screen.getByTestId("plan-summary")).toHaveTextContent(/equipos? afectados? hoy en el plano/));
    expect(screen.getByTestId("plan-summary")).not.toHaveTextContent("Al menos");
  });

  it("la nota de cada nivel suma hoy, que es un mínimo: «al menos»", async () => {
    stub(cutRoutes());
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    await waitFor(() => expect(within(kpis).getByText("Nivel A hoy").closest(".vs-kpi")!.querySelector("em")).toHaveTextContent(/^al menos 1 en 1 día$/));
  });

  it("mutante: con el feed entero, la suma sin «al menos»", async () => {
    stub(cutRoutes(CHANGES));
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    await waitFor(() => expect(within(kpis).getByText("Nivel A hoy").closest(".vs-kpi")!.querySelector("em")).toHaveTextContent(/^1 en 1 día$/));
  });
});

describe("discSeries: sin el feed de alertas no se restan cuentas distintas", () => {
  const row = (day: string, metric: string, dimension: string, value: number): MetricRow => ({ day, metric, dimension, value });
  // Sin feed de alertas, Inicio fecha «hoy» con el reloj del navegador: el día anterior es ayer de verdad.
  const before = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const metrics = { from: before, to: before, rows: [row(before, "ingested.by_device_type", "server", 700), row(before, "funnel.alerted", "A", 3)] };
  it("feed de alertas caído: «Descartados» no pinta línea (700 − 3 mezclaría revisadas con funnel.alerted)", async () => {
    // Sin `/v1/feed/alerts/*`: el feed de alertas no se puede leer.
    stub({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/metrics/daily.json": metrics });
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    // Espera a que lleguen las métricas: la serie empieza en el día anterior.
    await screen.findByTestId("series-start");
    const disc = within(kpis).getByText("Descartados con motivo").closest(".vs-kpi")!;
    expect(disc.querySelector("svg")).toBeNull();
  });
});

describe("Hero: la tabla oculta del plano simulado lleva la marca «Simulado»", () => {
  it("documento sin tipo de equipo: plano simulado y su tabla lo dice", async () => {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    for (const c of d.cves) delete c.device_type;
    stub({ "/v1/today/flow.json": d });
    renderAt("/");
    const table = await openTable(/Equipos afectados hoy por tipo y fabricante/);
    expect(within(table).getByTestId("table-simulated")).toHaveTextContent("Simulado: estas filas no son datos reales.");
  });

  it("mutante: con tipo de equipo, sin marca", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/");
    const table = await openTable(/Equipos afectados hoy por tipo y fabricante/);
    expect(within(table).queryByTestId("table-simulated")).toBeNull();
  });
});

describe("Hoy: fichas cargando no es «sin ficha»", () => {
  const now = Date.parse(`${DAY}T18:00:00Z`);
  const alert: DayAlert = { id: "VS-CVE-2099-1001", level: "A", source: "x", observedAt: `${DAY}T10:00:00Z`, publishedAt: "2099-02-20T00:00:00Z", vendor: null, product: null, device: null, cvss: null, epss: null };

  it("mientras se leen (`null`): `loading`", () => {
    expect(openRows([alert], null, now).rows[0].fix).toBe("loading");
  });

  it("si falló la lectura entera: `norecord`", () => {
    expect(openRows([alert], null, now, true).rows[0].fix).toBe("norecord");
  });

  it("la tabla de Hoy dice «leyendo la ficha» mientras cargan", async () => {
    // Las fichas no responden nunca: se quedan leyendo.
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => (String(input).includes("/v1/vulns/") ? new Promise<Response>(() => {}) : fakeFetch({ "/v1/today/flow.json": flow11 })(input))),
    );
    renderAt("/hoy");
    const table = await openTable(/Cuánto llevan abiertas/);
    await waitFor(() => expect(table).toHaveTextContent("leyendo la ficha"));
    expect(table).not.toHaveTextContent("sin ficha");
  });
});

describe("Métricas: `funnel.ingested` se llama por lo que cuenta", () => {
  it("la primera etapa es «Vistas por primera vez», no «Revisadas» (que es `counts.ingested`)", () => {
    const steps = funnel([{ day: DAY, metric: "funnel.ingested", dimension: "", value: 5 }]);
    expect(steps[0]).toEqual({ step: "Vistas por primera vez", value: 5 });
    expect(steps.map((s) => s.step)).not.toContain("Revisadas");
    expect(t("transparency.step.firstSeen")).toBe("Vistas por primera vez");
  });
});
