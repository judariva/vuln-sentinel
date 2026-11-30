import { useEffect, useRef, useState, type RefObject } from "react";
import { afterLoadIdle, prefersReducedMotion } from "@/lib/capabilities";
import { readPalette, type Palette } from "./palette";

/**
 * Motor común de los gráficos vivos (VS-FRONT-4, ESTILO §3 y §6). Porta el de la galería de diseño,
 * con las reglas que allí se aprendieron:
 *
 * - **Solo se anima en pantalla**: `IntersectionObserver` en las dos direcciones (entra y sale) y
 *   pausa con la pestaña oculta. Fuera de pantalla no hay `requestAnimationFrame`.
 * - **`prefers-reduced-motion`**: un fotograma quieto y COMPLETO (`still: true`, `t = duration`), que
 *   se vuelve a pintar al cambiar de tamaño o de tema. Nunca un lienzo a medias.
 * - **Aislamiento de fallos**: cada gráfico tiene su bucle. Un fotograma que lanza se cuenta; con
 *   `MAX_ERRORS` seguidos el gráfico se para y lo dice en su recuadro (`failed`). Los demás siguen.
 * - **30 fps** como mucho (como la escena 3D, ADR-0024) y DPR ≤ 2.
 * - Colores de `tokens.css` (`palette.ts`), releídos al cambiar el tema.
 *
 * Lo que dibuja `draw` es decorativo: el lienzo va con `aria-hidden` y el dato, en HTML al lado.
 */

export interface Frame {
  ctx: CanvasRenderingContext2D;
  /** Tamaño en píxeles CSS. */
  w: number;
  h: number;
  /** Segundos desde que el gráfico empezó a animarse (pausas excluidas). */
  t: number;
  dt: number;
  /** Fotograma quieto: movimiento reducido o gráfico sin animación. Dibuja el estado final. */
  still: boolean;
  pal: Palette;
}

export type Draw = (f: Frame) => void;

export interface LiveCanvasOptions {
  /** Falso: solo fotogramas quietos (gráfico estático con el mismo motor). */
  animate?: boolean;
  /** `t` del fotograma quieto: el final de la animación de entrada. */
  duration?: number;
  /**
   * No borra el lienzo entre fotogramas (VS-FRONT-5): `draw` pinta encima un velo translúcido del
   * fondo y lo que se mueve deja estela, como el río de la demo. El fotograma quieto sí se borra.
   */
  persist?: boolean;
  /**
   * La animación acaba en `duration` (VS-PERF-HOY): pintado el último fotograma, el bucle se para y
   * el lienzo queda en el fotograma quieto. Para entradas sin movimiento continuo (la rejilla de F).
   */
  finite?: boolean;
}

export const MAX_ERRORS = 3;
const FRAME_MS = 1000 / 30;

export function useLiveCanvas(
  draw: Draw,
  { animate = true, duration = 2, persist = false, finite = false }: LiveCanvasOptions = {},
): { ref: RefObject<HTMLCanvasElement | null>; failed: Error | null } {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(draw);
  /** Repinta el fotograma quieto (si lo hay): datos nuevos tras un refresco de la API. */
  const repaintStill = useRef<(() => void) | null>(null);
  useEffect(() => {
    drawRef.current = draw;
    repaintStill.current?.();
  });
  const [failed, setFailed] = useState<Error | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    // Sin canvas 2D (jsdom, navegador sin soporte): no hay dibujo, y el dato sigue en el HTML.
    if (!ctx) return;
    const context = ctx;
    const still = !animate || prefersReducedMotion();
    let pal = readPalette();
    let w = 0;
    let h = 0;
    let t = 0;
    let last = 0;
    let raf = 0;
    let errors = 0;
    let stopped = false;
    // `finite`: la entrada ya terminó; desde aquí solo fotogramas quietos.
    let done = false;
    const quiet = () => still || done;
    let visible = typeof IntersectionObserver === "undefined";

    const paint = (dt: number, quiet: boolean) => {
      if (stopped || w === 0 || h === 0) return;
      try {
        context.save();
        if (!persist || quiet || dt === 0) context.clearRect(0, 0, w, h);
        drawRef.current({ ctx: context, w, h, t: quiet ? duration : t, dt, still: quiet, pal });
        context.restore();
        errors = 0;
      } catch (err) {
        context.restore();
        errors += 1;
        console.error("Fallo en un fotograma de un gráfico", err);
        if (errors >= MAX_ERRORS) {
          stopped = true;
          cancelAnimationFrame(raf);
          setFailed(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    const loop = (now: number) => {
      raf = 0;
      if (stopped || !visible || document.hidden) return;
      const elapsed = last ? now - last : FRAME_MS;
      if (elapsed >= FRAME_MS - 1) {
        const dt = Math.min(elapsed, 100) / 1000;
        last = now;
        t += dt;
        if (finite && t >= duration) {
          done = true;
          paint(0, true);
          return;
        }
        paint(dt, false);
      }
      raf = requestAnimationFrame(loop);
    };

    // El bucle arranca cuando la página ya cargó y se pintó: hasta entonces, el primer fotograma.
    // Varios gráficos animando durante la carga bloqueaban el hilo en móvil (Lighthouse Hoy y En vivo).
    let loaded = false;
    const start = () => {
      if (!loaded || quiet() || stopped || raf || !visible || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(loop);
    };

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
      w = Math.round(box.width);
      h = Math.round(box.height);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Tras cambiar el tamaño el lienzo queda en blanco: se pinta ya, sin esperar al bucle.
      paint(0, quiet());
    };

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    resize();

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              visible = entries.some((e) => e.isIntersecting);
              if (visible) start();
            },
            { rootMargin: "80px" },
          )
        : null;
    io?.observe(canvas);

    const onVisibility = () => {
      if (!document.hidden) start();
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Tema: `<html class="dark">`. Al cambiar, colores nuevos y un fotograma.
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            pal = readPalette();
            paint(0, quiet());
          })
        : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    repaintStill.current = still || finite ? () => {
          if (quiet()) paint(0, true);
        }
      : null;
    const cancelLoad = afterLoadIdle(() => {
      loaded = true;
      start();
    });
    return () => {
      cancelLoad();
      repaintStill.current = null;
      stopped = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      io?.disconnect();
      mo?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [animate, duration, persist, finite]);

  return { ref, failed };
}
