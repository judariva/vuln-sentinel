import { useRef } from "react";
// `t` puede ser tiempo en los lienzos: el texto va con `tr`.
import { fmtNum, t as tr } from "@/i18n";
import "@/i18n/live";
import type { ClockData } from "@/lib/liveCharts";
import { mono } from "./canvasFont";
import { withAlpha } from "./cssVars";
import { LiveCanvas, type Hover } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * B · Pulso de las últimas 24 horas (demo aprobada, ADR-0037), portado tal cual: ventana móvil de
 * 24 h con «ahora» arriba y «hace 6 / 12 / 18 h» en los lados; una raya radial por hora, de r0 a
 * 0,95·R, cuyo largo es el volumen; tres anillos finos; la aguja barre el reloj en 12 s con su
 * abanico azul y enciende las horas y las alertas que pasa; las alertas son puntos con brillo en el
 * anillo exterior, sin letra (va en el detalle y en «Ver los datos»).
 *
 * Ajustes (C-1): cada hora con dato tiene un largo mínimo visible; las horas sin dato (antes de las
 * 00:00 UTC del día que publica la vía) van en discontinuo, nunca como cero; si varias alertas caen
 * en la misma hora se separan en ángulo y en radio.
 */

const TAU = Math.PI * 2;
/** Largo mínimo de una hora con dato: el suelo de la demo (su hora más floja ≈ 18 % de la más fuerte). */
const MIN_FRAC = 0.18;

function geometry(w: number, h: number) {
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) * 0.4;
  return { cx, cy, R, r0: R * 0.5 };
}
/** Cifra de un nivel: con `atMost`, «como mucho n»; un máximo de 0 es 0. */
const lvText = (n: number, atMost?: boolean) => (atMost && n ? `${tr("live.bay.atMost")}${fmtNum(n)}` : String(n));

const slotAngle = (i: number) => (i / 24) * TAU + Math.PI / 24;
const alertXY = (g: ReturnType<typeof geometry>, pos: number, k: number) => {
  const a = -Math.PI / 2 + (pos / 24) * TAU;
  const r = g.R * 1.08 + ((k % 3) - (k % 3 === 2 ? 3 : 0)) * 7;
  return [g.cx + Math.cos(a) * r, g.cy + Math.sin(a) * r] as const;
};

export function Clock24({ data }: { data: ClockData }) {
  const store = useRef<{ key: ClockData; glow: number[]; ag: number[] } | null>(null);
  const max = Math.max(1, ...data.slots.map((s) => s.v ?? 0));

  const draw = ({ ctx, w, h, t, dt, still, pal }: Frame) => {
    if (store.current?.key !== data) store.current = { key: data, glow: new Array(24).fill(0), ag: data.windowAlerts.map(() => 0) };
    const st = store.current;
    const g = geometry(w, h);
    const { cx, cy, R, r0 } = g;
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
      const cg = ctx.createConicGradient(sw - Math.PI / 2 - 0.9, cx, cy);
      const clear = withAlpha(pal.signal, 0);
      cg.addColorStop(0, clear);
      cg.addColorStop(0.143, withAlpha(pal.signal, 0.16));
      cg.addColorStop(0.1431, clear);
      cg.addColorStop(1, clear);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.08, 0, TAU);
      ctx.fill();
    }
    // horas
    const full = R * 0.95 - r0 - 6;
    data.slots.forEach((s, i) => {
      const ang = slotAngle(i);
      const a = -Math.PI / 2 + ang;
      if (!still && near(ang)) st.glow[i] = 1;
      st.glow[i] = Math.max(0, st.glow[i] - dt * 0.6);
      const gl = still ? 0.4 : st.glow[i];
      const len = s.v === null ? full * 0.45 : full * (MIN_FRAC + (1 - MIN_FRAC) * (s.v / max));
      ctx.save();
      ctx.strokeStyle = pal.lineStrong;
      ctx.lineCap = "round";
      if (s.v === null) {
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 4]);
      } else {
        ctx.globalAlpha = 0.22 + gl * 0.7;
        ctx.lineWidth = 3;
      }
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r0 + 4), cy + Math.sin(a) * (r0 + 4));
      ctx.lineTo(cx + Math.cos(a) * (r0 + 4 + len), cy + Math.sin(a) * (r0 + 4 + len));
      ctx.stroke();
      ctx.restore();
    });
    // rótulos
    ctx.fillStyle = pal.muted;
    ctx.font = mono(11);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    [tr("live.clock.now"), tr("live.clock.ago", { h: "18" }), tr("live.clock.ago", { h: "12" }), tr("live.clock.ago", { h: "6" })].forEach((txt, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 2;
      ctx.fillText(txt, cx + Math.cos(a) * R * 1.2, cy + Math.sin(a) * R * 1.2);
    });
    // alertas: puntos con brillo, sin letra
    data.windowAlerts.forEach((al, i) => {
      const ang = (al.pos / 24) * TAU;
      if (!still && near(ang)) st.ag[i] = 1;
      st.ag[i] = Math.max(0, (st.ag[i] ?? 0) - dt * 0.5);
      const [x, y] = alertXY(g, al.pos, al.k);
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

  const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
  const hover = (x: number, y: number, w: number, h: number): Hover | null => {
    const g = geometry(w, h);
    const al = data.windowAlerts.find((a) => {
      const [ax, ay] = alertXY(g, a.pos, a.k);
      return Math.hypot(x - ax, y - ay) < 8;
    });
    if (al) {
      return {
        content: (
          <>
            <b className={`vs-dot-${al.level.toLowerCase()}`}>{tr("live.clock.level", { level: al.level })}</b> · {al.id}
            <br />
            {tr("live.clock.between", { from: hh(al.hour), to: hh((al.hour + 1) % 24) })}
          </>
        ),
      };
    }
    const d = Math.hypot(x - g.cx, y - g.cy);
    if (d < g.r0 || d > g.R) return null;
    const ang = (Math.atan2(y - g.cy, x - g.cx) + Math.PI / 2 + TAU) % TAU;
    const s = data.slots[Math.floor((ang / TAU) * 24) % 24];
    return {
      content: (
        <>
          <b>{hh(s.hour)} UTC</b> · {s.v === null ? tr("live.noData") : tr("live.clock.n", { n: String(s.v) })}
        </>
      ),
    };
  };

  const fmt = (n: number) => fmtNum(n);
  return (
    <div className="vs-stage aspect-[16/7] min-h-[320px] w-full">
      <LiveCanvas testId="pulse-24" className="absolute inset-0" draw={draw} hover={hover} options={{ duration: 12 }} />
      <div className="vs-ov" aria-hidden="true">
        <div className="vs-big" style={{ left: "50%", top: "50%" }}>
          <b>{fmt(data.total)}</b>
          <span>{tr("live.clock.total")}</span>
          <span data-at-most={data.atMost ? "true" : undefined}>
            {/* VS-DATA-3C/3D: con la lista del día recortada, cada nivel es un máximo y lo dice cada
                uno (un solo «como mucho» delante de los tres era ambiguo). Un máximo de 0 es 0. */}
            <b className="vs-dot-a">{lvText(data.levels.A, data.atMost)} A</b> · <b className="vs-dot-b">{lvText(data.levels.B, data.atMost)} B</b> ·{" "}
            <b className="vs-dot-c">{lvText(data.levels.C, data.atMost)} C</b>
          </span>
        </div>
      </div>
    </div>
  );
}
