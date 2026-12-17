import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CostDoc, MetricRow } from "@/api/types";
import { getSigned } from "@/lib/signed";
import { detectionCases, kevCoherence, misses, monthCost } from "@/lib/transparency";
import type { Jwk } from "@/lib/verify";
import { MetricsView } from "@/pages/Metrics";
import { METRICS } from "./data";

/** V9 (firma en cada página, sobre los mismos bytes) y V5–V10 de Transparencia (VS-FRONT-IA-2, 14 y 16). */

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function signed(doc: string, kid = "test-1") {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as Jwk;
  const head = b64url(new TextEncoder().encode(JSON.stringify({ alg: "ES256", b64: false, crit: ["b64"], kid })));
  const input = new Uint8Array([...new TextEncoder().encode(`${head}.`), ...new TextEncoder().encode(doc)]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, input));
  return { jws: `${head}..${b64url(sig)}`, key: { ...pub, kid } };
}

/** API falsa que sirve bytes tal cual: el documento puede cambiar entre una petición y la siguiente. */
function rawFetch(serve: (path: string) => string | null) {
  return async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, "");
    const body = serve(path);
    return body === null ? new Response("{}", { status: 404 }) : new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("V9: firma sobre los mismos bytes que se pintan", () => {
  it("firma válida: comprobada, y el documento pintado es el de esos bytes", async () => {
    const doc = '{"alerts":[],"generated_at":"2099-03-01T18:00:00Z"}';
    const { jws, key } = await signed(doc);
    vi.stubGlobal("fetch", vi.fn(rawFetch((p) => (p === "/doc.json" ? doc : p === "/doc.json.jws" ? jws : p.endsWith("keys.json") ? JSON.stringify({ keys: [key] }) : null))));
    const r = await getSigned("/doc.json", new AbortController().signal);
    expect(r.signature).toMatchObject({ ok: true, kid: "test-1" });
    expect(r.doc).toEqual(JSON.parse(doc));
  });

  it("si el documento cambia entre dos lecturas, se comprueba lo leído una vez: no cuadra con la firma del otro", async () => {
    const signedDoc = '{"v":1}';
    const { jws, key } = await signed(signedDoc);
    let n = 0;
    // La primera lectura del documento trae OTROS bytes; una segunda traería los firmados.
    vi.stubGlobal("fetch", vi.fn(rawFetch((p) => (p === "/doc.json" ? (n++ === 0 ? '{"v":2}' : signedDoc) : p === "/doc.json.jws" ? jws : p.endsWith("keys.json") ? JSON.stringify({ keys: [key] }) : null))));
    const r = await getSigned("/doc.json", new AbortController().signal);
    expect(r.doc).toEqual({ v: 2 });
    expect(r.signature).toMatchObject({ ok: false, reason: "signature" });
    expect(n).toBe(1); // el documento se pidió una sola vez
  });

  it("sin firma servida: «sin comprobar», nunca «válida»", async () => {
    vi.stubGlobal("fetch", vi.fn(rawFetch((p) => (p === "/doc.json" ? "{}" : null))));
    const r = await getSigned("/doc.json", new AbortController().signal);
    expect(r.signature).toMatchObject({ ok: false, reason: "unavailable" });
  });
});

const row = (day: string, metric: string, dimension: string, value: number): MetricRow => ({ day, metric, dimension, value });

