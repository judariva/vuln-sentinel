import { describe, expect, it } from "vitest";
import { collidesWithApi, cveOf, PATHS, REDIRECTS, titleFor } from "@/routes";

describe("rutas del portal", () => {
  it.each(Object.entries(PATHS))("%s (%s) no invade ningún prefijo de la API", (_name, path) => {
    expect(collidesWithApi(path)).toBe(false);
  });

  it.each(Object.entries(REDIRECTS))("la ruta antigua %s tampoco", (from) => {
    expect(collidesWithApi(from)).toBe(false);
  });

  it("detecta la colisión que rompía Administración en el mismo origen", () => {
    expect(collidesWithApi("/admin")).toBe(true);
    expect(collidesWithApi("/administracion")).toBe(true);
    expect(collidesWithApi("/v1/feed")).toBe(true);
  });
});

describe("título de la pestaña por ruta (VS-FRONT-IA-1, cambio 1)", () => {
  const B = "vuln-sentinel";

  it("Inicio lleva el title del mensaje base", () => {
    expect(titleFor("/", B)).toBe("Priorizar vulnerabilidades explotadas | vuln-sentinel");
  });

  it("cada pantalla, su nombre y la marca", () => {
    expect(titleFor("/hoy", B)).toBe("Hoy · vuln-sentinel");
    expect(titleFor("/hoy/", B)).toBe("Hoy · vuln-sentinel");
    expect(titleFor("/transparencia", B)).toBe("Transparencia · vuln-sentinel");
    expect(titleFor("/metricas", B)).toBe("Transparencia · vuln-sentinel");
    expect(titleFor("/como-funciona", B)).toBe("Cómo funciona · vuln-sentinel");
    expect(titleFor("/no-existe", B)).toBe("Página no encontrada · vuln-sentinel");
  });

  it("la ficha, con el ID de la CVE", () => {
    expect(titleFor("/alertas/VS-CVE-2099-1001", B)).toBe("CVE-2099-1001 · vuln-sentinel");
    expect(titleFor("/alertas/cualquier-cosa", B)).toBe("cualquier-cosa · vuln-sentinel");
  });

  it("los títulos de las rutas son todos distintos", () => {
    const all = [...Object.values(PATHS).filter((p) => p !== PATHS.detail), "/alertas/VS-CVE-2099-1001", "/no-existe"].map((p) => titleFor(p, B));
    expect(new Set(all).size).toBe(all.length);
  });

  it("cveOf saca el ID de CVE de un ID de alerta o de una ruta", () => {
    expect(cveOf("VS-CVE-2099-1001")).toBe("CVE-2099-1001");
    expect(cveOf("/x/cve-2024-12345")).toBe("CVE-2024-12345");
    expect(cveOf("nada")).toBeNull();
  });
});
