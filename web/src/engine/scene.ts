/**
 * scene/ (ADR-0028): la escena como datos. Planta con x en el sentido del flujo, y en profundidad y
 * z en altura (unidades de rejilla). Nada aquí dibuja; `render` lo proyecta.
 * Copia la composición de `web/design/hoy-referencia.html`, la que eligió Juan.
 */
import type { StationKey } from "@/engine/catalog";

export type P2 = [number, number];
export type P3 = [number, number, number];

/** Altura de un piso (las cajas miden `h * H`). */
export const H = 1.8;
/** Velocidad de un paquete en la repetición, en unidades por minuto de datos. */
export const V = 7;

export const SRC_Y = [-4.5, -1.5, 1.5, 4.5];
export const STATION_BOX: Record<StationKey, { at: P2; w: number; d: number; h: number }> = {
  src: { at: [0, 0], w: 4, d: 4, h: 3 },
  agent: { at: [14, 0], w: 4, d: 4, h: 3 },
  sign: { at: [28, 0], w: 4, d: 4, h: 3 },
  watch: { at: [37, -8], w: 3, d: 3, h: 2 },
};
export const RULES: P2 = [7, 0];
export const FEED = { at: [37, 0] as P2, w: 4, d: 3, h: 1 };
export const SANDBOX = [10, -4.2, 18, 4.2] as const;
export const UNTRUSTED = [-14.5, -6.4, -7.5, 6.4] as const;
export const FLOOR = [-16.5, -11, 41, 9.5] as const;
export const FETCH: P2 = [15, -6.6];
export const GATE_CITES: P2 = [18.9, 0];
export const GATE_MAX: P2 = [20.4, 0];
export const QUEUE_AT: P2 = [11.5, -2.8];

const pre = (sy: number): P2[] => [[-12, sy], [-5, sy], [-5, 0], [0, 0], [7, 0]];
export const PATHS = {
  agent: (sy: number): P2[] => [...pre(sy), [14, 0], [21, 0], [28, 0]],
  direct: (sy: number): P2[] => [...pre(sy), [7, 6.5], [21, 6.5], [21, 0], [28, 0]],
  out: [[28, 0], [37, 0]] as P2[],
};
/** Índice del punto del camino `agent` donde está el agente, y del nodo de reglas. */
export const AT_AGENT = 5;
export const AT_RULES = 4;

/** Polilínea con longitudes acumuladas. */
export interface Poly {
  P: P2[];
  L: number[];
  len: number;
}
export function poly(P: P2[]): Poly {
  const L = [0];
  for (let k = 1; k < P.length; k++) L.push(L[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
  return { P, L, len: L[L.length - 1] };
}
/** Punto a la distancia `s` del inicio (acotada). Escribe en `out` para no reservar memoria. */
export function along(pl: Poly, s: number, out: P2 = [0, 0]): P2 {
  const d = Math.max(0, Math.min(pl.len, s));
  let k = 1;
  while (k < pl.L.length - 1 && pl.L[k] < d) k++;
  const a = pl.P[k - 1], b = pl.P[k], u = (d - pl.L[k - 1]) / (pl.L[k] - pl.L[k - 1] || 1);
  out[0] = a[0] + (b[0] - a[0]) * u;
  out[1] = a[1] + (b[1] - a[1]) * u;
  return out;
}

// -- proyección isométrica (una luz, arriba a la izquierda) ---------------------------------------

/** Unidades de dibujo por unidad de rejilla (la de la referencia). */
export const S = 17;
export function pr(x: number, y: number, z = 0): P2 {
  return [(x - y) * 0.866 * S, ((x + y) * 0.5 - z) * S];
}
export function pts(A: P3[]): string {
  return A.map((p) => pr(p[0], p[1], p[2]).map((v) => v.toFixed(1)).join(",")).join(" ");
}
