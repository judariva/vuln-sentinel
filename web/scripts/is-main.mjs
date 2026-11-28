/**
 * ¿Se está ejecutando este módulo como script (`node scripts/x.mjs`) y no importado por un test?
 *
 * Comparar `import.meta.url` con `file://${process.argv[1]}` falla en silencio cuando la ruta lleva
 * espacios u otros caracteres que la URL codifica (`%20`), o un enlace simbólico: el script no hacía
 * nada y salía con código 0, un verde falso en la CI. Aquí se comparan las rutas reales.
 */
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function isMain(moduleUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}
