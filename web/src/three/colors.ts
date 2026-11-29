import { Color } from "three";

/**
 * Colores de `tokens.css` para three.js (ADR-0023). WebGL no entiende `var(--x)`: se leen con
 * `getComputedStyle` y se vuelven a leer al cambiar el tema (`stage.ts` lo hace por ti).
 * Ninguna escena escribe un color: los pide aquí.
 */

export const STAGE_TOKENS = [
  "bg",
  "surface",
  "hair",
  "line",
  "line-strong",
  "fg",
  "fg-muted",
  "signal",
  "lvl-a",
  "lvl-b",
  "lvl-c",
  "ok",
  "unknown",
  "degraded",
] as const;

export type StageToken = (typeof STAGE_TOKENS)[number];
export type StageColors = Record<StageToken, Color>;

/** Sin la variable (jsdom, CSS sin cargar): gris visible, nunca transparente. */
const FALLBACK = "gray";

function style(root: Element | undefined): CSSStyleDeclaration | undefined {
  try {
    return root ? getComputedStyle(root) : undefined;
  } catch {
    return undefined;
  }
}

/** Lee los tokens. Con `into`, actualiza esos mismos objetos `Color` (para recolorear en el sitio). */
export function readColors(into?: StageColors, root: Element | undefined = globalThis.document?.documentElement): StageColors {
  const s = style(root);
  const out = into ?? ({} as StageColors);
  for (const k of STAGE_TOKENS) {
    const v = s?.getPropertyValue(`--${k}`).trim() || FALLBACK;
    if (out[k]) out[k].set(v);
    else out[k] = new Color(v);
  }
  return out;
}

/** Color de un nivel; lo que no es A, B ni C es «desconocido» (gris). */
export function levelColor(c: StageColors, level: string | null | undefined): Color {
  return level === "A" ? c["lvl-a"] : level === "B" ? c["lvl-b"] : level === "C" ? c["lvl-c"] : c.unknown;
}
