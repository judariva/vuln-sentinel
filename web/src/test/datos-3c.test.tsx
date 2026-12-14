import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { buildModel } from "@/engine/adapter";
import { isTodayFlow, withWithdrawn, type TodayFlow } from "@/engine/contract";
import { Clock24 } from "@/charts/Clock24";
import { cnt as funnelCnt, funnelKey } from "@/charts/FunnelK";
import { dayFromFlow, riverFates } from "@/lib/day";
import { topItems } from "@/lib/live";
import { clockFrom, funnelFromFlow } from "@/lib/liveCharts";
import { pulseFromFlow } from "@/lib/pulse";
import { flowLevels, withdrawnOfFlow } from "@/lib/today";
import { flowGraph } from "@/lib/trendCharts";
import { sankeyFromFlow } from "@/lib/trends";
import { CHANGES, DAY, LATEST, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-3C: fail-closed con today-flow 1.2.0 recortado o mal formado. Todo ficticio (CVE-2099-*).
 * Un `describe` por punto del brief; cada uno con su mutante.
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

/**
 * Lista recortada: una C del día que no sale en `cves` (`complete: false`). Los recuentos siguen
 * cuadrando (el contrato los acepta): ingested, candidates, `discard_counts` y `device_type_counts`.
 */
function truncated(d: TodayFlow): TodayFlow {
  d.complete = false;
  d.counts.C += 1;
  d.counts.ingested += 1;
  d.counts.candidates += 1;
  d.discard_counts!.alerted! += 1;
  d.device_type_counts!.unknown! += 1;
  return d;
}

describe("1 · 1.2.0 recortado: las cifras del documento son un máximo, nunca exactas", () => {
  it("dayFromFlow: resta la retirada que ve y marca `atMost`", () => {
    const day = dayFromFlow(truncated(flow12([B_ID])));
    expect(day.atMost).toBe(true);
    expect(day.byLevel).toEqual({ A: 1, B: 0, C: 1 });
    expect(day.alerted).toBe(2);
    expect(day.withdrawn).toBe(1);
    expect(flowLevels(truncated(flow12([B_ID])))).toEqual({ counts: { A: 1, B: 0, C: 1, none: 2 }, withdrawn: 1, exact: false });
  });

  it("mutante: 1.2.0 entero, cifras exactas", () => {
    expect(dayFromFlow(flow12([B_ID])).atMost).toBe(false);
    expect(flowLevels(flow12([B_ID])).exact).toBe(true);
  });

  it("mutante: 1.1.0 recortado, como hasta ahora (ADR-0029): ni cota ni resta", () => {
    const day = dayFromFlow(truncated(structuredClone(flow11) as unknown as TodayFlow));
    expect(day.atMost).toBe(false);
    expect(day.byLevel).toEqual({ A: 1, B: 1, C: 1 });
  });

  it("Inicio: aviso y «como mucho» en el título y en las cifras de hoy", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/");
    expect(await screen.findByTestId("home-atmost")).toHaveTextContent("pueden incluir CVE retiradas");
    expect(await screen.findByRole("heading", { name: "Como mucho 2 alertas con novedad hoy, por urgencia" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText(/Hoy, alertas con novedad hoy:/)).toHaveTextContent("Hoy, alertas con novedad hoy: como mucho 2: como mucho 1 A, 0 B y como mucho 1 C."),
    );
  });

  it("mutante: Inicio con 1.2.0 entero, sin aviso ni «como mucho»", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/");
    await waitFor(() => expect(screen.getByText(/Hoy, alertas con novedad hoy:/)).toHaveTextContent("Hoy, alertas con novedad hoy: 1: 1 A, 0 B y 0 C."));
    expect(screen.queryByTestId("home-atmost")).toBeNull();
  });

  it("Hoy: el título dice «Como mucho» y el aviso sale", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/hoy");
    expect(await screen.findByRole("heading", { name: "Como mucho 2 alertas con novedad hoy, ordenadas por urgencia" })).toBeInTheDocument();
    expect(screen.getByTestId("today-atmost")).toHaveTextContent("son un máximo y pueden incluir CVE retiradas");
  });

  it("mutante: Hoy con 1.2.0 entero, cifra exacta y sin aviso", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/hoy");
    expect(await screen.findByRole("heading", { name: "Una alerta con novedad hoy" })).toBeInTheDocument();
    expect(screen.queryByTestId("today-atmost")).toBeNull();
  });

  it("«Decisiones»: A, B y C como máximo; «sin alerta» y retiradas como mínimo", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).toHaveAttribute("data-at-most", "true");
    expect([...levels.querySelectorAll("b")].map((b) => b.textContent)).toEqual(["como mucho 1", "0", "como mucho 1", "al menos 2"]);
    expect(levels).toHaveTextContent("al menos 1 retirada");
    expect(document.getElementById("bay-dec")).toHaveTextContent("como mucho 2 alertas con novedad hoy");
    expect(screen.getByTestId("bay-dec-atmost")).toBeInTheDocument();
  });

  it("mutante: «Decisiones» con 1.2.0 entero, cifras exactas", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/en-vivo");
    const levels = await screen.findByTestId("bay-levels");
    expect(levels).not.toHaveAttribute("data-at-most");
    expect([...levels.querySelectorAll("b")].map((b) => b.textContent)).toEqual(["1", "0", "0", "2"]);
    expect(screen.queryByTestId("bay-dec-atmost")).toBeNull();
  });
});

