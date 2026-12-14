import { useEffect, useRef } from "react";
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineDashedMaterial,
  LineSegments,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  QuadraticBezierCurve3,
  Raycaster,
  RingGeometry,
  CylinderGeometry,
  Vector2,
  Vector3,
  type LineBasicMaterial,
} from "three";
// `t` puede ser tiempo en las escenas: el texto va con `tr`.
import { fmtDate, fmtNum, t as tr } from "@/i18n";
import { DEVICE_KINDS, DEVICE_KIND_LABEL, alertName, seriesAvg, type AlertLevel } from "@/lib/day";
import { levelColor } from "@/three/colors";
import { edges, lineMat, segs } from "@/three/lines";
import { deviceObject } from "@/three/objects";
import { addLabel, placeAt } from "@/three/overlay";
import { Stage3D } from "@/three/Stage3D";
import type { Stage } from "@/three/stage";
import { seeded } from "@/charts/fx";
import { GLOBE_ORIGINS, GLOBE_TARGET } from "./simulated";
import type { Plan } from "./plan";

/**
 * Escenas three.js de la portada (VS-FRONT-5, tramo 2), portadas del código de la demo aprobada:
 * mismas geometrías, cámaras, ritmos y colores. Este módulo se carga con `lazy()` (lleva three):
 * `npm run budget` lo mide como «portada 3D».
 *
 * Todo lo que dicen las escenas está también en HTML (tabla «Ver los datos» o texto al lado): el
 * lienzo y sus rótulos van con `aria-hidden`.
 */

const tmp = new Color();
const grid = (half: number, depth: number, mat: LineBasicMaterial) => {
  const pts: number[] = [];
  for (let i = -half; i <= half; i++) pts.push(-half, 0, i, half, 0, i, i, 0, -depth, i, 0, depth);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pts, 3));
  return new LineSegments(g, mat);
};

// -- 1 · Plano de equipos -----------------------------------------------------------------------------

