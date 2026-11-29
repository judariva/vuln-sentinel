import { describe, expect, it } from "vitest";
import type { VulnRecord } from "@/api/types";
import type { TodayFlow } from "@/engine/contract";
import { exampleFlow } from "@/fixtures/todayFlow";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { blockTree, fTabs, litCells, openRows } from "@/hoy/data";
import { openAxis } from "@/hoy/OpenLines";
import { gridCols } from "@/hoy/Radar";
import { dayFromFlow } from "@/lib/day";
import { squarify } from "@/lib/hoy";
import { RECORD } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/** Datos de Hoy (VS-FRONT-5, tramo 3) desde el contrato: F, H y L. */

const doc11 = flow11 as unknown as TodayFlow;

describe("F «N de M»", () => {
  it("con 1.1.0, las tres pestañas son reales y el motivo suma el total", () => {
    const d = dayFromFlow(doc11);
    const t = fTabs(d);
    expect(t.motivo!.reduce((s, b) => s + b.n, 0)).toBe(d.total);
    expect(t.motivo!.at(-1)).toMatchObject({ n: d.alerted, tone: "alert" });
    expect(t.tipo!.reduce((s, b) => s + b.n, 0)).toBe(d.total);
    expect(t.fab!.of).toBe(doc11.cves.length);
  });

  it("con 1.0.0 no hay de dónde sacar las pestañas: la página las rotula «simulado»", () => {
    const t = fTabs(dayFromFlow(exampleFlow().doc));
    expect(t).toEqual({ motivo: null, fab: null, tipo: null });
  });

  it("la rejilla ocupa el alto de la demo con cualquier volumen (D-10)", () => {
    expect(gridCols(1180)).toBe(59);
    // Con 70 avisos, cuadros grandes: filas/columnas ≈ 20/59, como la demo.
    const c = gridCols(70);
    expect(Math.ceil(70 / c) / c).toBeCloseTo(20 / 59, 1);
    expect(gridCols(1)).toBe(1);
  });

  it("las alertas encendidas son tantas como alertas, sin repetir cuadro, y fijas", () => {
    const lit = litCells(1180, ["A", "A", "B", "B", "C", "C"]);
    expect(lit.size).toBe(6);
    expect([...lit.values()].sort()).toEqual(["A", "A", "B", "B", "C", "C"]);
    expect(litCells(1180, ["A", "B"])).toEqual(litCells(1180, ["A", "B"]));
    expect(litCells(3, ["A", "B", "C"]).size).toBe(3);
  });
});

describe("H cuánto llevan abiertas", () => {
  const now = Date.parse("2099-03-01T14:00:00Z");
  const rec = (patch: Partial<VulnRecord["database_specific"]["vuln_sentinel"]["signals"]>): VulnRecord => ({
    ...RECORD,
    published: "2099-02-20T00:00:00Z",
    database_specific: {
      vuln_sentinel: { ...RECORD.database_specific.vuln_sentinel, signals: { ...RECORD.database_specific.vuln_sentinel.signals, ...patch } },
    },
  });
  const alert = { id: "VS-CVE-2099-1001", level: "A" as const, source: "x", observedAt: "2099-03-01T10:00:00Z", publishedAt: null, vendor: null, product: null, device: null, cvss: null, epss: null };

  it("con la fecha del aviso con arreglo y el plazo KEV (VS-API-2), todo real", () => {
    const r = rec({ fix: { available: true, versions: ["1.4.2"], first_fixed_at: "2099-02-25T00:00:00Z" }, kev: { cisa: true, due_date: "2099-03-10" } });
    const { rows, withFixDate } = openRows([alert], new Map([[alert.id, r]]), now);
    expect(rows[0]).toMatchObject({ pub: -10, fix: -5, due: 9 });
    expect(withFixDate).toBe(1);
  });

  it("con arreglo pero sin fecha, «desconocido» (gris discontinuo), nunca inventado; sin arreglo, null", () => {
    const withFix = openRows([alert], new Map([[alert.id, rec({ fix: { available: true, versions: ["1.4.2"] } })]]), now);
    expect(withFix.rows[0].fix).toBe("unknown");
    const none = openRows([alert], new Map([[alert.id, rec({ fix: { available: false, versions: [] } })]]), now);
    expect(none.rows[0].fix).toBeNull();
    // Un plazo KEV que no es una fecha no se pinta.
    const bad = openRows([alert], new Map([[alert.id, rec({ kev: { cisa: true, due_date: "mañana" } })]]), now);
    expect(bad.rows[0].due).toBeNull();
  });

  it("el eje se ensancha si las fechas reales se salen del de la demo", () => {
    expect(openAxis([])).toEqual({ d0: -16, d1: 20, step: 4 });
    const wide = openAxis([{ id: "x", level: "B", name: "x", pub: -120, fix: null, due: null }]);
    expect(wide.d0).toBeLessThanOrEqual(-120);
    expect((wide.d1 - wide.d0) / wide.step).toBeLessThanOrEqual(12);
  });
});

describe("L mapa de bloques", () => {
  it("tipos × fabricantes de las CVE listadas; el fabricante con alerta entra siempre", () => {
    const { doc } = exampleFlow11();
    const d = dayFromFlow(doc);
    const t = blockTree(d)!;
    expect(t.of).toBe(doc.cves.length);
    const n = t.tree.reduce((s, ty) => s + ty.vendors.reduce((a, v) => a + v.n, 0), 0);
    expect(n).toBe(t.of);
    for (const ty of t.tree) expect(ty.vendors.length).toBeLessThanOrEqual(4);
    const lit = t.tree.flatMap((ty) => ty.vendors.filter((v) => v.level));
    expect(lit.length).toBeGreaterThan(0);
  });

  it("sin tipo de equipo (1.0.0), no hay mapa: la página lo rotula «simulado»", () => {
    expect(blockTree(dayFromFlow(exampleFlow().doc))).toBeNull();
  });

  it("squarify llena la caja sin solaparse y respeta las áreas", () => {
    const box = { x: 0, y: 0, w: 300, h: 200 };
    const r = squarify([60, 30, 10], box);
    const area = r.map((x) => x.w * x.h);
    expect(area.reduce((a, b) => a + b, 0)).toBeCloseTo(300 * 200, 3);
    expect(area[0] / area[2]).toBeCloseTo(6, 3);
  });
});
