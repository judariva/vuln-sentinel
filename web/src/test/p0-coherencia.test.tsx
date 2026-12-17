import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { evidenceText } from "@/engine/adapter";
import { setLang } from "@/i18n";
import "@/i18n/live";
import "@/i18n/howto";
import "@/i18n/today";
import "@/i18n/transparency";
import liveEn from "@/i18n/live.en";
import liveEs from "@/i18n/live.es";
import howtoEn from "@/i18n/howto.en";
import howtoEs from "@/i18n/howto.es";
import todayEn from "@/i18n/today.en";
import todayEs from "@/i18n/today.es";
import en from "@/i18n/en";
import es from "@/i18n/es";
import { screenName } from "@/routes";
import { METRICS, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

// UI-VS-P0 · integración final de la capa de presentación (fase 1).

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Códigos de evidencia de la API (`src/vs/feed/today.py`): ninguno puede salir como texto. */
const RAW_CODE = /\b(agent_disabled|documents_signed|not_in_product|source_runs_(unknown|ok)|no_event_today|claims_(rejected|verified)|tools_denied|urls_blocked|budget_stops|e5_(refused|confirmed))\b/;

/** Documento con el agente apagado, como lo publica la API. */
function agentOff() {
  const d = structuredClone(flow11) as unknown as { controls: { id: string; state: string; events: number; evidence: string }[]; cves: { agent: unknown }[]; in_progress: unknown[] };
  const ids = ["CTL-001", "CTL-002", "CTL-003", "CTL-004", "CTL-006", "CTL-022", "CTL-028"];
  d.controls = d.controls.map((c) => (ids.includes(c.id) ? { id: c.id, state: "planned", events: 0, evidence: "agent_disabled" } : c));
  for (const c of d.cves) c.agent = null;
  d.in_progress = [];
  return d;
}

describe("P0 · tarea 1: En vivo con el agente apagado, sin estación del agente ni códigos crudos", () => {
  it.each([
    ["es", "/en-vivo", "publicaciones firmadas"],
    ["en", "/en/live", "signed publications"],
  ] as const)("%s: la escena no dibuja la estación del agente y la evidencia pasa por i18n", async (lang, path, signed) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/today/flow.json": agentOff() })));
    renderAt(path);
    const scene = await screen.findByTestId("live-scene");
    expect(scene.querySelector('[data-station="agent"]')).toBeNull();
    for (const k of ["src", "sign", "watch"]) expect(scene.querySelector(`[data-station="${k}"]`)).not.toBeNull();
    // Lo que oye un lector de pantalla (<desc>) y lo que se pinta no lleva ningún código.
    expect(scene.textContent).not.toMatch(RAW_CODE);
    const sign = scene.querySelector('[data-station="sign"]') as SVGElement;
    expect(sign.querySelector("desc")!.textContent).toContain(signed);
    sign.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const detail = await screen.findByTestId("detail");
    await waitFor(() => expect(detail).toHaveTextContent(signed));
    expect(document.body.textContent).not.toMatch(RAW_CODE);
    expect(lang).toMatch(/es|en/);
  });

  it("un código que la web no conoce no sale: sale un texto genérico; una frase (ejemplo) se deja como viene", async () => {
    await setLang("es");
    expect(evidenceText({ evidence: "agent_disabled", events: 0 })).toBe("El agente de IA todavía no está activo.");
    expect(evidenceText({ evidence: "codigo_nuevo_de_la_api", events: 3 })).not.toContain("codigo_nuevo");
    expect(evidenceText({ evidence: "4 de 4 fuentes con estado OK.", events: 4 })).toBe("4 de 4 fuentes con estado OK.");
  });

  it("con ?ejemplo la estación del agente sigue, rotulada como ejemplo", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/en-vivo?ejemplo");
    const scene = await screen.findByTestId("live-scene");
    expect(scene.querySelector('[data-station="agent"]')).not.toBeNull();
    expect(screen.getByTestId("example-tag")).toBeInTheDocument();
  });
});

describe("P0 · tarea 2: un nombre para el agente de IA", () => {
  const OLD = /Agente investigador|Agente acotado|Investigación con IA|Bounded agent|Research agent|La IA\b|The AI\b(?! agent)/;
  it.each([
    ["live es", liveEs],
    ["live en", liveEn],
    ["howto es", howtoEs],
    ["howto en", howtoEn],
  ] as const)("%s: ningún nombre antiguo del agente", (_n, dict) => {
    // «La IA podría…» (la tecnología, en la amenaza de la escena) no es el nombre del agente.
    const hits = Object.entries(dict).filter(([k, v]) => k !== "live.st.agent.threat" && OLD.test(v)).map(([k]) => k);
    expect(hits).toEqual([]);
  });

  it.each([
    ["live.st.agent.title", "El agente de IA", "The AI agent"],
    ["live.tour.3.title", "El agente de IA", "The AI agent"],
    ["live.agent.title", "El agente de IA", "The AI agent"],
  ] as const)("%s se llama «el agente de IA»", (k, a, b) => {
    expect((liveEs as Record<string, string>)[k]).toBe(a);
    expect((liveEn as Record<string, string>)[k]).toBe(b);
  });
});