describe("1b · 1.2.0 recortado: el resto de cifras de alertas de Inicio, Hoy y En vivo (revisión)", () => {
  it("Inicio: embudo sin cifras de alertas, río y firma con «como mucho», nota de descartadas", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/");
    await waitFor(() => expect(screen.getByTestId("river-summary")).toHaveTextContent("A como mucho 1 · B 0 · C como mucho 1"));
    const kpis = await screen.findByTestId("kpis");
    expect(within(kpis).getByText("Descartados con motivo").closest(".vs-kpi")!.querySelector("em")).toHaveTextContent("un mínimo: la lista del documento del día va recortada");
    expect(await screen.findByRole("link", { name: "Ver las alertas con novedad hoy (como mucho 2)" })).toBeInTheDocument();
  });

  it("Inicio: embudo «Sin datos» en las etapas de alertas; gravedad, firma, descartadas y río con su cota", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    await waitFor(() => expect(funnel).toHaveTextContent(/Sin datos\s*con alerta: A, B o C/));
    expect(funnel).toHaveTextContent(/Sin datos\s*con explotación conocida \(A\)/);
    expect(screen.getByText(/alertas con nota y EPSS/)).toHaveTextContent("de como mucho 2 alertas con nota y EPSS");
    expect(screen.getByText(/alertas con novedad hoy: como mucho 2\)/)).toBeInTheDocument();
    const kpis = screen.getByTestId("kpis");
    expect(within(kpis).getByText("Descartados con motivo").closest(".vs-kpi")!).toHaveTextContent("al menos 2");
    const river = screen.getByTestId("river");
    expect(river.querySelector('[data-cnt="A"]')).toHaveTextContent("como mucho 1");
    expect(river.querySelector('[data-cnt="B"]')).toHaveTextContent(/^0$/);
    expect(river.querySelector('[data-cnt="d1"]')).toHaveTextContent("al menos");
  });

  it("mutante: Inicio con 1.2.0 entero, embudo con cifras y firma exacta", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    await waitFor(() => expect(funnel).not.toHaveTextContent("Sin datos"));
    expect(screen.getByText(/alertas con novedad hoy: 1\)/)).toBeInTheDocument();
    expect(screen.getByTestId("river").querySelector('[data-cnt="A"]')).toHaveTextContent(/^1$/);
  });

  it("mutante: Inicio con 1.2.0 entero, río con cifras exactas y enlace sin cota", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/");
    await waitFor(() => expect(screen.getByTestId("river-summary")).toHaveTextContent("A 1 · B 0 · C 0"));
    expect(screen.getByTestId("river-summary")).not.toHaveTextContent("como mucho");
  });

  it("Hoy: el radar dice «como mucho» y no afirma «n de las total»", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/hoy");
    const ratio = await screen.findByTestId("radar-ratio");
    expect(ratio).toHaveAttribute("data-at-most", "true");
    expect(ratio).toHaveTextContent("como mucho 2");
    expect(screen.queryByText(/El documento lista/)).toBeNull();
  });

  it("mutante: Hoy con 1.2.0 entero, radar exacto", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/hoy");
    const ratio = await screen.findByTestId("radar-ratio");
    expect(ratio).not.toHaveAttribute("data-at-most");
    expect(ratio).not.toHaveTextContent("como mucho");
  });

  it("En vivo: embudo y pulso marcan la cota; con 1.2.0 entero, no (mutante)", () => {
    expect(funnelFromFlow(truncated(flow12([B_ID]))).atMost).toBe(true);
    expect(funnelFromFlow(flow12([B_ID])).atMost).toBeUndefined();
    const d = truncated(flow12([B_ID]));
    expect(clockFrom(pulseFromFlow(d), d).atMost).toBe(true);
    expect(clockFrom(pulseFromFlow(flow12([B_ID])), flow12([B_ID])).atMost).toBe(false);
  });

  it("En vivo: la tabla del embudo dice «como mucho» salvo en la entrada", async () => {
    stub({ "/v1/today/flow.json": truncated(flow12([B_ID])) });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("funnel-atmost")).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: /Recuento por etapa del embudo del día/, hidden: true });
    const details = table.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(table.querySelectorAll("tbody tr").length).toBeGreaterThan(1));
    const rows = [...table.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows[0]).not.toContain("como mucho");
    expect(rows.slice(1).some((r) => r.includes("como mucho"))).toBe(true);
  });
});

