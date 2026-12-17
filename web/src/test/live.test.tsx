import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { buildModel } from "@/engine/adapter";
import { plan } from "@/engine/sim";
import { exampleFlow } from "@/fixtures/todayFlow";
import * as catalog from "@/engine/catalog";
import liveEn from "@/i18n/live.en";
import liveEs from "@/i18n/live.es";
import sourcesEn from "@/i18n/sources.en";
import sourcesEs from "@/i18n/sources.es";
import type { TodayFlow } from "@/engine/contract";
import { clockFrom } from "@/lib/liveCharts";
import { pulseFromFlow } from "@/lib/pulse";
import { INHERITED, solutionFromRecord, topItems, visibleTop, whyText } from "@/lib/live";
import { summarizeToday } from "@/lib/today";
import { CHANGES, LATEST, RECORD, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("lo que importa hoy", () => {
  it("ordena por nivel y luego por lo más reciente, y recorta a 5", () => {
    const { doc } = exampleFlow();
    const m = buildModel({ status: "ok", doc, example: true }, { status: "error" });
    const all = topItems(m, null, doc);
    const rank = { A: 0, B: 1, C: 2 };
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1], all[i]];
      expect(rank[a.level] < rank[b.level] || (a.level === b.level && a.at! >= b.at!)).toBe(true);
    }
    const plans = new Map(plan(m.tracks).map((p) => [p.track.id, p]));
    expect(visibleTop(all, plans, Infinity)).toHaveLength(5);
    // Al empezar la repetición nada ha pasado aún por las reglas: no se adelanta ninguna.
    expect(visibleTop(all, plans, 0)).toHaveLength(0);
  });

  it("sin documento del día, salen las alertas del día del feed firmado", () => {
    const summary = summarizeToday(CHANGES.generated_at, CHANGES.entries, LATEST.alerts);
    const m = buildModel({ status: "absent" }, { status: "error" });
    expect(topItems(m, summary).map((x) => `${x.level}:${x.id}`)).toEqual(["A:VS-CVE-2099-1001", "C:VS-CVE-2099-1004"]);
  });

  it("la solución sale del registro firmado: versiones que corrigen y producto", () => {
    expect(solutionFromRecord(RECORD)).toEqual({ product: "Exampled", fix: "1.4.2, 1.5.3", mitigation: null });
  });

  it("el porqué no inventa agente cuando no lo hubo", () => {
    expect(whyText("A", ["A.kev_cisa"], null)).toContain("CISA KEV");
    expect(whyText("B", [], "bloqueada")).toContain("el nivel final es B");
    expect(whyText("C", [], null)).not.toContain("agente");
    // A2: nivel heredado de una evaluación anterior (la de hoy no es elegible): se dice, no se inventa.
    expect(whyText("A", [INHERITED], null)).toContain("evaluación anterior");
    expect(whyText("A", [INHERITED], null)).not.toContain("CISA KEV");
  });
});