describe("Transparencia: cifras con su número de casos", () => {
  it("V5: casos de detección = alertas de ese nivel ese día", () => {
    expect(detectionCases(METRICS.rows, "2099-02-28")).toEqual({ A: 1, B: null, C: 2 });
  });

  it("V7 y V8: null sin filas; 0 publicado es un dato", () => {
    expect(misses(METRICS.rows)).toBeNull();
    expect(misses([row("2099-02-28", "misses.count", "", 0)])).toEqual({ total: 0, days: 1, eligible: null });
    // El denominador (`misses.eligible`) se suma en el periodo; un 0 publicado es un dato.
    expect(misses([row("2099-02-27", "misses.count", "", 1), row("2099-02-28", "misses.count", "", 0), row("2099-02-27", "misses.eligible", "", 4), row("2099-02-28", "misses.eligible", "", 0)])).toEqual({ total: 1, days: 2, eligible: 4 });
    // R9: el coste sale del documento mensual, no de sumar `cost.eur` de las métricas diarias.
    const doc: CostDoc = { from: "2099-01", to: "2099-02", months: [{ month: "2099-02", cost_eur: 11.75, cost_observed: true, cost_by_provider: { azure: 10, cloudflare: 1.75 } }, { month: "2099-01", cost_eur: 0, cost_observed: false, cost_by_provider: {} }] };
    expect(monthCost(doc, "2099-02")).toEqual({ total: 11.75, byProvider: [{ provider: "azure", eur: 10 }, { provider: "cloudflare", eur: 1.75 }] });
    expect(monthCost(doc, "2099-01")).toBeNull(); // sin medición: no es un coste de 0 €
    expect(monthCost(doc, "2098-12")).toBeNull();
    expect(monthCost(null, "2099-02")).toBeNull();
  });

  it("V10: sumas del periodo y mediana con las filas por CVE, no con las medianas diarias", () => {
    expect(kevCoherence(METRICS.rows)).toBeNull();
    const rows = [
      row("2099-02-27", "kev_coherence.a_total", "", 2),
      row("2099-02-27", "kev_coherence.a_in_kev", "", 1),
      row("2099-02-27", "kev_coherence.kev_total", "", 1),
      row("2099-02-27", "kev_coherence.kev_not_a", "", 0),
      row("2099-02-27", "kev_coherence.lead_days", "CVE-2099-0001", 1),
      row("2099-02-27", "kev_coherence.lead_days_p50", "", 1),
      row("2099-02-28", "kev_coherence.a_total", "", 1),
      row("2099-02-28", "kev_coherence.a_in_kev", "", 1),
      row("2099-02-28", "kev_coherence.kev_total", "", 3),
      row("2099-02-28", "kev_coherence.kev_not_a", "", 1),
      row("2099-02-28", "kev_coherence.kev_not_a_cve", "CVE-2099-0009", 1),
      row("2099-02-28", "kev_coherence.lead_days", "CVE-2099-0002", 3),
      row("2099-02-28", "kev_coherence.lead_days", "CVE-2099-0003", 10),
      row("2099-02-28", "kev_coherence.lead_days_p50", "", 6.5),
    ];
    expect(kevCoherence(rows)).toEqual({ days: 2, aTotal: 3, aInKev: 2, kevTotal: 4, kevNotA: 1, kevNotACves: ["CVE-2099-0009"], leadP50: 3, leadN: 3 });
  });

  it("la página: V7 siempre visible y V10 «todavía sin datos» si la API no la publica", () => {
    render(
      <MemoryRouter>
        <MetricsView doc={METRICS} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("v7")).toHaveTextContent("Sin datos");
    expect(screen.getByTestId("v10")).toHaveTextContent("Sin datos: la API todavía no publica esta métrica en el periodo.");
    expect(screen.getByTestId("v10")).not.toHaveTextContent("05:00");
    expect(screen.getByTestId("v5-cases-A")).toHaveTextContent("1");
    expect(screen.getByTestId("v5-cases-B")).toHaveTextContent("sin dato");
    expect(screen.getByTestId("v6")).toHaveTextContent("Días con algún caso: 1");
  });

  it("la página con V7 = 0 y V10 con datos: «Todavía ningún caso» y cada cifra con sus casos", () => {
    const rows = [
      ...METRICS.rows,
      row("2099-02-28", "misses.count", "", 0),
      row("2099-02-28", "misses.eligible", "", 0),
      row("2099-02-28", "kev_coherence.a_total", "", 1),
      row("2099-02-28", "kev_coherence.a_in_kev", "", 1),
      row("2099-02-28", "kev_coherence.kev_total", "", 0),
      row("2099-02-28", "kev_coherence.kev_not_a", "", 0),
      row("2099-02-28", "kev_coherence.lead_days_n", "", 0),
    ];
    render(
      <MemoryRouter>
        <MetricsView doc={{ ...METRICS, rows }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("v7")).toHaveTextContent("Sin casos que evaluar en el periodo.");
    expect(screen.getByTestId("v7")).not.toHaveTextContent("0 de 0");
    expect(screen.getByTestId("v10")).toHaveTextContent("A que están en KEV: 1 de 1 caso.");
    expect(screen.getByTestId("v10")).toHaveTextContent("Altas de KEV sin A nuestra: 0 de 0 casos.");
    expect(screen.getByTestId("v10")).toHaveTextContent("todavía ningún caso.");
    expect(screen.getByTestId("v10")).toHaveTextContent("Ventaja de la A sobre el alta en KEV, en días");
  });

  const renderV6 = (extra: MetricRow[]) => {
    render(
      <MemoryRouter>
        <MetricsView doc={{ ...METRICS, rows: [...METRICS.rows, ...extra] }} />
      </MemoryRouter>,
    );
    return screen.getByTestId("v6");
  };

  it("V6 con `kev_lead.n`: el número de casos del periodo, no los días", () => {
    const v6 = renderV6([row("2099-02-28", "kev_lead.n", "", 3), row("2099-02-27", "kev_lead.n", "", 0)]);
    expect(v6).toHaveTextContent("Casos en el periodo: 3.");
    expect(v6).not.toHaveTextContent("Días con algún caso");
    expect(v6).not.toHaveTextContent("sin el número de casos");
  });

  it("V6 con `kev_lead.n` solo en parte del periodo: los días de antes, aparte", () => {
    // METRICS trae la mediana del 28 sin `n`; el 27 ya trae los dos.
    const v6 = renderV6([row("2099-02-27", "kev_lead.p50_minutes", "", 120), row("2099-02-27", "kev_lead.n", "", 2)]);
    expect(v6).toHaveTextContent("Casos en el periodo: 2. Más 1 día con algún caso sin el número de casos.");
  });
});

describe("V7 · «X de N»: el denominador son las altas en CISA KEV del periodo (cifra 2)", () => {
  const v7 = (extra: MetricRow[]) => {
    render(
      <MemoryRouter>
        <MetricsView doc={{ ...METRICS, rows: [...METRICS.rows, ...extra] }} />
      </MemoryRouter>,
    );
    return screen.getByTestId("v7");
  };

  it("con N pequeño: «X de N» y ningún porcentaje", () => {
    const el = v7([row("2099-02-28", "misses.count", "", 1), row("2099-02-28", "misses.eligible", "", 4)]);
    expect(el).toHaveTextContent("1 de 4 altas en CISA KEV del periodo");
    expect(el).not.toHaveTextContent("%");
  });

  it("con N = 1 en singular", () => {
    expect(v7([row("2099-02-28", "misses.count", "", 0), row("2099-02-28", "misses.eligible", "", 1)])).toHaveTextContent("0 de 1 alta en CISA KEV del periodo");
  });

  it("con N ≥ 10: «X de N» y el porcentaje, sumando los días del periodo", () => {
    const el = v7([
      row("2099-02-27", "misses.count", "", 1),
      row("2099-02-27", "misses.eligible", "", 6),
      row("2099-02-28", "misses.count", "", 2),
      row("2099-02-28", "misses.eligible", "", 6),
    ]);
    expect(el).toHaveTextContent("3 de 12 altas en CISA KEV del periodo");
    expect(el).toHaveTextContent("25 %");
  });

  it("con N = 9 todavía sin porcentaje; con N = 10 ya sí", () => {
    expect(v7([row("2099-02-28", "misses.count", "", 3), row("2099-02-28", "misses.eligible", "", 9)])).not.toHaveTextContent("%");
    cleanup();
    expect(v7([row("2099-02-28", "misses.count", "", 3), row("2099-02-28", "misses.eligible", "", 10)])).toHaveTextContent("30 %");
  });

  it("con N = 0: «Sin casos que evaluar en el periodo», no un 0", () => {
    const el = v7([row("2099-02-28", "misses.count", "", 0), row("2099-02-28", "misses.eligible", "", 0)]);
    expect(el).toHaveTextContent("Sin casos que evaluar en el periodo.");
    expect(el).not.toHaveTextContent("0 de");
  });

  it("sin filas: «Sin datos»", () => {
    expect(v7([])).toHaveTextContent("Sin datos");
  });

  it("la API publica el recuento pero todavía no el denominador: se dice, no se inventa N", () => {
    const el = v7([row("2099-02-28", "misses.count", "", 2)]);
    expect(el).toHaveTextContent("2 altas en CISA KEV sin alerta A o B previa; la API todavía no publica el total de altas del periodo.");
    expect(el.textContent).not.toMatch(/\d de \d/);
  });

  it("el rótulo dice qué se mide y frente a qué fecha, y que la carga inicial no cuenta", () => {
    v7([row("2099-02-28", "misses.count", "", 0), row("2099-02-28", "misses.eligible", "", 3)]);
    const card = screen.getByTestId("v7").closest("div.rounded-xl, [data-slot=card]") ?? document.body;
    expect(card).toHaveTextContent("cuándo la vimos nosotros");
    expect(card).toHaveTextContent("carga inicial");
  });
});

describe("Transparencia: textos con unidad, periodo y términos definidos (R4–R7, R11)", () => {
  it("no promete una hora de cálculo y define elegibles, candidatas, mediana y p95", () => {
    render(
      <MemoryRouter>
        <MetricsView doc={METRICS} />
      </MemoryRouter>,
    );
    const page = document.body.textContent ?? "";
    expect(page).not.toContain("05:00");
    expect(screen.getByRole("heading", { name: "Tiempo de detección, en minutos" })).toBeInTheDocument();
    expect(page).toContain("p95 (el 95 % tarda menos)");
    expect(screen.getByRole("heading", { name: "Ventaja de la primera alerta B o C sobre CISA KEV, en horas" })).toBeInTheDocument();
    expect(page).toContain("solo se comprueba la firma de la lista de alertas");
  });
});

describe("T9 · ninguna escala no lineal sin avisar", () => {
  it("las gráficas del embudo y de los tipos de cambio usan eje lineal: la barra es proporcional a la cifra", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/MetricsCharts.tsx", "utf8");
    expect(src).not.toMatch(/scale=["{]+\s*["']?sqrt/);
  });
});

describe("R9 · coste mensual desde /v1/metrics/cost.json", () => {
  const doc = { from: "2099-01", to: "2099-02", months: [{ month: "2099-02", cost_eur: 11.75, cost_observed: true, cost_by_provider: { azure: 10, cloudflare: 1.75 } }] };
  const view = (cost: typeof doc | null) => {
    const rows = [...METRICS.rows, row("2099-02-28", "cost.eur", "azure", 2.5)];
    render(
      <MemoryRouter>
        <MetricsView doc={{ ...METRICS, rows }} cost={cost} />
      </MemoryRouter>,
    );
    return screen.getByTestId("v8");
  };

  it("enseña el coste del mes del documento mensual, no la suma de las filas diarias", () => {
    const el = view(doc);
    expect(el).toHaveTextContent("11,75 €");
    expect(el).toHaveTextContent("azure 10 € · cloudflare 1,75 €");
    expect(el).not.toHaveTextContent("2,5 €");
    expect(el).toHaveTextContent("2099-02");
  });

  it("sin documento mensual: «Sin datos», aunque haya filas diarias de coste", () => {
    expect(view(null)).toHaveTextContent("Sin datos de coste del mes 2099-02.");
  });
});
