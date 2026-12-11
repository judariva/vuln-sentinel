import { render, screen, within } from "@testing-library/react";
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
      expect(rank[a.level] < rank[b.level] || (a.level === b.level && a.at >= b.at)).toBe(true);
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
    expect(pulse).toHaveTextContent("2 avisos y 2 con nivel");
    const table = screen.getByRole("table", { name: /Avisos y alertas por hora/ });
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
