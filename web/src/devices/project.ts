import type { Model, Vec3 } from "./models";

/**
 * Proyección ortográfica con giro (`yaw`, alrededor de y) e inclinación fija (`pitch`, mirada desde
 * arriba). Pura: la usan el SVG de las tarjetas y el canvas de los gráficos.
 */

export interface View {
  yaw: number;
  pitch: number;
}

export const DEFAULT_VIEW: View = { yaw: -0.6, pitch: 0.5 };

export type Segment = readonly [number, number, number, number];

export function projectPoint([x, y, z]: Vec3, { yaw, pitch }: View): [number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y1 = y * cp - z1 * sp;
  // Pantalla: y hacia abajo.
  return [x1, -y1];
}

/**
 * Segmentos 2D del modelo, escalados y centrados en una caja de `size` × `size` con margen. La
 * escala es la misma para cualquier giro (radio √3 del cubo [-1, 1]³), así el objeto no «respira».
 */
export function projectModel(model: Model, view: View = DEFAULT_VIEW, size = 100, margin = 6): Segment[] {
  const s = (size / 2 - margin) / Math.sqrt(3);
  const c = size / 2;
  const pts = model.vertices.map((v) => {
    const [px, py] = projectPoint(v, view);
    return [c + px * s, c + py * s] as const;
  });
  return model.edges.map(([a, b]) => [pts[a][0], pts[a][1], pts[b][0], pts[b][1]] as const);
}

export function segmentsToPath(segs: Segment[], digits = 1): string {
  const f = (n: number) => n.toFixed(digits);
  return segs.map(([x1, y1, x2, y2]) => `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`).join("");
}
