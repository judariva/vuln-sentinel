import { useEffect, useRef, useState, type CSSProperties, type DependencyList, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { createStage, startStage, type Stage, type StageOptions } from "./stage";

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
    try {
      stage = createStage(host, canvas, overlay, optsRef.current, (e) => alive && setFailed(e));
      cleanup = buildRef.current(stage);
      startStage(stage);
    } catch (err) {
      // Sin WebGL o la escena falla al montarse: lo dice su recuadro; el dato sigue en HTML. El
      // aviso se da fuera del efecto (WebGL es un sistema externo que acaba de fallar).
      console.error("No se pudo montar una escena 3D", err);
      const error = err instanceof Error ? err : new Error(String(err));
      queueMicrotask(() => alive && setFailed(error));
    }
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
