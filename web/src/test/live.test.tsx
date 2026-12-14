import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { buildModel } from "@/engine/adapter";
import { plan } from "@/engine/sim";
import { exampleFlow } from "@/fixtures/todayFlow";
import { INHERITED, solutionFromRecord, topItems, visibleTop, whyText } from "@/lib/live";
import { summarizeToday } from "@/lib/today";
import { CHANGES, LATEST, RECORD, fakeFetch } from "./data";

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
    const all = topItems(m, null, doc.cves);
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
    expect(whyText("B", [], "bloqueada")).toContain("max(reglas, IA) = B");
    expect(whyText("C", [], null)).not.toContain("agente");
    // A2: nivel heredado de una evaluación anterior (la de hoy no es elegible): se dice, no se inventa.
    expect(whyText("A", [INHERITED], null)).toContain("evaluación anterior");
    expect(whyText("A", [INHERITED], null)).not.toContain("CISA KEV");
  });
});

describe("pantalla En vivo", () => {
  it.each([
    ["/en-vivo", "Disputada por el CNA"],
    ["/en/live", "Disputed by CNA"],
  ])("muestra la marca disputada en %s", async (path, label) => {
    const record = structuredClone(RECORD);
    record.database_specific.vuln_sentinel.disputed = true;
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST, "/v1/vulns/VS-CVE-2099-1001.json": record })));
    renderAt(path);
    const top = await screen.findByTestId("top-list");
    within(top).getByRole("button", { name: /VS-CVE-2099-1001/ }).click();
    expect(await screen.findByTestId("live-disputed")).toHaveTextContent(label);
  });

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
    const top = screen.getByTestId("top-list");
    // El ID enlaza a la ficha (VS-FRONT-IA-1, cambio 3), sin anidarse en el botón que la sigue.
    const link = within(top).getByRole("link", { name: /VS-CVE-2099-1001/ });
    expect(link).toHaveAttribute("href", "/alertas/VS-CVE-2099-1001");
    expect(link.closest("button")).toBeNull();
    expect(await within(top).findByText("1.4.2, 1.5.3")).toBeInTheDocument();
    expect(calls).toContain("/v1/today/flow.json");
    expect(calls.every((u) => u.startsWith("/v1/"))).toBe(true);
  });

  it("el título y la entradilla salen sin esperar a la API (LCP, VS-FRONT-6)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderAt("/en-vivo");
    expect(await screen.findByRole("heading", { level: 1, name: "Hoy en vivo" })).toBeInTheDocument();
    expect(screen.getByText(/Las CVE pasan por las fuentes, las reglas y la firma/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recorrido (5 pasos)" })).toBeInTheDocument();
    expect(screen.queryByTestId("flow-notice")).toBeNull();
  });

  it("«Recorrido» de la cabecera abre el recorrido desde el paso 1", async () => {
    window.localStorage.setItem("vs-hoy-recorrido-v1", "1");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST }, [])));
    renderAt("/en-vivo");
    await screen.findByTestId("flow-notice");
    expect(within(screen.getByTestId("detail")).queryByText(/Recorrido · 1 de 5/)).toBeNull();
    screen.getByRole("button", { name: "Recorrido (5 pasos)" }).click();
    const detail = screen.getByTestId("detail");
    expect(await within(detail).findByText(/Recorrido · 1 de 5/)).toBeInTheDocument();
    // Paso 2, las reglas (`live.tour.2`); el último, lo previsto (`data.planned`), también en la leyenda.
    within(detail).getByRole("button", { name: "Siguiente" }).click();
    expect(await within(detail).findByText(/Recorrido · 2 de 5/)).toBeInTheDocument();
    expect(within(detail).getByText("Reglas fijas y públicas deciden el nivel. Sin IA.")).toBeInTheDocument();
    for (const n of [3, 4, 5]) {
      within(detail).getByRole("button", { name: "Siguiente" }).click();
      expect(await within(detail).findByText(new RegExp(`Recorrido · ${n} de 5`))).toBeInTheDocument();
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