export function HeroPlan3D({ plan }: { plan: Plan }) {
  const build = (s: Stage) => {
    const C = s.colors;
    const gridMat = lineMat(C.line, 0.55);
    s.root.add(grid(12, 7, gridMat));
    const items = plan.cells.map((cell, k) => {
      const i = DEVICE_KINDS.indexOf(cell.type);
      const m = lineMat(C["line-strong"]);
      const o = deviceObject(cell.type, m);
      const x = (i - 3) * 3;
      const z = (cell.row - 1) * 3.2;
      o.position.set(x, 0, z);
      s.root.add(o);
      let ring: LineSegments | null = null;
      if (cell.alert) {
        ring = segs(edges("ring", () => new RingGeometry(1.15, 1.2, 48)), lineMat(levelColor(C, cell.alert.level)), [x, 0.01, z], [-Math.PI / 2, 0, 0]);
        s.root.add(ring);
      }
      return { o, m, x, z, cell, ring, pulse: 0, ph: seeded(42 + k)() * 6 };
    });
    const scanMat = lineMat(C.signal, 0.7);
    const scan = new Line(
      new BufferGeometry().setFromPoints(
        [
          [0, 0, -5.6],
          [0, 2.4, -5.6],
          [0, 2.4, 5.6],
          [0, 0, 5.6],
          [0, 0, -5.6],
        ].map(([x, y, z]) => new Vector3(x, y, z)),
      ),
      scanMat,
    );
    s.root.add(scan);

    const ov = s.overlay;
    const cols = ov ? DEVICE_KINDS.map((t) => addLabel(ov, DEVICE_KIND_LABEL[t], { className: "vs-collbl" })) : [];
    // Un rótulo por producto (D-9): si varias casillas tienen alertas del mismo producto, el rótulo
    // va en la más urgente con «×n»; las demás casillas llevan solo su anillo.
    const named = items.filter((it) => it.cell.alert).sort((p, q) => p.cell.alert!.level.localeCompare(q.cell.alert!.level));
    const groups = new Map<string, typeof named>();
    for (const it of named) {
      const k = alertName(it.cell.alert!, 22);
      groups.set(k, [...(groups.get(k) ?? []), it]);
    }
    const chips = ov
      ? [...groups.entries()].map(([name, its]) => {
          const it = its[0];
          const a = it.cell.alert!;
          const el = document.createElement("span");
          el.className = "vs-chip";
          const i = document.createElement("i");
          i.className = `vs-lv-${a.level.toLowerCase()}`;
          i.textContent = a.level;
          el.append(i, document.createTextNode(its.length > 1 ? `${name} ×${its.length}` : name));
          ov.append(el);
          return { el, it };
        })
      : [];
    s.place = () => {
      cols.forEach((el, i) => {
        const [x, y] = s.project(new Vector3((i - 3) * 3, 0, 5.4));
        placeAt(el, x, y + 4);
      });
      // Chips sin solaparse: los de las alertas más urgentes primero; el que choca se oculta (el
      // anillo sigue, y la alerta está en la tabla).
      const taken: { l: number; r: number; t: number; b: number }[] = [];
      [...chips]
        .sort((p, q) => p.it.cell.alert!.level.localeCompare(q.it.cell.alert!.level))
        .forEach(({ el, it }) => {
          const [x, y] = s.project(new Vector3(it.x, 0, it.z + 1.3));
          placeAt(el, x, y, "translate(-50%, 2px)");
          const w = el.offsetWidth;
          const box = { l: x - w / 2, r: x + w / 2, t: y, b: y + el.offsetHeight + 4 };
          const hit = taken.some((o) => o.l < box.r && box.l < o.r && o.t < box.b && box.t < o.b);
          el.style.visibility = hit ? "hidden" : "visible";
          if (!hit) taken.push(box);
        });
    };
    let t = 0;
    const update = (dt: number, time: number) => {
      t += dt;
      const sx = -11 + ((t % 7) / 7) * 22;
      scan.position.x = sx;
      for (const it of items) {
        if (Math.abs(it.x - sx) < 0.25) it.pulse = 1;
        it.pulse = Math.max(0, it.pulse - dt * 1.4);
        const al = it.cell.alert;
        tmp.copy(al ? levelColor(C, al.level) : C["line-strong"]).lerp(C.signal, it.pulse * (al ? 0.25 : 0.7));
        it.m.color.copy(tmp);
        it.m.opacity = al ? 1 : 0.55 + it.pulse * 0.45;
        it.o.position.y = al ? 0.06 + Math.sin(time * 2 + it.ph) * 0.06 : 0;
        if (it.ring) {
          const ph = (time * 0.8 + it.ph) % 1;
          it.ring.scale.setScalar(1 + ph * 0.35);
          (it.ring.material as LineBasicMaterial).opacity = 1 - ph;
        }
      }
    };
    s.update = update;
    s.recolor = () => {
      gridMat.color.copy(C.line);
      scanMat.color.copy(C.signal);
      for (const it of items) if (it.ring && it.cell.alert) (it.ring.material as LineBasicMaterial).color.copy(levelColor(C, it.cell.alert.level));
      if (s.still) update(0, 1);
    };
    // Movimiento reducido: el fotograma de la demo (`hero.update(0, 1)`).
    if (s.still) update(0, 1);
  };
  return (
    <Stage3D build={build} options={{ rot: 0.32, fit: 13.5, minH: 5.4 }} deps={[plan]} className="vs-hero-stage" testId="hero-plan">
      <span className="vs-note" aria-hidden="true">
        Equipos por tipo y fabricante · en color, los afectados hoy
      </span>
    </Stage3D>
  );
}

// -- 3 · Tubería ---------------------------------------------------------------------------------------

export type PipeStep = "src" | "clas" | "agent" | "sign";

interface PipeCtl {
  selected: PipeStep;
  kevDown: boolean;
  apply: (() => void) | null;
}