describe("rótulos de los gráficos con la lista recortada (revisión de cobertura, ronda 3)", () => {
  it("Clock24: «como mucho» delante de A, B y C; con 1.2.0 entero, no (mutante)", () => {
    const d = truncated(flow12([B_ID]));
    const { container, unmount } = render(<Clock24 data={clockFrom(pulseFromFlow(d), d)} />);
    const span = container.querySelector("[data-at-most]");
    // VS-DATA-3D: la cota va en cada nivel con cifra; antes, un solo «como mucho» delante de los tres.
    expect(span).toHaveTextContent(/^como mucho 1 A · 0 B · como mucho 1 C$/);
    unmount();
    const e = flow12([B_ID]);
    const exact = render(<Clock24 data={clockFrom(pulseFromFlow(e), e)} />);
    expect(exact.container.querySelector("[data-at-most]")).toBeNull();
    expect(exact.container).toHaveTextContent("1 A · 0 B · 0 C");
  });

  it("FunnelK: etapas tras la entrada y salidas con «como mucho»; la entrada y el 0, exactos", () => {
    const k = funnelFromFlow(truncated(flow12([B_ID])));
    expect(funnelCnt(k, k.stages[0].n, false, true)).toBe(String(k.stages[0].n));
    expect(funnelCnt(k, k.stages[3].n)).toBe(`como mucho ${k.stages[3].n}`);
    expect(funnelCnt(k, k.out.A)).toBe("como mucho 1");
    expect(funnelCnt(k, 0)).toBe("0");
  });

  it("mutante: FunnelK con 1.2.0 entero, cifras exactas", () => {
    const k = funnelFromFlow(flow12([B_ID]));
    expect(funnelCnt(k, k.out.A)).toBe("1");
  });

  it("FunnelK: la clave de la escena cambia con `atMost` (si no, los rótulos no se rehacen)", () => {
    const k = funnelFromFlow(truncated(flow12([B_ID])));
    expect(funnelKey(k)).not.toBe(funnelKey({ ...k, atMost: undefined }));
  });

  it("río: C con «como mucho», «no llegan a C» sin cota y «descartadas en la limpieza» como mínimo exacto", async () => {
    const d = truncated(flow12([B_ID]));
    stub({ "/v1/today/flow.json": d });
    renderAt("/");
    const river = await screen.findByTestId("river");
    const fates = riverFates(dayFromFlow(d), { eligible: d.counts.eligible });
    await waitFor(() => expect(river.querySelector('[data-cnt="C"]')).toHaveTextContent("como mucho 1"));
    expect(river.querySelector('[data-cnt="d2"]')).toHaveTextContent(new RegExp(`^${fates.d2}$`));
    expect(river.querySelector('[data-cnt="d1"]')).toHaveTextContent(new RegExp(`^al menos ${fates.d1}$`));
  });
});

