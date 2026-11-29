import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { VulnRecord } from "@/api/types";
import { App } from "@/App";
import { chipsThatFit } from "@/charts/HeroPlan";
import { exampleFlow } from "@/fixtures/todayFlow";
import { baseScoreOf, cvss3BaseScore, roundup } from "@/lib/cvss";
import { homeAlert, nOfMFromFeed, nOfMFromFlow, rankAlerts, riverFromFlow } from "@/lib/home";
import { CHANGES, LATEST, RECORD, fakeFetch } from "./data";

describe("CVSS 3.x desde el vector", () => {
  it.each([
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10],
    ["CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", 6.5],
    ["CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H", 7.8],
    ["CVSS:3.0/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0],
  ])("%s → %s (ejemplos de la especificación)", (v, want) => {
    expect(cvss3BaseScore(v)).toBe(want);
  });

  it("CVSS 2.0, 4.0 y vectores rotos no dan nota: el portal no la inventa", () => {
    expect(cvss3BaseScore("AV:N/AC:L/Au:N/C:P/I:P/A:P")).toBeNull();
    expect(cvss3BaseScore("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N")).toBeNull();
    expect(cvss3BaseScore("CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBeNull();
    expect(cvss3BaseScore("CVSS:3.1/AV:N/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBeNull();
    expect(baseScoreOf(undefined)).toBeNull();
  });

  it("el plano no saca fichas de su celda: en móvil caben menos y el resto va como «+n»", () => {
    expect(chipsThatFit(88)).toBeLessThan(chipsThatFit(144));
    for (const w of [60, 88, 144, 400]) {
      const n = chipsThatFit(w);
      expect(n).toBeGreaterThanOrEqual(1);
      expect((n + 1) * 17).toBeLessThanOrEqual(Math.max(w, 2 * 17));
    }
  });

  it("Roundup de la especificación: sin errores de coma flotante", () => {
    expect(roundup(4.02)).toBe(4.1);
    expect(roundup(4.0)).toBe(4);
  });
});

describe("datos de la portada", () => {
  const item = { id: "VS-CVE-2099-1001", level: "A" as const, types: ["level_up"], lastChange: "2099-03-01T16:05:00Z" };

  it("de cada registro: fabricante, CVSS, EPSS y el tipo solo si las reglas lo publican", () => {
    expect(homeAlert(item, RECORD).cvss).toBeNull(); // sin `severity`, sin nota
    const vs = RECORD.database_specific.vuln_sentinel;
    const a = homeAlert(item, {
      ...RECORD,
      severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }],
      database_specific: { vuln_sentinel: { ...vs, signals: { ...vs.signals, epss: { score: 0.42, percentile: 0.5 } } } },
    });
    expect(a.record).toBe("ok");
    expect(a.cvss).toBe(9.8);
    expect(a.epss).toBe(0.42);
    expect(homeAlert(item, RECORD).epss).toBeNull(); // sin EPSS, sin cifra
    expect(a.device).toBe("generic");
    const b: VulnRecord = {
      ...RECORD,
      database_specific: { vuln_sentinel: { ...RECORD.database_specific.vuln_sentinel, level_reason: ["B.exposed_product:vpn"] } },
    };
    expect(homeAlert({ ...item, level: "B" }, b).device).toBe("firewall");
  });

  it("sin registro (error o fuera del tope): tipo desconocido y sin cifras inventadas", () => {
    expect(homeAlert(item, "error")).toMatchObject({ record: "error", device: "generic", cvss: null, epss: null, vendor: null });
    expect(homeAlert(item, undefined).record).toBe("skipped");
  });

  it("ordena por urgencia (A → C) y, dentro, lo más reciente primero", () => {
    const mk = (id: string, lastChange: string) => ({ id, level: "A" as const, types: [], lastChange });
    const r = rankAlerts({ A: [mk("a1", "2099-03-01T01:00:00Z"), mk("a2", "2099-03-01T02:00:00Z")], B: [], C: [{ ...mk("c1", "2099-03-01T03:00:00Z"), level: "C" }] });
    expect(r.map((x) => x.id)).toEqual(["a2", "a1", "c1"]);
  });

  it("«N de M» dice su vía y no mezcla: documento del día o feed completo", () => {
    const { doc } = exampleFlow();
    const f = nOfMFromFlow(doc);
    expect(f).toMatchObject({ via: "flow", source: "/v1/today/flow.json", m: doc.counts.ingested, n: doc.counts.A + doc.counts.B + doc.counts.C });
    const g = nOfMFromFeed({ day: "2099-03-01", total: 10, counts: { A: 1, B: 0, C: 2, none: 7 }, particles: [], complete: false });
    expect(g).toMatchObject({ via: "feed", source: "/v1/feed/all/changes", n: 3, m: 10, complete: false });
  });

  it("el río lleva cada CVE del documento en orden de observación y las cifras del documento", () => {
    const { doc } = exampleFlow();
    const r = riverFromFlow(doc);
    expect(r.items).toHaveLength(doc.cves.length);
    expect(r.stages).toEqual(doc.counts);
    const at = r.items.map((i) => i.at);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(r.bySource.reduce((n, s) => n + s.n, 0)).toBe(doc.cves.length);
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("portada", () => {
  const ROUTES = {
    "/v1/feed/alerts/changes": CHANGES,
    "/v1/feed/alerts/latest.json": LATEST,
    "/v1/vulns/VS-CVE-2099-1001.json": RECORD,
  };

  it("con datos reales: plano y gravedad de la API; sin documento del día, el río sale «previsto» y F del feed", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES, calls)));
    renderAt("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Qué vulnerabilidades piden actuar hoy");
    const plan = await screen.findByTestId("plan-summary");
    expect(plan).toHaveTextContent("Equipo sin clasificar");
    const river = screen.getByRole("figure", { name: "De lo publicado hoy a lo que pide actuar" });
    expect(await within(river).findByTestId("chart-planned")).toHaveTextContent("404");
    // Sin documento del día, F sale del feed completo y lo dice.
    const nofm = screen.getByRole("figure", { name: "Lo que pide actuar hoy" });
    expect(within(nofm).getByText("/v1/feed/all/changes")).toBeInTheDocument();
    // Ninguna etiqueta de ejemplo con datos reales.
    expect(screen.queryByTestId("example-tag")).toBeNull();
    expect(calls.every((u) => u.startsWith("/v1/"))).toBe(true);
  });

  it("con ?ejemplo no llama a la API y todo va rotulado «ejemplo»", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderAt("/?ejemplo");
    expect(fetch).not.toHaveBeenCalled();
    const figs = screen.getAllByRole("figure");
    expect(figs.length).toBe(4);
    for (const f of figs) expect(f).toHaveAttribute("data-status", "example");
    expect(screen.getByTestId("n-of-m")).toHaveAttribute("data-via", "flow");
  });

  it("si la API falla, el plano lo dice (fail-closed) y el resto de la portada sigue", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    renderAt("/");
    const alerts = await screen.findAllByRole("alert");
    expect(alerts[0]).toHaveTextContent("el estado de las alertas es desconocido");
    expect(screen.getByRole("heading", { name: "Cómo saber que la alerta es nuestra" })).toBeInTheDocument();
  });
});
