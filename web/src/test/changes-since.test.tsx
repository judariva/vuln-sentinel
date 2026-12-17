import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChangeEntry, ChangesPage, VulnRecord } from "@/api/types";
import { ChangesSinceBlock } from "@/hoy/ChangesSince";
import { cursorAt, groupChanges, knownKev, needRecords } from "@/lib/changesSince";
import { CHANGES, DAY, fakeFetch, RECORD } from "./data";

/** «Cambios desde ayer» (VS-FRONT-IA-2, punto 13). Todo ficticio. */

const e = (id: string, modified: string, level: ChangeEntry["level"], type: string): ChangeEntry => ({ id, modified, level, type, sha256: "a".repeat(64) });
const SINCE = "2099-02-28T18:00:00.000Z";

afterEach(() => vi.unstubAllGlobals());

describe("agrupar (puro)", () => {
  it("el cursor empieza antes de cualquier entrada de ese instante", () => {
    expect(cursorAt("2099-02-28T18:00:00Z")).toBe("2099-02-28T18:00:00.000Z,VS-CVE-0000-0000");
  });

  it("nuevas, suben de nivel (sin repetir las nuevas) y KEV por tipo o por la ficha", () => {
    const entries = [
      e("VS-CVE-2099-0001", `${DAY}T10:00:00Z`, "C", "new"),
      e("VS-CVE-2099-0001", `${DAY}T12:00:00Z`, "B", "level_up"),
      e("VS-CVE-2099-0002", `${DAY}T11:00:00Z`, "B", "level_up"),
      e("VS-CVE-2099-0003", `${DAY}T11:30:00Z`, "A", "kev_added"),
      e("VS-CVE-2099-1001", `${DAY}T16:05:00Z`, "A", "level_up"),
    ];
    const recs = new Map<string, VulnRecord | "error">([
      ["VS-CVE-2099-1001", RECORD], // KEV observado a las 16:05 del día: dentro de la ventana
      ["VS-CVE-2099-0001", "error"],
    ]);
    const g = groupChanges(entries, SINCE, recs);
    expect(g.fresh.map((x) => [x.id, x.level])).toEqual([["VS-CVE-2099-0001", "B"]]);
    expect(g.up.map((x) => x.id)).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-0002"]);
    expect(g.kev.map((x) => x.id)).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-0003"]);
    // 0001 (ficha ilegible) y 0002 (sin ficha leída): su KEV es desconocido.
    expect(g.kevUnknown).toBe(2);
  });

  it("1.1.0: con types[] el KEV sale del índice y no hace falta la ficha (VS-API-5)", () => {
    const t = (id: string, at: string, level: ChangeEntry["level"], types: string[]) => ({ ...e(id, at, level, types[0]), types });
    const entries = [
      t("VS-CVE-2099-1001", `${DAY}T16:05:00Z`, "A", ["level_up", "kev_added"]), // KEV y sube: las dos cosas
      t("VS-CVE-2099-0002", `${DAY}T11:00:00Z`, "B", ["level_up", "poc_added"]), // sube, no entra en KEV
      e("VS-CVE-2099-0003", `${DAY}T09:00:00Z`, "C", "level_up"), // anterior a 1.1.0: mira la ficha
      t("VS-CVE-2099-0003", `${DAY}T12:00:00Z`, "C", ["updated"]),
    ];
    const g = groupChanges(entries, SINCE, new Map());
    expect(g.up.map((x) => x.id)).toEqual(["VS-CVE-2099-1001", "VS-CVE-2099-0003", "VS-CVE-2099-0002"]);
    expect(g.kev.map((x) => x.id)).toEqual(["VS-CVE-2099-1001"]);
    expect(g.kevUnknown).toBe(1); // solo 0003, que tiene una entrada sin types y sin ficha
    expect(knownKev(entries)).toEqual(new Set(["VS-CVE-2099-1001", "VS-CVE-2099-0002"]));
    expect(needRecords(entries)).toEqual(["VS-CVE-2099-0003"]);
  });

  it("sin types[] pide las mismas fichas que antes", () => {
    const entries = [
      e("VS-CVE-2099-0001", `${DAY}T10:00:00Z`, "C", "new"),
      e("VS-CVE-2099-0003", `${DAY}T11:30:00Z`, "A", "kev_added"),
      e("VS-CVE-2099-1001", `${DAY}T16:05:00Z`, "A", "level_up"),
    ];
    expect(needRecords(entries)).toEqual(["VS-CVE-2099-0001", "VS-CVE-2099-1001"]);
    expect(knownKev(entries).size).toBe(0);
  });

  it("KEV observado antes de la ventana no cuenta", () => {
    const old = structuredClone(RECORD);
    old.database_specific.vuln_sentinel.signals.kev.observed_at = "2099-02-01T00:00:00Z";
    const g = groupChanges([e("VS-CVE-2099-1001", `${DAY}T16:05:00Z`, "A", "level_up")], SINCE, new Map([["VS-CVE-2099-1001", old]]));
    expect(g.kev).toEqual([]);
    expect(g.kevUnknown).toBe(0);
  });
});

