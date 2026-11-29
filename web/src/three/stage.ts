import { Group, OrthographicCamera, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Object3D } from "three";
import { prefersReducedMotion, sceneForced, webglTier, type WebGLTier } from "@/lib/capabilities";
import { readColors, type StageColors } from "./colors";

let tierCache: WebGLTier | undefined;
/**
 * Sin GPU (WebGL por software, p. ej. SwiftShader) animar las escenas satura la CPU: la página
 * nunca queda quieta y va lenta. Como con `prefers-reduced-motion`, se pinta un fotograma quieto y
 * completo. `?escena=forzar` (medida de prueba) mantiene la animación.
 */
export function stillByDefault(): boolean {
  if (prefersReducedMotion()) return true;
  if (sceneForced()) return false;
  tierCache ??= webglTier();
  return tierCache === "software";
}

/**
 * Motor de escenas three.js del portal (VS-FRONT-5, ADR-0037). Porta el `mkStage` de la demo
 * aprobada, sin React Three Fiber (three directo: 104 KB gzip menos):
 *
 * - **Cámara**: ortográfica isométrica (posición 20, 17, 20) o en perspectiva. `fit` es la media
 *   anchura que tiene que caber y `minH` la media altura mínima, como en la demo.
 * - **Un solo bucle** para todas las escenas. Solo se dibuja la escena que se ve
 *   (`IntersectionObserver`, margen 100 px) y nada con la pestaña oculta. **30 fps** como mucho y
 *   DPR ≤ 2.
 * - **`prefers-reduced-motion`**: `still = true`; no hay bucle y se pinta un fotograma quieto y
 *   COMPLETO (la escena lo prepara al construirse mirando `stage.still`), que se repinta al cambiar
 *   el tamaño o el tema.
 * - **Tema**: al cambiar la clase de `<html>`, se releen los colores (los mismos objetos `Color`
 *   de `stage.colors`) y se llama a `recolor`.
 * - **Aislamiento de fallos**: un fotograma que lanza se cuenta; con `MAX_ERRORS` seguidos la escena
 *   se para y avisa con `onError`. Las demás siguen.
 * - El lienzo es decorativo (`aria-hidden`): el dato va en HTML.
 */

export interface StageOptions {
  camera?: "ortho" | "persp";
  /** Giro inicial de `root` alrededor del eje vertical (solo ortográfica). */
  rot?: number;
  /** Media anchura que tiene que caber (unidades de la escena). */
  fit?: number;
  /** Media altura mínima. */
  minH?: number;
  /** Posición de la cámara; por defecto la isométrica de la demo. */
  position?: readonly [number, number, number];
  /** Campo de visión de la perspectiva. */
  fov?: number;
}

export interface Stage {
  readonly host: HTMLElement;
  readonly overlay: HTMLElement | null;
  readonly renderer: WebGLRenderer;
  readonly world: Scene;
  readonly root: Group;
  readonly cam: OrthographicCamera | PerspectiveCamera;
  /** Tokens de color, releídos en el sitio al cambiar el tema. */
  readonly colors: StageColors;
  /** Movimiento reducido: un fotograma quieto y completo, sin bucle. */
  readonly still: boolean;
  /** Segundos animados (pausas excluidas). */
  readonly time: number;
  /** Un paso de animación. Sin él, la escena solo se pinta cuando cambia algo. */
  update: ((dt: number, time: number) => void) | null;
  /** Recoloca los rótulos HTML del `overlay` (tras cambiar el tamaño o mover la cámara). */
  place: (() => void) | null;
  /** Aplica `colors` a los materiales tras cambiar el tema. */
  recolor: (() => void) | null;
  /**
   * Trabajo previo al primer fotograma (p. ej. adelantar las partículas del fotograma quieto), en
   * lotes cortos: hace un lote y devuelve `true` cuando ya no queda nada. `useStage` cede el hilo
   * entre lote y lote para no hacer una tarea larga.
   */
  prewarm: (() => boolean) | null;
  /** Compila los shaders de la escena sin bloquear (si el navegador lo permite) antes de pintar. */
  compile(): Promise<void>;
  /** De coordenadas de `root` a píxeles CSS del recuadro: `[x, y, profundidad]`. */
  project(v: Vector3): [number, number, number];
  resize(): void;
  /** Pide un fotograma (aunque la escena esté quieta). */
  invalidate(): void;
  dispose(): void;
}

export const MAX_ERRORS = 3;
const FRAME_MS = 1000 / 30;

interface Live extends Stage {
  /** Hasta `startStage` no se pinta: la escena aún se está construyendo. */
  started: boolean;
  visible: boolean;
  dirty: boolean;
  errors: number;
  stopped: boolean;
  t: number;
  onError: (e: Error) => void;
}

const live = new Set<Live>();
let raf = 0;
let last = 0;
let io: IntersectionObserver | null = null;
let mo: MutationObserver | null = null;

