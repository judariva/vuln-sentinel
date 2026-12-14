import { getLang, langOf, t, type Lang, type PlainKey } from "@/i18n";

/**
 * Rutas del portal y prefijos que son de la API (T6).
 *
 * El portal y la API pueden servirse en el mismo origen (la prueba de humo lo hace, y es una de
 * las opciones de despliegue). Si una ruta del portal empieza por un prefijo de la API, la petición
 * llega a la API y no al portal: `/admin` respondía el 403 de Access en vez de la pantalla. Por eso
 * ninguna ruta del portal empieza, ni como cadena, por un prefijo de la API: así tampoco la captura
 * una regla con comodín del tipo `/admin*` (lo comprueba `test/routes.test.ts`).
 *
 * Idiomas (VS-I18N-1): el español va sin prefijo y el inglés bajo `/en/`, con slugs en inglés.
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
  /**
   * Documentación para equipos técnicos (VS-NAV-1, decisión 4 de VS-PAGES-1). Hoy, una página mínima
   * que dice qué falta y enlaza a lo que ya existe; las guías llegan con el brief 5 (`/docs/guias`).
   */
  docs: "/docs",
  /** Referencia de la API (VS-DOCREF-1), generada del OpenAPI y de `schema/`. */
  reference: "/docs/referencia",
  /**
   * Gestión: fuera del portal público hasta que lea la API (VS-NAV-1). La ruta solo se monta en
   * desarrollo (`import.meta.env.DEV`, `App.tsx`); el build de producción no la lleva.
   */
  admin: "/gestion",
} as const;

export type PathName = keyof typeof PATHS;

/**
 * Rutas en inglés. Gestión no tiene versión inglesa (queda fuera del catálogo de textos): su enlace
 * lleva a la de español.
 */
export const PATHS_EN: Record<PathName, string> = {
  home: "/en",
  today: "/en/today",
  live: "/en/live",
  alerts: "/en/alerts",
  detail: "/en/alerts",
  transparency: "/en/transparency",
  trends: "/en/trends",
  howto: "/en/how-it-works",
  docs: "/en/docs",
  reference: "/en/docs/reference",
  admin: PATHS.admin,
};

/**
 * Ancla de la sección «Fuentes» dentro de En vivo (VS-NAV-1, decisión 2 de VS-PAGES-1: Fuentes va en
 * En vivo). La página propia `/fuentes` redirige aquí.
 */
export const SOURCES_ANCHOR = "fuentes";

/** Enlace a la sección «Fuentes» de En vivo, en el idioma activo. */
export function sourcesHref(): string {
  return `${paths().live}#${SOURCES_ANCHOR}`;
}

const BY_LANG: Record<Lang, Record<PathName, string>> = { es: PATHS, en: PATHS_EN };

/** Rutas de un idioma. */
export function pathsFor(lang: Lang): Record<PathName, string> {
  return BY_LANG[lang];
}

/** Rutas del idioma activo. */
export function paths(): Record<PathName, string> {
  return BY_LANG[getLang()];
}

/**
 * Rutas antiguas que redirigen: se conservan para no romper enlaces ni marcadores. El destino puede
 * llevar ancla (`/en-vivo#fuentes`); si la petición trae la suya, manda la de la petición.
 */
export const REDIRECTS: Record<string, string> = {
  "/metricas": PATHS.transparency,
  // Fuentes entra en En vivo como sección (VS-NAV-1).
  "/fuentes": `${PATHS.live}#${SOURCES_ANCHOR}`,
  "/en/sources": `${PATHS_EN.live}#${SOURCES_ANCHOR}`,
};

/** Destino de una ruta antigua, sin el ancla; la misma ruta si no es antigua. */
function resolved(path: string): string {
  const to = REDIRECTS[path];
  return to ? to.split("#")[0] : path;
}

/** Prefijos de la API pública y de administración (src/vs/api/app.py). */
export const API_PREFIXES = ["/v1", "/.well-known", "/admin"] as const;

/** ¿La ruta del portal cae, como cadena, en el espacio de la API? */
export function collidesWithApi(path: string): boolean {
  return API_PREFIXES.some((p) => path.startsWith(p));
}

/** Nombre de cada pantalla: título de la pestaña y destino del enlace «Volver». */
const SCREEN_KEY: Record<Exclude<PathName, "detail">, PlainKey> = {
  home: "nav.home",
  today: "nav.today",
  alerts: "nav.alerts",
  live: "nav.live",
  transparency: "nav.transparency",
  trends: "nav.trends",
  howto: "nav.howto",
  docs: "nav.docs",
  reference: "nav.reference",
  admin: "nav.admin",
};

/**
 * Nombre de la pantalla de una ruta (en cualquiera de los dos idiomas); `undefined` si no es una.
 * Gestión solo es una pantalla en desarrollo: en producción su ruta da 404 y el título lo dice.
 */
export function screenName(path: string, dev: boolean = import.meta.env.DEV): string | undefined {
  const p = resolved(path);
  for (const lang of ["es", "en"] as const) {
    const hit = (Object.keys(SCREEN_KEY) as (keyof typeof SCREEN_KEY)[]).find((k) => BY_LANG[lang][k] === p && (dev || k !== "admin"));
    if (hit) return t(SCREEN_KEY[hit]);
  }
  return undefined;
}

/** `VS-CVE-2099-1001` → `CVE-2099-1001`; `null` si en la cadena no hay ningún ID de CVE. */
export function cveOf(s: string): string | null {
  const m = /CVE-\d{4}-\d{4,}/i.exec(s);
  return m ? m[0].toUpperCase() : null;
}

function trim(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

/**
 * Título de la pestaña por ruta (VS-FRONT-IA-1, cambio 1): uno distinto en cada pantalla, para las
 * pestañas, el historial, los marcadores y los buscadores.
 */
export function titleFor(pathname: string, brand: string): string {
  const path = trim(pathname);
  const P = BY_LANG[langOf(path)];
  if (path === P.home) return `${t("meta.home.title")} | ${brand}`;
  if (path.startsWith(`${P.detail}/`)) {
    let id = path.slice(P.detail.length + 1);
    try {
      id = decodeURIComponent(id);
    } catch {
      /* se queda como venía */
    }
    return `${cveOf(id) ?? id} · ${brand}`;
  }
  return `${screenName(path) ?? t("notFound.title")} · ${brand}`;
}

/**
 * La misma pantalla en el otro idioma: `/hoy` ↔ `/en/today`, `/alertas/X` ↔ `/en/alerts/X`. Una
 * ruta que no es de ninguna pantalla va a Inicio del otro idioma. En producción, Gestión no es una
 * pantalla (su ruta da 404), así que también va a Inicio (VS-NAV-2).
 */
export function altPath(pathname: string, to: Lang, dev: boolean = import.meta.env.DEV): string {
  const path = trim(pathname);
  const from = BY_LANG[langOf(path)];
  const dest = BY_LANG[to];
  const p = resolved(path);
  if (p.startsWith(`${from.detail}/`)) return `${dest.detail}${p.slice(from.detail.length)}`;
  const k = (Object.keys(from) as PathName[]).find((x) => from[x] === p && (dev || x !== "admin"));
  return k ? dest[k] : dest.home;
}
