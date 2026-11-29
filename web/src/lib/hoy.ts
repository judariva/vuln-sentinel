/**
 * Treemap «squarified» del mapa de bloques L de Hoy (Bruls, Huizing y van Wijk, 2000). Los datos de
 * H y L salen ahora del contrato de la API en `hoy/data.ts` (VS-FRONT-5, tramo 3); aquí queda solo
 * la geometría, que no cambia.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], side: number): number {
  const s = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
}

/** Rectángulos de cada valor (en el mismo orden), llenando `box` sin solaparse. */
export function squarify(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0 || values.length === 0) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const area = values.map((v) => (v / total) * box.w * box.h);
  const out: Rect[] = new Array(values.length);
  let { x, y, w, h } = box;
  let i = 0;
  while (i < area.length) {
    const side = Math.min(w, h);
    const row = [area[i]];
    let j = i + 1;
    while (j < area.length && worst([...row, area[j]], side) <= worst(row, side)) row.push(area[j++]);
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const rw = s / h;
      let yy = y;
      row.forEach((a, k) => {
        out[i + k] = { x, y: yy, w: rw, h: a / rw };
        yy += a / rw;
      });
      x += rw;
      w -= rw;
    } else {
      const rh = s / w;
      let xx = x;
      row.forEach((a, k) => {
        out[i + k] = { x: xx, y, w: a / rh, h: rh };
        xx += a / rh;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}
