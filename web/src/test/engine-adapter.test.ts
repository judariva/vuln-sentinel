import { describe, expect, it } from "vitest";
import { buildModel, WINDOW_MIN, type HeadInput } from "@/engine/adapter";
import { STATION_KEYS } from "@/engine/catalog";
import { isTodayFlow, type ControlState, type TodayFlow } from "@/engine/contract";
import { census, packetAt, phaseAt, plan, type Phase } from "@/engine/sim";
import { exampleFlow } from "@/fixtures/todayFlow";

/**
 * adapter/ y sim/ (ADR-0028). La regla que más importa: el portal nunca enseña como activo un
 * control sin evidencia (THR-021: una cifra o un estado que no sale de la API).
 */

const HEAD_OK: HeadInput = {
  status: "ok",
  generatedAt: "2099-03-01T18:00:00Z",
  modified: "2099-03-01T17:55:00Z",
  sources: [
    { name: "cisa-kev", status: "ok", since: "2099-03-01T00:00:00Z" },
    { name: "cvelistv5", status: "ok", since: "2099-03-01T00:00:00Z" },
  ],
};
const ok = (doc: TodayFlow) => ({ status: "ok" as const, doc, example: true });
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe("contrato del documento del día", () => {
  it("el fixture de ejemplo cumple la forma de ADR-0029", () => {
    expect(isTodayFlow(exampleFlow().doc)).toBe(true);
    expect(isTodayFlow(exampleFlow({ down: true, noSign: true }).doc)).toBe(true);
  });

  it.each([
    ["sin kind", (d: Record<string, unknown>) => delete d.kind],
    ["versión 2", (d: Record<string, unknown>) => (d.schema_version = "2.0.0")],
    ["CVE con nivel raro", (d: Record<string, unknown>) => ((d.cves as Record<string, unknown>[])[0].level_final = "D")],
    ["control con estado raro", (d: Record<string, unknown>) => ((d.controls as Record<string, unknown>[])[0].state = "ok")],
    ["recuento negativo", (d: Record<string, unknown>) => ((d.counts as Record<string, number>).A = -1)],
    // VS-REV-1: recuentos enteros que cuadran, y motivos con la forma de `REASON_RE`.
    ["recuento con decimales", (d: Record<string, unknown>) => ((d.counts as Record<string, number>).none += 0.5)],
    ["niveles que no suman ingested", (d: Record<string, unknown>) => ((d.counts as Record<string, number>).none += 1)],
    ["candidatas distintas de B + C", (d: Record<string, unknown>) => ((d.counts as Record<string, number>).candidates += 1)],
    ["motivo que no es texto", (d: Record<string, unknown>) => (((d.cves as Record<string, Record<string, unknown>>[])[0].rules.reason as unknown) = [42])],
    ["motivo con marcado", (d: Record<string, unknown>) => (((d.cves as Record<string, Record<string, unknown>>[])[0].rules.reason as unknown) = ["<img src=x>"])],
    ["más de 8 motivos", (d: Record<string, unknown>) => (((d.cves as Record<string, Record<string, unknown>>[])[0].rules.reason as unknown) = Array(9).fill("A.kev_cisa"))],
    ["id que no es de alerta", (d: Record<string, unknown>) => ((d.cves as Record<string, unknown>[])[0].id = "<img src=x>")],
  ])("forma rota (%s) → no pasa", (_, breakIt) => {
    const d = clone(exampleFlow().doc) as unknown as Record<string, unknown>;
    breakIt(d);
    expect(isTodayFlow(d)).toBe(false);
  });
});

