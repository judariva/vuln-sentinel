import { useEffect, useRef, useState, type CSSProperties, type DependencyList, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { yieldToMain } from "@/lib/capabilities";
import { createStage, startStage, stillByDefault, type Stage, type StageOptions } from "./stage";

/**
 * Escena three.js en React (VS-FRONT-5). Este módulo importa three: quien lo use se carga con
 * `lazy()`, para que three no entre en el JS inicial (lo comprueba `npm run budget`).
 *
 * `build` monta la escena en `stage.root`, asigna `update`, `place` y `recolor`, y puede devolver
 * una limpieza. Se vuelve a construir cuando cambian `deps` (datos nuevos de la API).
 */
export type Build = (stage: Stage) => void | (() => void);

export function useStage(build: Build, options: StageOptions = {}, deps: DependencyList = []) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const buildRef = useRef(build);
  const optsRef = useRef(options);
  // Va antes que el efecto de montaje: los dos corren en el mismo commit, en este orden.
  useEffect(() => {
    buildRef.current = build;
    optsRef.current = options;
  });

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!host || !canvas) return;
    let alive = true;
    let stage: Stage | null = null;
    let cleanup: void | (() => void);
    // Montaje por pasos, cada uno en su tarea (VS-FRONT-6, TBT de En vivo): medir el WebGL, abrir
    // el contexto, construir, adelantar el fotograma quieto en lotes, compilar los shaders y pintar.
    // Entre paso y paso se cede el hilo: ninguno es una tarea larga que bloquee la página.
    const mount = async () => {
      stillByDefault();
      await yieldToMain();
      if (!alive) return;
      const s = createStage(host, canvas, overlay, optsRef.current, (e) => alive && setFailed(e));
      stage = s;
      await yieldToMain();
      if (!alive) return;
      cleanup = buildRef.current(s);
      while (s.prewarm && !s.prewarm()) {
        await yieldToMain();
        if (!alive) return;
      }
      await yieldToMain();
      if (!alive) return;
      await s.compile();
      if (!alive) return;
      startStage(s);
    };
    mount().catch((err: unknown) => {
      // Sin WebGL o la escena falla al montarse: lo dice su recuadro; el dato sigue en HTML.
      console.error("No se pudo montar una escena 3D", err);
      if (alive) setFailed(err instanceof Error ? err : new Error(String(err)));
    });
    return () => {
      alive = false;
      try {
        cleanup?.();
      } finally {
        stage?.dispose();
        overlay?.replaceChildren();
      }
    };
    // `deps` decide cuándo se reconstruye; `build` y `options` se leen de su referencia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { hostRef, canvasRef, overlayRef, failed };
}

export function Stage3D({
  build,
  options,
  deps,
  className,
  style,
  testId,
  children,
}: {
  build: Build;
  options?: StageOptions;
  deps?: DependencyList;
  className?: string;
  style?: CSSProperties;
  testId?: string;
  /** HTML encima de la escena (rótulos fijos, «simulado»…). */
  children?: ReactNode;
}) {
  const { hostRef, canvasRef, overlayRef, failed } = useStage(build, options, deps);
  return (
    <div ref={hostRef} className={cn("vs-stage", className)} style={style} data-testid={testId} data-failed={failed ? "true" : undefined}>
      <canvas ref={canvasRef} aria-hidden="true" />
      {/* Rótulos que coloca `place()` sobre la escena: repiten lo que ya dice la tabla de datos. */}
      <div ref={overlayRef} className="vs-ov" aria-hidden="true" />
      {children}
      {failed ? (
        <p role="status" className="absolute inset-x-3 bottom-3 rounded-md border border-dashed border-destructive bg-card px-2 py-1 text-xs">
          <span aria-hidden="true">! </span>Esta escena no se pudo mostrar. Los datos de abajo siguen siendo válidos.
        </p>
      ) : null}
    </div>
  );
}
