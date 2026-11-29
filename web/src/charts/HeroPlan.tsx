import { useMemo } from "react";
import { strokeDevice } from "@/devices/canvas";
import { DEVICE_LABEL, DEVICE_TYPES, type DeviceType } from "@/devices/models";
import { DEFAULT_VIEW, projectPoint } from "@/devices/project";
import type { HomeAlert } from "@/lib/home";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * Plano de equipos (hero de la portada): un objeto de trazo por tipo de equipo y, encima, las
 * alertas del día como fichas rellenas de su nivel con la letra. Lo que se mueve es el dato: cada
 * alerta cae sobre su equipo en el orden en que cambió hoy (`lastChange`), y los equipos afectados
 * oscilan despacio. Con movimiento reducido, el plano final quieto.
 */

const STEP = 0.18;
const FALL = 0.6;
const MAX_CHIPS = 6;
const CHIP_R = 7;
const CHIP_GAP = 2 * CHIP_R + 3;

/** Rótulo corto para celdas estrechas (móvil): el largo no cabe y se pisaría con el de al lado. */
const SHORT_LABEL: Record<DeviceType, string> = {
  firewall: "Cortafuegos",
  router: "Red",
  server: "Servidor",
  database: "Base de datos",
  laptop: "Portátil",
  phone: "Móvil",
  cloud: "Nube",
  generic: "Sin clasificar",
};

/** Cuántas fichas caben en la celda, dejando sitio para el «+n». */
export function chipsThatFit(cellWidth: number): number {
  return Math.max(1, Math.min(MAX_CHIPS, Math.floor((cellWidth - 12) / CHIP_GAP) - 1));
}

export interface PlanCell {
  type: DeviceType;
  cx: number;
  cy: number;
  size: number;
  w: number;
  h: number;
  x0: number;
  y0: number;
}

export function planLayout(w: number, h: number): PlanCell[] {
  const cols = w >= 640 ? 8 : 4;
  const rows = Math.ceil(DEVICE_TYPES.length / cols);
  const cw = w / cols;
  const ch = h / rows;
  const size = Math.min(cw * 0.7, ch * 0.55);
  return DEVICE_TYPES.map((type, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { type, cx: (col + 0.5) * cw, cy: row * ch + ch * 0.55, size, w: cw, h: ch, x0: col * cw, y0: row * ch };
  });
}

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

export function HeroPlan({ alerts }: { alerts: HomeAlert[] }) {
  // Orden de llegada: la alerta que cambió antes cae antes.
  const order = useMemo(() => {
    const sorted = [...alerts].sort((a, b) => a.lastChange.localeCompare(b.lastChange) || a.id.localeCompare(b.id));
    return new Map(sorted.map((a, i) => [a.id, i]));
  }, [alerts]);
  const byType = useMemo(() => {
    const m = new Map<DeviceType, HomeAlert[]>();
    for (const t of DEVICE_TYPES) m.set(t, []);
    for (const a of alerts) m.get(a.device)!.push(a);
    return m;
  }, [alerts]);
  const duration = alerts.length * STEP + FALL + 0.2;

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    ctx.lineWidth = 1;
    ctx.textAlign = "center";
    for (const cell of planLayout(w, h)) {
      const group = byType.get(cell.type) ?? [];
      const hit = group.length > 0;
      const yaw = DEFAULT_VIEW.yaw + (hit && !still ? Math.sin(t * 0.7 + cell.cx) * 0.3 : 0);
      const view = { yaw, pitch: DEFAULT_VIEW.pitch };
      // Suelo: el cuadrado bajo el objeto, en la misma proyección.
      const s = cell.size / 2 / Math.sqrt(3);
      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]].forEach(([x, z], k) => {
        const [px, py] = projectPoint([x, -1, z], { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch });
        const X = cell.cx + px * s;
        const Y = cell.cy + py * s;
        if (k === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      });
      ctx.closePath();
      ctx.stroke();
      // El equipo: trazo de texto si está afectado; apagado si no.
      ctx.globalAlpha = hit ? 1 : 0.55;
      ctx.strokeStyle = hit ? pal.fg : pal.muted;
      strokeDevice(ctx, cell.type, view, cell.cx, cell.cy, cell.size);
      ctx.globalAlpha = 1;
      // Rótulo (decorativo: el mismo dato está en el HTML bajo el plano).
      ctx.fillStyle = hit ? pal.fg : pal.muted;
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      const label = ctx.measureText(DEVICE_LABEL[cell.type]).width > cell.w - 8 ? SHORT_LABEL[cell.type] : DEVICE_LABEL[cell.type];
      ctx.fillText(label, cell.cx, Math.min(cell.y0 + cell.h - 6, cell.cy + cell.size * 0.62 + 12));
      // Fichas de las alertas: relleno de su nivel, con la letra. Solo las que caben; el resto, «+n».
      const max = chipsThatFit(cell.w);
      const shown = group.slice(0, max);
      const r = CHIP_R;
      const gap = CHIP_GAP;
      const left = cell.cx - ((shown.length - 1) * gap) / 2;
      const top = cell.cy - cell.size * 0.55 - r;
      shown.forEach((a, k) => {
        const p = still ? 1 : ease((t - (order.get(a.id) ?? 0) * STEP) / FALL);
        if (p <= 0) return;
        const x = left + k * gap;
        const y = top - (1 - p) * 40;
        ctx.globalAlpha = p;
        ctx.fillStyle = levelFill(pal, a.level);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.levelFg;
        ctx.font = "600 9px ui-sans-serif, system-ui, sans-serif";
        ctx.fillText(a.level, x, y + 3);
      });
      ctx.globalAlpha = 1;
      if (group.length > max) {
        ctx.fillStyle = pal.muted;
        ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
        ctx.fillText(`+${group.length - max}`, left + shown.length * gap, top + 3);
      }
    }
  };

  const hover = (x: number, y: number, w: number, h: number) => {
    const cell = planLayout(w, h).find((c) => x >= c.x0 && x < c.x0 + c.w && y >= c.y0 && y < c.y0 + c.h);
    if (!cell) return null;
    const group = byType.get(cell.type) ?? [];
    return {
      content: (
        <>
          <p className="font-medium">{DEVICE_LABEL[cell.type]}</p>
          {group.length === 0 ? (
            <p className="text-muted-foreground">Sin alertas hoy.</p>
          ) : (
            <ul className="font-mono">
              {group.slice(0, 5).map((a) => (
                <li key={a.id}>
                  {a.level} · {a.id}
                  {a.vendor ? ` · ${a.vendor}` : ""}
                </li>
              ))}
              {group.length > 5 ? <li>y {group.length - 5} más</li> : null}
            </ul>
          )}
        </>
      ),
    };
  };

  return <LiveCanvas testId="hero-plan" className="h-72 sm:h-60" draw={draw} hover={hover} options={{ duration }} />;
}

/** El dato del plano en HTML: cuántas alertas hay hoy en cada tipo de equipo. */
export function planSummary(alerts: HomeAlert[]): { type: DeviceType; n: number }[] {
  return DEVICE_TYPES.map((type) => ({ type, n: alerts.filter((a) => a.device === type).length }));
}
