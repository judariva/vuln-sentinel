import { describe, expect, it } from "vitest";
import type { MetricRow } from "@/api/types";
import { kevLeadCases, kevLeadDays } from "@/lib/transparency";

/** V6 con su número de casos (`kev_lead.n`, VS-API-5). Todo ficticio. */

const row = (day: string, metric: string, value: number): MetricRow => ({ day, metric, dimension: "", value });

describe("V6: casos de la ventaja sobre KEV", () => {
  it("sin kev_lead.n: null, y se siguen contando los días con caso", () => {
    const rows = [row("2099-02-26", "kev_lead.p50_minutes", 600), row("2099-02-28", "kev_lead.p50_minutes", 480)];
    expect(kevLeadCases(rows)).toBeNull();
    expect(kevLeadDays(rows)).toBe(2);
  });

  it("con kev_lead.n: la suma del periodo, y un 0 publicado es dato", () => {
    const rows = [
      row("2099-02-26", "kev_lead.p50_minutes", 600),
      row("2099-02-26", "kev_lead.n", 3),
      row("2099-02-27", "kev_lead.n", 0),
      row("2099-02-28", "kev_lead.p50_minutes", 480),
      row("2099-02-28", "kev_lead.n", 1),
    ];
    expect(kevLeadCases(rows)).toEqual({ cases: 4, unknownDays: 0 });
    expect(kevLeadCases([row("2099-02-27", "kev_lead.n", 0)])).toEqual({ cases: 0, unknownDays: 0 });
  });

  it("despliegue a mitad de periodo: los días con mediana y sin n son desconocidos", () => {
    const rows = [row("2099-02-25", "kev_lead.p50_minutes", 700), row("2099-02-28", "kev_lead.p50_minutes", 480), row("2099-02-28", "kev_lead.n", 2)];
    expect(kevLeadCases(rows)).toEqual({ cases: 2, unknownDays: 1 });
  });
});
