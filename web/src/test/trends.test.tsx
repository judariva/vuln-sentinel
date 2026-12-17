import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { exampleFlow } from "@/fixtures/todayFlow";
import { exampleTrendRows } from "@/fixtures/trendsExample";
import { addDays, dailyAlerts, sankeyFromFlow, series, yearGrid } from "@/lib/trends";
import { bumpOf, YEAR_MIN_DAYS } from "@/lib/trendCharts";
import type { MetricRow } from "@/api/types";
import { METRICS, fakeFetch } from "./data";

/** Títulos con mensaje, unidad y periodo (T2). */
const VENDORS_TITLE = "Puesto semanal de cada fabricante por evaluaciones con alerta, últimas 8 semanas";
const DEVICES_TITLE = "Evaluaciones con alerta por tipo de equipo, últimos 30 días y los 30 anteriores";
const YEAR_TITLE = "Evaluaciones con alerta por día, últimos 12 meses";

describe("E y N · alertas por día", () => {
  it("suma por nivel solo funnel.alerted; un día sin fila es «sin dato», no cero", () => {
    const days = dailyAlerts(METRICS.rows);
    expect(days).toEqual([{ day: "2099-02-28", A: 1, B: 0, C: 2 }]);
    const s = series(days, "2099-02-28", 3);
    expect(s.map((p) => p.day)).toEqual(["2099-02-26", "2099-02-27", "2099-02-28"]);
    expect(s[1].v).toBeNull(); // el 27 tiene métricas, pero no de alertas: sin dato
    expect(s[2].v).toEqual({ day: "2099-02-28", A: 1, B: 0, C: 2 });
  });

  it("la rejilla del año: 364 días, lunes arriba, columnas por semana", () => {
    const cells = yearGrid([], "2099-02-28");
    expect(cells).toHaveLength(364);
    expect(cells.at(-1)!.day).toBe("2099-02-28");
    expect(cells.every((c) => c.total === null)).toBe(true);
    expect(new Set(cells.map((c) => `${c.col}:${c.row}`)).size).toBe(364);
    const monday = cells.find((c) => new Date(`${c.day}T00:00:00Z`).getUTCDay() === 1)!;
    expect(monday.row).toBe(0);
  });

  it("aritmética de días en UTC, sin saltos por horario de verano", () => {
    expect(addDays("2099-03-28", 1)).toBe("2099-03-29");
    expect(addDays("2099-01-01", -1)).toBe("2098-12-31");
  });
});

describe("O · Sankey", () => {
  it("los totales de cada columna cuadran con las CVE del documento", () => {
    const { doc } = exampleFlow();
    const s = sankeyFromFlow(doc);
    expect(s.total).toBe(doc.cves.length);
    expect(s.sources.reduce((n, x) => n + x.value, 0)).toBe(doc.cves.length);
    expect(s.middle[0].value + s.middle[1].value).toBe(doc.cves.length);
    expect(s.levels.reduce((n, x) => n + x.value, 0)).toBe(s.middle[0].value);
    // Lo que entra en cada nodo es lo que sale: fuentes → limpieza.
    const toMiddle = s.links.filter((l) => l.to.startsWith("m:")).reduce((n, l) => n + l.value, 0);
    expect(toMiddle).toBe(doc.cves.length);
  });
});

