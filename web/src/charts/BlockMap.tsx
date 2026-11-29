import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DEVICE_LABEL, type DeviceType } from "@/devices/models";
import { blocksByType, blocksByVendor, squarify, type Block, type Classified, type Rect } from "@/lib/hoy";
import { LiveCanvas } from "./LiveCanvas";
import { levelFill } from "./palette";
import type { Frame } from "./useLiveCanvas";

/**
 * L · Mapa de bloques con zoom. Área = número de alertas del día; primer nivel, por tipo de equipo;
 * al pulsar un bloque (o su botón, con teclado), sus fabricantes. Cada bloque lleva la ficha
 * rellena de su nivel más urgente con la letra; el bloque en sí es de trazo fino, sin color de nivel.
 */

const GAP = 3;

function rects(blocks: Block[], w: number, h: number): Rect[] {
  return squarify(
    blocks.map((b) => b.value),
    { x: 0, y: 0, w, h },
  ).map((r) => ({ x: r.x + GAP / 2, y: r.y + GAP / 2, w: Math.max(0, r.w - GAP), h: Math.max(0, r.h - GAP) }));
}

export function BlockMap({ items }: { items: Classified[] }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const [hot, setHot] = useState<number>(-1);
  const zoomedAt = useRef<number | null>(null);
  const blocks = zoom ? blocksByVendor(items, zoom) : blocksByType(items);

  const pick = (key: string | null) => {
    zoomedAt.current = null;
    setZoom(key);
    setHot(-1);
  };

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    if (zoomedAt.current === null) zoomedAt.current = t;
    const p = still ? 1 : Math.min(1, (t - zoomedAt.current) / 0.45);
    const rs = rects(blocks, w, h);
    ctx.lineWidth = 1;
    blocks.forEach((b, i) => {
      const r = rs[i];
      // Entrada (y cada zoom): el bloque crece desde su centro.
      const k = 0.85 + 0.15 * p;
      const rw = r.w * k;
      const rh = r.h * k;
      const x = r.x + (r.w - rw) / 2;
      const y = r.y + (r.h - rh) / 2;
      ctx.globalAlpha = p;
      if (i === hot) {
        ctx.fillStyle = pal.grid;
        ctx.fillRect(x, y, rw, rh);
      }
      ctx.strokeStyle = i === hot ? pal.signal : pal.border;
      ctx.strokeRect(x + 0.5, y + 0.5, rw - 1, rh - 1);
      if (rw > 40 && rh > 26) {
        ctx.fillStyle = levelFill(pal, b.level);
        ctx.fillRect(x + 6, y + 6, 14, 14);
        ctx.fillStyle = pal.levelFg;
        ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(b.level, x + 13, y + 17);
        ctx.textAlign = "left";
        ctx.fillStyle = pal.fg;
        ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
        const text = `${b.label} · ${b.value}`;
        const fits = ctx.measureText(text).width < rw - 30;
        ctx.fillText(fits ? text : String(b.value), x + 26, y + 18);
      }
      ctx.globalAlpha = 1;
    });
  };

  const at = (x: number, y: number, w: number, h: number) => rects(blocks, w, h).findIndex((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);

  const hover = (x: number, y: number, w: number, h: number) => {
    const i = at(x, y, w, h);
    if (i !== hot) setHot(i);
    const b = blocks[i];
    if (!b) return null;
    return {
      content: (
        <>
          <p className="font-medium">
            {b.label} · {b.value} {b.value === 1 ? "alerta" : "alertas"} · lo más urgente: {b.level}
          </p>
          <p className="font-mono">{b.ids.slice(0, 4).join(", ")}{b.ids.length > 4 ? "…" : ""}</p>
          {!zoom ? <p className="text-muted-foreground">Pulsa para ver los fabricantes.</p> : null}
        </>
      ),
    };
  };

  return (
    <div className="space-y-3">
      <div
        onClick={(e) => {
          if (zoom) return;
          const box = e.currentTarget.getBoundingClientRect();
          const i = at(e.clientX - box.left, e.clientY - box.top, box.width, box.height);
          if (blocks[i]) pick(blocks[i].key);
        }}
        className={zoom ? undefined : "cursor-pointer"}
      >
        <LiveCanvas testId="block-map" className="h-56" draw={draw} hover={hover} options={{ duration: 0.45 }} />
      </div>
      {/* Lo mismo en HTML: con teclado y para lectores de pantalla. */}
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="block-map-list" data-zoom={zoom ?? ""}>
        {zoom ? (
          <>
            <Button size="sm" variant="outline" onClick={() => pick(null)}>
              ← Todos los tipos
            </Button>
            <span className="text-muted-foreground">{DEVICE_LABEL[zoom as DeviceType]}:</span>
            {blocks.map((b) => (
              <span key={b.key}>
                {b.label} <span className="font-mono tabular-nums">{b.value}</span>
              </span>
            ))}
          </>
        ) : (
          blocks.map((b) => (
            <Button key={b.key} size="sm" variant="outline" onClick={() => pick(b.key)} aria-label={`${b.label}: ${b.value} alertas. Ver fabricantes`}>
              {b.label} <span className="font-mono tabular-nums">{b.value}</span>
            </Button>
          ))
        )}
      </div>
    </div>
  );
}
