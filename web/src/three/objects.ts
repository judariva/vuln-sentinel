import { BoxGeometry, CylinderGeometry, Group, IcosahedronGeometry, type LineBasicMaterial } from "three";
import type { FlowDeviceType } from "@/engine/contract";
import { edges, segs } from "./lines";

/**
 * Equipos de trazo fino, uno por tipo de `device_type` (flow 1.1.0), portados tal cual de la demo
 * aprobada (`OBJ`): mismas piezas, medidas y posiciones. Cada objeto usa UN material, para que la
 * escena lo recoloree entero (nivel, barrido, desconocido).
 *
 * `unknown` no está en la demo: un bloque sencillo, que la escena pinta en gris. Tampoco están los
 * cuatro de 1.3.0 (`web_app`, `library`, `iot_ot`, `os`): mismo trazo y mismas medidas.
 */

type Make = (m: LineBasicMaterial) => Group;

const firewall: Make = (m) => {
  const g = new Group();
  for (const y of [0.17, 0.53]) {
    g.add(segs(edges("fw-b", () => new BoxGeometry(1.8, 0.32, 1.1)), m, [0, y, 0]));
    for (let i = 0; i < 6; i++) g.add(segs(edges("fw-p", () => new BoxGeometry(0.15, 0.1, 0.02)), m, [-0.62 + i * 0.2, y, 0.56]));
  }
  g.add(segs(edges("fw-l", () => new BoxGeometry(0.3, 0.06, 0.02)), m, [0.65, 0.53, 0.56]));
  return g;
};

const router: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("rt-b", () => new BoxGeometry(1.4, 0.24, 1)), m, [0, 0.12, 0]));
  for (let i = 0; i < 4; i++) g.add(segs(edges("rt-p", () => new BoxGeometry(0.12, 0.08, 0.02)), m, [-0.4 + i * 0.18, 0.12, 0.51]));
  g.add(segs(edges("rt-a", () => new CylinderGeometry(0.03, 0.03, 0.95, 6)), m, [-0.5, 0.7, -0.38], [0, 0, 0.18]));
  g.add(segs(edges("rt-a", () => new CylinderGeometry(0.03, 0.03, 0.95, 6)), m, [0.5, 0.7, -0.38], [0, 0, -0.18]));
  return g;
};

const server: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("sv-b", () => new BoxGeometry(0.95, 1.7, 1.2)), m, [0, 0.85, 0]));
  for (let i = 0; i < 6; i++) g.add(segs(edges("sv-d", () => new BoxGeometry(0.72, 0.1, 0.02)), m, [0, 0.35 + i * 0.22, 0.61]));
  return g;
};

const database: Make = (m) => {
  const g = new Group();
  for (const y of [0.2, 0.62, 1.04]) g.add(segs(edges("db-c", () => new CylinderGeometry(0.62, 0.62, 0.34, 32)), m, [0, y, 0]));
  return g;
};

const laptop: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("lp-b", () => new BoxGeometry(1.6, 0.06, 1.05)), m, [0, 0.03, 0.1]));
  g.add(segs(edges("lp-k", () => new BoxGeometry(1.2, 0.01, 0.45)), m, [0, 0.065, 0.05]));
  const hinge = new Group();
  hinge.position.set(0, 0.06, -0.42);
  hinge.rotation.x = -0.28;
  g.add(hinge);
  hinge.add(segs(edges("lp-s", () => new BoxGeometry(1.6, 1, 0.04)), m, [0, 0.5, 0]));
  hinge.add(segs(edges("lp-i", () => new BoxGeometry(1.4, 0.8, 0.01)), m, [0, 0.5, 0.03]));
  return g;
};

const phone: Make = (m) => {
  const g = new Group();
  const h = new Group();
  h.rotation.x = -0.18;
  g.add(h);
  h.add(segs(edges("ph-b", () => new BoxGeometry(0.6, 1.15, 0.08)), m, [0, 0.6, 0]));
  h.add(segs(edges("ph-s", () => new BoxGeometry(0.5, 0.92, 0.01)), m, [0, 0.62, 0.05]));
  g.add(segs(edges("ph-d", () => new BoxGeometry(0.8, 0.04, 0.5)), m, [0, 0.02, 0.1]));
  return g;
};

