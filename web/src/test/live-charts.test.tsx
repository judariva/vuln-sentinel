import { describe, expect, it } from "vitest";
import { isTodayFlow, type TodayFlow } from "@/engine/contract";
import { exampleFlow } from "@/fixtures/todayFlow";
import { discardCounts, sourceRuns } from "@/lib/flow11";
import { beatsFromFlow, beatsFromHead, clockFrom, funnelFromFeed, funnelFromFlow, funnelSimulated } from "@/lib/liveCharts";
import { pulseFromFlow } from "@/lib/pulse";
import doc11 from "./fixtures/today-flow-1.1.0.json";

/** Documento 1.1.0 del contrato de VS-API-2 (`tests/fixtures/today-flow/today-flow-1.1.0.json`). */
const D11 = doc11 as unknown as TodayFlow;

describe("flow.json 1.1.0: campos nuevos opcionales", () => {
  it("el documento 1.1.0 lo acepta el lector de 1.0 y trae sus campos nuevos", () => {
    expect(isTodayFlow(D11)).toBe(true);
    expect(discardCounts(D11)).toMatchObject({ alerted: 2, not_eligible_baseline: 1 });
    expect(sourceRuns(D11)).toHaveLength(3);
  });

  it("en un 1.0.0 no hay campos nuevos: null, nunca ceros inventados", () => {
    const { doc } = exampleFlow();
    expect(discardCounts(doc)).toBeNull();
    expect(sourceRuns(doc)).toBeNull();
  });

  it("un recuento con la forma mal es ausente, no un dato", () => {
    expect(discardCounts({ ...D11, discard_counts: { alerted: 2 } } as unknown as TodayFlow)).toBeNull();
  });
});

describe("K · embudo", () => {
  it("con discard_counts (1.1.0): los anillos de la demo, todos reales, y el total es counts.ingested (D-6)", () => {
    const k = funnelFromFlow(D11);
    expect(k.via).toBe("flow");
    expect(k.stages.map((s) => s.n)).toEqual([3, 2, 2, 2]);
    expect(k.stages[0].n).toBe(D11.counts.ingested);
    expect(k.stages[3].n).toBe(discardCounts(D11)!.alerted);
    expect(k.simulatedStages).toEqual([]);
    expect(k.out).toEqual({ A: 1, B: 1, C: 0 });
    expect(k.split.C).toBe(0);
  });

  it("con 1.0.0: entran · elegibles · piden actuar; «candidatas» fuera (C-1) y el embudo nunca crece", () => {
    const { doc } = exampleFlow();
    const k = funnelFromFlow(doc);
    const shown = k.stages.filter((s) => !s.hidden);
    expect(shown.map((s) => s.label)).toEqual(["CVE revisadas hoy", "son elegibles", "piden actuar"]);
    expect(shown.map((s) => s.n)).toEqual([doc.counts.ingested, doc.counts.eligible, doc.counts.A + doc.counts.B + doc.counts.C]);
    expect(k.stages.some((s) => /candidatas/.test(s.label))).toBe(false);
    expect(k.simulatedStages).toEqual([]);
    for (const f of [k, funnelFromFlow(D11), funnelFromFeed(1180, { A: 2, B: 2, C: 2 })]) {
      for (let i = 1; i < 4; i++) expect(f.stages[i].n).toBeLessThanOrEqual(f.stages[i - 1].n);
    }
  });

  it("del feed: total y niveles reales; los anillos del medio, simulados con la proporción de la demo", () => {
    const k = funnelFromFeed(1180, { A: 2, B: 2, C: 2 });
    expect(k.stages.map((s) => s.n)).toEqual([1180, 412, 38, 6]);
    expect(k.simulatedStages).toEqual([1, 2]);
  });

  it("CA-2: del feed, el último anillo son CVE con nivel, no alertas (ADR-0038)", () => {
    const k = funnelFromFeed(2, { A: 1, B: 1, C: 0 });
    expect(k.stages[3]).toEqual({ n: 2, label: "con nivel A, B o C" });
    expect(k.stages.map((s) => s.label)).not.toContain("piden actuar");
    // Con documento, el último anillo sí son alertas y conserva su rótulo.
    expect(funnelFromFlow(D11).stages[3].label).toBe("piden actuar");
  });

  it("lo que cae en cada anillo sale de los recuentos (la demo: 65 %, 91 %, 84 %)", () => {
    const k = funnelSimulated();
    expect(k.drop.map((d) => Math.round(d * 100))).toEqual([65, 91, 84]);
    // Sin alertas no llega nada abajo.
    expect(funnelFromFeed(10, { A: 0, B: 0, C: 0 }).drop[2]).toBe(1);
  });
});

