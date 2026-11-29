import { OrthographicCamera, RingGeometry, Scene, WebGLRenderer } from "three";
import type { FlowDeviceType } from "@/engine/contract";
import { levelColor, readColors } from "./colors";
import { edges, lineMat, segs } from "./lines";
import { deviceObject } from "./objects";
import { disposeTree } from "./stage";

/**
 * Miniaturas de los equipos para las tarjetas y las barras por tipo, como en la demo: se pintan UNA
 * vez con un renderizador aparte (220 × 120, DPR 2) y se guardan como imagen. No hay escena viva
 * por tarjeta. Se vuelven a pintar al cambiar el tema (la clave lleva los colores).
 *
 * Sin WebGL, `thumb` devuelve `null` y la tarjeta se queda sin dibujo: el texto ya dice el tipo.
 */

let renderer: WebGLRenderer | null = null;
let broken = false;
const cache = new Map<string, string>();
const W = 220;
const H = 120;

function getRenderer(): WebGLRenderer | null {
  if (broken) return null;
  if (!renderer) {
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(2);
      renderer.setSize(W, H, false);
    } catch (err) {
      console.error("Sin WebGL para las miniaturas", err);
      broken = true;
      return null;
    }
  }
  return renderer;
}

/** Imagen (data URL) del equipo `type` en el color del nivel (`U`: desconocido, gris). */
export function thumb(type: FlowDeviceType, level: "A" | "B" | "C" | "U"): string | null {
  const c = readColors();
  const key = `${type}:${level}:${c["lvl-a"].getHexString()}:${c.line.getHexString()}:${c.unknown.getHexString()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = getRenderer();
  if (!r) return null;
  const scene = new Scene();
  const cam = new OrthographicCamera(-1.8, 1.8, 1, -1, 0.1, 100);
  cam.position.set(10, 8.5, 10);
  cam.lookAt(0, 0.55, 0);
  scene.add(deviceObject(type, lineMat(levelColor(c, level === "U" ? null : level))));
  scene.add(segs(edges("ring", () => new RingGeometry(1.15, 1.2, 48)), lineMat(c.line), [0, 0.01, 0], [-Math.PI / 2, 0, 0]));
  try {
    r.render(scene, cam);
    const url = r.domElement.toDataURL();
    cache.set(key, url);
    return url;
  } catch (err) {
    console.error("No se pudo pintar una miniatura", err);
    return null;
  } finally {
    disposeTree(scene);
  }
}
