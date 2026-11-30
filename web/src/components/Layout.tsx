import { LockKeyhole, Moon, Sun } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { SourcesBanner, SourcesIndicator, useHeaderSources } from "@/components/SourcesIndicator";
import { Separator } from "@/components/ui/separator";
import { config } from "@/config";
import { cn } from "@/lib/utils";
import { getLang, t, type Lang } from "@/i18n";
import { altPath, paths, titleFor } from "@/routes";
import { applyTheme, storedTheme, THEME_KEY, type Theme } from "@/theme/tokens";

/**
 * Menú (VS-FRONT-IA-1, decisión 1): Hoy · Alertas · Tendencias · En vivo, y la marca lleva a Inicio.
 * «Alertas» entra con su página (VS-FRONT-IA-2, punto 12); también queda activa en la ficha, que
 * cuelga de ella. Administración sale del menú y del pie: solo se abre por su URL.
 */
function nav(): { to: string; label: string }[] {
  const P = paths();
  return [
    { to: P.today, label: t("nav.today") },
    { to: P.alerts, label: t("nav.alerts") },
    { to: P.trends, label: t("nav.trends") },
    { to: P.live, label: t("nav.live") },
  ];
}

/** Pie: Cómo funciona · Transparencia · Fuentes · Feed y API · Claves de firma · Código. */
type FootLink = { label: string; to?: string; href?: string; restricted?: boolean };
function foot(): FootLink[] {
  const P = paths();
  return [
    { label: t("nav.howto"), to: P.howto },
    { label: t("nav.transparency"), to: P.transparency },
    // Pública desde VS-FRONT-IA-2 (punto 10): datos reales, sin candado.
    { label: t("nav.sources"), to: P.sources },
    // El ancla no puede parecer un color hexadecimal: lo vigila test/units.test.tsx.
    { label: t("foot.feed"), to: `${P.howto}#usar-el-feed` },
    { label: t("foot.keys"), href: `${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json` },
    // Sin URL configurada (repositorio privado), no hay enlace.
    ...(config.repoUrl ? [{ label: t("foot.code"), href: config.repoUrl }] : []),
  ];
}

/**
 * Selector de idioma (VS-I18N-1): la misma pantalla en el otro idioma, con la búsqueda y el ancla.
 * El texto es el nombre del otro idioma, en ese idioma (`lang` y `hreflang`).
 */
function LangSwitch() {
  const { pathname, search, hash } = useLocation();
  const other: Lang = getLang() === "es" ? "en" : "es";
  return (
    <Link
      to={`${altPath(pathname, other)}${search}${hash}`}
      hrefLang={other}
      lang={other}
      aria-label={t("nav.lang.label")}
      data-testid="lang-switch"
      className="inline-flex min-h-8 items-center rounded-md border px-2 text-sm text-muted-foreground hover:text-foreground"
    >
      {t("nav.lang.switch")}
    </Link>
  );
}

/**
 * `<html lang>` y los `hreflang` de la página (es, en y `x-default`, que es el español). Las URL son
 * absolutas, del origen en que se sirve el portal.
 */
function useHeadLang(pathname: string) {
  useEffect(() => {
    const lang = getLang();
    document.documentElement.lang = lang;
    const head = document.head;
    head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((n) => n.remove());
    const origin = window.location.origin;
    const es = altPath(pathname, "es");
    const en = altPath(pathname, "en");
    for (const [hl, href] of [["es", es], ["en", en], ["x-default", es]] as const) {
      const link = document.createElement("link");
      link.rel = "alternate";
      link.hreflang = hl;
      link.href = `${origin}${href}`;
      head.appendChild(link);
    }
  }, [pathname]);
}

const footClass = "rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => storedTheme(safeStorage()));
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={next === "light" ? t("nav.theme.light") : t("nav.theme.dark")}
      onClick={() => {
        applyTheme(next);
        safeStorage()?.setItem(THEME_KEY, next);
        setTheme(next);
      }}
    >
      {next === "light" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      <span className="hidden sm:inline">{next === "light" ? t("nav.theme.light.short") : t("nav.theme.dark.short")}</span>
    </Button>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const example = new URLSearchParams(location.search).has("ejemplo");
  const sources = useHeaderSources(example);
  // Un título por ruta (cambio 1): pestañas, historial, marcadores y buscadores.
  useEffect(() => {
    document.title = titleFor(location.pathname, config.brandName);
  }, [location.pathname]);
  useHeadLang(location.pathname);
  const P = paths();
  return (
    <div className="min-h-screen">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        {t("nav.skip")}
      </a>
      {/* Móvil: marca, idioma y tema en la primera fila; la navegación debajo, en una sola línea que
          se desplaza si no cabe. Desde `md`, todo en una fila. */}
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:py-4">
        <Link to={P.home} className="rounded-sm text-lg font-semibold tracking-tight" aria-label={t("nav.brand.label", { brand: config.brandName })}>
          {config.brandName}
        </Link>
        <nav
          aria-label={t("nav.main")}
          // `relative`: los textos `sr-only` (posición absoluta) se quedan dentro de la barra que se
          // desplaza; sin él escapaban y ensanchaban la página en móvil.
          className="relative order-last -mx-4 flex w-[calc(100%+2rem)] flex-nowrap gap-1 overflow-x-auto px-4 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0"
        >
          {nav().map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-sm whitespace-nowrap sm:px-3",
                  isActive ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        {/* Idioma y tema: junto a la marca en móvil; al final de la fila desde `md`. */}
        <div className="ml-auto flex items-center gap-2 md:order-last md:ml-0">
          <LangSwitch />
          <ThemeToggle />
        </div>
        <SourcesIndicator state={sources} example={example} />
      </header>
      <Separator />
      <SourcesBanner state={sources} />
      {/* «En vivo» usa el ancho de la referencia de diseño (1320 px): la escena y el panel lateral
          no caben legibles en el de las demás pantallas. */}
      {/* Portada y Hoy: la columna de 1.200 px de la demo aprobada (VS-FRONT-5), más el margen. */}
      <main
        id="contenido"
        // Al menos el alto de la ventana: el pie empieza fuera de la vista y no salta cuando llega la
        // pantalla (se carga aparte). Sin esto, CLS 0,47 en Lighthouse (VS-FRONT-IA-1).
        className={cn(
          "mx-auto min-h-svh space-y-6 px-4 py-6",
          location.pathname === P.live ? "max-w-[1320px]" : location.pathname === P.home || location.pathname === P.today ? "max-w-[1232px]" : "max-w-6xl",
        )}
      >
        {/*
          Transición entre pantallas: solo desplazamiento, sin opacidad (axe mediría el contraste
          de un texto a medio aparecer). Con `prefers-reduced-motion`, nada (MotionConfig).
        */}
        <m.div
          key={location.pathname}
          initial={{ y: 10 }}
          animate={{ y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        >
          {children}
        </m.div>
      </main>
      <Separator />
      <footer className="mx-auto max-w-6xl px-4 py-6">
        <nav aria-label={t("nav.footer")}>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {foot().map((f) => (
              <li key={f.label}>
                {f.to ? (
                  <Link to={f.to} className={cn(footClass, "inline-flex items-center gap-1")}>
                    {f.label}
                    {f.restricted ? (
                      <>
                        <LockKeyhole className="size-3" aria-hidden="true" />
                        <span className="sr-only">{t("nav.restricted")}</span>
                      </>
                    ) : null}
                  </Link>
                ) : (
                  <a href={f.href} className={footClass}>
                    {f.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </footer>
    </div>
  );
}
