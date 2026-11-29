import { BufferGeometry, EdgesGeometry, LineBasicMaterial, LineSegments, type Color } from "three";

/**
 * Objetos de trazo fino, como en la demo aprobada: cada pieza es el contorno (`EdgesGeometry`,
 * umbral 25°) de una geometría sencilla, dibujado con `LineSegments`.
 *
 * Las geometrías de contorno se comparten entre escenas (caché por clave): se marcan con
 * `userData.shared` y `disposeTree` no las libera.
 */

const EDGES = new Map<string, EdgesGeometry>();

/** Contorno cacheado de la geometría que crea `make` (solo se crea la primera vez). */
export function edges(key: string, make: () => BufferGeometry): EdgesGeometry {
  let g = EDGES.get(key);
  if (!g) {
    const base = make();
    g = new EdgesGeometry(base, 25);
    base.dispose();
    g.userData.shared = true;
    EDGES.set(key, g);
  }
  return g;
}

export type Vec3 = readonly [number, number, number];

/** Segmentos con posición y giro, en una línea (el `L` de la demo). */
export function segs(geo: BufferGeometry, mat: LineBasicMaterial, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]): LineSegments {
  const l = new LineSegments(geo, mat);
  l.position.set(p[0], p[1], p[2]);
  l.rotation.set(r[0], r[1], r[2]);
  return l;
}

/** Material de línea con su propia copia del color (para poder recolorearlo sin tocar el token). */
export function lineMat(c: Color, opacity = 1): LineBasicMaterial {
  return new LineBasicMaterial({ color: c.clone(), transparent: true, opacity });
}
