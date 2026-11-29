import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Se lee el fichero tal cual (Vitest no entrega el CSS con `?raw`). Vitest corre desde `web/`.
const css = readFileSync(resolve(process.cwd(), "src/theme/tokens.css"), "utf8");

/**
 * Reglas de la paleta (ADR-0023, enmienda 2026-11-29), comprobadas sobre el propio `tokens.css`:
 * si alguien cambia un color y rompe un contraste, confunde dos niveles para un daltónico o reutiliza
 * el rojo de A, falla aquí.
 * - Contraste WCAG 2.x (luminancia relativa).
 * - Daltonismo: simulación de Machado 2009 (protan y deutan, severidad 1) y distancia OKLab ×100,
 *   las mismas fórmulas que el validador de la skill dataviz que usó VS-FRONT-3.
 */

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/gi)) out[m[1]] = m[2].trim().toLowerCase();
  return out;
}

/** Resuelve `var(--x)` hasta un valor; solo interesan los colores `#rrggbb`. */
function resolveAll(raw: Record<string, string>): Record<string, string> {
  const get = (k: string, depth = 0): string => {
    const v = raw[k];
    const ref = v?.match(/^var\(--([a-z0-9-]+)\)$/);
    return ref && depth < 8 ? get(ref[1], depth + 1) : v;
  };
  const out: Record<string, string> = {};
  for (const k of Object.keys(raw)) {
    const v = get(k);
    if (/^#[0-9a-f]{6}$/.test(v ?? "")) out[k] = v;
  }
  return out;
}
const ROOT_RAW = block(":root");
const ROOT = resolveAll(ROOT_RAW);
const DARK = resolveAll({ ...ROOT_RAW, ...block(".dark") });
const THEMES = { claro: ROOT, oscuro: DARK };

const s2lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lin = (hex: string) => [1, 3, 5].map((i) => s2lin(parseInt(hex.slice(i, i + 2), 16) / 255));
const lum = (hex: string) => {
  const c = lin(hex);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const MACHADO = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
} as const;
type Vision = "normal" | keyof typeof MACHADO;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function oklab([r, g, b]: number[]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function seen(hex: string, v: Vision) {
  const c = lin(hex);
  return oklab(v === "normal" ? c : MACHADO[v].map((row) => clamp(row[0] * c[0] + row[1] * c[1] + row[2] * c[2])));
}
const deltaE = (a: string, b: string, v: Vision) => {
  const [p, q] = [seen(a, v), seen(b, v)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const LEVELS = ["level-a", "level-b", "level-c"] as const;
const PAIRS = [
  ["level-a", "level-b"],
  ["level-a", "level-c"],
  ["level-b", "level-c"],
] as const;

describe("paleta del portal", () => {
  it("se resuelven todos los tokens que comprueban los tests", () => {
    for (const t of Object.values(THEMES)) {
      for (const k of ["background", "card", "foreground", "muted-foreground", "signal", ...LEVELS, "level-none", "unknown"]) {
        expect(t[k], k).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it.each(Object.entries(THEMES))("tema %s: textos y estados >= 4,5:1 sobre la tarjeta y el fondo", (_, t) => {
    for (const k of ["foreground", "muted-foreground", "signal", "state-active", "state-blocked", "state-degraded", "state-planned", "destructive", "unknown"]) {
      for (const bg of ["card", "background"]) {
        expect(contrast(t[k], t[bg]), `${k} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(Object.entries(THEMES))("tema %s: la letra sobre cada nivel >= 4,5:1", (_, t) => {
    for (const k of ["level-a", "level-c", "level-none"]) {
      expect(contrast(t["level-foreground"], t[k]), k).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t["level-b-foreground"], t["level-b"]), "level-b").toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(THEMES))("tema %s: cada nivel como marca >= 3:1 sobre la tarjeta y el fondo", (_, t) => {
    for (const k of LEVELS) {
      for (const bg of ["card", "background"]) expect(contrast(t[k], t[bg]), `${k} sobre ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(Object.entries(THEMES))("tema %s: A, B y C se distinguen con visión normal (ΔE >= 15) y con protan y deutan (>= 8)", (_, t) => {
    for (const [a, b] of PAIRS) {
      expect(deltaE(t[a], t[b], "normal"), `${a}↔${b} normal`).toBeGreaterThanOrEqual(15);
      expect(deltaE(t[a], t[b], "protan"), `${a}↔${b} protan`).toBeGreaterThanOrEqual(8);
      expect(deltaE(t[a], t[b], "deutan"), `${a}↔${b} deutan`).toBeGreaterThanOrEqual(8);
    }
  });

  it("los valores son los aprobados en la fase 0 de VS-FRONT-5", () => {
    expect([DARK["level-a"], DARK["level-b"], DARK["level-c"]]).toEqual(["#f2555a", "#f29e27", "#c3d59f"]);
    expect([ROOT["level-a"], ROOT["level-b"], ROOT["level-c"], ROOT.unknown]).toEqual(["#ca3151", "#bf6e00", "#6e6301", "#6c717a"]);
  });

  it.each(Object.entries(THEMES))("tema %s: botón principal y bordes de campo legibles", (_, t) => {
    expect(contrast(t["primary-foreground"], t.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["restricted-foreground"], t.restricted)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.input, t.card), "borde de campo (WCAG 1.4.11)").toBeGreaterThanOrEqual(3);
  });

  it.each(Object.entries(THEMES))("tema %s: el rojo es solo del nivel A; error = degradado", (_, t) => {
    expect(t.destructive).toBe(t["state-degraded"]);
    const others = Object.entries(t).filter(([k]) => k !== "level-a" && k !== "lvl-a");
    expect(others.map(([, v]) => v)).not.toContain(t["level-a"]);
  });

  it.each(Object.entries(THEMES))("tema %s: los cuatro estados y la señal son colores distintos", (_, t) => {
    const s = ["signal", "state-active", "state-blocked", "state-degraded", "state-planned"].map((k) => t[k]);
    expect(new Set(s).size).toBe(s.length);
  });
});
