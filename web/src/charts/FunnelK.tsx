import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Vector3,
} from "three";
import { Simulated } from "@/components/Simulated";
// `t` es un nodo de texto en este fichero: el texto traducido va con `tr`.
import { fmtNum, t as tr } from "@/i18n";
import "@/i18n/live";
import type { FunnelK as FunnelData } from "@/lib/liveCharts";
import { Stage3D, type Build } from "@/three/Stage3D";
import type { StageColors } from "@/three/colors";
import { seeded, ease } from "./fx";

/**
 * K · Embudo en 3D (demo aprobada, ADR-0037), portado tal cual: cuatro anillos con sus marcas, el
 * cono translúcido entre ellos, 24 radios, el eje discontinuo y tres pedestales A, B y C. Los avisos
 * caen en espiral (1.600 como mucho, 170 por segundo); en cada anillo los que no pasan salen
 * despedidos y se apagan, y de vez en cuando uno llega abajo y cae en A, B o C.
 *
 * Lo que es dato: los rótulos de los anillos y de los pedestales (las cifras del día) y las
 * proporciones que salen despedidas en cada anillo y que caen en cada nivel. Las partículas son una
 * muestra comprimida del día, no un aviso cada una.
 */

const LV = ["A", "B", "C"] as const;
type Lv = (typeof LV)[number];
const RINGS = [
  { r: 5, y: 3 },
  { r: 4, y: 1.5 },
  { r: 2.9, y: 0 },
  { r: 1.6, y: -1.5 },
];
const OUT: Record<Lv, number> = { A: -1.6, B: 0, C: 1.6 };
const OY = -3.3;
const N = 1600;
const fmt = (n: number) => fmtNum(n);
/**
 * Cifra real con el feed a medias (`partial`): «al menos n» o, si es cero, «Sin datos». Con la lista
 * del día recortada (`atMost`, VS-DATA-3C), todo menos la entrada (`entry`): «como mucho n».
 */
export const cnt = (d: FunnelData, n: number, simulated = false, entry = false) =>
  d.atMost && !simulated && !entry
    ? n ? `${tr("live.bay.atMost")}${fmt(n)}` : fmt(n)
    : !d.partial || simulated ? fmt(n) : n ? `${tr("live.bay.atLeast")}${fmt(n)}` : tr("live.count.noData");

/** Colores de la demo, sacados de los tokens (en claro salen sus equivalentes). */
function derived(c: StageColors) {
  return {
    // Mezclas que reproducen en oscuro los grises de la demo (anillo, radio, eje, partícula).
    grey: c.line.clone().lerp(c.unknown, 0.35),
    spoke: c.hair.clone(),
    axis: c.line.clone().lerp(c.unknown, 0.17),
    bright: c["line-strong"].clone().lerp(c.fg, 0.4),
    fade: c.unknown.clone(),
    bg: c.surface.clone(),
    sig: c.signal.clone(),
    lv: { A: c["lvl-a"].clone(), B: c["lvl-b"].clone(), C: c["lvl-c"].clone() } as Record<Lv, Color>,
  };
}

interface P {
  alive: boolean;
  a: number;
  y: number;
  w: number;
  vy: number;
  fly: number;
  rr: number;
  out: number;
  lv: Lv | null;
  sx: number;
  sy: number;
  sz: number;
}

