import { describe, expect, it } from "vitest";
import { riverDeck } from "@/charts/RiverFlow";
import { FLOW_DEVICE_TYPES_13, isTodayFlow, type TodayFlow } from "@/engine/contract";
import { deviceTypeCounts } from "@/lib/flow11";
import { exampleFlow } from "@/fixtures/todayFlow";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { heroPlan, PLAN_COLS, PLAN_ROWS } from "@/home/plan";
import { simulatedDay } from "@/home/simulated";
import { DEVICE_KINDS, alertName, dayFromFlow, funnelSteps, riverFates } from "@/lib/day";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * El número del día (D-6 de VS-FRONT-5): las cifras de portada, Hoy y En vivo salen SOLO de
 * `flow.json`. El fixture 1.1.0 es el que genera la API (rama de VS-API-2,
 * `tests/fixtures/today-flow/today-flow-1.1.0.json`), copiado tal cual.
 */

const doc11 = flow11 as unknown as TodayFlow;

describe("documento del día 1.1.0", () => {
  it("el fixture de la API pasa la comprobación de forma del portal (1.x)", () => {
    expect(isTodayFlow(doc11)).toBe(true);
  });

  it("total = counts.ingested y alertas = discard_counts.alerted; desgloses que suman el total", () => {
    const d = dayFromFlow(doc11);
    expect(d.total).toBe(doc11.counts.ingested);
    expect(d.alerted).toBe(doc11.discard_counts!.alerted);
    expect(d.alerted).toBe(doc11.counts.A + doc11.counts.B + doc11.counts.C);
    expect(Object.values(d.discards!).reduce((a, b) => a + b, 0)).toBe(d.total);
    expect(Object.values(d.devices!).reduce((a, b) => a + b, 0)).toBe(d.total);
    expect(d.alerts.map((a) => a.level)).toEqual(["A", "B"]);
    expect(d.alerts[0]).toMatchObject({ vendor: expect.any(String), device: expect.any(String) });
  });

  it("con el documento recortado, el número del día sigue siendo el de los recuentos, no la lista", () => {
    const cut: TodayFlow = { ...doc11, complete: false, cves: doc11.cves.slice(0, 1) };
    const d = dayFromFlow(cut);
    expect(d.total).toBe(doc11.counts.ingested);
    expect(d.alerted).toBe(doc11.discard_counts!.alerted);
    expect(d.alerts.length).toBeLessThan(d.alerted);
  });

  it("recuentos que no suman o con valores fuera de contrato cuentan como ausentes (y el gráfico dirá «simulado»)", () => {
    const bad: TodayFlow = { ...doc11, discard_counts: { ...doc11.discard_counts, alerted: 99 }, device_type_counts: { ...doc11.device_type_counts, server: -1 } };
    const d = dayFromFlow(bad);
    expect(d.discards).toBeNull();
    expect(d.devices).toBeNull();
    // Sin desglose, «piden actuar» sale de A + B + C.
    expect(d.alerted).toBe(doc11.counts.A + doc11.counts.B + doc11.counts.C);
    const weird = dayFromFlow({ ...doc11, cves: doc11.cves.map((c) => ({ ...c, cvss_score: 11, epss: -1, vendor: "<b>x</b>", device_type: "toaster" as never })) });
    for (const a of weird.alerts) expect(a).toMatchObject({ cvss: null, epss: null, vendor: null, device: null });
  });

  it("tipos de 1.3.0: un 1.1.0 los lee a cero, uno nuevo con sus valores, y a medias no vale", () => {
    const old = dayFromFlow(doc11).devices!;
    for (const k of FLOW_DEVICE_TYPES_13) expect(old[k]).toBe(0);
    const { unknown, ...rest } = doc11.device_type_counts!;
    const next = { ...rest, unknown: 0, web_app: unknown!, library: 0, iot_ot: 0, os: 0 };
    expect(dayFromFlow({ ...doc11, device_type_counts: next }).devices!.web_app).toBe(unknown);
    expect(deviceTypeCounts(doc11)).toMatchObject({ web_app: 0, os: 0 });
    const half = { ...rest, unknown: 0, web_app: unknown! };
    expect(dayFromFlow({ ...doc11, device_type_counts: half }).devices).toBeNull();
    expect(deviceTypeCounts({ ...doc11, device_type_counts: half })).toBeNull();
  });

  it("un 1.0.0 no trae desgloses: el embudo y el río salen de `counts`", () => {
    const { doc } = exampleFlow();
    const d = dayFromFlow(doc);
    expect(d.discards).toBeNull();
    const steps = funnelSteps(d, doc.counts);
    expect(steps.map((s) => s.n)).toEqual([doc.counts.ingested, doc.counts.eligible, doc.counts.candidates, d.alerted, doc.counts.A]);
    const f = riverFates(d, doc.counts);
    expect(f.d1 + f.d2 + f.A + f.B + f.C).toBe(d.total);
  });

  it("con desglose, el embudo del problema baja de lo publicado a lo que se explota, y el río suma el total", () => {
    const { doc } = exampleFlow11();
    const d = dayFromFlow(doc);
    // El ejemplo cuadra como un documento real: si no, saldría «simulado» en `?ejemplo`.
    expect(d.discards).not.toBeNull();
    expect(d.devices).not.toBeNull();
    expect(d.alerts.length).toBeLessThan(d.alerted);
    const steps = funnelSteps(d, doc.counts).map((s) => s.n);
    expect(steps[0]).toBe(d.total);
    expect(steps[3]).toBe(d.alerted);
    expect(steps[4]).toBe(d.byLevel.A);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeLessThanOrEqual(steps[i - 1]!);
    const f = riverFates(d, doc.counts);
    expect(f.d1 + f.d2 + f.A + f.B + f.C).toBe(d.total);
  });

  it("el día simulado cuadra como uno real (desgloses que suman, alertas = A + B + C)", () => {
    const d = simulatedDay(new Date("2099-01-01T00:00:00Z"));
    expect(Object.values(d.discards!).reduce((a, b) => a + b, 0)).toBe(d.total);
    expect(Object.values(d.devices!).reduce((a, b) => a + b, 0)).toBe(d.total);
    expect(d.alerts).toHaveLength(d.alerted);
    expect(funnelSteps(d, null).map((s) => s.n)).toEqual([1180, 412, 38, 6, 2]);
  });
});