describe("puerta: casos límite (revisión de cobertura)", () => {
  it("1.2.0 con una CVE con nivel sin el campo: no es exacto", () => {
    const d = flow12();
    delete d.cves[0].withdrawn;
    expect(withdrawnOfFlow(d)!.exact).toBe(false);
  });

  it("un id repetido no cuenta dos veces", () => {
    // VS-DATA-3D: con `counts.B` 2, el tope de `Math.min` ya no tapa una doble cuenta.
    const d = flow12([B_ID]);
    d.counts.B = 2;
    d.cves.push(structuredClone(d.cves.find((c) => c.id === B_ID)!));
    const w = withdrawnOfFlow(d)!;
    expect(w.byLevel.B).toBe(1);
    expect(w.total).toBe(1);
  });

  it("`discard_counts.alerted` menor que las retiradas: sin desglose, nada negativo", () => {
    const d = flow12([A_ID, B_ID]);
    d.discard_counts!.alerted = 1;
    d.discard_counts!.other = (d.discard_counts!.other ?? 0) + 1;
    expect(dayFromFlow(d).discards).toBeNull();
    expect(funnelFromFlow(d).stages.every((s) => s.n >= 0)).toBe(true);
  });

  it("`withWithdrawn` por versión", () => {
    expect(["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.10.0", "2.0.0"].map(withWithdrawn)).toEqual([false, false, true, true, true, false]);
  });
});

describe("2 · una sola puerta: pulso, «Lo que importa hoy», Sankey y grafo cuadran con los totales", () => {
  /** Un 1.1.0 que trae `withdrawn: true` en la B: el 1.1.0 no lo define, la puerta no lo mira. */
  function stray(): TodayFlow {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    d.cves.find((c) => c.id === B_ID)!.withdrawn = true;
    return d;
  }

  it("1.1.0 con el campo suelto: la B cuenta en todo, como en los totales", () => {
    const d = stray();
    expect(flowLevels(d).counts.B).toBe(1);
    const p = pulseFromFlow(d);
    expect(p.levels.B).toBe(1);
    expect(p.hours.flatMap((h) => h.alerts.map((a) => a.id))).toContain(B_ID);
    const m = buildModel({ status: "ok", doc: d, example: false }, { status: "error" });
    expect(topItems(m, null, d).map((x) => x.id)).toContain(B_ID);
    expect(sankeyFromFlow(d).levels.find((l) => l.key === "B")!.value).toBe(1);
    expect(flowGraph(d).links.filter((l) => l.to === "l:B").reduce((s, l) => s + l.value, 0)).toBe(1);
  });

  it("1.2.0 recortado: la retirada que se ve sale de todo a la vez, como en `flowLevels`", () => {
    const d = truncated(flow12([B_ID]));
    expect(flowLevels(d).counts.B).toBe(0);
    expect(pulseFromFlow(d).hours.flatMap((h) => h.alerts.map((a) => a.id))).not.toContain(B_ID);
    const m = buildModel({ status: "ok", doc: d, example: false }, { status: "error" });
    expect(topItems(m, null, d).map((x) => x.id)).not.toContain(B_ID);
    expect(sankeyFromFlow(d).levels.find((l) => l.key === "B")!.value).toBe(0);
    expect(flowGraph(d).links.filter((l) => l.to === "l:B").reduce((s, l) => s + l.value, 0)).toBe(0);
  });

  it("mutante: 1.2.0 con la B retirada, fuera de todo a la vez", () => {
    const d = flow12([B_ID]);
    expect(flowLevels(d).counts.B).toBe(0);
    const p = pulseFromFlow(d);
    expect(p.hours.flatMap((h) => h.alerts.map((a) => a.id))).not.toContain(B_ID);
    const m = buildModel({ status: "ok", doc: d, example: false }, { status: "error" });
    expect(topItems(m, null, d).map((x) => x.id)).not.toContain(B_ID);
    expect(sankeyFromFlow(d).levels.find((l) => l.key === "B")!.value).toBe(0);
    expect(flowGraph(d).links.filter((l) => l.to === "l:B").reduce((s, l) => s + l.value, 0)).toBe(0);
  });
});

