/**
 * Tipografía del texto que se dibuja en un lienzo: la misma Geist y Geist Mono del build
 * (`--font-family` y `--font-mono` de `tokens.css`), como en la demo aprobada (`11px "Geist Mono"`).
 * El canvas no entiende `var(--x)`: se leen una vez de `<html>`.
 */

let cache: { sans: string; mono: string } | null = null;

function families() {
  if (!cache) {
    let s: CSSStyleDeclaration | null;
    try {
      s = getComputedStyle(document.documentElement);
    } catch {
      s = null;
    }
    cache = {
      sans: s?.getPropertyValue("--font-family").trim() || "sans-serif",
      mono: s?.getPropertyValue("--font-mono").trim() || "monospace",
    };
  }
  return cache;
}

/** `13px Geist`, con peso opcional. */
export const sans = (px: number, weight?: number) => `${weight ? `${weight} ` : ""}${px}px ${families().sans}`;
/** `11px Geist Mono`. */
export const mono = (px: number, weight?: number) => `${weight ? `${weight} ` : ""}${px}px ${families().mono}`;