describe("pantalla En vivo", () => {
  it("el pulso muestra la CVE inicial con nivel como aviso, sin llamarla alerta", async () => {
    const all = { ...CHANGES, feed: "all", entries: [
      { id: "VS-CVE-2099-1901", modified: "2099-03-01T09:00:00Z", level: "A", type: "new", sha256: "a".repeat(64) },
      { id: "VS-CVE-2099-1902", modified: "2099-03-01T09:10:00Z", level: "A", type: "new", sha256: "b".repeat(64) },
    ] };
    const alerts = { ...CHANGES, entries: [all.entries[1]] };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": all, "/v1/feed/alerts/changes": alerts, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [] } })));
    renderAt("/en-vivo");
    const pulse = await screen.findByTestId("pulse-summary");
    expect(pulse).toHaveTextContent("2 CVE y 2 con nivel");
    const table = screen.getByRole("table", { name: /CVE y alertas por hora/ });
    (table.closest("details")!.querySelector("summary") as HTMLElement).click();
    expect(await within(table).findByText("A VS-CVE-2099-1902")).toBeInTheDocument();
    expect(table).not.toHaveTextContent("VS-CVE-2099-1901");
  });

  it("sin documento del día lo dice, y agente, firma y vigilante salen «previsto»", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST, "/v1/vulns/VS-CVE-2099-1001.json": RECORD }, calls)),
    );
    renderAt("/en-vivo");
    expect(await screen.findByTestId("flow-notice")).toHaveAttribute("data-flow", "absent");
    const scene = screen.getByTestId("live-scene");
    for (const k of ["agent", "sign", "watch"]) expect(scene.querySelector(`[data-station="${k}"]`)).toHaveAttribute("data-state", "planned");
    // La cabeza de prueba no trae `sources`: la entrada no puede salir activa.
    expect(scene.querySelector('[data-station="src"]')).toHaveAttribute("data-state", "degraded");
    expect(screen.queryByTestId("top-list")).toBeNull();
    expect(calls).toContain("/v1/today/flow.json");
    expect(calls.every((u) => u.startsWith("/v1/"))).toBe(true);
  });

  it("el título y la entradilla salen sin esperar a la API (LCP, VS-FRONT-6)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderAt("/en-vivo");
    expect(await screen.findByRole("heading", { level: 1, name: "En vivo" })).toBeInTheDocument();
    expect(screen.getByText(/Las CVE pasan por las fuentes, las reglas y la firma/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recorrido (4 pasos)" })).toBeInTheDocument();
    expect(screen.queryByTestId("flow-notice")).toBeNull();
  });

  it("«Recorrido» de la cabecera abre el recorrido desde el paso 1", async () => {
    window.localStorage.setItem("vs-hoy-recorrido-v1", "1");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST }, [])));
    renderAt("/en-vivo");
    await screen.findByTestId("flow-notice");
    expect(within(screen.getByTestId("detail")).queryByText(/Recorrido · 1 de 4/)).toBeNull();
    screen.getByRole("button", { name: "Recorrido (4 pasos)" }).click();
    const detail = screen.getByTestId("detail");
    expect(await within(detail).findByText(/Recorrido · 1 de 4/)).toBeInTheDocument();
    // Paso 2, las reglas (`live.tour.2`); el último, lo previsto (`data.planned`), también en la leyenda.
    within(detail).getByRole("button", { name: "Siguiente" }).click();
    expect(await within(detail).findByText(/Recorrido · 2 de 4/)).toBeInTheDocument();
    expect(within(detail).getByText("Reglas fijas y públicas deciden el nivel. Sin IA.")).toBeInTheDocument();
    for (const n of [3, 4]) {
      within(detail).getByRole("button", { name: "Siguiente" }).click();
      expect(await within(detail).findByText(new RegExp(`Recorrido · ${n} de 4`))).toBeInTheDocument();
    }
    expect(within(detail).getByRole("button", { name: "Terminar" })).toBeInTheDocument();
    expect(screen.getAllByText("Lo previsto sale en gris discontinuo.")).toHaveLength(2);
    window.localStorage.removeItem("vs-hoy-recorrido-v1");
  });

  it("con ?ejemplo no llama a la API y lo rotula", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, calls)));
    renderAt("/en-vivo?ejemplo");
    expect(await screen.findByTestId("example-tag")).toHaveTextContent("Datos de ejemplo");
    expect(calls).toEqual([]);
  });
});

// -- VS-NIGHT-D5C: alertas frente a niveles del feed `all` (ADR-0038) ---------------------------

const entry = (id: string, modified: string, level: "A" | "B" | "C" | "none", sha = "a") => ({ id, modified, level, type: "new", sha256: sha.repeat(64) });
/** CVE de la carga inicial con nivel A y sin alerta; y una alerta B. Sin documento del día. */
const BASELINE_A = entry("VS-CVE-2099-1901", "2099-03-01T09:00:00Z", "A", "a");
const ALERT_B = entry("VS-CVE-2099-1902", "2099-03-01T10:00:00Z", "B", "b");

