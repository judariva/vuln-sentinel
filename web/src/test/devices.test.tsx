import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DeviceIcon } from "@/devices/DeviceIcon";
import { DEVICE_LABEL, DEVICE_TYPES, deviceFromReasons, deviceModel } from "@/devices/models";
import { projectModel, segmentsToPath } from "@/devices/project";

describe("objetos por tipo de equipo", () => {
  it.each(DEVICE_TYPES)("%s: aristas válidas y todo dentro del cubo [-1, 1]³", (type) => {
    const m = deviceModel(type);
    expect(m.edges.length).toBeGreaterThan(3);
    for (const [a, b] of m.edges) {
      expect(m.vertices[a]).toBeDefined();
      expect(m.vertices[b]).toBeDefined();
    }
    for (const v of m.vertices) for (const c of v) expect(Math.abs(c)).toBeLessThanOrEqual(1);
    expect(DEVICE_LABEL[type]).toBeTruthy();
  });

  it.each(DEVICE_TYPES)("%s: la proyección cabe en su caja con cualquier giro y sin NaN", (type) => {
    for (let yaw = -Math.PI; yaw <= Math.PI; yaw += 0.4) {
      for (const [x1, y1, x2, y2] of projectModel(deviceModel(type), { yaw, pitch: 0.5 }, 100, 6)) {
        for (const n of [x1, y1, x2, y2]) {
          expect(Number.isFinite(n)).toBe(true);
          expect(n).toBeGreaterThanOrEqual(0);
          expect(n).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it("el SVG es decorativo, de 1 px y del color del texto (nunca de un nivel)", () => {
    const { container } = render(<DeviceIcon type="server" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    const path = svg.querySelector("path")!;
    expect(path).toHaveAttribute("stroke", "currentColor");
    expect(path).toHaveAttribute("stroke-width", "1");
    expect(path.getAttribute("d")).not.toMatch(/NaN/);
  });

  it("los modelos no se repiten entre tipos", () => {
    const paths = DEVICE_TYPES.map((t) => segmentsToPath(projectModel(deviceModel(t))));
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe("tipo de equipo desde la API", () => {
  it("sale de la categoría del producto expuesto que ponen las reglas en B y C", () => {
    expect(deviceFromReasons(["B.exposed_product:vpn", "B.impact:rce"])).toEqual({ type: "firewall", category: "vpn" });
    expect(deviceFromReasons(["C.exposed_product:load-balancer"])).toEqual({ type: "router", category: "load-balancer" });
    expect(deviceFromReasons(["B.exposed_product:mail"]).type).toBe("server");
  });

  it("sin categoría (A, o sin motivo) es «sin clasificar»: no se adivina", () => {
    expect(deviceFromReasons(["A.kev_cisa"])).toEqual({ type: "generic", category: null });
    expect(deviceFromReasons(undefined).type).toBe("generic");
    expect(deviceFromReasons(["B.exposed_product:desconocida"])).toEqual({ type: "generic", category: "desconocida" });
  });
});
