import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { isTodayFlow, withWithdrawn, type TodayFlow } from "@/engine/contract";
import { Clock24 } from "@/charts/Clock24";
import { funnelKey } from "@/charts/FunnelK";
import { fTabs } from "@/hoy/data";
import { dayFromFlow, funnelSteps, riverBounds, riverFates, seriesAvg } from "@/lib/day";
import { clockFrom, funnelFromFlow } from "@/lib/liveCharts";
import { pulseFromFlow } from "@/lib/pulse";
import { withdrawnOfFlow } from "@/lib/today";
import { ingestedText } from "@/pages/Live";
import { realSeries } from "@/pages/Home";
import { fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-3D: restos de fail-closed con today-flow 1.2.0 recortado o mal formado. Todo ficticio
 * (CVE-2099-*). Un `describe` por punto del brief; cada uno con su mutante.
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

const A_ID = "VS-CVE-2099-0100";
const B_ID = "VS-CVE-2099-0101";

/** El 1.1.0 del contrato pasado a 1.2.0, con `withdrawn` en cada CVE y `gone` retiradas. */
function flow12(gone: string[] = []): TodayFlow {
  const d = structuredClone(flow11) as unknown as TodayFlow;
  d.schema_version = "1.2.0";
  for (const c of d.cves) c.withdrawn = gone.includes(c.id);
  return d;
}

/** Lista recortada: una C del día que no sale en `cves` (`complete: false`); los recuentos cuadran. */
function truncated(d: TodayFlow): TodayFlow {
  d.complete = false;
  d.counts.C += 1;
  d.counts.ingested += 1;
  d.counts.candidates += 1;
  d.discard_counts!.alerted! += 1;
  d.device_type_counts!.unknown! += 1;
  return d;
}

const texts = (el: Element, sel: string) => [...el.querySelectorAll(sel)].map((b) => b.textContent);

describe("1 · embudo de Inicio: «Limpias» y «Expuestas» son un máximo, como en En vivo", () => {
  it("funnelSteps marca las etapas tras la entrada; la entrada, exacta", () => {
    const d = truncated(flow12([B_ID]));
    const steps = funnelSteps(dayFromFlow(d), null);
    expect(steps.map((s) => s.atMost === true)).toEqual([false, true, true, true, true]);
    // Cuadra con En vivo: mismas cifras y las dos con cota.
    const k = funnelFromFlow(d);
    expect(k.atMost).toBe(true);
    expect([steps[1].n, steps[2].n]).toEqual([k.stages[1].n, k.stages[2].n]);
  });

  it("Inicio pinta «como mucho» en «Limpias» y «Expuestas»", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    await waitFor(() => expect(texts(funnel, "b")).toEqual(["4", "como mucho 2", "como mucho 2", "Sin datos", "Sin datos"]));
  });

  it("mutante: con 1.2.0 entero, ninguna cota", async () => {
    expect(funnelSteps(dayFromFlow(flow12([B_ID])), null).some((s) => s.atMost)).toBe(false);
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    await waitFor(() => expect(texts(funnel, "b")).toEqual(["3", "1", "1", "1", "1"]));
  });
});

