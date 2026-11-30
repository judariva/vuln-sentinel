import { describe, expect, it } from "vitest";
import type { MetricRow } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { exampleFlow } from "@/fixtures/todayFlow";
import { bumpOf, flowGraph, flowSimulated, radarOf, waves30, wavesExample, yearExample, yearOf } from "@/lib/trendCharts";
import doc11 from "./fixtures/today-flow-1.1.0.json";

const row = (day: string, metric: string, dimension: string, value: number): MetricRow => ({ day, metric, dimension, value }) as MetricRow;

describe("E y N", () => {
  it("con alguna fila son reales: E empieza en el primer día con dato y un hueco entre medias es «sin dato», no cero", () => {
    const rows = [
      row("2099-02-20", "funnel.alerted", "B", 1),
      row("2099-02-28", "funnel.alerted", "A", 1),
      row("2099-02-28", "funnel.alerted", "C", 2),
    ];
    const e = waves30(rows, "2099-02-28");
    expect(e.simulated).toBe(false);
    // Decisión 5 (VS-FRONT-IA-1): solo días reales, sin relleno antes del primero.
    expect(e.days).toHaveLength(9);
    expect(e.days[0]).toEqual({ day: "2099-02-20", v: { A: 0, B: 1, C: 0 } });
    expect(e.days[8].v).toEqual({ A: 1, B: 0, C: 2 });
    expect(e.days[7].v).toBeNull();
    const y = yearOf(rows, "2099-02-28");
    expect(y.simulated).toBe(false);
    // Empieza en lunes y acaba en el último día.
    expect(new Date(`${y.days[0].day}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(y.days.at(-1)).toEqual({ day: "2099-02-28", v: 3, A: 1 });
  });

  it("sin ninguna fila: E vacía y N todo «sin dato», nunca la demo (decisión 5)", () => {
    const e = waves30([], "2099-02-28");
    expect(e.simulated).toBe(false);
    expect(e.days).toEqual([]);
    const y = yearOf([], "2099-02-28");
    expect(y.simulated).toBe(false);
    expect(y.days.every((d) => d.v === null)).toBe(true);
  });

  it("la demo solo existe para el modo ejemplo, rotulada", () => {
    const e = wavesExample([], "2099-02-28");
    expect(e.simulated).toBe(true);
    expect(e.days[29].v).toEqual({ A: 2, B: 2, C: 2 });
    expect(yearExample([], "2099-02-28").simulated).toBe(true);
    // Con filas de ejemplo, los 30 días enteros.
    expect(wavesExample([row("2099-02-28", "funnel.alerted", "A", 1)], "2099-02-28").days).toHaveLength(30);
  });
});

describe("Q · ranking", () => {
  it("suma alerts.by_vendor por semana, sin «unknown», y ordena por puesto", () => {
    const rows = [
      row("2099-02-27", "alerts.by_vendor", "A:fortinet", 3),
      row("2099-02-28", "alerts.by_vendor", "B:ivanti", 1),
      row("2099-02-20", "alerts.by_vendor", "C:ivanti", 4),
      row("2099-02-28", "alerts.by_vendor", "B:unknown", 9),
      row("2098-01-01", "alerts.by_vendor", "B:viejo", 9),
    ];
    const q = bumpOf(rows, "2099-02-28");
    expect(q.simulated).toBe(false);
    expect(q.vendors).toEqual(["ivanti", "fortinet"]);
    expect(q.score[0][7]).toBe(1);
    expect(q.score[0][6]).toBe(4);
    expect(q.rank[7]).toEqual([1, 0]); // esta semana: fortinet 1.º
  });

  it("sin la métrica, seis fabricantes ficticios con nombre propio (no «fabricante N»)", () => {
    const q = bumpOf([], "2099-02-28");
    expect(q.simulated).toBe(true);
    expect(q.vendors).toHaveLength(6);
    expect(q.vendors.some((v) => /fabricante/i.test(v))).toBe(false);
    for (const r of q.rank) expect([...r].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("P · radar", () => {
  it("alerts.by_device_type: últimos 30 días frente a los 30 anteriores; revisados, simulados", () => {
    const rows = [row("2099-02-28", "alerts.by_device_type", "A:firewall_vpn", 4), row("2099-01-10", "alerts.by_device_type", "B:server", 2)];
    const p = radarOf(rows, "2099-02-28");
    expect(p.simulatedAlerts).toBe(false);
    expect(p.counts!.last30[3]).toBe(4);
    expect(p.counts!.prev30[0]).toBe(2);
    expect(p.last30[3]).toBe(1);
    expect(radarOf([], "2099-02-28").simulatedAlerts).toBe(true);
  });
});

describe("O · flujo", () => {
  it("con discard_reason (1.1.0): fuente → limpieza → reglas y nivel, y cuadra con las CVE", () => {
    const g = flowGraph(doc11 as unknown as TodayFlow);
    expect(g.via).toBe("flow11");
    const fromSources = g.links.filter((l) => l.from.startsWith("s:")).reduce((n, l) => n + l.value, 0);
    expect(fromSources).toBe(3);
    expect(g.links).toContainEqual({ from: "s:cvelistv5", to: "m:not_eligible_baseline", value: 1 });
    expect(g.links).toContainEqual({ from: "m:pass", to: "l:A", value: 1 });
  });

  it("con 1.0.0: lo que entra en «pasan la limpieza» es lo que sale", () => {
    const { doc } = exampleFlow();
    const g = flowGraph(doc);
    expect(g.via).toBe("flow10");
    const inPass = g.links.filter((l) => l.to === "m:pass").reduce((n, l) => n + l.value, 0);
    const outPass = g.links.filter((l) => l.from === "m:pass").reduce((n, l) => n + l.value, 0);
    expect(inPass).toBe(outPass);
    expect(inPass + g.links.filter((l) => l.to === "m:clean").reduce((n, l) => n + l.value, 0)).toBe(doc.cves.length);
  });

  it("sin documento, el de la demo (A, B y C son hilos de 2)", () => {
    const g = flowSimulated();
    expect(g.via).toBe("simulated");
    expect(g.links.filter((l) => l.to.startsWith("l:")).map((l) => l.value)).toEqual([2, 2, 2]);
  });
});