const cloud: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("cl-1", () => new IcosahedronGeometry(0.44, 0)), m, [-0.44, 0.48, 0]));
  g.add(segs(edges("cl-2", () => new IcosahedronGeometry(0.6, 0)), m, [0.1, 0.68, 0]));
  g.add(segs(edges("cl-3", () => new IcosahedronGeometry(0.4, 0)), m, [0.62, 0.44, 0]));
  g.add(segs(edges("cl-f", () => new BoxGeometry(1.7, 0.02, 0.8)), m, [0.08, 0.02, 0]));
  return g;
};

/** Aplicación web: una ventana de navegador de pie, con su barra y dos bloques de página. */
const browser: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("wa-b", () => new BoxGeometry(1.6, 1.15, 0.06)), m, [0, 0.62, 0]));
  g.add(segs(edges("wa-t", () => new BoxGeometry(1.6, 0.18, 0.01)), m, [0, 1.1, 0.04]));
  for (let i = 0; i < 3; i++) g.add(segs(edges("wa-d", () => new BoxGeometry(0.06, 0.06, 0.02)), m, [-0.68 + i * 0.13, 1.1, 0.05]));
  g.add(segs(edges("wa-m", () => new BoxGeometry(0.4, 0.68, 0.01)), m, [-0.5, 0.56, 0.04]));
  g.add(segs(edges("wa-c", () => new BoxGeometry(0.86, 0.68, 0.01)), m, [0.27, 0.56, 0.04]));
  return g;
};

/** Librería de software: tres piezas encajadas, una suelta encima. */
const packages: Make = (m) => {
  const g = new Group();
  for (const x of [-0.38, 0.38]) g.add(segs(edges("lb-b", () => new BoxGeometry(0.7, 0.56, 0.7)), m, [x, 0.28, 0]));
  g.add(segs(edges("lb-b", () => new BoxGeometry(0.7, 0.56, 0.7)), m, [0, 0.9, 0], [0, 0.5, 0]));
  return g;
};

/** IoT e industrial: una cámara sobre su soporte. */
const camera: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("io-f", () => new CylinderGeometry(0.4, 0.4, 0.06, 20)), m, [0, 0.03, 0]));
  g.add(segs(edges("io-p", () => new CylinderGeometry(0.05, 0.05, 0.7, 8)), m, [0, 0.4, 0]));
  g.add(segs(edges("io-b", () => new BoxGeometry(0.55, 0.45, 1)), m, [0, 0.96, 0]));
  g.add(segs(edges("io-l", () => new CylinderGeometry(0.17, 0.17, 0.2, 20)), m, [0, 0.96, 0.6], [Math.PI / 2, 0, 0]));
  return g;
};

/** Sistema operativo: un procesador con sus patillas. */
const chip: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("os-b", () => new BoxGeometry(1.1, 0.16, 1.1)), m, [0, 0.2, 0]));
  g.add(segs(edges("os-c", () => new BoxGeometry(0.55, 0.06, 0.55)), m, [0, 0.31, 0]));
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      g.add(segs(edges("os-x", () => new BoxGeometry(0.2, 0.04, 0.08)), m, [s * 0.65, 0.2, -0.36 + i * 0.24]));
      g.add(segs(edges("os-z", () => new BoxGeometry(0.08, 0.04, 0.2)), m, [-0.36 + i * 0.24, 0.2, s * 0.65]));
    }
  return g;
};

const unknown: Make = (m) => {
  const g = new Group();
  g.add(segs(edges("uk-b", () => new BoxGeometry(1.1, 0.9, 1.1)), m, [0, 0.45, 0]));
  return g;
};

const OBJECTS: Record<FlowDeviceType, Make> = {
  firewall_vpn: firewall,
  router,
  server,
  database,
  endpoint: laptop,
  mobile: phone,
  cloud,
  web_app: browser,
  library: packages,
  iot_ot: camera,
  os: chip,
  unknown,
};

/** El objeto de un tipo de equipo, con el material dado. */
export function deviceObject(type: FlowDeviceType, m: LineBasicMaterial): Group {
  return OBJECTS[type](m);
}