describe("plano de equipos", () => {
  it("siete tipos × tres filas; cada alerta con tipo, en la casilla de su fabricante", () => {
    const d = simulatedDay();
    const p = heroPlan(d);
    expect(p.types).toHaveLength(PLAN_COLS);
    expect(p.cells).toHaveLength(PLAN_COLS * PLAN_ROWS);
    expect(p.cells.filter((c) => c.alert)).toHaveLength(6);
    for (const c of p.cells.filter((x) => x.alert)) expect(c.alert!.device).toBe(c.type);
    expect(p.hidden).toBe(0);
  });

  it("dos alertas del mismo fabricante y tipo: la más urgente en su casilla, la otra a una libre o a la cuenta", () => {
    const base = simulatedDay();
    const twin = { ...base.alerts[0], id: "x-2", level: "C" as const };
    const p = heroPlan({ ...base, alerts: [twin, ...base.alerts] });
    const fw = p.cells.filter((c) => c.type === "firewall_vpn" && c.alert);
    expect(fw[0].alert!.level).toBe("A");
    expect(fw.length + p.hidden).toBe(2);
  });

  it("con los once tipos, salen los siete con alertas más urgentes y ninguna alerta se pierde de la cuenta", () => {
    const base = simulatedDay();
    // Una alerta por tipo: las A, en los cuatro de 1.3.0; las C, en los otros siete.
    const alerts = DEVICE_KINDS.map((device, i) => ({
      ...base.alerts[0],
      id: `x-${i}`,
      device,
      level: (FLOW_DEVICE_TYPES_13 as readonly string[]).includes(device) ? ("A" as const) : ("C" as const),
    }));
    const p = heroPlan({ ...base, alerts });
    expect(p.types).toEqual(expect.arrayContaining([...FLOW_DEVICE_TYPES_13]));
    expect(p.types).toEqual(DEVICE_KINDS.filter((k) => p.types.includes(k)));
    expect(p.typed).toBe(11);
    expect(p.cells.filter((c) => c.alert).length + p.hidden).toBe(11);
    expect(p.hidden).toBe(4);
  });

  it("sin tipo de equipo (1.0.0) no hay de dónde sacar el plano", () => {
    const { doc } = exampleFlow();
    expect(heroPlan(dayFromFlow(doc)).typed).toBe(0);
  });

  it("los nombres que salen en los rótulos son cortos y nunca vacíos", () => {
    expect(alertName({ id: "VS-CVE-2099-1", vendor: null, product: null })).toBe("VS-CVE-2099-1");
    expect(alertName({ id: "x", vendor: "acme", product: "acme-httpd" })).toBe("acme-httpd");
    expect(alertName({ id: "x", vendor: "orbit", product: "gateway" })).toBe("orbit gateway");
    expect(alertName({ id: "x", vendor: null, product: "a".repeat(40) }, 10)).toHaveLength(10);
  });
});

describe("río: la baraja del día", () => {
  it("lleva los destinos en su proporción exacta, y A, B y C nunca se redondean a cero", () => {
    const deck = riverDeck({ d1: 768, d2: 406, A: 2, B: 2, C: 2 });
    const n = (k: string) => deck.filter((f) => f === k).length;
    expect(deck).toHaveLength(1180);
    expect([n("d1"), n("d2"), n("A"), n("B"), n("C")]).toEqual([768, 406, 2, 2, 2]);
    const big = riverDeck({ d1: 50_000, d2: 9_000, A: 1, B: 0, C: 3 });
    expect(big.length).toBeLessThanOrEqual(2400 + 4);
    expect(big.filter((f) => f === "A")).toHaveLength(1);
    expect(big.filter((f) => f === "B")).toHaveLength(0);
  });

  it("es determinista (misma semilla, mismo orden)", () => {
    const f = { d1: 10, d2: 5, A: 1, B: 1, C: 1 };
    expect(riverDeck(f)).toEqual(riverDeck(f));
  });
});
