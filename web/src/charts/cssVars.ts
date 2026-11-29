/**
 * Tokens de `tokens.css` que no están en `Palette` (p. ej. la rampa de N, `--ramp-0…5`), leídos
 * para el lienzo. Se guardan por tema (clase de `<html>`): al cambiar el tema se releen.
 */
const cache = new Map<string, string[]>();

/**
 * El mismo color con transparencia (`#rrggbb` + `aa`), como hace la demo (`LV[k] + 'AA'`). Un
 * degradado hacia `transparent` se oscurece en Chrome (interpola hacia negro); este no.
 */
export function withAlpha(color: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  return color + Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
}

export function cssVars(names: readonly string[]): string[] {
  const root = globalThis.document?.documentElement;
  const key = `${root?.className ?? ""}|${names.join(",")}`;
  let v = cache.get(key);
  if (!v) {
    let s: CSSStyleDeclaration | null;
    try {
      s = root ? getComputedStyle(root) : null;
    } catch {
      s = null;
    }
    v = names.map((n) => s?.getPropertyValue(n).trim() || "gray");
    cache.set(key, v);
  }
  return v;
}
