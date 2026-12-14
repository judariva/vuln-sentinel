import { afterEach, describe, expect, it, vi } from "vitest";
import type { MetricRow } from "@/api/types";
import { buildModel } from "@/engine/adapter";
import { isTodayFlow, type TodayFlow } from "@/engine/contract";
import { beatsFromFlow, beatsFromHead } from "@/lib/liveCharts";
import { heartbeatFromFlow, pulseFromFlow } from "@/lib/pulse";
import { loadFeedAlerts } from "@/lib/feedAlerts";
import { loadSourcesPage, sourceRows, toStates } from "@/lib/sourcesHealth";
import { bumpOf, radarOf, RADAR_AXES } from "@/lib/trendCharts";
import { addDays } from "@/lib/trends";
import { CHANGES, DAY, LATEST, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * VS-DATA-2: ninguna cifra del portal es falsa. Ni un 0 donde no hay dato, ni un recuento que mezcla
 * universos, ni un documento válido descartado. Todo ficticio.
 */

afterEach(() => vi.unstubAllGlobals());

const clone = () => structuredClone(flow11) as unknown as Record<string, unknown> & { cves: Record<string, unknown>[]; sources: Record<string, unknown>[] };

describe("I10 · el validador acepta lo que el esquema permite", () => {
  it("observed_at: null en una CVE no descarta el documento", () => {
    const d = clone();
    d.cves[0].observed_at = null;
    expect(isTodayFlow(d)).toBe(true);
  });

  it("since: null en una fuente no descarta el documento", () => {
    const d = clone();
    d.sources[0].since = null;
    expect(isTodayFlow(d)).toBe(true);
  });

  it("agente con started_at, finished_at y duration_s a null (el esquema los permite)", () => {
    const d = clone();
    const withAgent = d.cves.find((c) => c.agent);
    expect(withAgent).toBeTruthy();
    Object.assign(withAgent!.agent as object, { started_at: null, finished_at: null, duration_s: null });
    expect(isTodayFlow(d)).toBe(true);
  });

  it("sigue rechazando lo que el esquema no permite (mutante: una fecha que no es fecha)", () => {
    const d = clone();
    d.cves[0].observed_at = "ayer";
    expect(isTodayFlow(d)).toBe(false);
    const e = clone();
    e.sources[0].since = 7;
    expect(isTodayFlow(e)).toBe(false);
  });
});

describe("F1, F2 y F4 · salud de las fuentes", () => {
  const states = toStates([{ name: "ghsa", status: "ok", since: `${DAY}T13:05:00Z` }]);

  it("F2: una lectura correcta con finished_at: null cuenta (su hora es la de inicio)", () => {
    const [row] = sourceRows(states, [{ source: "ghsa", status: "ok", started_at: `${DAY}T15:00:00Z`, finished_at: null }]);
    expect(row.lastOk).toBe(`${DAY}T15:00:00Z`);
    expect(row.runs).toBe(1);
  });

  it("F2: gana la lectura correcta más reciente, tenga o no fin", () => {
    const [row] = sourceRows(states, [
      { source: "ghsa", status: "ok", started_at: `${DAY}T13:00:00Z`, finished_at: `${DAY}T13:00:30Z` },
      { source: "ghsa", status: "ok", started_at: `${DAY}T17:00:00Z`, finished_at: null },
      { source: "ghsa", status: "unknown", started_at: `${DAY}T18:00:00Z`, finished_at: `${DAY}T18:00:10Z` },
    ]);
    expect(row.lastOk).toBe(`${DAY}T17:00:00Z`);
  });

  const head = (sources: unknown) => ({ ...CHANGES, feed: "all", modified: `${DAY}T17:46:00Z`, sources });

  it("F4: con sources: [] en la cabeza, usa las fuentes del documento del día", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head([]), "/v1/today/flow.json": flow11 })));
    const data = await loadSourcesPage(new AbortController().signal);
    const names = (flow11.sources as { name: string }[]).map((s) => s.name).sort();
    expect(data.rows.map((r) => r.name)).toEqual(names);
  });

  it("F4 (mutante): con fuentes en la cabeza, mandan las de la cabeza", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head([{ name: "solo-cabeza", status: "ok", since: `${DAY}T13:05:00Z` }]), "/v1/today/flow.json": flow11 })));
    const data = await loadSourcesPage(new AbortController().signal);
    expect(data.rows.map((r) => r.name)).toEqual(["solo-cabeza"]);
  });

  it("F1: con 1 000 lecturas (el tope del contrato) el recuento es un mínimo; con menos, exacto", async () => {
    const name = (flow11.sources as { name: string }[])[0].name;
    const runs = (n: number) => Array.from({ length: n }, (_, i) => ({ source: name, started_at: new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 60_000).toISOString(), finished_at: null, status: "ok", items_seen: 0, items_new: 0, error_class: null }));
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head(null), "/v1/today/flow.json": { ...flow11, source_runs: runs(1000) } })));
    const cut = await loadSourcesPage(new AbortController().signal);
    expect(cut.runsCut).toBe(true);
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/all/changes": head(null), "/v1/today/flow.json": { ...flow11, source_runs: runs(999) } })));
    const whole = await loadSourcesPage(new AbortController().signal);
    expect(whole.runsCut).toBe(false);
  });
});