describe("2 · serie de 30 días: la columna de hoy con `atMost` se marca y no entra en la media", () => {
  const metrics = { from: "2099-01-14", to: "2099-01-14", rows: [{ day: "2099-01-14", metric: "funnel.alerted", dimension: "A", value: 3 }] };

  it("realSeries marca la columna de hoy y seriesAvg la deja fuera", () => {
    const cols = realSeries(metrics.rows, dayFromFlow(truncated(flow12([B_ID])))).cols;
    expect(cols.at(-1)).toMatchObject({ A: 1, B: 0, C: 1, atMost: true });
    expect(seriesAvg(cols)).toEqual({ avg: 3, n: 1 });
    expect(seriesAvg(cols.slice(-1))).toBeNull();
  });

  it("mutante: con 1.2.0 entero, hoy entra en la media", () => {
    const cols = realSeries(metrics.rows, dayFromFlow(flow12([B_ID]))).cols;
    expect(cols.at(-1)!.atMost).toBeUndefined();
    expect(seriesAvg(cols)).toEqual({ avg: 2, n: 2 });
  });

  it("Inicio: la media dice que no cuenta hoy y la columna lleva la marca", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])), "/v1/metrics/daily.json": metrics });
    renderAt("/");
    await screen.findByTestId("series-start");
    const chart = document.querySelector('[data-chart="dias"]')!;
    expect(chart).toHaveAttribute("data-today-at-most", "true");
    // Espera a las métricas: hasta que llegan, la serie es solo hoy.
    await waitFor(() =>
      expect(chart.parentElement).toHaveTextContent(
        "1 día con dato: media de 3,0 evaluaciones con alerta al día, sin contar hoy. Hoy, alertas con novedad hoy: como mucho 2: como mucho 1 A, 0 B y como mucho 1 C.",
      ),
    );
  });

  it("sin días anteriores: no hay media y hoy sale como máximo (revisión)", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/");
    await screen.findByTestId("series-start");
    const chart = document.querySelector('[data-chart="dias"]')!;
    expect(chart.parentElement).toHaveTextContent(
      "Sin datos de días anteriores. Hoy, alertas con novedad hoy: como mucho 2: como mucho 1 A, 0 B y como mucho 1 C.",
    );
    expect(chart.parentElement).not.toHaveTextContent("media de");
  });

  it("mutante: Inicio con 1.2.0 entero, media con hoy y sin marca", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]), "/v1/metrics/daily.json": metrics });
    renderAt("/");
    await screen.findByTestId("series-start");
    const chart = document.querySelector('[data-chart="dias"]')!;
    await waitFor(() => expect(chart.parentElement).toHaveTextContent("2 días con dato: media de 2,0 al día"));
    expect(chart).not.toHaveAttribute("data-today-at-most");
  });
});

describe("3 y 4 · ids repetidos: no cuentan dos veces ni tapan una que falta", () => {
  it("una B retirada repetida, con `counts.B` 2: cuenta una y no es exacto", () => {
    const d = flow12([B_ID]);
    d.counts.B = 2;
    d.cves.push(structuredClone(d.cves.find((c) => c.id === B_ID)!));
    const w = withdrawnOfFlow(d)!;
    expect(w.byLevel.B).toBe(1);
    expect(w.ids.size).toBe(1);
    expect(w.exact).toBe(false);
  });

  it("dos filas de la misma A con `counts.A` 2: la otra A puede estar retirada, no es exacto", () => {
    const d = flow12();
    d.counts.A = 2;
    d.cves.push(structuredClone(d.cves.find((c) => c.id === A_ID)!));
    expect(withdrawnOfFlow(d)!.exact).toBe(false);
    expect(dayFromFlow(d).atMost).toBe(true);
  });

  it("una fila repetida que no coincide (nivel o `withdrawn` distinto): no es exacto", () => {
    const d = flow12();
    const dup = structuredClone(d.cves.find((c) => c.id === B_ID)!);
    dup.withdrawn = true;
    d.cves.push(dup);
    expect(withdrawnOfFlow(d)!.exact).toBe(false);
  });

  it("una fila repetida con otro nivel: no es exacto (revisión)", () => {
    const d = flow12();
    const dup = structuredClone(d.cves.find((c) => c.id === B_ID)!);
    dup.level_final = "C";
    d.cves.push(dup);
    expect(withdrawnOfFlow(d)!.exact).toBe(false);
  });

  it("mutante: sin repetidos, exacto", () => {
    expect(withdrawnOfFlow(flow12([B_ID]))!.exact).toBe(true);
  });
});

