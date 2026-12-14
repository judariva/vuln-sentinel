import { render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { CHANGES, LATEST, fakeFetch } from "./data";

/**
 * VS-I18N-2: un bloque diferido que registra textos no se pinta antes de tener su inglés. Aquí el
 * bloque llega con el idioma ya en inglés y su inglés llega tarde a propósito, así que el fallo no
 * depende de la carga de la máquina.
 */
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
vi.mock("@/pages/Sources", async (orig) => {
  await later(300);
  return orig();
});
vi.mock("@/i18n/sources.en", async (orig) => {
  await later(300);
  return orig();
});

describe("bloques diferidos con textos", () => {
  it("Fuentes en /en/live espera a su inglés: ni lanza la falta de clave ni se pinta antes", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/v1/feed/alerts/changes": CHANGES, "/v1/feed/all/changes": CHANGES, "/v1/feed/alerts/latest.json": LATEST })));
    render(
      <MemoryRouter initialEntries={["/en/live"]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Sources" }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId("top-list")).toBeInTheDocument();
    expect(screen.queryByText("Fuentes")).toBeNull();
    const logged = errors.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
    expect(logged).not.toMatch(/falta la clave/);
  });
});

/** Ficheros del portal (sin tests) con sus fuentes. */
function sources(dir: string): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" ? [] : sources(p);
    return /\.tsx?$/.test(e.name) ? [[p, readFileSync(p, "utf8")] as [string, string]] : [];
  });
}

describe("lazy() y textos", () => {
  const files = sources(join(__dirname, ".."));
  const byModule = (spec: string) => {
    const base = spec.replace(/^@\//, "");
    return files.find(([p]) => new RegExp(`/${base}\\.tsx?$`).test(p) || p.endsWith(`/${base}/index.tsx`));
  };
  /** Un módulo registra textos si importa un espacio `@/i18n/<ns>` (no el índice ni `react`/`rich`). */
  const registers = (src: string) => /import\s+"@\/i18n\/(?!lazy|react|rich)\w+";/.test(src);

  it("todo lazy() que carga un módulo con espacios de textos usa lazyNs", () => {
    const bad: string[] = [];
    for (const [p, src] of files) {
      if (p.endsWith("/i18n/lazy.ts")) continue;
      for (const m of src.matchAll(/\blazy\(\s*\(\)\s*=>\s*import\("([^"]+)"\)/g)) {
        const target = byModule(m[1]);
        if (target && registers(target[1])) bad.push(`${p.split("/src/")[1]} → ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("el detector ve el caso: Sources registra textos", () => {
    expect(registers(byModule("@/pages/Sources")![1])).toBe(true);
    expect(registers(byModule("@/home/Scenes3D")![1])).toBe(false);
  });
});
