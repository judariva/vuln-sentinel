import { useEffect, useState } from "react";
import { afterLoadIdle, sceneForced, shouldLoadScene, webglTier, type WebGLTier } from "@/lib/capabilities";

/**
 * ¿Se cargan las escenas three de la portada y las miniaturas? La misma política que la escena 3D
 * de VS-FRONT-4 (ADR-0024, T8c): con GPU, sí; con WebGL por software, solo con `?escena=forzar`
 * (CI, capturas); sin WebGL, nunca. Y siempre después de cargar la página y pintar los datos, para
 * que three (bloque diferido) no compita con lo primero que se ve.
 */

/** Se mide una vez por página: cada medida abre (y suelta) un contexto WebGL. */
let tier: WebGLTier | null = null;

/** Solo para los tests: vuelve a medir el WebGL en la siguiente consulta. */
export function resetSceneTier() {
  tier = null;
}

export function scenesAllowed(): boolean {
  if (typeof document === "undefined") return false;
  tier ??= webglTier();
  return shouldLoadScene(tier, sceneForced());
}

export function useScenes(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!scenesAllowed()) return;
    return afterLoadIdle(() => setReady(true));
  }, []);
  return ready;
}