describe("estado de los controles", () => {
  it("con el documento, cada estación sale del estado que calcula el servidor", () => {
    const m = buildModel(ok(exampleFlow().doc), HEAD_OK);
    expect(m.stations.src.st).toBe("active");
    expect(m.stations.agent.st).toBe("blocked");
    expect(m.stations.agent.n).toBeGreaterThan(0);
    expect(m.stations.sign.st).toBe("active");
    expect(m.stations.watch.st).toBe("planned");
  });

  it("sin el dato de un control, su estación sale desconocida, nunca activa", () => {
    const m = buildModel(ok(exampleFlow({ noSign: true }).doc), HEAD_OK);
    expect(m.stations.sign.st).toBe("degraded");
    expect(m.stations.sign.ev).toContain("CTL-014");
  });

  it("una fuente en UNKNOWN deja la entrada como desconocida y lo registra", () => {
    const m = buildModel(ok(exampleFlow({ down: true }).doc), HEAD_OK);
    expect(m.stations.src.st).toBe("degraded");
    expect(m.events.some((e) => e.ctl === "CTL-012" && e.st === "degraded")).toBe(true);
    expect(m.tracks.some((c) => c.late)).toBe(true);
  });

  it("documento sin controles: ninguna estación sale activa", () => {
    const d = clone(exampleFlow().doc);
    d.controls = [];
    const m = buildModel(ok(d), HEAD_OK);
    for (const k of STATION_KEYS) expect(m.stations[k].st).toBe("degraded");
  });

  it("«activo» sin eventos o sin evidencia no cuenta como activo", () => {
    const d = clone(exampleFlow().doc);
    for (const c of d.controls) if (c.id === "CTL-014") c.events = 0;
    for (const c of d.controls) if (c.id === "CTL-012") c.evidence = " ";
    const m = buildModel(ok(d), HEAD_OK);
    expect(m.stations.sign.st).toBe("degraded");
    expect(m.stations.src.st).toBe("degraded");
  });

  it("propiedad: con cualquier combinación de controles, «activo» exige todos activos con evidencia", () => {
    const states: ControlState[] = ["active", "blocked", "degraded", "planned"];
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) {
      const d = clone(exampleFlow().doc);
      d.controls = d.controls
        .filter(() => rnd() > 0.15)
        .map((c) => ({ ...c, state: states[Math.floor(rnd() * 4)], events: rnd() > 0.2 ? c.events : 0 }));
      const m = buildModel(ok(d), HEAD_OK);
      const agentCtls = ["CTL-001", "CTL-002", "CTL-004", "CTL-006"].map((id) => d.controls.find((c) => c.id === id));
      if (m.stations.agent.st === "active") {
        expect(agentCtls.every((c) => c && c.state === "active" && c.events > 0)).toBe(true);
      }
      for (const k of STATION_KEYS) expect(["active", "blocked", "degraded", "planned"]).toContain(m.stations[k].st);
    }
  });

  it("sin documento del día (404): agente, firma y vigilante «previsto»; la entrada, de la cabeza del índice", () => {
    const m = buildModel({ status: "absent" }, HEAD_OK);
    expect(m.stations.src.st).toBe("active");
    expect(m.stations.agent.st).toBe("planned");
    expect(m.stations.sign.st).toBe("planned");
    expect(m.stations.watch.st).toBe("planned");
    expect(m.tracks).toEqual([]);
    expect(m.events).toEqual([]);
    expect(m.counts).toBeNull();
  });

  it("documento que falla o llega roto: lo que depende de él, desconocido (no previsto)", () => {
    for (const shape of [true, false]) {
      const m = buildModel({ status: "error", shape }, HEAD_OK);
      for (const k of ["agent", "sign", "watch"] as const) expect(m.stations[k].st).toBe("degraded");
    }
  });

  it("fuentes sanas con el valor real del contrato del feed (ok, en minúsculas) salen activas", () => {
    const m = buildModel({ status: "absent" }, { ...HEAD_OK, sources: [{ name: "osv", status: "ok", since: "2099-03-01T00:00:00Z" }] } as HeadInput);
    expect(m.stations.src.st).toBe("active");
  });

  it("la entrada sin dato de fuentes, o con una caída, no sale activa", () => {
    expect(buildModel({ status: "absent" }, { status: "error" }).stations.src.st).toBe("degraded");
    expect(buildModel({ status: "absent" }, { ...HEAD_OK, sources: null } as HeadInput).stations.src.st).toBe("degraded");
    expect(buildModel({ status: "absent" }, { ...HEAD_OK, sources: [] } as HeadInput).stations.src.st).toBe("degraded");
    const down = buildModel({ status: "absent" }, { ...HEAD_OK, sources: [{ name: "osv", status: "unknown", since: "2099-03-01T16:00:00Z" }] } as HeadInput);
    expect(down.stations.src.st).toBe("degraded");
    expect(down.stations.src.ev).toContain("La fuente osv está en «Sin datos» desde las 16:00 UTC");
    const half = buildModel({ status: "absent" }, { ...HEAD_OK, sources: [{ name: "osv", status: "partial", since: "2099-03-01T16:00:00Z" }] } as HeadInput);
    expect(half.stations.src.ev).toContain("La fuente osv está en «Parcial» desde las 16:00 UTC");
  });
});

describe("simulación", () => {
  const m = buildModel(ok(exampleFlow().doc), HEAD_OK);
  const plans = plan(m.tracks);
  const ORDER: Phase[] = ["in", "queue", "agent", "post", "wait", "out", "feed"];

  it("cada CVE avanza sin volver atrás y sin posiciones NaN", () => {
    for (const p of plans) {
      let last = -1;
      for (let t = 0; t <= WINDOW_MIN; t += 0.25) {
        const ph = phaseAt(p, t);
        if (ph === null) continue;
        const i = ORDER.indexOf(ph);
        expect(i, `${p.track.id} en ${t}`).toBeGreaterThanOrEqual(last);
        last = i;
        const s = packetAt(p, t);
        if (s) expect(s.p.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("los conteos de la escena son los del modelo", () => {
    for (const t of [0, 30, 60, 90, WINDOW_MIN]) {
      const n = census(plans, t);
      const total = Object.values(n).reduce((a, b) => a + b, 0);
      expect(total).toBe(m.tracks.filter((c) => c.tObs <= t).length);
    }
  });

  it("el nivel visible nunca está por debajo del de las reglas después de decidir (max)", () => {
    const rank = { none: 0, C: 1, B: 2, A: 3 };
    for (const p of plans) {
      const s = packetAt(p, p.pub ?? p.atSign);
      if (s?.lv) expect(rank[s.lv]).toBeGreaterThanOrEqual(rank[p.track.rulesLevel]);
    }
  });

  it("los eventos del registro caen dentro de la ventana y en orden", () => {
    const ts = m.events.map((e) => e.t);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
    expect(ts.every((t) => t >= 0 && t <= WINDOW_MIN)).toBe(true);
  });
});
