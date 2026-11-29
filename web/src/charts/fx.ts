/**
 * Brillo y estela de los gráficos canvas 2D, como en la demo aprobada (ADR-0037), con sus límites
 * de rendimiento (brief VS-FRONT-5, correcciones 4):
 * - `shadowBlur` SOLO en los puntos de nivel (A, B, C), nunca en la nube de puntos grises;
 * - el brillo se apaga siempre tras pintar (`shadowBlur = 0`), para no contaminar lo siguiente.
 *
 * También el azar con semilla y la curva de entrada de la demo, para que cada gráfico portado se
 * mueva igual que el aprobado.
 */

/** Punto con brillo (`blur` en px; la demo usa 8–14). */
export function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, blur = 10) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Rectángulo con brillo (bloques del mapa L, columnas). */
export function glowRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, blur = 10) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Estela: la línea que deja un punto al moverse, de transparente (cola) a opaca (cabeza).
 * `points` va de la cola a la cabeza. Sin brillo: la estela no es un punto de nivel.
 */
export function trail(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string, width = 1.4, maxAlpha = 0.8) {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  for (let i = 1; i < points.length; i++) {
    ctx.globalAlpha = (i / (points.length - 1)) * maxAlpha;
    ctx.beginPath();
    ctx.moveTo(points[i - 1].x, points[i - 1].y);
    ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Lo desconocido: trazo gris discontinuo (ESTILO §3), nunca vacío. */
export function unknownStroke(ctx: CanvasRenderingContext2D, color: string, dash: readonly number[] = [4, 4]) {
  ctx.strokeStyle = color;
  ctx.setLineDash(dash as number[]);
}

/**
 * El mismo color con opacidad (para degradados y rellenos tenues, como el `c + '44'` de la demo).
 * Los tokens llegan como `#rrggbb`; cualquier otra cosa se devuelve tal cual (opaca).
 */
export function withAlpha(color: string, a: number): string {
  const c = color.trim();
  if (!/^#[0-9a-f]{6}$/i.test(c)) return c;
  // Hex de 8 cifras: el token más su opacidad, como hace la demo.
  return c + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0");
}

/** Entrada de la demo: 1 − (1 − t)³, con `t` acotado a [0, 1]. */
export const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

/** Azar con semilla (Park–Miller), el mismo de la demo: la escena «simulado» sale igual siempre. */
export function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * Tamaño del recuadro de cada gráfico. Lo usan el gráfico y su espera (VS-FRONT-6): el sitio queda
 * reservado antes de tener datos y no se mueve nada al llegar (CLS).
 * - `STAGE_WIDE`: E, Q, P y O (y K en En vivo).
 * - `YEAR_HEIGHT`: el alto de N.
 */
export const STAGE_WIDE = "vs-stage aspect-[16/7] min-h-[320px] w-full";
export const YEAR_HEIGHT = "clamp(220px, 24vw, 300px)";
