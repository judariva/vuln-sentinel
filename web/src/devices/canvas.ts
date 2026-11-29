import { deviceModel, type DeviceType } from "./models";
import { projectModel, type View } from "./project";

/** Dibuja el objeto de un tipo de equipo en un canvas 2D, centrado en (cx, cy) dentro de `size`. */
export function strokeDevice(ctx: CanvasRenderingContext2D, type: DeviceType, view: View, cx: number, cy: number, size: number): void {
  const segs = projectModel(deviceModel(type), view, size, 0);
  const ox = cx - size / 2;
  const oy = cy - size / 2;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) {
    ctx.moveTo(ox + x1, oy + y1);
    ctx.lineTo(ox + x2, oy + y2);
  }
  ctx.stroke();
}
