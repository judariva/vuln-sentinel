// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BENCHMARK_REF, cpuSlowdown, median, selectScreens, THRESHOLDS } from "../../scripts/lighthouse.mjs";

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

/**
 * UI-VS-P0, tarea 11: la ralentización de CPU se calibra con el `benchmarkIndex` medido, para que el
 * umbral mida la página y no la máquina (fórmula y fuentes en la cabecera de `lighthouse.mjs`).
 */
describe("calibración de la CPU de Lighthouse", () => {
  it("en el ejecutor de referencia, el multiplicador es el de Lighthouse (4× móvil, 1× escritorio)", () => {
    expect(cpuSlowdown("mobile", BENCHMARK_REF)).toBe(4);
    expect(cpuSlowdown("desktop", BENCHMARK_REF)).toBe(1);
  });

  it("una máquina más lenta recibe menos ralentización y una más rápida, más: el dispositivo emulado es el mismo", () => {
    // Los dos ejecutores medidos: `main` (~2800) y un PR (~2100).
    expect(cpuSlowdown("mobile", 2100)).toBe(3);
    expect(cpuSlowdown("mobile", 5600)).toBe(8);
    for (const bi of [2100, 2800, 4000]) expect(Math.abs(bi / cpuSlowdown("mobile", bi) - BENCHMARK_REF / 4)).toBeLessThan(5);
  });

  it("acotado, y sin índice válido deja el multiplicador por defecto de Lighthouse", () => {
    // Suelo: una máquina lenta o una lectura con ruido no quita el throttling (móvil ≥ 3×, escritorio ≥ 1×).
    expect(cpuSlowdown("mobile", 100)).toBe(3);
    expect(cpuSlowdown("mobile", 900)).toBe(3);
    expect(cpuSlowdown("desktop", 1400)).toBe(1);
    expect(cpuSlowdown("desktop", 5600)).toBe(2);
    expect(cpuSlowdown("mobile", 1_000_000)).toBe(10);
    for (const bad of [0, -5, NaN, undefined as unknown as number]) expect(cpuSlowdown("mobile", bad)).toBe(4);
    expect(() => cpuSlowdown("tablet", 2800)).toThrow(/perfil desconocido/);
  });

  it("el índice es la mediana de las lecturas: una lectura con ruido no mueve el multiplicador", () => {
    expect(median([2800, 1400, 2750])).toBe(2750);
    expect(median([2100, 2200])).toBe(2150);
    expect(median([])).toBe(0);
  });
});
