/**
 * player/ (ADR-0028): bucle de animación protegido.
 * - Un fallo en un fotograma se registra y el bucle sigue (nunca se queda la escena parada).
 * - Se pausa con la pestaña oculta y con la escena fuera de pantalla.
 * - Repetición ×60: un segundo real avanza un minuto de datos. Vuelve a empezar al final.
 * - El estado de React (`t` visible) se actualiza 4 veces por segundo, no en cada fotograma.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export const SPEED = 60;
const UI_MS = 250;

export interface Replay {
  t: number;
  paused: boolean;
  toggle: () => void;
  seek: (t: number) => void;
}

export function useReplay(opts: {
  enabled: boolean;
  windowMin: number;
  startPaused: boolean;
  startAt: number;
  target: RefObject<Element | null>;
  onFrame: (t: number) => void;
}): Replay {
  const { enabled, windowMin, startPaused, startAt, target, onFrame } = opts;
  const tRef = useRef(startAt);
  const frame = useRef(onFrame);
  const [t, setT] = useState(startAt);
  const [paused, setPaused] = useState(startPaused);
  const pausedRef = useRef(startPaused);
  const onScreen = useRef(true);

  useEffect(() => {
    frame.current = onFrame;
    // Pinta enseguida el estado actual (al cambiar de datos o de selección, aunque esté en pausa).
    try {
      onFrame(tRef.current);
    } catch (err) {
      console.error("escena: fallo al pintar", err);
    }
  }, [onFrame]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => (onScreen.current = e.some((x) => x.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, [target]);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0, last = 0, lastUi = 0;
    const loop = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const running = !pausedRef.current && onScreen.current && document.visibilityState !== "hidden";
      if (running) {
        tRef.current += (dt * SPEED) / 60;
        if (tRef.current >= windowMin) tRef.current = 0;
        try {
          frame.current(tRef.current);
        } catch (err) {
          console.error("escena: fallo en un fotograma", err);
        }
        if (now - lastUi > UI_MS) {
          lastUi = now;
          setT(tRef.current);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [enabled, windowMin]);

  const toggle = useCallback(() => setPaused((p) => !p), []);
  const seek = useCallback((x: number) => {
    tRef.current = Math.max(0, Math.min(windowMin, x));
    setT(tRef.current);
    try {
      frame.current(tRef.current);
    } catch (err) {
      console.error("escena: fallo al pintar", err);
    }
  }, [windowMin]);

  return { t, paused, toggle, seek };
}
