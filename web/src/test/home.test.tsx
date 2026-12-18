import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { dayFromFlow } from "@/lib/day";
import { CHANGES, LATEST, METRICS, RECORD, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * Portada (VS-FRONT-5, tramo 2). En jsdom no hay canvas ni WebGL: se prueba lo que es HTML (las
 * cifras, los rótulos «simulado», las tarjetas y las tablas de datos), que es lo que leen los
 * lectores de pantalla.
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

const doc = flow11 as unknown as TodayFlow;

afterEach(() => vi.unstubAllGlobals());

function kpiOf(label: RegExp): HTMLElement {
  const el = [...screen.getByTestId("kpis").querySelectorAll(".vs-kpi")].find((k) => label.test(k.querySelector("small")?.textContent ?? ""));
  if (!el) throw new Error(`sin KPI ${label}`);
  return el as HTMLElement;
}

/** El 1.1.0 pasado a 1.2.0, con `withdrawn` en cada CVE y `gone` retiradas. */
function flow12(gone: string[] = []): TodayFlow {
  const d = structuredClone(doc) as TodayFlow;
  d.schema_version = "1.2.0";
  for (const c of d.cves) c.withdrawn = gone.includes(c.id);
  return d;
}

describe("portada", () => {
  it("sin documento del día: las tarjetas son las alertas reales del feed y el recuento dice «Sin datos» (UI-VS-P2: 7, I4)", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST, "/v1/vulns/VS-CVE-2099-1001.json": RECORD }, calls)),
    );
    renderAt("/");
    expect(await screen.findByTestId("flow-missing")).toHaveTextContent("Las alertas salen del feed de alertas firmado");
    const cards = await screen.findByTestId("alert-cards");
    expect(cards).toHaveAttribute("data-source", "feed");
    for (const id of ["VS-CVE-2099-1001", "VS-CVE-2099-1004"]) {
      expect(within(cards).getByRole("link", { name: new RegExp(`ficha de ${id}`) })).toHaveAttribute("href", `/alertas/${id}`);
    }
    expect(screen.getByRole("heading", { level: 4, name: /Dos alertas con novedad hoy, por urgencia/ })).toBeInTheDocument();
    // Ninguna cifra ni rótulo de demo: ni «simulado», ni 1.180, ni fuentes inventadas.
    expect(document.body.textContent).not.toMatch(/simulad|1\.180|fabricante \d|Base pública/i);
    expect(document.querySelector('[data-status="simulated"]')).toBeNull();
    expect(kpiOf(/CVE revisadas hoy/)).toHaveTextContent("Sin datos");
    expect(kpiOf(/Fuentes respondiendo/)).toHaveTextContent("Sin datos");
    const steps = within(screen.getByTestId("funnel-steps")).getAllByText("Sin datos");
    expect(steps).toHaveLength(5);
    // Las cifras de alertas son las del feed: 1001 en A y 1004 en C.
    expect(kpiOf(/Nivel A/)).toHaveTextContent("1");
    for (const u of calls) expect(u).toMatch(/\/v1\/(today\/flow|feed\/alerts\/|vulns\/)|\/\.well-known\/vuln-sentinel\/keys\.json/);
  });

  it("sin documento del día y sin feed: ni tarjetas ni «ninguna alerta» (fail-closed)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/");
    expect(await screen.findByTestId("feed-error")).toHaveTextContent("no sabemos qué alertas hay hoy");
    expect(screen.queryByTestId("alert-cards")).not.toBeInTheDocument();
    expect(screen.queryByText(/Ninguna alerta (con novedad|vigente)/)).not.toBeInTheDocument();
    for (const lv of [/Nivel A/, /Nivel B/, /Nivel C/, /CVE revisadas hoy/]) expect(kpiOf(lv)).toHaveTextContent("Sin datos");
  });

  it("un solo gráfico, cuatro secciones y nada de series de 30 días ni de métricas (7, I6, I13)", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc, "/v1/metrics/daily.json": METRICS }, calls)));
    renderAt("/");
    await screen.findByTestId("funnel-steps");
    const charts = [...document.querySelectorAll("[data-chart]")];
    expect(charts.map((c) => c.getAttribute("data-chart"))).toEqual(["embudo"]);
    expect(charts[0]).toHaveAttribute("data-status", "real");
    expect(document.querySelectorAll("canvas")).toHaveLength(0);
    expect(document.querySelectorAll("article > section")).toHaveLength(4);
    expect(document.body.textContent).not.toMatch(/Concepto|datos inventados|equipos afectados|productos afectados|\d+ %|últimos 30 días/i);
    // Hoy sale solo del documento del día: ni se pide `daily.json` ni se mezcla con él.
    expect(calls.some((u) => u.includes("/v1/metrics/daily"))).toBe(false);
  });

  it("la cifra del día lleva su hora, y revisadas y A, B, C son las de flow.json (1.1.0 sin comprobar retiradas)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    const funnel = await screen.findByTestId("funnel-steps");
    const d = dayFromFlow(doc);
    const reviewed = kpiOf(/CVE revisadas hoy/);
    expect(reviewed.querySelector("[data-value]")).toHaveAttribute("data-value", String(doc.counts.ingested));
    expect(reviewed).toHaveTextContent(/a las \d\d:\d\d UTC/);
    for (const lv of ["A", "B", "C"] as const) expect(kpiOf(new RegExp(`Nivel ${lv}`)).querySelector("[data-value]")).toHaveAttribute("data-value", String(doc.counts[lv]));
    const steps = within(funnel).getAllByText(/^\d/).map((b) => Number(b.getAttribute("data-value")));
    expect(steps[0]).toBe(d.total);
    expect(steps[3]).toBe(d.alerted);
    expect(screen.getByTestId("levels-note")).toHaveTextContent("sin comprobar retiradas");
    expect(screen.queryByTestId("flow-missing")).not.toBeInTheDocument();
    const cards = screen.getByTestId("alert-cards");
    for (const a of d.alerts) expect(within(cards).getByRole("link", { name: new RegExp(`ficha de ${a.id}`) })).toHaveAttribute("href", `/alertas/${a.id}`);
    expect(screen.getByRole("heading", { level: 4, name: /Dos alertas con novedad hoy, por urgencia/ })).toBeInTheDocument();
  });

  it("con 1.2.0: A, B y C restan las retiradas y se publican aparte (cifra 1)", async () => {
    const gone = doc.cves.filter((c) => c.level_final === "A").map((c) => c.id).slice(0, 1);
    const d12 = flow12(gone);
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": d12 })));
    renderAt("/");
    await screen.findByTestId("funnel-steps");
    expect(kpiOf(/Nivel A/).querySelector("[data-value]")).toHaveAttribute("data-value", String(d12.counts.A - gone.length));
    expect(screen.getByTestId("levels-note")).toHaveTextContent("1 retirada (CVE Program)");
    expect(screen.getByTestId("levels-note")).not.toHaveTextContent("sin comprobar");
  });

  it("«Fuentes respondiendo» sale del documento, sin porcentajes ni pesos (I12)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    await screen.findByTestId("funnel-steps");
    const src = kpiOf(/Fuentes respondiendo/);
    expect(src).toHaveTextContent(new RegExp(`\\d+ de ${doc.sources.length}`));
    expect(src).not.toHaveTextContent("%");
  });

  it("con ?ejemplo: datos de ejemplo rotulados, sin pedir nada a la API salvo la clave", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, calls)));
    renderAt("/?ejemplo");
    expect(await screen.findByTestId("example-tag")).toBeInTheDocument();
    expect(document.querySelector('[data-chart="embudo"]')).toHaveAttribute("data-status", "example");
    for (const u of calls) expect(u).toMatch(/keys\.json/);
  });

  it("la tabla «Ver los datos» repite el embudo y ningún lienzo es visible a los lectores", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc })));
    renderAt("/");
    await screen.findByTestId("funnel-steps");
    expect(screen.getAllByText("Ver los datos")).toHaveLength(1);
    for (const c of document.querySelectorAll("canvas")) expect(c).toHaveAttribute("aria-hidden", "true");
  });

  it("en inglés dice lo mismo: Sin datos = No data, retiradas = rejected (CVE Program)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": flow12([doc.cves.filter((c) => c.level_final === "A")[0].id]) })));
    renderAt("/en");
    await screen.findByTestId("funnel-steps");
    expect(screen.getByTestId("levels-note")).toHaveTextContent("1 rejected (CVE Program)");
    expect(document.querySelectorAll("article > section")).toHaveLength(4);
    expect(document.body.textContent).not.toMatch(/retirada|Sin datos/);
  });

  it("los textos propios de Inicio tienen las mismas claves en es y en en", async () => {
    const es = (await import("@/home/copy.es")).default;
    const en = (await import("@/home/copy.en")).default;
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });
});
