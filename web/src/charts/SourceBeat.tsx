import { useRef } from "react";
import { Simulated } from "@/components/Simulated";
// `t` puede ser tiempo en los lienzos: el texto va con `tr`.
import { t as tr } from "@/i18n";
import "@/i18n/live";
import type { BeatData } from "@/lib/liveCharts";
import { mono, sans } from "./canvasFont";
import { seeded } from "./fx";
import { LiveCanvas } from "./LiveCanvas";
import type { Frame } from "./useLiveCanvas";

/**
 * J · Latido de las fuentes (demo aprobada, ADR-0037), portado tal cual: un electrocardiograma por
 * fuente que corre a 80 px/s, con brillo verde; cada latido es una lectura y su altura, lo que trajo.
 * Cuando una fuente no responde, su línea se queda plana, gris y discontinua, y su estado pasa a
 * «desconocido» hasta que vuelve.
 *
 * El bucle (24 s) repite el tramo del día que da la API (`data.startMs` + `data.spanMin`). Los tramos
 * sin respuesta son siempre reales; las lecturas lo son con `source_runs` (1.1.0) y, si no, llevan el
 * ritmo de la demo y el rótulo «simulado».
 */

const CYC = 24;
const SPEED = 80;
const PER = [2.2, 2.8, 1.6];

interface Ev {
  t: number;
  a: number;
}

interface State {
  ev: Ev[][];
  next: number[];
  last: number[];
  prevT: number;
  rnd: () => number;
}

const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

export function SourceBeat({ data }: { data: BeatData }) {
  const key = `${data.startMs}:${data.rows.map((r) => r.name + r.status).join(",")}`;
  // Estado de la animación (latidos en pantalla): se rehace solo si cambian las fuentes.
  const store = useRef<{ key: string; s: State } | null>(null);

  const draw = ({ ctx, w, h, t, still, pal }: Frame) => {
    if (store.current?.key !== key) {
      store.current = { key, s: { ev: data.rows.map((): Ev[] => []), next: data.rows.map((_, i) => PER[i % 3] * (i / 3)), last: data.rows.map(() => 0), prevT: 0, rnd: seeded(7) } };
    }
    const s = store.current.s;
    const n = data.rows.length;
    if (!n) return;
    const narrow = w < 640;
    // Con el rótulo «simulado» abajo se le deja su hueco: no pisa la última fuente.
    const rh = (h - 16 - (data.simulatedRuns ? 22 : 0)) / n;
    const L = 16;
    const R = narrow ? w - 24 : w - 320;
    const ft = (tt: number) => (((tt % CYC) + CYC) % CYC) / CYC;
    const isDown = (i: number, tt: number) => {
      const f = ft(tt);
      return data.rows[i].down.some(([a, b]) => f >= a && f < b);
    };
    const stamp = (tt: number) => data.startMs + ft(tt) * data.spanMin * 60_000;
    // Reloj del bucle: en movimiento reducido, el final del tramo (el estado de ahora).
    const T = still ? CYC - 0.001 : t;
    const prev = s.prevT;
    s.prevT = T;
    data.rows.forEach((row, i) => {
      if (!still) {
        if (row.runs) {
          // Lecturas reales: las que cruza la aguja del bucle en este fotograma.
          const a0 = ft(prev);
          const a1 = ft(T);
          for (const r of row.runs) {
            const hit = a1 >= a0 ? r.at > a0 && r.at <= a1 : r.at > a0 || r.at <= a1;
            if (hit && !isDown(i, T)) {
              s.ev[i].push({ t: T, a: r.a });
              s.last[i] = T;
            }
          }
        } else if (T >= s.next[i]) {
          s.next[i] = T + PER[i % 3] * (0.8 + s.rnd() * 0.4);
          if (!isDown(i, T)) {
            s.ev[i].push({ t: T, a: 0.35 + s.rnd() * 0.65 });
            s.last[i] = T;
          }
        }
      }
      s.ev[i] = s.ev[i].filter((e) => T - e.t < (R - L) / SPEED + 1);
      const y0 = 8 + i * rh + rh * 0.64;
      const amp = rh * 0.44;
      ctx.strokeStyle = pal.hair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L, y0);
      ctx.lineTo(R, y0);
      ctx.stroke();
      const val = (tt: number) => {
        let v = 0;
        for (const e of s.ev[i]) {
          const d = tt - e.t;
          if (d > -0.05 && d < 0.5) v += e.a * Math.exp(-Math.pow(d - 0.06, 2) / 0.0016) - e.a * 0.32 * Math.exp(-Math.pow(d - 0.15, 2) / 0.003);
        }
        return v;
      };
      // Tramos: activos (verde con brillo) y sin respuesta (gris discontinuo).
      for (const dn of [false, true]) {
        ctx.beginPath();
        let pen = false;
        for (let x = L; x <= R; x += 2) {
          const tt = T - (R - x) / SPEED;
          if (isDown(i, tt) !== dn) {
            pen = false;
            continue;
          }
          const y = y0 - (dn ? 0 : val(tt)) * amp;
          if (!pen) {
            ctx.moveTo(x, y);
            pen = true;
          } else ctx.lineTo(x, y);
        }
        ctx.lineWidth = 1.6;
        if (dn) {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = pal.unknown;
          ctx.shadowBlur = 0;
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = pal.ok;
          ctx.shadowColor = pal.ok;
          ctx.shadowBlur = 8;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;
      }
      const down = isDown(i, T);
      const hy = y0 - (down ? 0 : val(T)) * amp;
      const col = down ? pal.unknown : pal.ok;
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(R, hy, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      const tx = narrow ? L : R + 24;
      const ty = narrow ? y0 - rh * 0.62 : y0 - 12;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = pal.fg;
      ctx.font = sans(13);
      ctx.fillText(row.name, tx, ty);
      ctx.font = mono(11);
      ctx.fillStyle = col;
      const since = downSince(row, T);
      const line = down
        ? narrow
          ? tr("live.beat.down.short", { at: clock(since ?? stamp(T)) })
          : tr("live.beat.down", { at: clock(since ?? stamp(T)) })
        : s.last[i]
          ? narrow
            ? tr("live.beat.ok.short", { at: clock(stamp(s.last[i])) })
            : tr("live.beat.ok", { at: clock(stamp(s.last[i])) })
          : tr("live.beat.ok.none");
      ctx.fillText(line, tx, narrow ? ty + 15 : y0 + 6);
    });

    function downSince(row: BeatData["rows"][number], tt: number): number | null {
      const f = ft(tt);
      const win = row.down.find(([a, b]) => f >= a && f < b);
      if (!win) return null;
      return data.startMs + win[0] * data.spanMin * 60_000;
    }
  };

  const rows = data.rows.length;
  return (
    // La proporción de la demo (16:7, como poco 320 px), y como poco 110 px por fuente.
    <div className="vs-stage aspect-[16/7] min-h-[320px] w-full" style={{ minHeight: Math.max(320, 40 + rows * 110) }}>
      <LiveCanvas testId="heartbeat" className="absolute inset-0" draw={draw} options={{ duration: CYC }} />
      {data.simulatedRuns ? <Simulated missing={tr("live.beat.missing")}>{tr("live.beat.simulated")}</Simulated> : null}
    </div>
  );
}