describe("P0 · tarea 3: En vivo", () => {
  it("«avisan» ya no está: se dice «dan alerta» (es) y el inglés dice lo mismo", () => {
    expect(Object.values(liveEs).filter((v) => /\bavisan?\b/.test(v))).toEqual([]);
    expect(liveEs["live.funnel.note"]).toBe("Toda CVE entra en el feed; solo A, B y C dan alerta.");
    expect(liveEs["live.funnel.note.feed"]).toContain("la carga inicial no da alerta");
    expect(liveEn["live.funnel.note"]).toBe("Every CVE goes into the feed; only A, B and C alert.");
  });

  it("la tarjeta del agente en modo ejemplo lleva la marca «Datos de ejemplo» dentro del bloque", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/en-vivo?ejemplo");
    const mark = await screen.findByTestId("bay-ag-example");
    expect(mark).toHaveTextContent("Datos de ejemplo");
    expect(mark.closest("section, [data-slot=card]")).toBe(document.getElementById("bay-ag")!.closest("section, [data-slot=card]"));
  });
});

describe("P0 · tarea 4: Hoy, un solo título para el gráfico de antigüedad", () => {
  it("«Días desde la publicación», sin «abiertas», y sin claves sueltas", () => {
    expect(todayEs["today.age.title"]).toBe("Días desde la publicación");
    expect(todayEn["today.age.title"]).toBe("Days since publication");
    expect(Object.values(todayEs).filter((v) => /abiertas?/i.test(v))).toEqual([]);
    expect(Object.values(todayEn).filter((v) => /have been open/i.test(v))).toEqual([]);
    expect(todayEs).not.toHaveProperty("today.open.table");
    for (const k of ["vpn", "mail", "router", "db", "agent", "storage"]) expect(todayEs).not.toHaveProperty(`today.sim.${k}`);
  });
});

describe("P0 · tarea 5: navegación y pie", () => {
  it("el enlace del pie a las guías se llama como la página, y «Referencia de la API» titula la pestaña", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    const foot = screen.getByRole("navigation", { name: "Pie" });
    const link = within(foot).getByRole("link", { name: "Guías" });
    expect(link).toHaveAttribute("href", "/docs/guias#usar-el-feed");
    expect(within(foot).queryByRole("link", { name: "Feed y API" })).toBeNull();
    expect(screenName("/docs/guias")).toBe("Guías");
    expect(screenName("/docs/referencia")).toBe("Referencia de la API");
    cleanup();
    await setLang("en");
    expect(screenName("/en/docs/reference")).toBe("API reference");
    await setLang("es");
  });

  it("nav.sources y nav.metrics ya no existen", () => {
    for (const d of [es, en]) for (const k of ["nav.sources", "nav.metrics", "foot.feed"]) expect(d).not.toHaveProperty(k);
  });
});

describe("P0 · tarea 6: código y textos muertos de En vivo", () => {
  it("sin claves live.top/fix/cve/step/why", () => {
    for (const d of [liveEs, liveEn]) expect(Object.keys(d).filter((k) => /^live\.(top|fix|cve|step|why)\./.test(k))).toEqual([]);
  });
  it("lib/live.ts no existe", async () => {
    const { existsSync } = await import("node:fs");
    expect(existsSync("src/lib/live.ts")).toBe(false);
  });
});

describe("P0 · tarea 7: Transparencia", () => {
  it("el rótulo del embudo cuenta evaluaciones, la columna de p50 y p95 dice qué cuenta y el filtro es «con categoría»", async () => {
    const { default: tEs } = await import("@/i18n/transparency.es");
    const { default: tEn } = await import("@/i18n/transparency.en");
    expect(tEs["transparency.funnel.unit"]).toBe("evaluaciones");
    expect(tEn["transparency.funnel.unit"]).toBe("evaluations");
    expect(tEs["transparency.detection.col.cases"]).toBe("Evaluaciones con alerta ese día");
    expect(tEs["metrics.detection.caption"]).toContain("no es el tamaño de muestra");
    expect(tEn["metrics.detection.caption"]).toContain("not the sample size");
    expect(tEs["transparency.kevMissed.desc"]).toContain("productos con categoría");
    expect(tEs["transparency.kevMissed.desc"]).not.toContain("productos expuestos");
    expect(tEn["transparency.kevMissed.desc"]).toContain("products with a category");
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("../docs/metrics/queries.sql", "utf8");
    expect(sql).not.toMatch(/en productos expuestos/);
    expect(sql).toContain("category IS NOT NULL");
  });

  it("la tabla de detección muestra la columna con su nombre real", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": METRICS })));
    renderAt("/transparencia");
    expect(await screen.findByRole("columnheader", { name: "Evaluaciones con alerta ese día" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Casos" })).toBeNull();
  });
});

describe("P0 · tarea 8: Tendencias, el marco del radar", () => {
  it("con el polígono «revisadas» simulado, el marco sale «simulado» aunque las alertas sean reales", async () => {
    const rows = [
      ...METRICS.rows,
      { day: "2099-02-28", metric: "alerts.by_device_type", dimension: "A:server", value: 2 },
      { day: "2099-02-20", metric: "alerts.by_device_type", dimension: "B:router", value: 1 },
    ];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    renderAt("/tendencias");
    await screen.findByTestId("waves-summary");
    await waitFor(() => expect(document.querySelector('[data-chart="radar"]')).toHaveAttribute("data-status", "simulated"));
  });

  it("con las dos series reales, el marco es «real»", async () => {
    const rows = [
      ...METRICS.rows,
      { day: "2099-02-28", metric: "alerts.by_device_type", dimension: "A:server", value: 2 },
      { day: "2099-02-28", metric: "ingested.by_device_type", dimension: "server", value: 20 },
    ];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/metrics/daily.json": { ...METRICS, rows } })));
    renderAt("/tendencias");
    await screen.findByTestId("waves-summary");
    await waitFor(() => expect(document.querySelector('[data-chart="radar"]')).toHaveAttribute("data-status", "real"));
  });
});