export function Pipe3D({ selected, kevDown }: { selected: PipeStep; kevDown: boolean }) {
  const ctl = useRef<PipeCtl>({ selected, kevDown, apply: null });
  useEffect(() => {
    ctl.current.selected = selected;
    ctl.current.kevDown = kevDown;
    ctl.current.apply?.();
  }, [selected, kevDown]);

  const build = (s: Stage) => {
    const C = s.colors;
    const R = s.root;
    const rnd = seeded(42);
    const gridMat = lineMat(C.line, 0.45);
    R.add(grid(13, 13, gridMat));
    interface St {
      key: string;
      name: string;
      g: Group;
      m: LineBasicMaterial;
      pulse: number;
      pos: [number, number, number];
      up?: boolean;
      plates?: LineSegments[];
      dash?: LineSegments[];
    }
    const ST: Record<string, St> = {};
    const station = (key: string, name: string, pos: [number, number, number]) => {
      const g = new Group();
      g.position.set(...pos);
      R.add(g);
      ST[key] = { key, name, g, m: lineMat(C["line-strong"]), pulse: 0, pos };
      return ST[key];
    };
    const SRC: [string, string, [number, number, number]][] = [
      ["nvd", tr("home.sim.src.public"), [-10, 0, -3.6]],
      ["kev", tr("home.sim.src.kev"), [-10.4, 0, 0]],
      ["vend", tr("home.sim.src.vendors"), [-10, 0, 3.6]],
    ];
    const dashMats: LineDashedMaterial[] = [];
    for (const [k, n, p] of SRC) {
      const st = station(k, n, p);
      st.up = true;
      st.plates = [];
      st.dash = [];
      for (let i = 0; i < 6; i++) {
        const pl = segs(edges("pl", () => new BoxGeometry(1.5, 0.07, 1.5)), st.m, [0, i * 0.17, 0]);
        st.g.add(pl);
        st.plates.push(pl);
        const dm = new LineDashedMaterial({ color: C.unknown.clone(), dashSize: 0.12, gapSize: 0.09, transparent: true });
        dashMats.push(dm);
        const d = new LineSegments(new EdgesGeometry(new BoxGeometry(1.5, 0.07, 1.5)), dm);
        d.position.set(0, i * 0.17, 0);
        d.computeLineDistances();
        d.visible = false;
        st.g.add(d);
        st.dash.push(d);
      }
    }
    const norm = station("norm", tr("home.river.clean"), [-5.5, 0, 0]);
    const slats: LineSegments[] = [];
    for (let i = 0; i < 9; i++) {
      const h = 1.3 - Math.abs(i - 4) * 0.08;
      const sl = new LineSegments(new EdgesGeometry(new BoxGeometry(0.05, h, 1.5)), norm.m);
      sl.position.set(-0.8 + i * 0.2, h / 2, 0);
      norm.g.add(sl);
      slats.push(sl);
    }
    const clas = station("clas", tr("home.river.classify"), [-1.5, 0, 0]);
    const cubes = {} as Record<AlertLevel, { c: LineSegments; m: LineBasicMaterial; pulse: number }>;
    for (const [lv, p] of [
      ["A", [-0.55, 0.45, -0.55]],
      ["B", [0.55, 0.45, -0.55]],
      ["C", [0, 0.45, 0.55]],
    ] as [AlertLevel, [number, number, number]][]) {
      const m = lineMat(C["line-strong"]);
      const c = segs(edges("cube", () => new BoxGeometry(0.8, 0.8, 0.8)), m, p);
      clas.g.add(c);
      cubes[lv] = { c, m, pulse: 0 };
    }
    const agent = station("agent", tr("home.pipe.record"), [2.5, 0, 0]);
    agent.g.add(segs(edges("ab", () => new BoxGeometry(1.4, 1.4, 1.4)), agent.m, [0, 0.7, 0]));
    const core = segs(edges("oct", () => new OctahedronGeometry(0.42)), lineMat(C.signal), [0, 0.7, 0]);
    agent.g.add(core);
    const sign = station("sign", tr("home.pipe.sign"), [6, 0, 0]);
    sign.g.add(segs(edges("disc", () => new CylinderGeometry(0.85, 0.85, 0.22, 40)), sign.m, [0, 0.11, 0]));
    const sRing = segs(edges("sring", () => new RingGeometry(0.5, 0.58, 48)), lineMat(C.signal), [0, 0.5, 0], [-Math.PI / 2, 0, 0]);
    sign.g.add(sRing);
    const feed = station("feed", tr("home.pipe.publish"), [9.6, 0, 0]);
    const cards: LineSegments[] = [];
    for (let i = 0; i < 5; i++) {
      const c = segs(edges("card", () => new BoxGeometry(1.3, 0.04, 0.9)), feed.m, [i * 0.05, i * 0.16, -i * 0.05]);
      feed.g.add(c);
      cards.push(c);
    }
    let lift = 0;
    const railMat = new LineDashedMaterial({ color: C.line.clone(), dashSize: 0.18, gapSize: 0.14, transparent: true });
    const Y = 0.3;
    const MAIN: [number, number, number][] = [
      [-5.5, Y, 0],
      [-1.5, Y, 0],
      [2.5, Y, 0],
      [6, Y, 0],
      [9.6, Y, 0],
    ];
    const rail = (pts: [number, number, number][]) => {
      const l = new Line(new BufferGeometry().setFromPoints(pts.map(([x, y, z]) => new Vector3(x, y, z))), railMat);
      l.computeLineDistances();
      R.add(l);
    };
    for (const [, , p] of SRC)
      rail([
        [p[0] + 0.9, Y, p[2]],
        [-7.2, Y, p[2]],
        [-7.2, Y, 0],
        [-5.5, Y, 0],
      ]);
    rail(MAIN);
    const STOP: Record<number, string> = { 3: "norm", 4: "clas", 5: "agent", 6: "sign", 7: "feed" };
    interface Packet {
      o: Group;
      m: LineBasicMaterial;
      path: Vector3[];
      seg: number;
      t: number;
      lv: AlertLevel | "U" | null;
      drop: number;
      done: boolean;
    }
    const packets: Packet[] = [];
    const lvColor = (lv: AlertLevel | "U" | null) => (lv === null ? C["line-strong"] : levelColor(C, lv === "U" ? null : lv));
    const spawn = () => {
      const up = SRC.filter(([k]) => ST[k].up);
      if (!up.length) return;
      const [k, , p] = up[Math.floor(rnd() * up.length)];
      const path = (
        [
          [p[0] + 0.9, Y, p[2]],
          [-7.2, Y, p[2]],
          [-7.2, Y, 0],
          ...MAIN,
        ] as [number, number, number][]
      ).map(([x, y, z]) => new Vector3(x, y, z));
      const type = DEVICE_KINDS[Math.floor(rnd() * DEVICE_KINDS.length)];
      const m = lineMat(C["line-strong"]);
      const o = deviceObject(type, m);
      o.scale.setScalar(0.3);
      o.position.copy(path[0]);
      R.add(o);
      packets.push({ o, m, path, seg: 0, t: 0, lv: null, drop: 0, done: false });
      ST[k].pulse = 1;
    };
    const arrive = (pk: Packet, key: string) => {
      ST[key].pulse = 1;
      if (key === "norm" && rnd() < 0.55) {
        pk.drop = 0.001;
        return;
      }
      if (key === "clas") {
        const r = rnd();
        let lv: AlertLevel | "U" | null = r < 0.1 ? "A" : r < 0.28 ? "B" : r < 0.55 ? "C" : null;
        if (!lv) {
          pk.drop = 0.001;
          return;
        }
        if (lv === "A" && !ST.kev.up) lv = "U";
        else cubes[lv as AlertLevel].pulse = 1;
        pk.lv = lv;
        pk.m.color.copy(lvColor(lv));
        if (lv === "U") pk.m.opacity = 0.7;
      }
      if (key === "sign") sign.pulse = 1;
      if (key === "feed") {
        lift = 1;
        pk.done = true;
      }
    };
    const remove = (i: number) => {
      const pk = packets[i];
      R.remove(pk.o);
      pk.m.dispose();
      packets.splice(i, 1);
    };

    // Rótulos de las estaciones (textContent; el aviso de la fuente caída va en un <span> aparte).
    const LBLY: Record<string, number> = { nvd: 1.3, kev: 1.3, vend: 1.3, norm: 1.6, clas: 1.6, agent: 1.7, sign: 0.9, feed: 1.15 };
    const ov = s.overlay;
    const labels = ov
      ? Object.values(ST).map((st) => {
          const el = document.createElement("span");
          el.className = "vs-collbl";
          el.style.transform = "translate(-50%,-100%)";
          ov.append(el);
          return { el, st };
        })
      : [];
    const setLabel = (el: HTMLElement, st: St) => {
      const kev = ST.kev.up;
      el.replaceChildren(st.name);
      const isSrc = ["nvd", "kev", "vend"].includes(st.key);
      const warn = isSrc && !st.up ? tr("home.pipe.down") : st.key === "clas" && !kev ? tr("home.pipe.noKev") : null;
      if (warn) {
        const w = document.createElement("span");
        w.style.color = isSrc ? "var(--unknown)" : "var(--degraded)";
        w.textContent = ` · ${warn}`;
        el.append(w);
      }
      const sel = ctl.current.selected;
      el.style.color = st.key === sel || (sel === "src" && isSrc) ? "var(--signal)" : "var(--muted-foreground)";
    };
    s.place = () => {
      for (const { el, st } of labels) {
        setLabel(el, st);
        const [x, y] = s.project(new Vector3(st.pos[0], LBLY[st.key], st.pos[2]));
        placeAt(el, x, y);
      }
    };
    let lastSel = ctl.current.selected;
    ctl.current.apply = () => {
      const kev = ST.kev;
      const up = !ctl.current.kevDown;
      if (kev.up !== up) {
        kev.up = up;
        kev.plates!.forEach((p) => (p.visible = up));
        kev.dash!.forEach((p) => (p.visible = !up));
      }
      if (ctl.current.selected !== lastSel) {
        lastSel = ctl.current.selected;
        for (const k of lastSel === "src" ? ["nvd", "kev", "vend"] : [lastSel]) ST[k].pulse = 1;
      }
      s.place?.();
      s.invalidate();
    };

    let acc = 0;
    const update = (dt: number, time: number) => {
      acc += dt;
      while (acc > 0.34) {
        acc -= 0.34;
        spawn();
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const pk = packets[i];
        if (pk.drop) {
          pk.drop += dt;
          pk.o.position.y -= dt * 1.2;
          pk.o.position.z += dt * 0.9;
          pk.m.opacity = Math.max(0, 1 - pk.drop / 0.9);
          if (pk.drop > 0.9) remove(i);
          continue;
        }
        if (pk.done) {
          pk.m.opacity -= dt * 2.5;
          pk.o.position.y += dt * 0.8;
          if (pk.m.opacity <= 0) remove(i);
          continue;
        }
        const a = pk.path[pk.seg];
        const b = pk.path[pk.seg + 1];
        pk.t += (3.2 * dt) / Math.max(0.001, a.distanceTo(b));
        if (pk.t >= 1) {
          pk.seg++;
          pk.t = 0;
          if (STOP[pk.seg]) arrive(pk, STOP[pk.seg]);
          if (pk.seg >= pk.path.length - 1) pk.done = true;
          continue;
        }
        pk.o.position.lerpVectors(a, b, pk.t);
        pk.o.rotation.y += dt;
      }
      SRC.forEach(([k], si) => {
        const st = ST[k];
        if (st.up) st.plates!.forEach((p, i) => (p.position.y = i * 0.17 + Math.sin(time * 2 + i * 0.6 + si) * 0.025));
      });
      slats.forEach((sl, i) => (sl.rotation.y = Math.sin(time * 1.2 + i * 0.35) * 0.06 * (1 + norm.pulse * 3)));
      core.rotation.y += dt * (0.6 + agent.pulse * 4);
      core.rotation.x += dt * 0.25;
      sign.pulse = Math.max(0, sign.pulse - dt * 2);
      sRing.scale.setScalar(1 + sign.pulse * 0.5);
      (sRing.material as LineBasicMaterial).opacity = 0.4 + sign.pulse * 0.6;
      lift = Math.max(0, lift - dt * 2.2);
      cards[4].position.y = 4 * 0.16 + lift * 0.35;
      for (const lv of ["A", "B", "C"] as const) {
        const u = cubes[lv];
        u.pulse = Math.max(0, u.pulse - dt * 1.8);
        tmp.copy(C["line-strong"]).lerp(levelColor(C, lv), Math.min(1, u.pulse * 1.4 + 0.25));
        u.m.color.copy(tmp);
        u.c.position.y = 0.45 + u.pulse * 0.12;
      }
      for (const st of Object.values(ST)) {
        st.pulse = Math.max(0, st.pulse - dt * 2);
        if (st.key === "clas") continue;
        tmp.copy(C["line-strong"]).lerp(C.signal, st.pulse * 0.8);
        st.m.color.copy(tmp);
      }
    };
    s.recolor = () => {
      gridMat.color.copy(C.line);
      railMat.color.copy(C.line);
      (core.material as LineBasicMaterial).color.copy(C.signal);
      (sRing.material as LineBasicMaterial).color.copy(C.signal);
      dashMats.forEach((d) => d.color.copy(C.unknown));
      for (const pk of packets) pk.m.color.copy(lvColor(pk.lv));
      for (const st of Object.values(ST)) st.m.color.copy(C["line-strong"]);
    };
    // Como en la demo: la tubería arranca ya llena (60 pasos), también en el fotograma quieto.
    for (let i = 0; i < 60; i++) update(0.05, i * 0.05);
    s.update = update;
    ctl.current.apply();
    return () => {
      ctl.current.apply = null;
    };
  };
  return <Stage3D build={build} options={{ rot: 0.42, fit: 13.4, minH: 5.4 }} deps={[]} className="vs-pipe-stage" testId="pipe" />;
}