describe("5 · versión: solo `1.<menor>.<parche>`", () => {
  it.each(["1.2", "1.foo", "1.2.0-rc", "1.2.0.1", "1..0", " 1.2.0"])("«%s» no vale", (v) => {
    const d = flow12() as unknown as { schema_version: string };
    d.schema_version = v;
    expect(isTodayFlow(d)).toBe(false);
    expect(withWithdrawn(v)).toBe(false);
  });

  it("mutante: 1.1.0, 1.2.0 y 1.10.0 valen", () => {
    expect(isTodayFlow(flow11)).toBe(true);
    expect(isTodayFlow(flow12())).toBe(true);
    const d = flow12();
    d.schema_version = "1.10.0";
    expect(isTodayFlow(d)).toBe(true);
  });
});

describe("6 · En vivo, «CVE hoy»: con documento, `counts.ingested` es del día entero", () => {
  it("1.2.0 recortado: la cifra sale exacta, sin «al menos»", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/en-vivo");
    const bay = await screen.findByTestId("bay-ingested");
    await waitFor(() => expect(bay).toHaveTextContent(/^4/));
    expect(bay).not.toHaveTextContent("al menos");
  });

  it("sin documento y el feed a medias: «al menos n»; un mínimo de 0 es «Sin datos»", () => {
    expect(ingestedText(5, false)).toBe("al menos 5");
    expect(ingestedText(0, false)).toBe("Sin datos");
    expect(ingestedText(null, false)).toBe("—");
  });

  it("mutante: completo, la cifra tal cual (también 0)", () => {
    expect(ingestedText(5, true)).toBe("5");
    expect(ingestedText(0, true)).toBe("0");
    // Con separador de miles, como el embudo de la misma pantalla (revisión).
    expect(ingestedText(12345, true)).toBe("12.345");
    expect(ingestedText(12345, false)).toBe("al menos 12.345");
  });
});

describe("7 · Hoy, pestaña «motivo»: «Retirada» es un mínimo y «Alerta», un máximo", () => {
  it("fTabs marca las dos barras con la lista recortada", () => {
    const bars = fTabs(dayFromFlow(truncated(flow12([B_ID])))).motivo!;
    const by = Object.fromEntries(bars.map((b) => [b.label, b.bound]));
    expect(by["Retirada"]).toBe("min");
    expect(by["Alerta"]).toBe("max");
    expect(bars.filter((b) => b.bound).length).toBe(2);
  });

  it("Hoy pinta «al menos» y «como mucho» en esas barras", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/hoy");
    const panel = await screen.findByRole("tabpanel");
    await waitFor(() => expect(panel.querySelector('[data-bound="min"]')).toHaveTextContent(/^Retirada\s*al menos 25,0 %/));
    expect(panel.querySelector('[data-bound="max"]')).toHaveTextContent(/^Alerta\s*como mucho 50,0 %/);
    // El recuento del lector de pantalla lleva la misma cota (revisión).
    expect(panel.querySelector('[data-bound="min"] .sr-only')).toHaveTextContent("(al menos 1 CVE)");
    expect(panel.querySelector('[data-bound="max"] .sr-only')).toHaveTextContent("(como mucho 2 CVE)");
  });

  it("el aviso sale aunque el máximo de alertas sea 0", async () => {
    // Las dos alertas listadas, retiradas; una A más listada con `counts.A` 1: el nivel A no cuadra.
    const d = flow12([A_ID, B_ID]);
    const extra = structuredClone(d.cves.find((c) => c.id === A_ID)!);
    extra.id = "VS-CVE-2099-0199";
    d.cves.push(extra);
    expect(dayFromFlow(d)).toMatchObject({ alerted: 0, atMost: true });
    stub({ "/v1/today/flow.json": d });
    renderAt("/hoy");
    expect(await screen.findByTestId("today-atmost")).toBeInTheDocument();
  });

  it("mutante: con 1.2.0 entero, barras sin cota y sin aviso", async () => {
    expect(fTabs(dayFromFlow(flow12([B_ID]))).motivo!.some((b) => b.bound)).toBe(false);
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/hoy");
    const panel = await screen.findByRole("tabpanel");
    await waitFor(() => expect(panel.querySelector(".vs-bar")).not.toBeNull());
    expect(panel.querySelector("[data-bound]")).toBeNull();
    expect(screen.queryByTestId("today-atmost")).toBeNull();
  });
});

