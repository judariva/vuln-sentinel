/**
 * Objetos de trazo fino por TIPO de equipo (ESTILO §1): solo aristas, sin superficies ni logos. El
 * fabricante va como texto, nunca como marca. Cada modelo es un conjunto de vértices 3D y aristas
 * entre ellos; `project.ts` los proyecta. Sin three.js: pesa unos pocos KB y funciona sin WebGL, así
 * que puede ir en tarjetas (sin un contexto WebGL por tarjeta) y en el JS inicial.
 *
 * Ejes: x a la derecha, y arriba, z hacia quien mira. Todo cabe en el cubo [-1, 1]³.
 */

export type Vec3 = readonly [number, number, number];
export type Edge = readonly [number, number];

export interface Model {
  vertices: Vec3[];
  edges: Edge[];
}

export const DEVICE_TYPES = ["firewall", "router", "server", "database", "laptop", "phone", "cloud", "generic"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const DEVICE_LABEL: Record<DeviceType, string> = {
  firewall: "Cortafuegos y VPN",
  router: "Router y equipo de red",
  server: "Servidor",
  database: "Base de datos",
  laptop: "Portátil",
  phone: "Móvil",
  cloud: "Nube",
  generic: "Equipo sin clasificar",
};

// -- constructores -------------------------------------------------------------------------------

class Builder {
  vertices: Vec3[] = [];
  edges: Edge[] = [];

  point(v: Vec3): number {
    this.vertices.push(v);
    return this.vertices.length - 1;
  }

  line(a: Vec3, b: Vec3): this {
    this.edges.push([this.point(a), this.point(b)]);
    return this;
  }

  /** Caja alineada con los ejes: 12 aristas. */
  box([cx, cy, cz]: Vec3, [w, h, d]: Vec3): this {
    const o = this.vertices.length;
    for (const x of [-w / 2, w / 2]) for (const y of [-h / 2, h / 2]) for (const z of [-d / 2, d / 2]) this.point([cx + x, cy + y, cz + z]);
    // índice = ix*4 + iy*2 + iz
    const pairs: Edge[] = [
      [0, 1], [2, 3], [4, 5], [6, 7],
      [0, 2], [1, 3], [4, 6], [5, 7],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [a, b] of pairs) this.edges.push([o + a, o + b]);
    return this;
  }

  /** Circunferencia horizontal (plano xz) a la altura `y`, como polígono de `n` lados. */
  ring([cx, cy, cz]: Vec3, r: number, n = 20): number[] {
    const ids: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ids.push(this.point([cx + r * Math.cos(a), cy, cz + r * Math.sin(a)]));
    }
    for (let i = 0; i < n; i++) this.edges.push([ids[i], ids[(i + 1) % n]]);
    return ids;
  }

  /** Arco en el plano xy (z fijo), de `a0` a `a1` radianes. */
  arc([cx, cy, cz]: Vec3, r: number, a0: number, a1: number, n = 10): this {
    let prev = -1;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const id = this.point([cx + r * Math.cos(a), cy + r * Math.sin(a), cz]);
      if (prev >= 0) this.edges.push([prev, id]);
      prev = id;
    }
    return this;
  }

  build(): Model {
    return { vertices: this.vertices, edges: this.edges };
  }
}

// -- modelos --------------------------------------------------------------------------------------

function firewall(): Model {
  // Equipo de rack con un muro de ladrillo en el frente: la imagen clásica de «cortafuegos».
  const b = new Builder().box([0, 0, 0], [1.8, 0.7, 1.2]);
  const z = 0.6;
  for (const y of [-0.12, 0.12]) b.line([-0.8, y, z], [0.8, y, z]);
  for (const x of [-0.4, 0.2]) b.line([x, 0.12, z], [x, 0.35, z]);
  for (const x of [-0.1, 0.5]) b.line([x, -0.12, z], [x, 0.12, z]);
  for (const x of [-0.4, 0.2]) b.line([x, -0.35, z], [x, -0.12, z]);
  return b.build();
}

function router(): Model {
  // Caja plana con dos antenas y una fila de puertos.
  const b = new Builder().box([0, -0.3, 0], [1.8, 0.4, 1.2]);
  b.line([-0.6, -0.1, -0.4], [-0.75, 0.9, -0.4]);
  b.line([0.6, -0.1, -0.4], [0.75, 0.9, -0.4]);
  for (let i = 0; i < 5; i++) {
    const x = -0.6 + i * 0.3;
    b.box([x, -0.32, 0.6], [0.16, 0.12, 0.001]);
  }
  return b.build();
}