// -- 4 · Globo (concepto) ---------------------------------------------------------------------------

export function Globe3D() {
  const build = (s: Stage) => {
    const C = s.colors;
    const R = s.root;
    const rad = 4.2;
    const ll = (lat: number, lon: number, r = rad) => {
      const a = MathUtils.degToRad(90 - lat);
      const b = MathUtils.degToRad(lon + 180);
      return new Vector3(-r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b));
    };
    const seg = (pts: number[], mat: LineBasicMaterial) => {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pts, 3));
      R.add(new LineSegments(g, mat));
    };
    const gm = lineMat(C.line, 0.9);
    const pts: number[] = [];
    for (let lat = -75; lat <= 75; lat += 15) for (let lon = 0; lon < 360; lon += 4) pts.push(...ll(lat, lon).toArray(), ...ll(lat, lon + 4).toArray());
    for (let lon = 0; lon < 360; lon += 20) for (let lat = -88; lat < 88; lat += 4) pts.push(...ll(lat, lon).toArray(), ...ll(lat + 4, lon).toArray());
    seg(pts, gm);
    const eq = lineMat(C["line-strong"], 0.6);
    const ep: number[] = [];
    for (let lon = 0; lon < 360; lon += 3) ep.push(...ll(0, lon).toArray(), ...ll(0, lon + 3).toArray());
    seg(ep, eq);
    const target = ll(GLOBE_TARGET.lat, GLOBE_TARGET.lon);
    const arcs = GLOBE_ORIGINS.map((o, i) => {
      const a = ll(o.lat, o.lon);
      const mid = a.clone().add(target).multiplyScalar(0.5).normalize().multiplyScalar(rad * 1.45);
      const curve = new QuadraticBezierCurve3(a, mid, target);
      const m = lineMat(C["lvl-a"], 0.55);
      R.add(new Line(new BufferGeometry().setFromPoints(curve.getPoints(48)), m));
      const dm = lineMat(C["lvl-a"]);
      const dot = segs(edges("gdot", () => new OctahedronGeometry(0.08)), dm, a.toArray() as [number, number, number]);
      R.add(dot);
      const sm = lineMat(C["lvl-a"]);
      const src = segs(edges("gsrc", () => new RingGeometry(0.12, 0.16, 16)), sm, a.toArray() as [number, number, number]);
      src.lookAt(0, 0, 0);
      R.add(src);
      return { curve, m, dm, sm, dot, t: i / GLOBE_ORIGINS.length };
    });
    const tm = lineMat(C.signal);
    const tg = segs(edges("gtg", () => new RingGeometry(0.2, 0.26, 24)), tm, target.toArray() as [number, number, number]);
    tg.lookAt(0, 0, 0);
    R.add(tg);
    R.rotation.x = 0.35;
    R.rotation.y = -1.9;
    const update = (dt: number, time: number) => {
      R.rotation.y += dt * 0.08;
      for (const a of arcs) {
        a.t = (a.t + dt * 0.25) % 1;
        a.dot.position.copy(a.curve.getPoint(a.t));
      }
      tg.scale.setScalar(1 + Math.sin(time * 2.5) * 0.15);
    };
    update(0.6, 0.6);
    s.update = update;
    s.recolor = () => {
      gm.color.copy(C.line);
      eq.color.copy(C["line-strong"]);
      for (const a of arcs) [a.m, a.dm, a.sm].forEach((m) => m.color.copy(C["lvl-a"]));
      tm.color.copy(C.signal);
    };
  };
  return (
    <Stage3D build={build} options={{ camera: "persp", position: [0, 2.6, 20], fov: 34 }} className="vs-globe-stage" testId="globe">
      <span className="vs-note" aria-hidden="true">
        Concepto · datos inventados
      </span>
    </Stage3D>
  );
}

