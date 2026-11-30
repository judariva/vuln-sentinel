import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MetricRow } from "@/api/types";
import { getSigned } from "@/lib/signed";
import { cost, detectionCases, kevCoherence, misses } from "@/lib/transparency";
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
    expect(misses([row("2099-02-28", "misses.count", "", 0)])).toEqual({ total: 0, days: 1 });
    expect(cost([row("2099-02-28", "cost.eur", "azure", 2.5), row("2099-02-27", "cost.eur", "azure", 1)])?.total).toBe(3.5);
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
    expect(screen.getByTestId("v7")).toHaveTextContent("Todavía sin datos");
    expect(screen.getByTestId("v10")).toHaveTextContent("Todavía sin datos: la métrica sale con el cálculo diario de las 05:00 UTC.");
    expect(screen.getByTestId("v5-cases-A")).toHaveTextContent("1");
    expect(screen.getByTestId("v5-cases-B")).toHaveTextContent("sin dato");
    expect(screen.getByTestId("v6")).toHaveTextContent("Días con algún caso: 1");
  });

  it("la página con V7 = 0 y V10 con datos: «Todavía ningún caso» y cada cifra con sus casos", () => {
    const rows = [
      ...METRICS.rows,
      row("2099-02-28", "misses.count", "", 0),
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
    expect(screen.getByTestId("v7")).toHaveTextContent("0 Todavía ningún caso en 1 día con dato.");
    expect(screen.getByTestId("v10")).toHaveTextContent("A que están en KEV: 1 de 1 caso.");
    expect(screen.getByTestId("v10")).toHaveTextContent("Altas de KEV sin A nuestra: 0 de 0 casos.");
    expect(screen.getByTestId("v10")).toHaveTextContent("todavía ningún caso.");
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
