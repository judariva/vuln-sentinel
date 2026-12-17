import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { TodayFlow } from "@/engine/contract";
import { t } from "@/i18n";
import "@/i18n/today";
import { dayFromFlow, sortByUrgency, type DayAlert } from "@/lib/day";
import { CHANGES, LATEST, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/** UI-VS-P3 · Hoy: cifra 1 (retiradas), H6, H7, H10, H11. Todo ficticio (CVE-2099-*). */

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

const B_ID = "VS-CVE-2099-0101";
function flow12(gone: string[] = []): TodayFlow {
  const d = structuredClone(flow11) as unknown as TodayFlow;
  d.schema_version = "1.2.0";
  for (const c of d.cves) c.withdrawn = gone.includes(c.id);
  return d;
}

const alert = (id: string, level: "A" | "B" | "C", observedAt: string | null, kevDue?: string | null): DayAlert => ({
  id, level, source: "x", observedAt, publishedAt: null, vendor: null, product: null, device: null, cvss: null, epss: null, kevDue,
});

describe("H7 · orden por nivel y fecha límite de KEV", () => {
  it("mismo nivel: antes la fecha límite más próxima; sin fecha, al final; luego lo más reciente", () => {
    const list = [
      alert("VS-CVE-2099-0003", "A", "2099-03-01T10:00:00Z", null),
      alert("VS-CVE-2099-0002", "A", "2099-03-01T09:00:00Z", "2099-03-20"),
      alert("VS-CVE-2099-0001", "A", "2099-03-01T08:00:00Z", "2099-03-10"),
      alert("VS-CVE-2099-0004", "A", "2099-03-01T11:00:00Z", undefined),
      alert("VS-CVE-2099-0005", "B", "2099-03-01T12:00:00Z", "2099-03-01"),
    ];
    expect(sortByUrgency(list).map((a) => a.id)).toEqual(["VS-CVE-2099-0001", "VS-CVE-2099-0002", "VS-CVE-2099-0004", "VS-CVE-2099-0003", "VS-CVE-2099-0005"]);
  });

  it("no cambia el orden de entrada", () => {
    const list = [alert("VS-CVE-2099-0002", "A", null, "2099-03-20"), alert("VS-CVE-2099-0001", "A", null, "2099-03-10")];
    sortByUrgency(list);
    expect(list[0].id).toBe("VS-CVE-2099-0002");
  });
});

describe("Cifra 1 · retiradas en Hoy", () => {
  it("1.2.0 con una retirada: «1 retirada (CVE Program)» y las cifras ya sin ella", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/hoy");
    const note = await screen.findByTestId("today-withdrawn");
    expect(note).toHaveTextContent("1 retirada (CVE Program)");
    expect(await screen.findByTestId("radar-ratio")).toHaveAttribute("data-n", "1");
  });

  it("en inglés lo mismo", async () => {
    stub({ "/v1/today/flow.json": flow12([B_ID]) });
    renderAt("/en/today");
    expect(await screen.findByTestId("today-withdrawn")).toHaveTextContent("1 withdrawn (CVE Program)");
  });

  it("1.2.0 sin retiradas: «0 retiradas», dato y no ausencia", async () => {
    stub({ "/v1/today/flow.json": flow12() });
    renderAt("/hoy");
    expect(await screen.findByTestId("today-withdrawn")).toHaveTextContent("0 retiradas (CVE Program)");
  });

  it("1.1.0: counts tal cual con el rótulo «sin comprobar retiradas», nunca «0 retiradas»", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/hoy");
    const note = await screen.findByTestId("today-withdrawn");
    expect(note).toHaveTextContent("sin comprobar retiradas");
    expect(note).not.toHaveTextContent("0 retiradas");
  });

  it("1.1.0 en inglés: «withdrawals not checked»", async () => {
    stub({ "/v1/today/flow.json": flow11 });
    renderAt("/en/today");
    expect(await screen.findByTestId("today-withdrawn")).toHaveTextContent("withdrawals not checked");
  });

  it("lista recortada: «al menos» las que se ven, y la cifra sigue siendo «como mucho»", async () => {
    const d = flow12([B_ID]);
    d.complete = false;
    d.counts.C += 1;
    d.counts.ingested += 1;
    d.counts.candidates += 1;
    d.discard_counts!.alerted! += 1;
    d.device_type_counts!.unknown! += 1;
    stub({ "/v1/today/flow.json": d });
    renderAt("/hoy");
    expect(await screen.findByTestId("today-withdrawn")).toHaveTextContent("Al menos 1 retirada (CVE Program)");
    expect(screen.getByTestId("today-atmost")).toBeInTheDocument();
  });

  it("sin documento del día: sin cifra de retiradas", async () => {
    stub({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST });
    renderAt("/hoy");
    await screen.findByTestId("flow-missing");
    expect(screen.queryByTestId("today-withdrawn")).toBeNull();
  });

  it("dayFromFlow sigue restando (la cifra de Inicio, Hoy y En vivo)", () => {
    const day = dayFromFlow(flow12([B_ID]));
    expect(day.alerted).toBe(1);
    expect(day.withdrawn).toBe(1);
  });
});

describe("H6 · «Cambios en las últimas 24 horas»", () => {
  it("el título dice la ventana, en es y en en", () => {
    expect(t("today.changes.sinceYesterday.title")).toBe("Cambios en las últimas 24 horas");
    expect(t("today.changes.sinceYesterday.empty")).toBe("Ningún cambio en las últimas 24 horas.");
  });
});

describe("H10 · la edad se mide desde la publicación y lo dice", () => {
  it("«publicada hace N d», no «abierta»", () => {
    expect(t("today.open.row", { level: "A", d: "3" })).toBe("A · publicada hace 3 d");
  });
});

describe("H11 · sin filas, «Sin datos» y no una serie simulada", () => {
  it("un día sin alertas no pinta la demo de «cuánto llevan abiertas»", async () => {
    const d = flow12();
    for (const c of d.cves) c.level_final = "none";
    d.counts = { ...d.counts, A: 0, B: 0, C: 0, candidates: 0, none: d.counts.ingested };
    d.discard_counts = { ...d.discard_counts!, alerted: 0, no_exploit_evidence: d.discard_counts!.no_exploit_evidence! + d.discard_counts!.alerted! };
    stub({ "/v1/today/flow.json": d });
    renderAt("/hoy");
    await screen.findByTestId("radar-ratio");
    await waitFor(() => expect(document.querySelector('[data-chart="abiertas"]')).toBeNull());
    expect(screen.getByTestId("today-open-empty")).toHaveTextContent("Sin datos");
  });
});