describe("8 · río sin `discard_counts`: «no llegan a C» es un mínimo", () => {
  /** Recortado y sin desglose por motivo, con una elegible más para que «no llegan a C» no sea 0. */
  function noDiscards(): TodayFlow {
    const d = truncated(flow12([B_ID]));
    delete d.discard_counts;
    d.counts.eligible += 1;
    return d;
  }

  it("riverBounds: A, B y C como mucho; d2 al menos; d1 exacto", () => {
    const day = dayFromFlow(noDiscards());
    expect(riverFates(day, { eligible: 3 })).toMatchObject({ d1: 1, d2: 1 });
    expect(riverBounds(day)).toEqual({ A: "max", B: "max", C: "max", d2: "min" });
  });

  it("con desglose: d1 al menos y d2 exacto (lo que sale de A, B y C entra en d1)", () => {
    expect(riverBounds(dayFromFlow(truncated(flow12([B_ID]))))).toEqual({ A: "max", B: "max", C: "max", d1: "min" });
  });

  it("Inicio pinta «al menos» en «no llegan a C»", async () => {
    stub({ "/v1/today/flow.json": noDiscards() });
    renderAt("/");
    const river = await screen.findByTestId("river");
    await waitFor(() => expect(river.querySelector('[data-cnt="d2"]')).toHaveTextContent(/^al menos 1$/));
    expect(river.querySelector('[data-cnt="d1"]')).toHaveTextContent(/^1$/);
  });

  it("mutante: con 1.2.0 entero, sin cotas", () => {
    expect(riverBounds(dayFromFlow(flow12([B_ID])))).toEqual({});
  });

  it("embudo de Inicio sin desglose: «elegibles» y «candidatas» salen de `counts`, exactas (revisión)", async () => {
    stub({ "/v1/today/flow.json": noDiscards() });
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    // Antes: «elegibles» = total (4) y «candidatas» = alerted («como mucho 2»).
    await waitFor(() => expect(texts(funnel, "b")).toEqual(["4", "3", "2", "Sin datos", "Sin datos"]));
  });
});

describe("9 · radar de Hoy: «En color…» dice «como mucho»", () => {
  it("1.2.0 recortado", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/hoy");
    const radar = await screen.findByTestId("radar");
    expect(within(radar).getByText(/En color/)).toHaveTextContent("En color, las que tienen alerta (A, B o C): como mucho 2.");
  });

  it("mutante: con 1.2.0 entero, la frase de siempre", async () => {
    stub({ "/v1/today/flow.json": flow12() });
    renderAt("/hoy");
    const radar = await screen.findByTestId("radar");
    expect(within(radar).getByText(/En color/)).toHaveTextContent("En color, las 2 que tienen alerta (A, B o C).");
  });
});

describe("10 · Clock24: la cota se lee en cada nivel", () => {
  it("«como mucho» delante de cada nivel con cifra; el 0, exacto", () => {
    const d = truncated(flow12([B_ID]));
    const { container } = render(<Clock24 data={clockFrom(pulseFromFlow(d), d)} />);
    expect(container.querySelector("[data-at-most]")).toHaveTextContent(/^como mucho 1 A · 0 B · como mucho 1 C$/);
  });

  it("mutante: con 1.2.0 entero, sin cota", () => {
    const e = flow12([B_ID]);
    const { container } = render(<Clock24 data={clockFrom(pulseFromFlow(e), e)} />);
    expect(container.querySelector("[data-at-most]")).toBeNull();
    expect(container).toHaveTextContent("1 A · 0 B · 0 C");
  });
});

describe("11 · menores", () => {
  it("funnelKey cambia con `simulatedStages` (el rótulo «simulado» cambia)", () => {
    const k = funnelFromFlow(flow12());
    expect(funnelKey(k)).not.toBe(funnelKey({ ...k, simulatedStages: [1, 2] }));
  });
});