function renderBlock() {
  return render(
    <MemoryRouter initialEntries={["/hoy"]}>
      <ChangesSinceBlock />
    </MemoryRouter>,
  );
}

describe("bloque en Hoy", () => {
  it("pide el índice con ?since= (24 h antes del reloj de la API) y pinta cada grupo con su número de casos", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/vulns/VS-CVE-2099-1001.json": RECORD }, calls)));
    renderBlock();
    const fresh = await screen.findByTestId("changes-new");
    expect(fresh).toHaveTextContent("Nuevas · 3 casos");
    expect(within(fresh).getByRole("link", { name: /VS-CVE-2099-1001/ })).toHaveAttribute("href", "/alertas/VS-CVE-2099-1001");
    expect(screen.getByTestId("changes-up")).toHaveTextContent("Suben de nivel · 0 casos");
    expect(screen.getByTestId("changes-kev")).toHaveTextContent("Entran en KEV · 1 caso");
    expect(screen.getByTestId("changes-kev")).toHaveTextContent("No se pudieron leer 2 fichas: no sabemos si entraron en KEV.");
    expect(calls.some((u) => u.includes("/v1/feed/alerts/changes?since=2099-02-28T18%3A00%3A00.000Z%2CVS-CVE-0000-0000"))).toBe(true);
  });

  it("con un índice 1.1.0 no lee ninguna ficha para saber si entró en KEV", async () => {
    const calls: string[] = [];
    const page: ChangesPage = {
      ...CHANGES,
      schema_version: "1.1.0",
      entries: CHANGES.entries.map((x) => ({ ...x, types: x.id === "VS-CVE-2099-1001" ? [x.type, "kev_added"] : [x.type] })),
    };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": page }, calls)));
    renderBlock();
    const kev = await screen.findByTestId("changes-kev");
    expect(kev).toHaveTextContent("Entran en KEV · 1 caso");
    // El aviso de `kevUnknown`, en singular o en plural.
    expect(kev).not.toHaveTextContent(/no se pud(o|ieron) leer/i);
    expect(calls.some((u) => u.includes("/v1/vulns/"))).toBe(false);
  });

  it("vacío honesto", async () => {
    const empty: ChangesPage = { ...CHANGES, entries: [] };
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": empty })));
    renderBlock();
    expect(await screen.findByTestId("changes-since-empty")).toHaveTextContent("Ningún cambio en las últimas 24 horas.");
  });

  it("si el índice falla, «no sabemos», nunca «sin cambios»", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderBlock();
    await waitFor(() => expect(screen.getByTestId("changes-since-error")).toHaveTextContent("No se pudieron leer los cambios de las últimas 24 horas. Eso no significa que no los haya."));
    expect(screen.queryByTestId("changes-since-empty")).not.toBeInTheDocument();
  });
});