function stubFeeds(all: unknown[], alerts: unknown[] | null, extra: Partial<typeof CHANGES> = {}) {
  const latest = { ...LATEST, alerts: (alerts ?? []).map((e) => e as (typeof LATEST.alerts)[number]) };
  const routes: Record<string, unknown> = { "/v1/feed/all/changes": { ...CHANGES, feed: "all", entries: all }, "/v1/feed/alerts/latest.json": latest };
  if (alerts) routes["/v1/feed/alerts/changes"] = { ...CHANGES, entries: alerts, ...extra };
  vi.stubGlobal("fetch", vi.fn(fakeFetch(routes)));
}

async function openTable(name: RegExp): Promise<HTMLElement> {
  const table = await screen.findByRole("table", { name });
  (table.closest("details")!.querySelector("summary") as HTMLElement).click();
  return table;
}

describe("En vivo sin documento del día: alertas del feed de alertas, niveles del feed completo (D5C)", () => {
  it("CA-1: el chip de «Decisiones» no cuenta la CVE de carga inicial con nivel A", async () => {
    stubFeeds([BASELINE_A, ALERT_B], [ALERT_B]);
    renderAt("/en-vivo");
    await screen.findByTestId("flow-notice");
    const bay = await screen.findByTestId("bay-levels");
    // Los niveles del feed completo siguen ahí (A 1, B 1); el chip cuenta solo la alerta.
    // Singular (VS-DATA-2): «1 alerta», nunca «1 alertas».
    expect(document.getElementById("bay-dec")).toHaveTextContent(/(^|\D)1 alerta(?!s) con novedad hoy/);
    expect(bay).toHaveTextContent("A1");
    expect(screen.getByTestId("bay-dec-note")).toHaveTextContent("Tener nivel no es alertar");
  });

  it("CA-2: el último anillo del embudo dice «con nivel A, B o C», no «piden actuar»", async () => {
    stubFeeds([BASELINE_A, ALERT_B], [ALERT_B]);
    renderAt("/en-vivo");
    const table = await openTable(/Recuento por etapa del embudo del día/);
    expect(await within(table).findByText("con nivel A, B o C")).toBeInTheDocument();
    expect(table).not.toHaveTextContent("piden actuar");
  });

  it("caso 6: una A en all sin entrada en alerts, sin documento: 0 alertas y el anillo la cuenta como nivel", async () => {
    stubFeeds([BASELINE_A], []);
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    expect(document.getElementById("bay-dec")).toHaveTextContent(/(^|\D)0 alertas con novedad hoy/);
    const table = await openTable(/Recuento por etapa del embudo del día/);
    const row = (await within(table).findByText("con nivel A, B o C")).closest("tr")!;
    expect(row).toHaveTextContent("1");
  });

  it("caso 1: feed de alertas en error y completo bien: el pulso no se pinta y dice que falta el de alertas", async () => {
    stubFeeds([BASELINE_A, ALERT_B], null);
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    const frame = document.querySelector<HTMLElement>('figure[data-chart="pulso"]')!;
    expect(within(frame).getByRole("status")).toHaveTextContent("No se pudo leer el feed de alertas: no sabemos qué alertas hay hoy.");
    expect(screen.queryByTestId("pulse-summary")).toBeNull();
    expect(screen.queryByText("No se pudo leer el feed completo: no sabemos cómo va el día.")).toBeNull();
    // Sin el feed de alertas tampoco hay chip de alertas.
    expect(document.getElementById("bay-dec")).not.toHaveTextContent(/alertas/i);
  });

  it("caso 2: alerts sin leer entero y all entero: el pulso dice que las cifras son un mínimo", async () => {
    stubFeeds([BASELINE_A, ALERT_B], [ALERT_B], { has_more: true, next: "2099-03-01T10:00:00Z,VS-CVE-2099-1902" });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("La vía no se leyó entera: las cifras son un mínimo.");
    // El chip de «Decisiones» sale del mismo feed de alertas: también es un mínimo.
    expect(document.getElementById("bay-dec")).toHaveTextContent(/al menos 1 alerta(?!s) con novedad hoy/);
  });

  it("all sin leer entero y alerts entero: el pulso también dice «mínimo»; el chip no", async () => {
    const all = { ...CHANGES, feed: "all", entries: [BASELINE_A, ALERT_B], has_more: true, next: "2099-03-01T10:00:00Z,VS-CVE-2099-1902" };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": all, "/v1/feed/alerts/changes": { ...CHANGES, entries: [ALERT_B] }, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [ALERT_B] } })));
    renderAt("/en-vivo");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("La vía no se leyó entera: las cifras son un mínimo.");
    expect(document.getElementById("bay-dec")).toHaveTextContent(/(^|\D)1 alerta(?!s) con novedad hoy/);
    expect(document.getElementById("bay-dec")).not.toHaveTextContent("al menos");
  });

  it("feed completo en error y alertas bien: el pulso dice que falta el completo y su pie es el de all", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": { ...CHANGES, entries: [ALERT_B] }, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [ALERT_B] } })));
    renderAt("/en-vivo");
    await screen.findByTestId("flow-notice");
    const frame = await waitFor(() => {
      const f = document.querySelector<HTMLElement>('figure[data-chart="pulso"]');
      expect(f && within(f).queryByRole("status")).toBeTruthy();
      return f!;
    });
    expect(within(frame).getByRole("status")).toHaveTextContent("No se pudo leer el feed completo: no sabemos cómo va el día.");
    expect(frame.querySelector("code")).toHaveTextContent(/^\/v1\/feed\/all\/changes$/);
    expect(screen.queryByTestId("pulse-summary")).toBeNull();
  });

  it("caso 1, pie: con el feed de alertas en error, la vía que falta es la de alertas", async () => {
    stubFeeds([BASELINE_A, ALERT_B], null);
    renderAt("/en-vivo");
    await screen.findByTestId("bay-levels");
    const frame = document.querySelector<HTMLElement>('figure[data-chart="pulso"]')!;
    expect(frame.querySelector("code")).toHaveTextContent(/^\/v1\/feed\/alerts\/changes$/);
  });

  it("caso 3: alerts vacío y all con una A: ninguna alerta en el pulso ni en su tabla", async () => {
    stubFeeds([BASELINE_A], []);
    renderAt("/en-vivo");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("1 CVE y 1 con nivel");
    const table = await openTable(/CVE y alertas por hora/);
    // La fila de las 09 h tiene el aviso (1) y ninguna alerta.
    const row = (await within(table).findByText("09 h")).closest("tr")!;
    expect(row).toHaveTextContent(/09 h\s*1\s*—/);
    expect(table).not.toHaveTextContent("VS-CVE-2099-1901");
  });

  it("caso 5: /en/live, resumen y pie del pulso en inglés", async () => {
    stubFeeds([BASELINE_A, ALERT_B], [ALERT_B]);
    renderAt("/en/live");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("2 CVEs and 2 with level A, B or C");
    expect(screen.getByText("CVEs with changes each hour (UTC) in the full feed and alerts from the alerts feed.")).toBeInTheDocument();
    expect(screen.getByTestId("bay-dec-note")).toHaveTextContent("Having a level isn't alerting");
  });

  it("CA-4: con documento del día no cambia nada: chip y nota del documento, y el embudo «piden actuar»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/en-vivo?ejemplo");
    await screen.findByTestId("bay-levels");
    const { doc } = exampleFlow({ down: true });
    expect(document.getElementById("bay-dec")).toHaveTextContent(`Decisiones ${doc.counts.A + doc.counts.B + doc.counts.C} alertas con novedad hoy`);
    expect(screen.getByTestId("bay-dec-note")).toHaveTextContent("Toda CVE entra en el feed; solo A, B y C avisan.");
    const table = await openTable(/Recuento por etapa del embudo del día/);
    expect(await within(table).findByText("piden actuar")).toBeInTheDocument();
  });
});

