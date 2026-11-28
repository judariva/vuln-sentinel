import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Se lee el fichero tal cual (Vitest no entrega el CSS con `?raw`). Vitest corre desde `web/`.
const css = readFileSync(resolve(process.cwd(), "src/theme/tokens.css"), "utf8");

/**
 * Reglas de la paleta (ADR-0023, enmienda 2026-11-28), comprobadas sobre el propio `tokens.css`:
 * si alguien cambia un color y rompe un contraste o reutiliza el rojo de A, falla aquí.
 * Contraste WCAG 2.x (luminancia relativa), el mismo cálculo que el validador de la skill dataviz.
 */

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const ROOT = block(":root");
const DARK = { ...ROOT, ...block(".dark") };
const THEMES = { claro: ROOT, oscuro: DARK };

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("paleta del portal", () => {
  it.each(Object.entries(THEMES))("tema %s: textos y estados >= 4,5:1 sobre la tarjeta y el fondo", (_, t) => {
    for (const k of ["foreground", "muted-foreground", "signal", "state-active", "state-blocked", "state-degraded", "state-planned", "destructive"]) {
      for (const bg of ["card", "background"]) {
        expect(contrast(t[k], t[bg]), `${k} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(Object.entries(THEMES))("tema %s: la letra sobre cada nivel >= 4,5:1", (_, t) => {
    for (const k of ["level-a", "level-b", "level-c", "level-none"]) {
      expect(contrast(t["level-foreground"], t[k]), k).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(Object.entries(THEMES))("tema %s: botón principal y bordes de campo legibles", (_, t) => {
    expect(contrast(t["primary-foreground"], t.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["restricted-foreground"], t.restricted)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.input, t.card), "borde de campo (WCAG 1.4.11)").toBeGreaterThanOrEqual(3);
  });

  it("los niveles A, B y C son los mismos en los dos temas", () => {
    for (const k of ["level-a", "level-b", "level-c", "level-foreground"]) expect(DARK[k]).toBe(ROOT[k]);
  });

  it.each(Object.entries(THEMES))("tema %s: el rojo es solo del nivel A; error = degradado", (_, t) => {
    expect(t.destructive).toBe(t["state-degraded"]);
    const others = Object.entries(t).filter(([k]) => k !== "level-a");
    expect(others.map(([, v]) => v)).not.toContain(t["level-a"]);
  });

  it.each(Object.entries(THEMES))("tema %s: los cuatro estados y la señal son colores distintos", (_, t) => {
    const s = ["signal", "state-active", "state-blocked", "state-degraded", "state-planned"].map((k) => t[k]);
    expect(new Set(s).size).toBe(s.length);
  });
});