// -- 5 · Alertas por día, 30 días ------------------------------------------------------------------

export interface DayCol {
  /** `AAAA-MM-DD`. */
  day: string;
  A: number;
  B: number;
  C: number;
  /** VS-DATA-3D: cota superior (hoy, con la lista del día recortada). No entra en la media. */
  atMost?: boolean;
}

const fmtDay = (d: string) => fmtDate(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short" });

export function Days3D({ days }: { days: DayCol[] }) {
  const build = (s: Stage) => {
    const C = s.colors;
    const R = s.root;
    const H = 0.42;
    const SP = 0.6;
    const n = days.length;
    const x0 = (-(n - 1) * SP) / 2;
    const xEnd = x0 + (n - 0.5) * SP;
    R.position.y = -1.1;
    const gm = lineMat(C.line, 0.6);
    const gp: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = x0 - SP / 2 + i * SP;
      gp.push(x, 0, -0.6, x, 0, 0.6);
    }
    gp.push(x0 - SP / 2, 0, -0.6, xEnd, 0, -0.6, x0 - SP / 2, 0, 0.6, xEnd, 0, 0.6);
    const gg = new BufferGeometry();
    gg.setAttribute("position", new Float32BufferAttribute(gp, 3));
    R.add(new LineSegments(gg, gm));
    const box = new BoxGeometry(0.4, 1, 0.4);
    const boxE = new EdgesGeometry(box);
    const hitMat = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const cols = days.map((d, i) => {
      const g = new Group();
      g.position.x = x0 + i * SP;
      R.add(g);
      let y = 0;
      const parts: { k: AlertLevel; lm: LineBasicMaterial; fm: MeshBasicMaterial }[] = [];
      for (const k of ["C", "B", "A"] as const) {
        const h = d[k] * H;
        if (!h) continue;
        // Una columna que es un máximo (`atMost`) se pinta más tenue: no es una cifra exacta.
        const lm = lineMat(levelColor(C, k), d.atMost ? 0.5 : i === n - 1 ? 1 : 0.85);
        const fm = new MeshBasicMaterial({ color: levelColor(C, k).clone(), transparent: true, opacity: 0.14, depthWrite: false });
        for (const o of [new Mesh(box, fm), new LineSegments(boxE, lm)]) {
          o.scale.y = h;
          o.position.y = y + h / 2;
          g.add(o);
        }
        y += h;
        parts.push({ k, lm, fm });
      }
      const hh = Math.max(y, 0.3) + 0.3;
      const hit = new Mesh(new BoxGeometry(SP, hh, 1.2), hitMat);
      hit.position.y = hh / 2;
      hit.userData.i = i;
      g.add(hit);
      g.scale.y = s.still ? 1 : 0.001;
      return { g, parts, hit, d };
    });
    // Una columna con `atMost` (hoy, lista del día recortada) es un máximo: no entra en la media. Sin
    // ninguna otra, no hay media que pintar (VS-DATA-3D).
    const mean = seriesAvg(days);
    const avg = mean?.avg ?? 0;
    const am = new LineDashedMaterial({ color: C.signal.clone(), dashSize: 0.12, gapSize: 0.1, transparent: true, opacity: 0.85 });
    if (mean) {
      const al = new Line(new BufferGeometry().setFromPoints([new Vector3(x0 - SP / 2, avg * H, 0), new Vector3(xEnd, avg * H, 0)]), am);
      al.computeLineDistances();
      R.add(al);
    }
    const rm = lineMat(C.signal);
    const ring = segs(edges("dring", () => new RingGeometry(0.42, 0.46, 32)), rm, [x0 + (n - 1) * SP, 0.01, 0], [-Math.PI / 2, 0, 0]);
    R.add(ring);

    const ov = s.overlay;
    const ax0 = ov ? addLabel(ov, tr("home.days3d.ago30"), { className: "vs-axl" }) : null;
    const ax1 = ov ? addLabel(ov, tr("home.days3d.today"), { className: "vs-axl" }) : null;
    const axa = ov && mean ? addLabel(ov, tr(days.some((d) => d.atMost) ? "home.days3d.avgPast" : "home.days3d.avg", { avg: fmtNum(avg, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }) }), { className: "vs-axl" }) : null;
    if (ax0) ax0.style.transform = "translate(-8px,8px)";
    if (axa) {
      axa.style.transform = "translate(-100%,-140%)";
      axa.style.color = "var(--signal)";
    }
    const tip = document.createElement("div");
    tip.className = "vs-tip";
    tip.hidden = true;
    ov?.append(tip);
    s.place = () => {
      const put = (el: HTMLElement | null, v: Vector3) => {
        if (!el) return;
        const [x, y] = s.project(v);
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      };
      put(ax0, new Vector3(x0, 0, 0.6));
      put(ax1, new Vector3(x0 + (n - 1) * SP, 0, 0.6));
      put(axa, new Vector3(xEnd, avg * H, 0));
    };
    const ray = new Raycaster();
    const mv = new Vector2();
    let hover = -1;
    const setHover = (i: number, x = 0, y = 0) => {
      if (i !== hover) {
        hover = i;
        s.invalidate();
      }
      if (i < 0) {
        tip.hidden = true;
        return;
      }
      const c = cols[i];
      const b = document.createElement("b");
      b.textContent = i === n - 1 ? "Hoy" : fmtDay(c.d.day);
      // La columna de hoy no son evaluaciones: son las alertas con novedad hoy (VS-VOCAB-1B). Con
      // `atMost`, cada cifra es un máximo (un máximo de 0 es 0).
      const v = (x: number) => (c.d.atMost && x ? tr("home.types.atMost", { n: String(x) }) : String(x));
      tip.replaceChildren(b, ` · ${tr(i === n - 1 ? "home.days3d.todayAlerts" : "home.days3d.alerts", { n: v(c.d.A + c.d.B + c.d.C) })}`, document.createElement("br"), `A ${v(c.d.A)} · B ${v(c.d.B)} · C ${v(c.d.C)}`);
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
      tip.hidden = false;
    };
    const onMove = (e: PointerEvent) => {
      const r = s.host.getBoundingClientRect();
      mv.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mv, s.cam);
      const hits = ray.intersectObjects(cols.map((c) => c.hit));
      setHover(hits.length ? (hits[0].object.userData.i as number) : -1, e.clientX - r.left, e.clientY - r.top);
      if (s.still) {
        for (const [i, c] of cols.entries()) for (const p of c.parts) p.fm.opacity = i === hover ? 0.45 : i === n - 1 ? 0.22 : 0.14;
        s.invalidate();
      }
    };
    const onLeave = () => setHover(-1);
    s.host.addEventListener("pointermove", onMove);
    s.host.addEventListener("pointerleave", onLeave);
    let grow = 0;
    s.update = (dt, time) => {
      grow = Math.min(2, grow + dt * 0.8);
      cols.forEach((c, i) => {
        const t = Math.min(1, Math.max(0, grow * 1.9 - i * 0.035));
        c.g.scale.y = Math.max(0.001, 1 - Math.pow(1 - t, 3));
        for (const p of c.parts) p.fm.opacity = i === hover ? 0.45 : i === n - 1 ? 0.22 + Math.sin(time * 3) * 0.08 : 0.14;
      });
      const k = (time * 0.7) % 1;
      ring.scale.setScalar(1 + k * 0.7);
      rm.opacity = 1 - k;
    };
    s.recolor = () => {
      gm.color.copy(C.line);
      am.color.copy(C.signal);
      rm.color.copy(C.signal);
      for (const c of cols)
        for (const p of c.parts) {
          p.lm.color.copy(levelColor(C, p.k));
          p.fm.color.copy(levelColor(C, p.k));
        }
    };
    return () => {
      s.host.removeEventListener("pointermove", onMove);
      s.host.removeEventListener("pointerleave", onLeave);
      box.dispose();
      boxE.dispose();
    };
  };
  return <Stage3D build={build} options={{ rot: 0.64, fit: 9.4, minH: 2.7 }} deps={[days]} className="vs-days-stage" testId="days-3d" />;
}