function paint(s: Live, dt: number) {
  if (s.stopped || !s.started) return;
  try {
    if (!s.still && s.update && dt > 0) {
      s.t += dt;
      s.update(dt, s.t);
      s.dirty = true;
    }
    if (s.dirty) {
      s.renderer.render(s.world, s.cam);
      s.dirty = false;
    }
    s.errors = 0;
  } catch (err) {
    s.errors += 1;
    console.error("Fallo en un fotograma de una escena 3D", err);
    if (s.errors >= MAX_ERRORS) {
      s.stopped = true;
      s.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

function loop(now: number) {
  raf = 0;
  if (typeof document !== "undefined" && document.hidden) return;
  const elapsed = last ? now - last : FRAME_MS;
  if (elapsed >= FRAME_MS - 1) {
    const dt = Math.min(elapsed, 100) / 1000;
    last = now;
    for (const s of live) if (s.visible) paint(s, dt);
  }
  if (needsLoop()) raf = requestAnimationFrame(loop);
}

function needsLoop() {
  for (const s of live) if (s.started && s.visible && !s.stopped && (s.dirty || (!s.still && s.update))) return true;
  return false;
}

function wake() {
  if (raf || typeof requestAnimationFrame === "undefined" || document.hidden || !needsLoop()) return;
  last = 0;
  raf = requestAnimationFrame(loop);
}

function onVisibility() {
  if (!document.hidden) wake();
}

function observers() {
  if (!io && typeof IntersectionObserver !== "undefined") {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          for (const s of live) {
            if (s.host === e.target) {
              s.visible = e.isIntersecting;
              s.dirty = true;
            }
          }
        }
        wake();
      },
      { rootMargin: "100px" },
    );
    document.addEventListener("visibilitychange", onVisibility);
  }
  if (!mo && typeof MutationObserver !== "undefined") {
    mo = new MutationObserver(() => {
      for (const s of live) {
        readColors(s.colors);
        try {
          s.recolor?.();
        } catch (err) {
          console.error("Fallo al recolorear una escena 3D", err);
        }
        s.dirty = true;
        if (s.still) paint(s, 0);
      }
      wake();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
}

function releaseObservers() {
  if (live.size) return;
  io?.disconnect();
  io = null;
  mo?.disconnect();
  mo = null;
  document.removeEventListener("visibilitychange", onVisibility);
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

/** Libera geometrías y materiales del árbol (no las geometrías compartidas de `lines.ts`). */
export function disposeTree(o: Object3D) {
  o.traverse((n) => {
    const any = n as Object3D & { geometry?: { dispose(): void; userData?: { shared?: boolean } }; material?: { dispose(): void } | { dispose(): void }[] };
    if (any.geometry && !any.geometry.userData?.shared) any.geometry.dispose();
    const m = any.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}

/**
 * Crea una escena sobre `canvas`, que ocupa `host`. Lanza si no hay WebGL: quien la llama lo dice en
 * su recuadro (el dato sigue en HTML).
 */
export function createStage(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  overlay: HTMLElement | null,
  opts: StageOptions = {},
  onError: (e: Error) => void = () => {},
): Stage {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  const world = new Scene();
  const root = new Group();
  world.add(root);
  const fit = opts.fit ?? 12;
  const minH = opts.minH ?? 5;
  let cam: OrthographicCamera | PerspectiveCamera;
  if (opts.camera === "persp") {
    cam = new PerspectiveCamera(opts.fov ?? 34, 1, 0.1, 100);
    const [x, y, z] = opts.position ?? [0, 2.6, 20];
    cam.position.set(x, y, z);
  } else {
    cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const [x, y, z] = opts.position ?? [20, 17, 20];
    cam.position.set(x, y, z);
    root.rotation.y = opts.rot ?? 0;
  }
  cam.lookAt(0, 0, 0);

  const s = {
    host,
    overlay,
    renderer,
    world,
    root,
    cam,
    colors: readColors(),
    still: stillByDefault(),
    get time() {
      return s.t;
    },
    update: null,
    place: null,
    recolor: null,
    prewarm: null,
    async compile() {
      // `compileAsync` (three ≥ r158) usa KHR_parallel_shader_compile si lo hay: el primer
      // fotograma ya no espera a enlazar los programas en la misma tarea.
      const r = renderer as WebGLRenderer & { compileAsync?: (o: Object3D, c: typeof cam) => Promise<unknown> };
      if (typeof r.compileAsync !== "function") return;
      try {
        await r.compileAsync(world, cam);
      } catch {
        /* se compilará al pintar el primer fotograma */
      }
    },
    started: false,
    visible: typeof IntersectionObserver === "undefined",
    dirty: true,
    errors: 0,
    stopped: false,
    t: 0,
    onError,
    project(v: Vector3): [number, number, number] {
      const p = v.clone();
      root.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      root.localToWorld(p);
      p.project(cam);
      return [((p.x + 1) / 2) * host.clientWidth, ((-p.y + 1) / 2) * host.clientHeight, p.z];
    },
    resize() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      const a = w / h;
      if (cam instanceof PerspectiveCamera) {
        cam.aspect = a;
      } else {
        const halfH = Math.max(minH, fit / a);
        cam.left = -halfH * a;
        cam.right = halfH * a;
        cam.top = halfH;
        cam.bottom = -halfH;
      }
      cam.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      s.dirty = true;
      s.place?.();
      // Tras cambiar el tamaño el lienzo queda en blanco: se pinta ya, sin esperar al bucle.
      paint(s, 0);
    },
    invalidate() {
      s.dirty = true;
      if (s.still) paint(s, 0);
      wake();
    },
    dispose() {
      s.stopped = true;
      ro?.disconnect();
      io?.unobserve(host);
      live.delete(s);
      disposeTree(world);
      renderer.dispose();
      releaseObservers();
    },
  } as Live;

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => s.resize()) : null;
  ro?.observe(host);
  live.add(s);
  observers();
  io?.observe(host);
  return s;
}

/** Arranca el bucle tras construir la escena (lo llama `useStage`). */
export function startStage(s: Stage) {
  (s as Live).started = true;
  s.resize();
  wake();
}