describe("3 · contrato: con 1.2.0, `cves[].withdrawn` es obligatorio y booleano", () => {
  it("1.2.0 sin el campo en una CVE: el documento no vale", () => {
    const d = flow12();
    delete d.cves[0].withdrawn;
    expect(isTodayFlow(d)).toBe(false);
  });

  it("1.2.0 con el campo no booleano: el documento no vale", () => {
    const d = flow12() as unknown as { cves: Record<string, unknown>[] };
    d.cves[2].withdrawn = "no";
    expect(isTodayFlow(d)).toBe(false);
  });

  it("mutante: 1.2.0 con booleanos, válido; 1.1.0 sin el campo, válido", () => {
    expect(isTodayFlow(flow12([B_ID]))).toBe(true);
    expect(isTodayFlow(flow11)).toBe(true);
  });

  it("En vivo con un 1.2.0 sin el campo: no pinta sus cifras como si fueran del documento", async () => {
    const d = flow12();
    delete d.cves[1].withdrawn;
    stub({ "/v1/today/flow.json": d, "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    // Sin documento válido, «Decisiones» sale del feed completo y lo dice.
    expect(screen.getByTestId("bay-dec-note")).toHaveTextContent("Niveles del feed completo.");
  });

  it("mutante: En vivo con un 1.2.0 válido, «Decisiones» sale del documento", async () => {
    stub({ "/v1/today/flow.json": flow12(), "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    expect(screen.getByTestId("bay-dec-note")).toHaveTextContent("Toda CVE entra en el feed; solo A, B y C avisan.");
  });
});

describe("4 · coherencia por nivel: ninguna cifra sale negativa ni exacta sin serlo", () => {
  it("dos A listadas con `counts.A` 1 (y la B sin listar): no es exacto", () => {
    const d = flow12([B_ID]);
    d.cves.find((c) => c.id === B_ID)!.level_final = "A";
    const w = withdrawnOfFlow(d)!;
    expect(w.exact).toBe(false);
    expect(w.byLevel).toEqual({ A: 1, B: 0, C: 0 });
  });

  it("una A retirada con `counts.A` 0: A sale 0, no −1", () => {
    const d = flow12([A_ID]);
    d.counts.A = 0;
    d.counts.B = 2;
    const levels = flowLevels(d).counts;
    expect(levels.A).toBe(0);
    expect(Object.values(levels).every((n) => n >= 0)).toBe(true);
    expect(withdrawnOfFlow(d)!.exact).toBe(false);
    expect(dayFromFlow(d).byLevel.A).toBe(0);
  });

  it("mutante: cada nivel cuadra, exacto", () => {
    expect(withdrawnOfFlow(flow12([A_ID]))).toMatchObject({ exact: true, byLevel: { A: 1, B: 0, C: 0 } });
  });
});

describe("5 · Inicio con el feed de alertas cortado: «Sin datos», nunca «al menos 0»", () => {
  const CUT = { ...CHANGES, has_more: true, next: `${DAY}T13:05:00Z,VS-CVE-2099-1004` };
  const routes = (alerts: typeof CHANGES) => ({ "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": alerts, "/v1/feed/alerts/latest.json": LATEST });
  const note = (kpis: HTMLElement, label: string) => within(kpis).getByText(label).closest(".vs-kpi")!.querySelector("em");

  it("nivel B sin ninguna: la nota dice «Sin datos»", async () => {
    stub(routes(CUT));
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    await waitFor(() => expect(note(kpis, "Nivel B hoy")).toHaveTextContent(/^Sin datos$/));
    expect(kpis).not.toHaveTextContent("al menos 0");
  });

  it("mutante: con el feed entero, «0 en 1 día»", async () => {
    stub(routes(CHANGES));
    renderAt("/");
    const kpis = await screen.findByTestId("kpis");
    await waitFor(() => expect(note(kpis, "Nivel B hoy")).toHaveTextContent(/^0 en 1 día$/));
  });
});

describe("6 · la puerta decide por `schema_version`, no por la presencia del campo", () => {
  /** 1.1.0 sin ninguna CVE con nivel: antes daba «0 retiradas». */
  function noLevels(): TodayFlow {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    d.cves = d.cves.filter((c) => c.level_final === "none");
    d.counts = { ...d.counts, A: 0, B: 0, C: 0, candidates: 0, none: 3 };
    return d;
  }

  it("1.1.0 sin CVE con nivel: no se sabe nada de retiradas", () => {
    expect(withdrawnOfFlow(noLevels())).toBeNull();
    expect(flowLevels(noLevels()).withdrawn).toBeNull();
    expect(dayFromFlow(noLevels()).withdrawn).toBeNull();
  });

  it("mutante: 1.2.0 sin CVE con nivel, «0 retiradas» es un dato", () => {
    const d = noLevels();
    d.schema_version = "1.2.0";
    for (const c of d.cves) c.withdrawn = false;
    expect(withdrawnOfFlow(d)).toMatchObject({ total: 0, exact: true });
    expect(dayFromFlow(d).withdrawn).toBe(0);
  });
});