describe("J · latido", () => {
  it("con source_runs: cada lectura real, y la que falló deja la fuente sin respuesta hasta la siguiente", () => {
    const b = beatsFromFlow(D11);
    expect(b.simulatedRuns).toBe(false); // las dos fuentes traen sus lecturas
    const ghsa = b.rows.find((r) => r.name === "ghsa")!;
    expect(ghsa.runs).toHaveLength(1);
    expect(ghsa.down).toHaveLength(1);
    const [a, z] = ghsa.down[0];
    expect(z).toBeGreaterThan(a);
    expect(b.rows.find((r) => r.name === "cvelistv5")!.runs).toHaveLength(1);
  });

  it("sin source_runs (1.0.0): las lecturas son simuladas, los tramos sin respuesta reales", () => {
    const { doc } = exampleFlow({ down: true });
    const b = beatsFromFlow(doc);
    expect(b.simulatedRuns).toBe(true);
    expect(b.rows.every((r) => r.runs === null)).toBe(true);
    const osv = b.rows.find((r) => r.name === "OSV")!;
    // 12:30–13:02 de un tramo de 12:00 a 14:00: del 25 % al 52 %.
    expect(b.spanMin).toBe(120);
    expect(osv.down[0][0]).toBeCloseTo(0.25, 2);
    expect(osv.down[0][1]).toBeCloseTo(32 / 60 / 2 + 0.25, 2);
    expect(b.rows.filter((r) => r.down.length)).toHaveLength(1);
  });

  it("de la cabeza: una fuente caída nunca sale al día y su tramo llega hasta ahora", () => {
    const b = beatsFromHead("2099-03-01T18:00:00Z", [
      { name: "kev", status: "ok", since: "2099-02-20T00:00:00Z" },
      { name: "osv", status: "unknown", since: "2099-03-01T12:00:00Z" },
    ]);
    expect(b.rows[0]).toMatchObject({ ok: true, down: [], downSince: null });
    expect(b.rows[1].ok).toBe(false);
    expect(b.rows[1].down).toEqual([[0.75, 1]]);
    expect(b.rows[1].downSince).toBe("2099-03-01T12:00:00Z");
  });
});

describe("B · reloj", () => {
  it("con documento: el total y los niveles son sus counts (D-6), no la lista", () => {
    const { doc } = exampleFlow();
    const c = clockFrom(pulseFromFlow(doc), doc);
    expect(c.total).toBe(doc.counts.ingested);
    expect(c.levels).toEqual({ A: doc.counts.A, B: doc.counts.B, C: doc.counts.C });
    expect(c.hours).toHaveLength(24);
    // Cada alerta en su hora, dentro de la hora.
    for (const a of c.alerts) expect(Math.floor(a.h)).toBe(Number(doc.cves.find((x) => x.id === a.id)!.observed_at!.slice(11, 13)));
  });

  it("ventana móvil de 24 h: la hora en curso al final, las de ayer sin dato (null, no cero)", () => {
    const { doc } = exampleFlow(); // generado a las 14:00 UTC
    const c = clockFrom(pulseFromFlow(doc), doc);
    expect(c.slots).toHaveLength(24);
    expect(c.slots[23].hour).toBe(14);
    expect(c.slots[0].hour).toBe(15);
    expect(c.slots.filter((s) => s.v === null)).toHaveLength(9); // 15:00–23:00 de ayer
    expect(c.slots[9]).toEqual({ hour: 0, v: 0 });
    expect(c.windowAlerts).toHaveLength(c.alerts.length);
    for (const a of c.windowAlerts) expect(c.slots[Math.floor(a.pos)].hour).toBe(a.hour);
  });
});
