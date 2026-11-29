/**
 * Colores de los gráficos vivos, leídos de `tokens.css` (ADR-0023): ningún gráfico escribe un color.
 * El canvas no entiende `var(--x)`, así que se resuelven con `getComputedStyle` y se vuelven a leer
 * cuando cambia el tema (clase `dark` en `<html>`).
 *
 * Reglas que heredan los gráficos (ESTILO §3 y enmienda de ADR-0023):
 * - el rojo (`levelA`) es solo del nivel A;
 * - los niveles se pintan como RELLENO (puntos, barras, bloques), nunca como línea fina de texto;
 * - lo «desconocido» va con `degraded` y trazo discontinuo, nunca vacío.
 */

export interface Palette {
  fg: string;
  muted: string;
  border: string;
  grid: string;
  card: string;
  signal: string;
  edge: string;
  levelA: string;
  levelB: string;
  levelC: string;
  levelNone: string;
  levelFg: string;
  /** Letra sobre el relleno de B: en claro va oscura (`--level-b-foreground`). */
  levelBFg: string;
  /** Tokens de la demo aprobada (ADR-0037), para las piezas portadas. */
  bg: string;
  surface: string;
  hair: string;
  line: string;
  lineStrong: string;
  unknown: string;
  ok: string;
  active: string;
  blocked: string;
  degraded: string;
  planned: string;
}

const VARS: Record<keyof Palette, string> = {
  fg: "--foreground",
  muted: "--muted-foreground",
  border: "--border",
  grid: "--grid",
  card: "--card",
  signal: "--signal",
  edge: "--edge",
  levelA: "--level-a",
  levelB: "--level-b",
  levelC: "--level-c",
  levelNone: "--level-none",
  levelFg: "--level-foreground",
  levelBFg: "--level-b-foreground",
  bg: "--bg",
  surface: "--surface",
  hair: "--hair",
  line: "--line",
  lineStrong: "--line-strong",
  unknown: "--unknown",
  ok: "--ok",
  active: "--state-active",
  blocked: "--state-blocked",
  degraded: "--state-degraded",
  planned: "--state-planned",
};

/**
 * Si una variable no se puede leer (jsdom, CSS sin cargar), un gris visible: nunca transparente. Es
 * el nombre CSS, no un valor: los valores solo están en `tokens.css` (lo comprueba `units.test.tsx`).
 */
const FALLBACK = "gray";

export function readPalette(root: Element | undefined = globalThis.document?.documentElement): Palette {
  let style: CSSStyleDeclaration | undefined;
  try {
    style = root ? getComputedStyle(root) : undefined;
  } catch {
    style = undefined;
  }
  const out = {} as Palette;
  for (const [k, v] of Object.entries(VARS) as [keyof Palette, string][]) {
    out[k] = style?.getPropertyValue(v).trim() || FALLBACK;
  }
  return out;
}

export function levelFill(p: Palette, level: string): string {
  return level === "A" ? p.levelA : level === "B" ? p.levelB : level === "C" ? p.levelC : p.levelNone;
}

/** Color de la letra encima del relleno de un nivel (en claro, B la lleva oscura). */
export function levelLetter(p: Palette, level: string): string {
  return level === "B" ? p.levelBFg : p.levelFg;
}