describe("I5 / H9 · las alertas vigentes cuentan aunque no hayan cambiado hoy", () => {
  it("loadFeedAlerts da las vigentes de latest.json (sin las retiradas), no solo las del día", async () => {
    const latest = {
      ...LATEST,
      alerts: [
        ...LATEST.alerts,
        { id: "VS-CVE-2099-0002", modified: "2099-02-20T10:00:00Z", level: "B", sha256: "f".repeat(64), withdrawn: true, withdrawn_at: "2099-02-21T00:00:00Z" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/alerts/latest.json": latest })));
    const f = await loadFeedAlerts(new AbortController().signal);
    // Hoy cambiaron dos (1001 y 1004); vigentes hay tres (0001 es de ayer); la retirada no cuenta.
    expect(f.alerts).toHaveLength(2);
    expect(f.active).toBe(3);
  });
});

const row = (day: string, metric: string, dimension: string, value: number): MetricRow => ({ day, metric, dimension, value });

describe("T5 y T6 · radar y ranking", () => {
  const to = "2099-02-28";

  it("T6: «Sin clasificar» es un eje del radar y la suma por tipo es funnel.alerted del periodo", () => {
    const rows = [
      row(to, "funnel.alerted", "A", 2),
      row(to, "funnel.alerted", "C", 3),
      row(to, "alerts.by_device_type", "A:server", 1),
      row(to, "alerts.by_device_type", "A:unknown", 1),
      row(to, "alerts.by_device_type", "C:unknown", 3),
    ];
    const p = radarOf(rows, to);
    expect(RADAR_AXES.map((a) => a.type)).toContain("unknown");
    const alerted = rows.filter((r) => r.metric === "funnel.alerted").reduce((n, r) => n + r.value, 0);
    expect(p.counts!.last30.reduce((n, v) => n + v, 0)).toBe(alerted);
  });

  it("T6: el ranking deja fuera las alertas sin fabricante, pero las cuenta", () => {
    const rows = [
      row(to, "alerts.by_vendor", "A:fortinet", 3),
      row(addDays(to, -1), "alerts.by_vendor", "B:ivanti", 1),
      row(to, "alerts.by_vendor", "B:unknown", 9),
    ];
    const q = bumpOf(rows, to);
    expect(q.vendors).not.toContain("unknown");
    expect(q.unattributed).toBe(9);
  });

  it("T5: los avisos revisados por tipo salen de ingested.by_device_type si la API los trae", () => {
    const rows = [row(to, "alerts.by_device_type", "A:server", 1), row(to, "ingested.by_device_type", "server", 400), row(to, "ingested.by_device_type", "unknown", 100)];
    const p = radarOf(rows, to);
    expect(p.simulatedReviewed).toBe(false);
    const i = RADAR_AXES.findIndex((a) => a.type === "server");
    const u = RADAR_AXES.findIndex((a) => a.type === "unknown");
    expect(p.reviewed[i]).toBe(1);
    expect(p.reviewed[u]).toBe(0.25);
    expect(p.reviewedCounts![i]).toBe(400);
  });

  it("T5 (mutante): sin ingested.by_device_type, los revisados siguen simulados y lo dicen", () => {
    const p = radarOf([row(to, "alerts.by_device_type", "A:server", 1)], to);
    expect(p.simulatedReviewed).toBe(true);
    expect(p.reviewedCounts).toBeNull();
  });

  it("T6: un tipo fuera de la taxonomía suma en «Sin clasificar», no se pierde", () => {
    const rows = [row(to, "funnel.alerted", "B", 2), row(to, "alerts.by_device_type", "B:smart_tv", 2), row(to, "ingested.by_device_type", "smart_tv", 50)];
    const p = radarOf(rows, to);
    const u = RADAR_AXES.findIndex((a) => a.type === "unknown");
    expect(p.counts!.last30[u]).toBe(2);
    expect(p.reviewedCounts![u]).toBe(50);
  });
});

describe("I10 · En vivo con los campos que el esquema deja a null", () => {
  // La CVE 0 (con agente) entra en la ventana de 2 h; la 1 se queda sin hora; ghsa cae sin `since`.
  const nulls = () => {
    const d = clone();
    d.cves[0].observed_at = "2099-01-15T11:00:00Z";
    Object.assign(d.cves[0].agent as object, { started_at: null, finished_at: null, duration_s: null });
    d.cves[1].observed_at = null;
    Object.assign(d.sources[1], { status: "unknown", since: null });
    expect(isTodayFlow(d)).toBe(true);
    return d as unknown as TodayFlow;
  };

  it("la escena no inventa horas: sin observed_at no hay pista; sin inicio ni fin del agente, tampoco tramo", () => {
    const d = nulls();
    const m = buildModel({ status: "ok", doc: d, example: false }, { status: "ok", generatedAt: d.generated_at, modified: d.generated_at, sources: [] });
    expect(m.tracks.map((t) => t.id)).not.toContain("VS-CVE-2099-0101");
    const t0 = m.tracks.find((t) => t.id === "VS-CVE-2099-0100");
    expect(t0).toBeTruthy();
    expect(t0!.tStart).toBeNull();
    expect(t0!.tEnd).toBeNull();
    expect(m.counts).toEqual(d.counts);
  });

  it("el pulso no cuenta en ninguna hora la CVE sin observed_at, pero sí en el total", () => {
    const d = nulls();
    const p = pulseFromFlow(d);
    expect(p.hours.reduce((n, h) => n + h.n, 0)).toBe(d.cves.length - 1);
    expect(p.total).toBe(d.cves.length);
    const hb = heartbeatFromFlow(d);
    expect(hb.beats.find((b) => b.name === "ghsa")!.sinceMin).toBeNull();
  });

  it("una fuente caída sin since sale sin respuesta en toda la ventana (fail-closed), en las dos vías", () => {
    const d = nulls();
    const flowRow = beatsFromFlow(d).rows.find((r) => r.name === "ghsa")!;
    expect(flowRow.ok).toBe(false);
    expect(flowRow.down).toEqual([[0, 1]]);
    const headRow = beatsFromHead(d.generated_at, [{ name: "ghsa", status: "unknown", since: null }]).rows[0];
    expect(headRow.down).toEqual([[0, 1]]);
  });
});
