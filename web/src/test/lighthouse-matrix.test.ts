// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { selectScreens, THRESHOLDS } from "../../scripts/lighthouse.mjs";

/**
 * La CI lanza Lighthouse con una pantalla por job (VS-CI-1). Una pantalla que esté en `SCREENS` y no
 * en la matriz no se mide nunca, y el job sigue en verde.
 */
const ci = readFileSync("../.github/workflows/ci.yml", "utf8"); // Vitest corre desde `web/`.
const slugs = selectScreens().map((s) => s.slug);

describe("matriz de Lighthouse de la CI", () => {
  it("es la misma lista que SCREENS de lighthouse.mjs", () => {
    const matrices = [...ci.matchAll(/^\s+screen:\s*\[([^\]]+)\]\s*$/gm)];
    expect(matrices).toHaveLength(1);
    const matrix = matrices[0][1].split(",").map((s) => s.trim());
    expect([...matrix].sort()).toEqual([...slugs].sort());
  });

  it("cada pantalla tiene umbral en los dos perfiles", () => {
    for (const profile of ["mobile", "desktop"] as const) expect(Object.keys(THRESHOLDS[profile]).sort()).toEqual([...slugs].sort());
  });
});