function makeBuild(data: FunnelData): Build {
  return (stage) => {
    const cam = stage.cam as PerspectiveCamera;
    const rnd = seeded(7);
    let col = derived(stage.colors);
    const recolors: (() => void)[] = [];
    const root = new Group();
    stage.root.add(root);

    const ring = (r: number, y: number, tint: () => Color, op = 1) => {
      const pts: Vector3[] = [];
      for (let a = 0; a <= 96; a++) pts.push(new Vector3(Math.cos((a / 96) * Math.PI * 2) * r, y, Math.sin((a / 96) * Math.PI * 2) * r));
      const m = new LineBasicMaterial({ color: tint(), transparent: true, opacity: op });
      recolors.push(() => m.color.copy(tint()));
      return new Line(new BufferGeometry().setFromPoints(pts), m);
    };
    const ringTint = (i: number) => () => col.grey.clone().lerp(col.sig, i / 3);

    RINGS.forEach((l, i) => {
      const tint = ringTint(i);
      root.add(ring(l.r, l.y, tint), ring(l.r + 0.09, l.y, tint, 0.35));
      const tp: number[] = [];
      for (let m = 0; m < 48; m++) {
        const a = (m / 48) * Math.PI * 2;
        const r1 = l.r + 0.09;
        const r2 = l.r + (m % 4 === 0 ? 0.32 : 0.17);
        tp.push(Math.cos(a) * r1, l.y, Math.sin(a) * r1, Math.cos(a) * r2, l.y, Math.sin(a) * r2);
      }
      const tg = new BufferGeometry();
      tg.setAttribute("position", new Float32BufferAttribute(tp, 3));
      const tm = new LineBasicMaterial({ color: tint(), transparent: true, opacity: 0.55 });
      recolors.push(() => tm.color.copy(tint()));
      root.add(new LineSegments(tg, tm));
      if (i < RINGS.length - 1) {
        const b = RINGS[i + 1];
        const fm = new MeshBasicMaterial({ color: tint(), transparent: true, opacity: 0.05, side: DoubleSide, depthWrite: false });
        recolors.push(() => fm.color.copy(tint()));
        const fr = new Mesh(new CylinderGeometry(l.r, b.r, l.y - b.y, 72, 1, true), fm);
        fr.position.y = (l.y + b.y) / 2;
        root.add(fr);
      }
    });
    for (let m = 0; m < 24; m++) {
      const a = (m / 24) * Math.PI * 2;
      const sm = new LineBasicMaterial({ color: col.spoke });
      recolors.push(() => sm.color.copy(col.spoke));
      root.add(new Line(new BufferGeometry().setFromPoints(RINGS.map((l) => new Vector3(Math.cos(a) * l.r, l.y, Math.sin(a) * l.r))), sm));
    }
    const am = new LineDashedMaterial({ color: col.axis, dashSize: 0.15, gapSize: 0.12 });
    recolors.push(() => am.color.copy(col.axis));
    const axis = new Line(new BufferGeometry().setFromPoints([new Vector3(0, 3.8, 0), new Vector3(0, -3.6, 0)]), am);
    axis.computeLineDistances();
    stage.world.add(axis);

    const pads = {} as Record<Lv, { g: Group; halo: Line; f: number }>;
    for (const k of LV) {
      const g = new Group();
      g.position.set(OUT[k], OY, 0);
      const em = new LineBasicMaterial({ color: col.lv[k] });
      const ped = new LineSegments(new EdgesGeometry(new CylinderGeometry(0.42, 0.42, 0.16, 40), 20), em);
      ped.position.y = -0.08;
      const fm = new MeshBasicMaterial({ color: col.lv[k], transparent: true, opacity: 0.14, depthWrite: false });
      const halo = ring(0.42, 0.02, () => col.lv[k]);
      recolors.push(() => {
        em.color.copy(col.lv[k]);
        fm.color.copy(col.lv[k]);
      });
      g.add(ped, new Mesh(new CylinderGeometry(0.42, 0.42, 0.16, 40), fm), halo);
      stage.world.add(g);
      pads[k] = { g, halo, f: 0 };
    }

    const pos = new Float32Array(N * 3);
    const colr = new Float32Array(N * 3);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("color", new BufferAttribute(colr, 3));
    stage.world.add(new Points(geo, new PointsMaterial({ size: 0.075, vertexColors: true, transparent: true, depthWrite: false })));
    const P: P[] = Array.from({ length: N }, () => ({ alive: false, a: 0, y: 0, w: 0, vy: 0, fly: 0, rr: 0, out: 0, lv: null, sx: 0, sy: 0, sz: 0 }));
    const cc = new Color();
    const rAt = (y: number) => {
      for (let i = 0; i < RINGS.length - 1; i++) {
        const a = RINGS[i];
        const b = RINGS[i + 1];
        if (y <= a.y && y >= b.y) return a.r + ((b.r - a.r) * (a.y - y)) / (a.y - b.y);
      }
      return y > RINGS[0].y ? RINGS[0].r : RINGS[3].r;
    };
    const pick = (): Lv => {
      const q = rnd();
      return q < data.split.A ? "A" : q < data.split.A + data.split.B ? "B" : "C";
    };
    let acc = 0;
    const step = (dt: number) => {
      acc += dt * 170;
      for (let i = 0; i < N; i++) {
        const p = P[i];
        const o = i * 3;
        if (!p.alive) {
          if (acc >= 1) {
            acc--;
            Object.assign(p, { alive: true, a: rnd() * Math.PI * 2, y: RINGS[0].y + 0.4, w: 0.5 + rnd() * 0.6, vy: 0.6 + rnd() * 0.35, fly: 0, out: 0, lv: null });
          } else {
            pos[o + 1] = -99;
            continue;
          }
        }
        if (p.fly) {
          p.fly += dt;
          p.rr += dt * 2.6;
          p.y -= dt * 0.5;
          const f = Math.max(0, 1 - p.fly / 1.3);
          pos[o] = Math.cos(p.a) * p.rr;
          pos[o + 1] = p.y;
          pos[o + 2] = Math.sin(p.a) * p.rr;
          cc.copy(col.bg).lerp(col.fade, f);
          colr[o] = cc.r;
          colr[o + 1] = cc.g;
          colr[o + 2] = cc.b;
          if (p.fly > 1.3) p.alive = false;
          continue;
        }
        if (p.out && p.lv) {
          p.out += dt / 0.9;
          const k = ease(p.out);
          pos[o] = p.sx + (OUT[p.lv] - p.sx) * k;
          pos[o + 1] = p.sy + (OY - p.sy) * k;
          pos[o + 2] = p.sz * (1 - k);
          cc.copy(col.lv[p.lv]);
          colr[o] = cc.r;
          colr[o + 1] = cc.g;
          colr[o + 2] = cc.b;
          if (p.out >= 1) {
            p.alive = false;
            pads[p.lv].f = 1;
          }
          continue;
        }
        const py = p.y;
        p.a += p.w * dt;
        p.y -= p.vy * dt;
        for (let j = 1; j < RINGS.length; j++) {
          if (py > RINGS[j].y && p.y <= RINGS[j].y && rnd() < data.drop[j - 1]) {
            p.fly = 0.001;
            p.rr = RINGS[j].r;
            break;
          }
        }
        const r = rAt(p.y);
        pos[o] = Math.cos(p.a) * r;
        pos[o + 1] = p.y;
        pos[o + 2] = Math.sin(p.a) * r;
        if (!p.fly && p.y <= RINGS[3].y) {
          p.lv = pick();
          p.out = 0.001;
          p.sx = pos[o];
          p.sy = pos[o + 1];
          p.sz = pos[o + 2];
        }
        cc.copy(col.bright).lerp(col.sig, Math.min(1, Math.max(0, (RINGS[0].y - p.y) / (RINGS[0].y - RINGS[3].y))));
        colr[o] = cc.r;
        colr[o + 1] = cc.g;
        colr[o + 2] = cc.b;
      }
      for (const k of LV) {
        const pd = pads[k];
        pd.f = Math.max(0, pd.f - dt * 1.2);
        pd.halo.scale.set(1 + pd.f * 1.6, 1, 1 + pd.f * 1.6);
        (pd.halo.material as LineBasicMaterial).opacity = 0.3 + pd.f * 0.7;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    };

    // Rótulos: texto plano (nunca HTML), colocados en cada fotograma sobre la proyección.
    const ov = stage.overlay;
    const ringLabels = data.stages.map((s, i) => {
      const el = document.createElement("span");
      el.className = "vs-lb";
      el.style.transform = "translateY(-50%)";
      const b = document.createElement("b");
      b.textContent = cnt(data, s.n, data.simulatedStages.includes(i), i === 0);
      // En móvil solo la cifra: el texto entero no cabe a la derecha de los anillos.
      const t = document.createElement("span");
      t.className = "hidden sm:inline";
      t.textContent = ` ${s.label}${data.simulatedStages.includes(i) && data.via !== "simulated" ? ` ${tr("live.funnel.simulatedStage")}` : ""}`;
      el.append(b, t);
      // Anillo sin etapa propia (1.0.0): sin rótulo.
      el.hidden = !!s.hidden;
      ov?.append(el);
      return el;
    });
    const padLabels = LV.map((k) => {
      const el = document.createElement("span");
      el.className = "vs-lb";
      el.style.transform = "translate(-50%, 10px)";
      const b = document.createElement("b");
      b.className = `vs-dot-${k.toLowerCase()}`;
      b.textContent = k;
      el.append(b, document.createTextNode(` ${cnt(data, data.out[k])}`));
      ov?.append(el);
      return el;
    });
    const v = new Vector3();
    const pr = (x: number, y: number, z: number): [number, number] => {
      v.set(x, y, z).project(cam);
      return [((v.x + 1) / 2) * stage.host.clientWidth, ((-v.y + 1) / 2) * stage.host.clientHeight];
    };
    stage.place = () => {
      const a = stage.host.clientWidth / Math.max(1, stage.host.clientHeight);
      const fov = a < 1.4 ? 46 : 36;
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      cam.updateMatrixWorld(true);
      RINGS.forEach((l, i) => {
        const [x, y] = pr(l.r + 0.35, l.y, 0);
        const el = ringLabels[i];
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      });
      LV.forEach((k, i) => {
        const [x, y] = pr(OUT[k], OY - 0.45, 0);
        padLabels[i].style.left = `${x}px`;
        padLabels[i].style.top = `${y}px`;
      });
    };
    stage.recolor = () => {
      col = derived(stage.colors);
      recolors.forEach((f) => f());
    };

    cam.position.set(0, 3.6, 15.5);
    cam.lookAt(0, -0.3, 0);
    // Fotograma quieto: 300 pasos adelantados, en lotes de 30 (cada lote, una tarea corta; VS-FRONT-6).
    let warm = stage.still ? 300 : 0;
    stage.prewarm = () => {
      for (let i = 0; i < 30 && warm > 0; i++, warm--) step(0.03);
      return warm === 0;
    };
    let kt = 0;
    stage.update = (dt) => {
      step(dt);
      kt += dt;
      root.rotation.y += dt * 0.06;
      cam.position.y = 3.6 + Math.sin(kt * 0.25) * 0.4;
      cam.position.x = Math.sin(kt * 0.12) * 1.2;
      cam.lookAt(0, -0.3, 0);
      stage.place?.();
    };
    return () => ov?.replaceChildren();
  };
}

/** Clave de la escena: cambia con cualquier cosa que cambie un rótulo (también `atMost`, VS-DATA-3C). */
export function funnelKey(data: FunnelData): string {
  return `${data.via}:${data.partial ? "min" : ""}:${data.atMost ? "max" : ""}:${data.stages.map((s) => s.n).join(",")}:${LV.map((k) => data.out[k]).join(",")}`;
}

export function FunnelK({ data }: { data: FunnelData }) {
  const key = funnelKey(data);
  return (
    <Stage3D
      build={makeBuild(data)}
      options={{ camera: "persp", fov: 36, position: [0, 3.6, 15.5] }}
      deps={[key]}
      className="vs-k aspect-[16/7] min-h-[320px] w-full"
      testId="funnel-k"
    >
      {data.via === "simulated" || data.simulatedStages.length ? (
        <Simulated example={data.via === "simulated"} missing={tr("live.funnel.missing")}>{data.via === "simulated" ? tr("live.funnel.demo") : tr("live.funnel.sample")}</Simulated>
      ) : (
        <span className="vs-lb" style={{ left: 12, bottom: 10 }}>
          {tr("live.funnel.sample")}
        </span>
      )}
    </Stage3D>
  );
}