function server(): Model {
  // Torre de tres unidades de rack con su ranura y piloto.
  const b = new Builder().box([0, 0, 0], [1.0, 1.8, 1.2]);
  for (const y of [-0.3, 0.3]) b.line([-0.5, y, 0.6], [0.5, y, 0.6]);
  for (const y of [-0.6, 0, 0.6]) {
    b.line([-0.35, y, 0.6], [0.15, y, 0.6]);
    b.box([0.32, y, 0.6], [0.08, 0.08, 0.001]);
  }
  return b.build();
}

function database(): Model {
  // Cilindro de tres discos: anillos y generatrices.
  const b = new Builder();
  const r = 0.75;
  const ys = [-0.85, -0.28, 0.28, 0.85];
  const rings = ys.map((y) => b.ring([0, y, 0], r, 24));
  for (const k of [0, 6, 12, 18]) {
    for (let i = 0; i < rings.length - 1; i++) b.edges.push([rings[i][k], rings[i + 1][k]]);
  }
  return b.build();
}

function laptop(): Model {
  // Base y pantalla abierta, con el teclado como rejilla.
  const b = new Builder().box([0, -0.75, 0.15], [1.8, 0.08, 1.2]);
  const back = -0.45;
  b.line([-0.9, -0.71, back], [-0.9, 0.55, back - 0.35]);
  b.line([0.9, -0.71, back], [0.9, 0.55, back - 0.35]);
  b.line([-0.9, 0.55, back - 0.35], [0.9, 0.55, back - 0.35]);
  b.line([-0.9, -0.71, back], [0.9, -0.71, back]);
  for (const z of [0.05, 0.3]) b.line([-0.7, -0.71, z], [0.7, -0.71, z]);
  return b.build();
}

function phone(): Model {
  const b = new Builder().box([0, 0, 0], [0.9, 1.8, 0.12]);
  b.box([0, 0.05, 0.06], [0.76, 1.4, 0.001]);
  b.line([-0.1, 0.82, 0.06], [0.1, 0.82, 0.06]);
  return b.build();
}

function cloud(): Model {
  // Silueta de nube en dos planos paralelos, unidos por los puntos bajos.
  const b = new Builder();
  for (const z of [-0.25, 0.25]) {
    b.arc([-0.55, -0.05, z], 0.38, Math.PI * 0.5, Math.PI * 1.5);
    b.arc([-0.1, 0.25, z], 0.45, Math.PI * 0.1, Math.PI * 0.95);
    b.arc([0.5, 0.0, z], 0.38, -Math.PI * 0.5, Math.PI * 0.45);
    b.line([-0.55, -0.43, z], [0.5, -0.38, z]);
  }
  b.line([-0.55, -0.43, -0.25], [-0.55, -0.43, 0.25]);
  b.line([0.5, -0.38, -0.25], [0.5, -0.38, 0.25]);
  return b.build();
}

function generic(): Model {
  // Caja con un interrogante de trazo: el tipo no se sabe (y se dice en el texto).
  const b = new Builder().box([0, 0, 0], [1.3, 1.3, 1.3]);
  b.arc([0, 0.18, 0.65], 0.22, Math.PI * 0.95, -Math.PI * 0.4, 8);
  b.line([0.08, -0.03, 0.65], [0.02, -0.18, 0.65]);
  b.line([0.02, -0.32, 0.65], [0.02, -0.36, 0.65]);
  return b.build();
}

const BUILDERS: Record<DeviceType, () => Model> = { firewall, router, server, database, laptop, phone, cloud, generic };
const CACHE = new Map<DeviceType, Model>();

export function deviceModel(type: DeviceType): Model {
  let m = CACHE.get(type);
  if (!m) {
    m = BUILDERS[type]();
    CACHE.set(type, m);
  }
  return m;
}

// -- tipo de equipo a partir de la API --------------------------------------------------------------

/**
 * Tipo de equipo de una CVE con lo que la API publica HOY. No hay campo de tipo (tarea de API
 * aparte): lo único real es la categoría del producto expuesto que las reglas ponen en
 * `level_reason` de B y C (`B.exposed_product:<categoría>`, `src/vs/rules/engine.py`). Sin eso,
 * «sin clasificar»: nunca se adivina por el nombre del producto.
 */
const CATEGORY_TYPE: Record<string, DeviceType> = {
  firewall: "firewall",
  vpn: "firewall",
  "remote-access": "firewall",
  "load-balancer": "router",
  "web-proxy": "server",
  identity: "server",
  mail: "server",
  "file-transfer": "server",
  cicd: "server",
  hypervisor: "server",
};

export function deviceFromReasons(reasons: readonly string[] | undefined): { type: DeviceType; category: string | null } {
  for (const r of reasons ?? []) {
    const m = /^[BC]\.exposed_product:([a-z0-9-]+)$/.exec(r);
    if (m) return { type: CATEGORY_TYPE[m[1]] ?? "generic", category: m[1] };
  }
  return { type: "generic", category: null };
}
