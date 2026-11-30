import { useMemo } from "react";
// `t` es el tiempo del lienzo: el texto va con `tr`.
import { t as tr } from "@/i18n";
import type { AlertLevel } from "@/lib/day";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";
import { ease, glowDot, seeded } from "./fx";
import { levelFill } from "./palette";

/**
 * I · Gravedad frente a uso real (galería aprobada), portado de la demo: los avisos del día según su
 * nota CVSS (base) y su EPSS, en escala de raíz como en la demo; la nube gris sube desde abajo y,
 * al final, las alertas aparecen con brillo, latido y su rótulo «A · producto».
 *
 * La nube es real cuando el documento del día trae `cvss_score` y `epss` (flow 1.1.0); si no, sale
 * la de la demo (1.174 puntos) y el recuadro dice «simulado». `shadowBlur` solo en las alertas.
 */

export interface GravityPoint {
  cvss: number;
  epss: number;
}
export interface GravityAlert extends GravityPoint {
  level: AlertLevel;
  name: string;
}

const MAX_POINTS = 3000;

/** Nube de la demo: CVSS en campana alrededor de 6,4 y casi todo el EPSS pegado a cero. */
export function simulatedCloud(n = 1174): GravityPoint[] {
  const rnd = seeded(7);
  const gauss = () => {
    let u = 0;
    for (let i = 0; i < 4; i++) u += rnd();
    return (u - 2) / 0.58;
  };
  return Array.from({ length: n }, () => ({ cvss: Math.min(10, Math.max(1, 6.4 + gauss() * 1.5)), epss: Math.pow(rnd(), 8) * 0.55 }));
}

export function GravityCloud({ cloud, alerts }: { cloud: readonly GravityPoint[]; alerts: readonly GravityAlert[] }) {
  // Retardo de entrada de cada punto (la nube no sale de golpe), fijo por semilla.
  const pts = useMemo(() => {
    const rnd = seeded(11);
    return cloud.slice(0, MAX_POINTS).map((p) => ({ ...p, d: rnd() * 1.8 }));
  }, [cloud]);
  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    // En claro los niveles no van como texto suelto (ADR-0023): los rótulos, en el color del texto.
    const dark = document.documentElement.classList.contains("dark");
    const L = 70;
    const R = w - 24;
    const T = 22;
    const B = h - 46;
    const X = (v: number) => L + (v / 10) * (R - L);
    const Y = (p: number) => B - Math.sqrt(p) * (B - T);
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = pal.levelA;
    ctx.fillRect(L, T, R - L, Y(0.5) - T);
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = pal.signal;
    ctx.fillRect(X(9), Y(0.1), R - X(9), B - Y(0.1));
    ctx.globalAlpha = 1;
    ctx.font = '11px "Geist Mono Variable", "Geist Mono", monospace';
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1;
    ctx.fillStyle = dark ? pal.levelA : pal.fg;
    ctx.textAlign = "left";
    ctx.fillText(tr("home.gravity.zone"), L + 8, T + 12);
    ctx.fillStyle = pal.signal;
    ctx.textAlign = "right";
    ctx.fillText(tr("home.gravity.highScore"), R - 8, Y(0.1) + 12);
    ctx.strokeStyle = pal.hair;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = "center";
    for (let v = 0; v <= 10; v += 2) {
      ctx.beginPath();
      ctx.moveTo(X(v), T);
      ctx.lineTo(X(v), B);
      ctx.stroke();
      ctx.fillText(String(v), X(v), B + 14);
    }
    ctx.textAlign = "right";
    for (const [p, txt] of [
      [0, "0 %"],
      [0.01, "1 %"],
      [0.1, "10 %"],
      [0.5, "50 %"],
      [1, "100 %"],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(L, Y(p));
      ctx.lineTo(R, Y(p));
      ctx.stroke();
      ctx.fillText(txt, L - 8, Y(p));
    }
    ctx.textAlign = "center";
    ctx.fillText(tr("home.gravity.axisX"), (L + R) / 2, h - 12);
    ctx.save();
    ctx.translate(16, (T + B) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(tr("home.gravity.axisY"), 0, 0);
    ctx.restore();
    // Nube: sin brillo (corrección 4 del brief).
    ctx.fillStyle = pal.lineStrong;
    ctx.globalAlpha = 0.42;
    for (const p of pts) {
      const k = still ? 1 : ease((t - p.d) / 1.1);
      if (k <= 0) continue;
      ctx.fillRect(X(p.cvss) - 1.1, B + (Y(p.epss) - B) * k - 1.1, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
    const ka = still ? 1 : ease((t - 2.2) / 0.8);
    if (ka <= 0) return;
    // Rótulos sin solaparse: las más urgentes primero; el que choca con uno ya puesto se queda sin
    // rótulo (el punto sí sale, y el dato está en la tabla).
    const placed: { x0: number; x1: number; y: number }[] = [];
    const order = alerts.map((a, i) => ({ a, i })).sort((p, q) => p.a.level.localeCompare(q.a.level));
    const labelled = new Set<number>();
    for (const { a, i } of order) {
      const x = X(a.cvss);
      const y = Y(a.epss);
      const wd = ctx.measureText(`${a.level} · ${a.name}`).width;
      const box = { x0: x - 12 - wd, x1: x - 12, y };
      if (placed.some((p) => Math.abs(p.y - y) < 13 && p.x0 < box.x1 && box.x0 < p.x1)) continue;
      placed.push(box);
      labelled.add(i);
    }
    alerts.forEach((a, i) => {
      const x = X(a.cvss);
      const y = Y(a.epss);
      const c = levelFill(pal, a.level);
      const ph = still ? 0 : (t * 0.8 + i * 0.2) % 1;
      ctx.strokeStyle = c;
      ctx.globalAlpha = ka * (1 - ph);
      ctx.beginPath();
      ctx.arc(x, y, 6 + ph * 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = ka;
      glowDot(ctx, x, y, 5, c, 14);
      ctx.fillStyle = dark ? c : pal.fg;
      ctx.textAlign = "right";
      if (labelled.has(i)) ctx.fillText(`${a.level} · ${a.name}`, x - 12, y);
      ctx.globalAlpha = 1;
    });
  };

  return (
    <div className="vs-stage" style={{ aspectRatio: "16 / 7", minHeight: 320 }} data-testid="gravity">
      <LiveCanvas draw={draw} options={{ duration: 3.2 }} className="absolute inset-0 h-full" />
    </div>
  );
}
