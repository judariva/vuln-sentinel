import { useRef } from "react";
import type { ClockData } from "@/lib/liveCharts";
import { mono } from "./canvasFont";
import { withAlpha } from "./cssVars";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * B · Pulso de las últimas 24 horas (demo aprobada, ADR-0037), portado tal cual: un reloj con una
 * raya por hora (su largo, los avisos de esa hora), tres anillos finos, una aguja que barre el día
 * en 12 s con su abanico azul y enciende lo que va pasando, y las alertas como puntos con brillo
 * en su hora. Todo es dato: avisos por hora y alertas con su hora y su nivel.
 *
 * Diferencias con la demo, a propósito: el día es el UTC de la API (00 h arriba) y no «las últimas
 * 24 h»; las horas que aún no han llegado van en discontinuo (sin dato, no cero); cada alerta lleva
 * su letra al lado (nunca solo color).
 */

const TAU = Math.PI * 2;

export function Clock24({ data }: { data: ClockData }) {
  // Brillo de cada hora y de cada alerta tras pasar la aguja (estado de la animación).
  const store = useRef<{ alerts: ClockData["alerts"]; glow: number[]; ag: number[] } | null>(null);
  const max = Math.max(1, ...data.hours);

  const draw = ({ ctx, w, h, t, dt, still, pal }: Frame) => {
    if (store.current?.alerts !== data.alerts) store.current = { alerts: data.alerts, glow: new Array(24).fill(0), ag: data.alerts.map(() => 0) };
    const st = store.current;
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(w, h) * 0.4;
    const r0 = R * 0.5;
    const sw = still ? 1.999 * Math.PI : ((t / 12) % 1) * TAU;
    const near = (ang: number) => Math.abs(((sw - ang + 7 * Math.PI) % TAU) - Math.PI) > Math.PI - 0.05;
    // anillos
    ctx.strokeStyle = pal.hair;
    ctx.lineWidth = 1;
    for (const r of [r0, R * 0.95, R * 1.08]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
    }
    // abanico de barrido
    if (!still && ctx.createConicGradient) {
      const g = ctx.createConicGradient(sw - Math.PI / 2 - 0.9, cx, cy);
      const clear = withAlpha(pal.signal, 0);
      g.addColorStop(0, clear);
      g.addColorStop(0.143, pal.signal);
      g.addColorStop(0.1431, clear);
      g.addColorStop(1, clear);
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.08, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // horas
    data.hours.forEach((v, i) => {
      const ang = (i / 24) * TAU + Math.PI / 24;
      const a = -Math.PI / 2 + ang;
      const future = i > data.nowHour;
      if (!still && near(ang)) st.glow[i] = 1;
      st.glow[i] = Math.max(0, st.glow[i] - dt * 0.6);
      const len = future ? 6 : Math.max(2, (v / max) * (R * 0.95 - r0 - 6));
      const g = still ? 0.4 : st.glow[i];
      ctx.save();
      ctx.strokeStyle = pal.lineStrong;
      ctx.globalAlpha = future ? 0.35 : 0.22 + g * 0.7;
      ctx.lineWidth = future ? 1 : 3;
      ctx.lineCap = "round";
      if (future) ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r0 + 4), cy + Math.sin(a) * (r0 + 4));
      ctx.lineTo(cx + Math.cos(a) * (r0 + 4 + len), cy + Math.sin(a) * (r0 + 4 + len));
      ctx.stroke();
      ctx.restore();
    });
    // rótulos de hora (UTC)
    ctx.fillStyle = pal.muted;
    ctx.font = mono(11);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ["00 h", "06 h", "12 h", "18 h"].forEach((txt, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 2;
      ctx.fillText(txt, cx + Math.cos(a) * R * 1.2, cy + Math.sin(a) * R * 1.2);
    });
    // «ahora»: la hora del documento
    if (data.nowHour < 24) {
      const a = -Math.PI / 2 + ((data.nowHour + 1) / 24) * TAU;
      ctx.save();
      ctx.strokeStyle = pal.signal;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 1.12, cy + Math.sin(a) * R * 1.12);
      ctx.lineTo(cx + Math.cos(a) * R * 1.2, cy + Math.sin(a) * R * 1.2);
      ctx.stroke();
      ctx.restore();
    }
    // alertas
    let lastLetter = -Infinity;
    data.alerts.forEach((al, i) => {
      const ang = (al.h / 24) * TAU;
      const a = -Math.PI / 2 + ang;
      if (!still && near(ang)) st.ag[i] = 1;
      st.ag[i] = Math.max(0, (st.ag[i] ?? 0) - dt * 0.5);
      const x = cx + Math.cos(a) * R * 1.08;
      const y = cy + Math.sin(a) * R * 1.08;
      const f = still ? 0 : st.ag[i];
      const c = al.level === "A" ? pal.levelA : al.level === "B" ? pal.levelB : pal.levelC;
      ctx.save();
      ctx.strokeStyle = c;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.3 + (1 - f) * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, 6 + f * 14, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 10 + f * 12;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      // La letra, por fuera del anillo, solo si cabe sin pisar la anterior (todas están en la tabla).
      const arc = ang * (R * 1.08 + 13);
      if (arc - lastLetter >= 11) {
        lastLetter = arc;
        ctx.font = mono(10, 600);
        ctx.fillText(al.level, cx + Math.cos(a) * (R * 1.08 + 13), cy + Math.sin(a) * (R * 1.08 + 13));
      }
      ctx.restore();
    });
    // aguja
    if (!still) {
      const a = -Math.PI / 2 + sw;
      ctx.save();
      ctx.strokeStyle = pal.signal;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * R * 1.12, cy + Math.sin(a) * R * 1.12);
      ctx.stroke();
      ctx.restore();
    }
  };

  const fmt = (n: number) => n.toLocaleString("es-ES");
  return (
    <div className="vs-stage aspect-[16/7] min-h-[320px] w-full">
      <LiveCanvas testId="pulse-24" className="absolute inset-0" draw={draw} options={{ duration: 12 }} />
      <div className="vs-ov" aria-hidden="true">
        <div className="vs-big" style={{ left: "50%", top: "50%" }}>
          <b>{fmt(data.total)}</b>
          <span>avisos el {data.day.slice(8, 10)}/{data.day.slice(5, 7)} (UTC)</span>
          <span>
            <b className="vs-dot-a">{data.levels.A} A</b> · <b className="vs-dot-b">{data.levels.B} B</b> · <b className="vs-dot-c">{data.levels.C} C</b>
          </span>
        </div>
      </div>
    </div>
  );
}