// -- VS-VOCAB-1: el estado de una fuente que no está bien, con el nombre del glosario --------------

describe("latido de las fuentes: «Parcial» o «Sin datos», nunca el valor crudo de la API", () => {
  const SOURCES = [
    { name: "cvelistv5", status: "ok", since: "2099-03-01T00:00:00Z" },
    { name: "osv", status: "partial", since: "2099-03-01T08:00:00Z" },
    { name: "kev", status: "unknown", since: "2099-03-01T10:00:00Z" },
  ];
  const stub = () =>
    vi.stubGlobal(
      "fetch",
      vi.fn(fakeFetch({ "/v1/feed/all/changes": { ...CHANGES, feed: "all", sources: SOURCES }, "/v1/feed/alerts/latest.json": LATEST })),
    );

  it.each([
    ["/en-vivo", "Parcial", "Sin datos"],
    ["/en/live", "Partial", "No data"],
  ])("%s: lista para lector de pantalla y tabla de datos", async (path, partial, unknown) => {
    stub();
    renderAt(path);
    expect(await screen.findByText(new RegExp(`^osv: ${partial}`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^kev: ${unknown}`))).toBeInTheDocument();
    expect(screen.getByText(/^cvelistv5: OK/)).toBeInTheDocument();
    const table = await openTable(path === "/en-vivo" ? /^Estado de cada fuente$/ : /^Status of each source$/);
    expect((await within(table).findByText("osv")).closest("tr")).toHaveTextContent(partial);
    expect(within(table).getByText("kev").closest("tr")).toHaveTextContent(unknown);
    expect(table).not.toHaveTextContent(/partial|unknown|desconocido/);
  });
});

// -- UI-VS-P6: En vivo con el motor y sus controles, y Fuentes como sección -------------------------

/** La tarjeta de entrada (el `id` está en su título). */
const bayIn = () => document.getElementById("bay-in")!.closest("section")!;

describe("UI-VS-P6 · En vivo", () => {
  const flow = (patch: Record<string, unknown> = {}) => ({ ...structuredClone(flow11), ...patch }) as Record<string, unknown>;
  const DOC_DAY = "2099-01-15";
  const headOf = (sources: { name: string; status: string; since: string }[]) => ({ ...CHANGES, feed: "all", generated_at: `${DOC_DAY}T12:00:00Z`, modified: `${DOC_DAY}T11:50:00Z`, sources });
  const stubDoc = (doc: unknown, extra: Record<string, unknown> = {}) =>
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": doc, ...extra })));
  /** Documento con el agente apagado, como lo publica la API (`agent_disabled`). */
  const agentOff = () => {
    const d = flow() as { controls: { id: string; state: string }[] };
    for (const c of d.controls) if (["CTL-001", "CTL-002", "CTL-003", "CTL-004", "CTL-006", "CTL-022", "CTL-028"].includes(c.id)) c.state = "planned";
    return d;
  };

  it("12 · sin lista de alertas, con documento y sin él", async () => {
    stubDoc(flow());
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(screen.queryByTestId("top-list")).toBeNull();
    expect(screen.queryByText("Lo que importa hoy")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST })));
    cleanup();
    renderAt("/en-vivo");
    await screen.findByTestId("flow-notice");
    expect(screen.queryByTestId("top-list")).toBeNull();
    expect(screen.queryByText(/Hoy no hay ninguna CVE/)).toBeNull();
  });

  it("12 · un solo nombre para la cifra de entrada: tarjeta y embudo dicen lo mismo, con y sin documento", async () => {
    stubDoc(flow());
    renderAt("/en-vivo");
    const card = await screen.findByTestId("bay-ingested");
    expect(card).toHaveTextContent("CVE revisadas hoy");
    const table = await openTable(/Recuento por etapa del embudo del día/);
    expect(await within(table).findByText("CVE revisadas hoy")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/CVE entran|CVE hoy\b/);
    cleanup();
    stubFeeds([BASELINE_A, ALERT_B], [ALERT_B]);
    renderAt("/en-vivo");
    expect(await screen.findByTestId("bay-ingested")).toHaveTextContent("CVE con cambios hoy");
    const t2 = await openTable(/Recuento por etapa del embudo del día/);
    expect(await within(t2).findByText("CVE con cambios hoy")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/CVE revisadas hoy|CVE entran/);
  });

  it("12 / V10 · con el documento recortado, el recuento por fuente es «al menos»", async () => {
    stubDoc(flow({ complete: false }));
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(bayIn()).toHaveTextContent(/al menos 3/);
    expect(bayIn().textContent).toMatch(/cvelistv5.*al menos \d+/);
    cleanup();
    stubDoc(flow());
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(bayIn()).not.toHaveTextContent("al menos");
  });

  it("12 · el estado de cada fuente es el de la cabeza del feed, aunque el documento diga otra cosa", async () => {
    stubDoc(flow(), { "/v1/feed/all/changes": headOf([{ name: "cvelistv5", status: "ok", since: `${DOC_DAY}T00:00:00Z` }, { name: "ghsa", status: "unknown", since: `${DOC_DAY}T11:00:00Z` }]) });
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    const row = within(bayIn()).getByText("ghsa").closest("span.contents")!;
    expect(row).toHaveTextContent("Sin datos");
    const table = await openTable(/^Estado de cada fuente$/);
    expect((await within(table).findByText("ghsa")).closest("tr")).toHaveTextContent("Sin datos");
  });

  it("V7 · el latido sin lecturas reales se rotula «simulado», no «real»", async () => {
    stubDoc(flow({ source_runs: undefined }));
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(document.querySelector('figure[data-chart="latido"]')).toHaveAttribute("data-status", "simulated");
  });

  it("V5 · «En vivo» dice cada cuánto se actualiza, en es y en en; el ejemplo no", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderAt("/en-vivo");
    expect(await screen.findByRole("heading", { level: 1, name: "En vivo" })).toBeInTheDocument();
    expect(screen.getByText(/Se actualiza cada 5 minutos/)).toBeInTheDocument();
    cleanup();
    renderAt("/en/live");
    expect(await screen.findByRole("heading", { level: 1, name: "Live" })).toBeInTheDocument();
    expect(screen.getByText(/Updates every 5 minutes/)).toBeInTheDocument();
    cleanup();
    renderAt("/en-vivo?ejemplo");
    await screen.findByRole("heading", { level: 1, name: "En vivo" });
    expect(screen.queryByText(/Se actualiza cada/)).toBeNull();
  });

  it("V1 · con el agente apagado no hay tarjeta del agente ni paso del recorrido; en el ejemplo sí, rotulados", async () => {
    window.localStorage.setItem("vs-hoy-recorrido-v1", "1");
    stubDoc(agentOff());
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(document.getElementById("bay-ag")).toBeNull();
    expect(document.body).not.toHaveTextContent(/El agente investiga|investiga \(ejemplo\)/);
    screen.getByRole("button", { name: "Recorrido (4 pasos)" }).click();
    const detail = screen.getByTestId("detail");
    for (let n = 1; n < 4; n++) (await within(detail).findByRole("button", { name: "Siguiente" })).click();
    expect(await within(detail).findByText(/Recorrido · 4 de 4/)).toBeInTheDocument();
    expect(within(detail).queryByText("Agente acotado")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/en-vivo?ejemplo");
    await screen.findByTestId("example-tag");
    expect(document.getElementById("bay-ag")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Recorrido (5 pasos)" })).toBeInTheDocument();
    window.localStorage.removeItem("vs-hoy-recorrido-v1");
  });

  it("V9 · con documento y feed, las CVE del día que no salen en las horas se cuentan aparte, no se inventan", async () => {
    // El documento dice 3 revisadas; el feed solo sitúa 2 CVE distintas en horas de hoy.
    stubDoc(flow(), { "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    expect(await screen.findByTestId("pulse-summary")).toHaveTextContent("3 CVE");
    expect(await screen.findByTestId("pulse-unplaced")).toHaveTextContent("1 CVE del día no sale en ninguna hora");
  });

  it("V9 · con el documento como vía (ejemplo), la CVE vista otro día no cae en ninguna hora y se cuenta aparte", () => {
    const d = structuredClone(flow11) as unknown as TodayFlow;
    d.cves[2].observed_at = "2099-01-14T22:00:00Z";
    const clock = clockFrom(pulseFromFlow(d), d);
    expect(clock.total).toBe(3);
    expect(clock.hours.reduce((a, b) => a + b, 0)).toBe(2);
    expect(clock.unplaced).toBe(1);
    expect(clockFrom(pulseFromFlow(structuredClone(flow11) as unknown as TodayFlow), flow11 as unknown as TodayFlow).unplaced).toBe(0);
  });

  it("V9 · sin CVE fuera de hora no hay aviso", async () => {
    const d = flow() as { counts: { ingested: number } };
    d.counts.ingested = 2;
    stubDoc(d, { "/v1/feed/all/changes": { ...CHANGES, feed: "all" }, "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/en-vivo");
    await screen.findByTestId("pulse-summary");
    expect(screen.queryByTestId("pulse-unplaced")).toBeNull();
  });

  it("V14 · el pie no lleva el crédito interno", async () => {
    stubDoc(flow());
    renderAt("/en-vivo");
    await screen.findByTestId("bay-ingested");
    expect(document.body).not.toHaveTextContent(/SIMULAB|KAPRI|inspirada en/);
  });
});

describe("UI-VS-P6 · textos de En vivo y de Fuentes (es y en)", () => {
  const all = Object.entries({ "live.es": liveEs, "live.en": liveEn, "sources.es": sourcesEs, "sources.en": sourcesEn }) as [string, Record<string, string>][];
  const text = (name: string) => Object.values(all.find(([n]) => n === name)![1]).join("\n");

  it("V4 · sin jerga: ni «fail-closed», ni «UNKNOWN», ni «max(reglas, IA)»", () => {
    for (const [name] of all) expect(text(name), name).not.toMatch(/fail-closed|UNKNOWN|max\(/);
    for (const [name] of all) expect(text(name), name).not.toMatch(/fail-closed/i);
  });

  it("V11 · la etapa del embudo no promete versión", () => {
    expect(liveEs["live.funnel.product"]).not.toMatch(/versi/i);
    expect(liveEn["live.funnel.product"]).not.toMatch(/version/i);
  });

  it("V12 · el vigilante externo no se describe como activo y dice que no publica su estado", () => {
    expect(liveEs["live.st.watch.does"]).not.toMatch(/^Comprueba/);
    expect(liveEs["live.st.watch.does"]).toMatch(/no se publica/);
    expect(liveEn["live.st.watch.does"]).not.toMatch(/^Checks/);
    expect(liveEn["live.st.watch.does"]).toMatch(/not published/);
  });

  it("V13 · los topes del agente no están escritos en el portal", () => {
    expect("AGENT_LIMITS" in catalog).toBe(false);
    expect("AGENT_LIMITS_N" in catalog).toBe(false);
    expect("agentLimits" in catalog).toBe(false);
    expect(catalog.STATIONS.agent.does).not.toMatch(/\d/);
    expect(liveEs["live.agent.tools.label"]).not.toMatch(/\{(steps|usd)\}/);
  });

  it("F5 · «Flujo hacia el núcleo» y «núcleo» ya no salen en Fuentes", () => {
    expect(text("sources.es")).not.toMatch(/núcleo|flujo hacia/i);
    expect(text("sources.en")).not.toMatch(/\bcore\b|flow to/i);
  });

  it("V1 · el texto de la tarjeta del agente no está en presente", () => {
    expect(liveEs["live.agent.busy"]).toMatch(/ejemplo/);
    expect(liveEn["live.agent.busy"]).toMatch(/example/);
  });
});
