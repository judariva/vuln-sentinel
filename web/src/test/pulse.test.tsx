import { describe, expect, it } from "vitest";
import type { ChangeEntry } from "@/api/types";
import { exampleFlow } from "@/fixtures/todayFlow";
import { clockFrom } from "@/lib/liveCharts";
import { heartbeatFromFlow, heartbeatFromHead, pulseFromFeed, pulseFromFlow } from "@/lib/pulse";

const e = (id: string, modified: string, level: ChangeEntry["level"] = "none"): ChangeEntry => ({ id, modified, level, type: "new", sha256: "x" });

describe("B · pulso de 24 h", () => {
  it("del feed: CVE distintas por hora, las de nivel aparte, y nada de otros días", () => {
    const p = pulseFromFeed(
      "2099-03-01T14:30:00Z",
      [
        e("a", "2099-03-01T09:05:00Z"),
        e("a", "2099-03-01T09:40:00Z"), // misma CVE, misma hora: cuenta una vez
        e("b", "2099-03-01T09:10:00Z", "A"),
        e("c", "2099-03-01T13:00:00Z", "C"),
        e("d", "2099-02-28T09:00:00Z", "A"), // ayer
      ],
      true,
      [e("b", "2099-03-01T09:10:00Z", "A"), e("c", "2099-03-01T13:00:00Z", "C")],
    );
    expect(p).toMatchObject({ via: "feed", day: "2099-03-01", nowHour: 14 });
    expect(p.hours[9].n).toBe(2);
    expect(p.hours[9].alerts).toEqual([{ id: "b", level: "A" }]);
    expect(p.hours[13].alerts).toEqual([{ id: "c", level: "C" }]);
    expect(p.hours.reduce((n, h) => n + h.n, 0)).toBe(3);
  });

  it("el nivel inicial de all no es alerta; la alerta viene de alerts", () => {
    const all = [e("sin-alerta", "2099-03-01T09:00:00Z", "A"), e("alertada", "2099-03-01T09:10:00Z", "A")];
    const alerts = [e("alertada", "2099-03-01T09:10:00Z", "A")];
    const p = pulseFromFeed("2099-03-01T14:00:00Z", all, true, alerts);
    expect(p.hours[9].n).toBe(2);
    expect(p.hours[9].alerts).toEqual([{ id: "alertada", level: "A" }]);
  });

  it("el resumen del día cuenta cada CVE una vez aunque cambie en varias horas", () => {
    const p = pulseFromFeed("2099-03-01T14:00:00Z", [
      e("repetida", "2099-03-01T09:00:00Z"),
      e("repetida", "2099-03-01T10:00:00Z"),
      e("otra", "2099-03-01T11:00:00Z"),
    ], true, []);
    expect(p.hours[9].n + p.hours[10].n + p.hours[11].n).toBe(3);
    expect(p.total).toBe(2);
    expect(clockFrom(p, null).total).toBe(2);
  });

  it("del documento del día: dice su vía y cuenta lo que trae el documento", () => {
    const { doc } = exampleFlow();
    const p = pulseFromFlow(doc);
    expect(p.via).toBe("flow");
    expect(p.hours.reduce((n, h) => n + h.n, 0)).toBe(doc.cves.length);
    expect(p.hours.reduce((n, h) => n + h.alerts.length, 0)).toBe(doc.cves.filter((c) => c.level_final !== "none").length);
  });

  it("un día ya cerrado no tiene horas futuras", () => {
    expect(pulseFromFeed("2099-03-02T00:10:00Z", [], true, []).nowHour).toBe(0);
    expect(pulseFromFlow({ ...exampleFlow().doc, generated_at: "2099-03-02T00:10:00Z" }).nowHour).toBe(24);
  });
});

describe("J · latido de las fuentes", () => {
  it("del documento: ventanas UNKNOWN en minutos del día y lecturas", () => {
    const { doc } = exampleFlow({ down: true });
    const hb = heartbeatFromFlow(doc);
    const osv = hb.beats.find((b) => b.name === "OSV")!;
    expect(osv.unknown).toEqual([[12 * 60 + 30, 13 * 60 + 2]]);
    expect(osv.runs).toBe(24);
    expect(hb.via).toBe("flow");
  });

  it("de la cabeza del índice: una fuente caída nunca sale OK y su ventana sigue abierta", () => {
    const hb = heartbeatFromHead("2099-03-01T18:00:00Z", [
      { name: "kev", status: "ok", since: "2099-02-20T00:00:00Z" },
      { name: "osv", status: "unknown", since: "2099-03-01T10:00:00Z" },
    ]);
    expect(hb.beats[0]).toMatchObject({ ok: true, unknown: [], runs: null });
    expect(hb.beats[1]).toMatchObject({ ok: false, unknown: [[600, null]] });
    expect(hb.nowMin).toBe(18 * 60);
  });

  it("el estado se compara sin mayúsculas: «OK» y «ok» son lo mismo; «partial» no es OK", () => {
    const hb = heartbeatFromHead("2099-03-01T18:00:00Z", [
      { name: "a", status: "OK", since: "2099-03-01T00:00:00Z" },
      { name: "b", status: "partial", since: "2099-03-01T00:00:00Z" },
    ]);
    expect(hb.beats.map((b) => b.ok)).toEqual([true, false]);
  });
});
