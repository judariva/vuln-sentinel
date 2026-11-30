import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { litCells } from "@/hoy/data";
import { dotDelay, gridCols, Radar } from "@/hoy/Radar";
import type { AlertLevel } from "@/lib/day";

/**
 * Rejilla de F (VS-PERF-HOY): los cuadros apagados van en un canvas; en el DOM solo quedan los
 * encendidos y un hueco por fila. Con 1.180 avisos eran 1.180 nodos animados.
 */

const LEVELS: AlertLevel[] = ["A", "A", "B", "B", "C", "C"];

describe("F · rejilla de avisos", () => {
  it("con 1.180 avisos, en el DOM solo las filas y los 6 encendidos", () => {
    const { container } = render(<Radar total={1180} alerted={6} levels={LEVELS} tabs={[]} simulated />);
    const grid = container.querySelector(".vs-dots")!;
    expect(grid).toHaveAttribute("data-dots", "1180");
    expect(grid.querySelectorAll(":scope > i.vs-row")).toHaveLength(20);
    const lit = grid.querySelectorAll<HTMLElement>(":scope > i.vs-l");
    expect(lit).toHaveLength(6);
    expect(grid.querySelectorAll(":scope > i")).toHaveLength(26);
    expect(grid.querySelector("canvas")).not.toBeNull();
  });

  it("cada encendido va en su celda de la rejilla, con su nivel y su retraso de entrada", () => {
    const { container } = render(<Radar total={1180} alerted={6} levels={LEVELS} tabs={[]} simulated />);
    const cols = gridCols(1180);
    const want = [...litCells(1180, LEVELS)];
    const lit = [...container.querySelectorAll<HTMLElement>(".vs-dots > i.vs-l")];
    expect(lit.map((el) => [Number(el.style.gridRow) - 1, Number(el.style.gridColumn) - 1])).toEqual(want.map(([i]) => [Math.floor(i / cols), i % cols]));
    expect(lit.map((el) => el.className.match(/vs-lv-(\w)/)?.[1].toUpperCase())).toEqual(want.map(([, lv]) => lv));
    want.forEach(([i], k) => expect(Number(lit[k].style.getPropertyValue("--d"))).toBe(dotDelay(i % cols, Math.floor(i / cols), cols)));
  });

  it("el barrido es el de la demo: 12 ms por columna (escalado a 59) y 6 ms por fila", () => {
    expect(dotDelay(0, 0, 59)).toBe(0);
    expect(dotDelay(58, 0, 59)).toBe(696);
    expect(dotDelay(0, 19, 59)).toBe(114);
    // Con menos columnas, el barrido dura lo mismo.
    expect(dotDelay(14, 0, 15)).toBeCloseTo(dotDelay(55, 0, 59), -2);
  });
});