describe("pantalla Tendencias", () => {
  function renderAt(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("pide el año que acaba el «ayer» de la API; Q y P sin su dato salen «simulado», nunca vacíos; O ya no está (va a En vivo)", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": METRICS }, calls)));
    renderAt("/tendencias");
    expect(await screen.findByTestId("waves-summary")).toHaveTextContent("al 2099-02-28: A 1 · B 0 · C 2");
    expect(calls).toContain("/v1/metrics/daily.json?from=2098-03-02&to=2099-02-28");
    for (const name of [VENDORS_TITLE, DEVICES_TITLE]) {
      const fig = screen.getByRole("figure", { name });
      expect(fig).toHaveAttribute("data-status", "simulated");
      expect(within(fig).getAllByTestId("simulated-tag").length).toBeGreaterThan(0);
      expect(within(fig).queryByTestId("chart-planned")).toBeNull();
    }
    const radarNote = within(screen.getByRole("figure", { name: DEVICES_TITLE })).getByTestId("pending-metric");
    expect(radarNote).toHaveTextContent("Simulado hasta que la API publique esta serie.");
    expect(radarNote).toHaveAttribute("data-metric", "alerts.by_device_type");
    const rankNote = within(screen.getByRole("figure", { name: VENDORS_TITLE })).getByTestId("pending-metric");
    expect(rankNote).toHaveTextContent("Simulado hasta que la API publique esta serie.");
    expect(rankNote).toHaveAttribute("data-metric", "alerts.by_vendor");
    expect(screen.queryByRole("figure", { name: /Flujo de fuentes/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "En vivo" }).some((a) => a.getAttribute("href") === "/en-vivo#flujo")).toBe(true);
    // Frase de resumen arriba, con las cifras de la API y el inicio de la serie (menos de 30 días).
    expect(screen.getByTestId("trends-summary")).toHaveTextContent(
      "Últimos 30 días, hasta el 28-02-2099 (UTC): 3 evaluaciones con alerta (A 1 · B 0 · C 2), en 1 día con dato. De los 30 anteriores no hay dato para comparar. La serie empieza el 28-02-2099.",
    );
    // Embudo y tipos de cambio, aquí (vienen de Transparencia).
    expect(screen.getByRole("heading", { name: "Embudo del periodo" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tipos de cambio" })).toBeInTheDocument();
    // R6: «elegibles» y «candidatas» se definen donde salen.
    expect(screen.getByText(/elegibles \(recientes o con una señal nueva/)).toBeInTheDocument();
    expect(screen.getByText(/candidatas \(elegibles con producto expuesto/)).toBeInTheDocument();
  });

  it("con alerts.by_vendor y alerts.by_device_type, el ranking y el radar enlazan a Alertas filtrada", async () => {
    const rows = [
      ...METRICS.rows,
      { day: "2099-02-28", metric: "alerts.by_vendor", dimension: "A:Examplesoft", value: 1 },
      { day: "2099-02-28", metric: "alerts.by_vendor", dimension: "C:Example Corp", value: 2 },
      { day: "2099-02-28", metric: "alerts.by_device_type", dimension: "A:server", value: 1 },
    ];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    renderAt("/tendencias");
    const rank = await screen.findByTestId("ranking-links");
    expect(within(rank).getByRole("link", { name: "Examplesoft" })).toHaveAttribute("href", "/alertas?fabricante=examplesoft");
    expect(within(screen.getByTestId("radar-links")).getByRole("link", { name: "Servidor" })).toHaveAttribute("href", "/alertas?tipo=server");
  });

  it("mientras llegan los datos, cada gráfico ya ocupa su recuadro con su título (CLS, VS-FRONT-6)", async () => {
    // La API no responde todavía: la pantalla se queda esperando.
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderAt("/tendencias");
    expect(await screen.findByText("Cargando las series del año…")).toBeInTheDocument();
    for (const [id, name] of [["ondas", "Evaluaciones con alerta por día y nivel, últimos 30 días"], ["anio", YEAR_TITLE], ["ranking", VENDORS_TITLE], ["radar", DEVICES_TITLE]] as const) {
      const fig = screen.getByRole("figure", { name });
      expect(fig).toHaveAttribute("data-chart", id);
      expect(fig).toHaveAttribute("data-status", "loading");
      expect(fig).toHaveAttribute("aria-busy", "true");
      // El recuadro de espera tiene el tamaño del gráfico (las mismas reglas que el gráfico).
      const stage = fig.querySelector(".vs-stage") as HTMLElement;
      if (id === "anio") expect(stage.style.height).toBe("clamp(220px, 24vw, 300px)");
      else expect(stage.className).toContain("aspect-[16/7] min-h-[320px]");
    }
  });

  it("con ?ejemplo no llama a la API y todo va rotulado", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderAt("/tendencias?ejemplo");
    expect(await screen.findByTestId("example-tag")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    // El ejemplo trae también alerts.by_vendor y alerts.by_device_type (C-1): Q y P salen «ejemplo».
    for (const id of ["ondas", "anio", "ranking", "radar"]) {
      expect(document.querySelector(`[data-chart="${id}"]`)).toHaveAttribute("data-status", "example");
    }
    expect(screen.queryAllByTestId("pending-metric")).toHaveLength(0);
  });

  it("el fixture de ejemplo: ~10 % de días con A, y los desgloses suman funnel.alerted por nivel", () => {
    const rows = exampleTrendRows();
    const days = new Set(rows.map((r) => r.day));
    const withA = new Set(rows.filter((r) => r.metric === "funnel.alerted" && r.dimension === "A" && r.value > 0).map((r) => r.day));
    expect(withA.size / days.size).toBeGreaterThan(0.06);
    expect(withA.size / days.size).toBeLessThan(0.15);
    for (const metric of ["alerts.by_vendor", "alerts.by_device_type"]) {
      for (const lv of ["A", "B", "C"]) {
        const total = rows.filter((r) => r.metric === "funnel.alerted" && r.dimension === lv).reduce((n, r) => n + r.value, 0);
        const split = rows.filter((r) => r.metric === metric && r.dimension.startsWith(`${lv}:`)).reduce((n, r) => n + r.value, 0);
        expect(split).toBe(total);
      }
    }
  });
});

const mrow = (day: string, metric: string, dimension: string, value: number): MetricRow => ({ day, metric, dimension, value });

describe("T6 · el ranking no se rellena con la API sana", () => {
  const to = "2099-02-28";

  it("un solo fabricante: ranking real con ese fabricante, nada de demo", () => {
    const q = bumpOf([mrow(to, "alerts.by_vendor", "A:fortinet", 3)], to);
    expect(q.simulated).toBe(false);
    expect(q.vendors).toEqual(["fortinet"]);
    expect(q.total).toBe(3);
  });

  it("solo «unknown»: sin fabricantes, no simulado y las sin fabricante se cuentan", () => {
    const q = bumpOf([mrow(to, "alerts.by_vendor", "B:unknown", 5)], to);
    expect(q.simulated).toBe(false);
    expect(q.vendors).toEqual([]);
    expect(q.unattributed).toBe(5);
    expect(q.total).toBe(5);
  });

  it("más de seis: total = en el ranking + otros fabricantes + sin fabricante", () => {
    const rows = [..."abcdefgh"].map((v, i) => mrow(to, "alerts.by_vendor", `C:v${v}`, 10 - i)).concat([mrow(to, "alerts.by_vendor", "C:unknown", 4)]);
    const q = bumpOf(rows, to);
    expect(q.vendors).toHaveLength(6);
    expect(q.total).toBe(10 + 9 + 8 + 7 + 6 + 5 + 4 + 3 + 4);
    expect(q.hidden).toBe(4 + 3);
    expect(q.unattributed).toBe(4);
    expect(q.total).toBe(q.shown + q.hidden + q.unattributed);
  });

  it("sin ninguna fila alerts.by_vendor (la API no la publica), sigue rotulado como simulado", () => {
    expect(bumpOf([mrow(to, "funnel.alerted", "A", 1)], to).simulated).toBe(true);
  });

  it("la página dice cuántas evaluaciones con alerta hay en total, en el ranking, fuera y sin fabricante", async () => {
    const rows = [
      ...METRICS.rows,
      mrow("2099-02-28", "alerts.by_vendor", "A:Examplesoft", 1),
      mrow("2099-02-28", "alerts.by_vendor", "C:unknown", 2),
    ];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    render(
      <MemoryRouter initialEntries={["/tendencias"]}>
        <App />
      </MemoryRouter>,
    );
    const totals = await screen.findByTestId("ranking-totals");
    expect(screen.getByRole("figure", { name: VENDORS_TITLE })).toHaveAttribute("data-status", "real");
    expect(totals).toHaveTextContent(
      "De 3 evaluaciones con alerta de estas 8 semanas: 1 en el ranking, 0 de otros fabricantes fuera de los 6 primeros y 2 sin fabricante publicado.",
    );
  });
});

describe("N · el año solo con 90 días con dato", () => {
  const yearRows = (days: number): MetricRow[] =>
    Array.from({ length: days }, (_, i) => mrow(addDays("2099-02-28", -i), "funnel.alerted", "C", 1));
  const paint = async (rows: MetricRow[]) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    render(
      <MemoryRouter initialEntries={["/tendencias"]}>
        <App />
      </MemoryRouter>,
    );
    return screen.findByTestId("year-summary");
  };

  it("con 89 días no se dibuja el año y se dice cuántos hay", async () => {
    expect(YEAR_MIN_DAYS).toBe(90);
    const summary = await paint(yearRows(89));
    expect(summary).toHaveTextContent("Hay 89 días con dato: el gráfico del año sale a partir de 90.");
    expect(screen.queryByTestId("year-grid")).toBeNull();
  });

  it("con 90 días sí se dibuja", async () => {
    await paint(yearRows(90));
    expect(await screen.findByTestId("year-grid")).toBeInTheDocument();
    expect(screen.getByTestId("year-summary")).not.toHaveTextContent("sale a partir de 90");
  });
});
