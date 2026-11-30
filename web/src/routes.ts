/**
 * Rutas del portal y prefijos que son de la API (T6).
 *
 * El portal y la API pueden servirse en el mismo origen (la prueba de humo lo hace, y es una de
 * las opciones de despliegue). Si una ruta del portal empieza por un prefijo de la API, la petición
 * llega a la API y no al portal: `/admin` respondía el 403 de Access en vez de la pantalla. Por eso
 * ninguna ruta del portal empieza, ni como cadena, por un prefijo de la API: así tampoco la captura
 * una regla con comodín del tipo `/admin*` (lo comprueba `test/routes.test.ts`).
 */
export const PATHS = {
  /** Inicio, con la historia (VS-FRONT-4). Hoy pasó de `/` a `/hoy`. */
  home: "/",
  today: "/hoy",
  live: "/en-vivo",
  /** Lista de alertas (VS-FRONT-IA-2, punto 12). La ficha cuelga de ella: `/alertas/{id}`. */
  alerts: "/alertas",
  detail: "/alertas",
  /** Antes «Métricas» en `/metricas`, que ahora redirige aquí (VS-FRONT-IA-1, decisión 2). */
  transparency: "/transparencia",
  trends: "/tendencias",
  howto: "/como-funciona",
  sources: "/fuentes",
  admin: "/gestion",
} as const;

/** Rutas antiguas que redirigen: se conservan para no romper enlaces ni marcadores. */
export const REDIRECTS: Record<string, string> = {
  "/metricas": PATHS.transparency,
};

/** Prefijos de la API pública y de administración (src/vs/api/app.py). */
export const API_PREFIXES = ["/v1", "/.well-known", "/admin"] as const;

/** ¿La ruta del portal cae, como cadena, en el espacio de la API? */
export function collidesWithApi(path: string): boolean {
  return API_PREFIXES.some((p) => path.startsWith(p));
}

/** Nombre de cada pantalla: título de la pestaña y destino del enlace «Volver». */
export const SCREEN_NAME: Record<string, string> = {
  [PATHS.home]: "Inicio",
  [PATHS.today]: "Hoy",
  [PATHS.alerts]: "Alertas",
  [PATHS.live]: "En vivo",
  [PATHS.transparency]: "Transparencia",
  [PATHS.trends]: "Tendencias",
  [PATHS.howto]: "Cómo funciona",
  [PATHS.sources]: "Fuentes",
  [PATHS.admin]: "Administración",
};

/** Título de Inicio: el `title` del mensaje base (SEO), con la marca de la configuración. */
export const HOME_TITLE = "Priorizar vulnerabilidades explotadas";

/** `VS-CVE-2099-1001` → `CVE-2099-1001`; `null` si en la cadena no hay ningún ID de CVE. */
export function cveOf(s: string): string | null {
  const m = /CVE-\d{4}-\d{4,}/i.exec(s);
  return m ? m[0].toUpperCase() : null;
}

/**
 * Título de la pestaña por ruta (VS-FRONT-IA-1, cambio 1): uno distinto en cada pantalla, para las
 * pestañas, el historial, los marcadores y los buscadores.
 */
export function titleFor(pathname: string, brand: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === PATHS.home) return `${HOME_TITLE} | ${brand}`;
  if (path.startsWith(`${PATHS.detail}/`)) {
    let id = path.slice(PATHS.detail.length + 1);
    try {
      id = decodeURIComponent(id);
    } catch {
      /* se queda como venía */
    }
    return `${cveOf(id) ?? id} · ${brand}`;
  }
  const name = SCREEN_NAME[REDIRECTS[path] ?? path];
  return `${name ?? "Página no encontrada"} · ${brand}`;
}
