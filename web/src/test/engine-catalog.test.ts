import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_LIMITS, AGENT_TOOLS, STATIONS, STATION_KEYS } from "@/engine/catalog";

/**
 * Precisión de la escena (ADR-0028): cada estación cita controles, amenazas y pruebas que existen,
 * y las cifras del agente son las de su control. Si alguien cambia `architecture.yaml` o borra una
 * prueba, la escena deja de poder afirmarlo y este test falla.
 */
const ROOT = resolve(process.cwd(), "..");
const yaml = readFileSync(resolve(ROOT, "docs/architecture/architecture.yaml"), "utf8");
const ids = new Set([...yaml.matchAll(/\{id: ((?:CTL|THR|TB)-\d{3})/g)].map((m) => m[1]));
const nameOf = (id: string) => {
  const m = yaml.match(new RegExp(`\\{id: ${id}, name: (?:"([^"]*)"|([^,]*)),`));
  return m?.[1] ?? m?.[2] ?? "";
};
const proofOf = (id: string) => yaml.match(new RegExp(`\\{id: ${id},[^\\n]*proof: "?([^"\\n]*)"?\\}`))?.[1] ?? "";

describe("catálogo de estaciones", () => {
  it("el yaml se lee: hay controles y amenazas", () => {
    expect(ids.has("CTL-001")).toBe(true);
    expect(ids.has("THR-002")).toBe(true);
  });

  it.each(STATION_KEYS)("%s: sus controles, amenazas y propiedades fijas existen en architecture.yaml", (k) => {
    const s = STATIONS[k];
    for (const id of [...s.ctl, ...s.thr, ...s.statics.map(([c]) => c)]) expect(ids, id).toContain(id);
    for (const [, , refs] of s.validation ?? []) for (const id of refs.split(" · ")) expect(ids, id).toContain(id);
  });

  it.each(STATION_KEYS)("%s: cada prueba citada existe en el repo", (k) => {
    for (const p of STATIONS[k].proof) expect(existsSync(resolve(ROOT, p)), p).toBe(true);
  });

  it.each(STATION_KEYS)("%s: cada prueba citada es una de las del control en architecture.yaml", (k) => {
    const proofs = STATIONS[k].ctl.map(proofOf).join(" ");
    for (const p of STATIONS[k].proof) expect(proofs, `${p} no figura como prueba de ${STATIONS[k].ctl.join(", ")}`).toContain(p);
  });

  it("las cifras del agente son las del nombre de CTL-006", () => {
    const n = nameOf("CTL-006");
    expect(n).toContain(`${AGENT_LIMITS.steps} pasos`);
    expect(n).toContain(`${AGENT_LIMITS.tokens} tokens`);
    expect(n).toContain(`${AGENT_LIMITS.usdDay} USD`);
    expect(STATIONS.agent.does).toContain(`${AGENT_LIMITS.steps} pasos`);
  });

  it("el agente solo tiene fetch_url y submit_dossier (src/vs/agent/tools.py)", () => {
    const tools = readFileSync(resolve(ROOT, "src/vs/agent/tools.py"), "utf8");
    const declared = [...tools.matchAll(/^[A-Z_]+_TOOL = "([a-z_]+)"/gm)].map((m) => m[1]).sort();
    expect([...AGENT_TOOLS].sort()).toEqual(declared);
  });
});
