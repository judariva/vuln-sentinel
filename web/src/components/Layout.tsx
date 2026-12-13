import { Menu, Moon, Sun, X } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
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
 * Menú en 3 bloques (VS-NAV-1; mapa de `docs/producto/00-propuesta-portal.md` §5, aprobado por Juan
 * el 2026-12-13): Producto (Cómo funciona · En vivo · Transparencia) · Panel ejecutivo (Hoy ·
 * Alertas · Tendencias) · Para equipos técnicos (Documentación). La marca lleva a Inicio. «Alertas»
 * queda activa también en la ficha, que cuelga de ella. Gestión no está ni en el menú ni en el pie.
 */
type NavItem = { to: string; label: string };
type NavGroup = { id: "product" | "panel" | "tech"; label: string; items: NavItem[] };
function groups(): NavGroup[] {
  const P = paths();
  return [
    {
      id: "product",
      label: t("nav.group.product"),
      items: [
        { to: P.howto, label: t("nav.howto") },
        { to: P.live, label: t("nav.live") },
        { to: P.transparency, label: t("nav.transparency") },
      ],
    },
    {
      id: "panel",
      label: t("nav.group.panel"),
      items: [
        { to: P.today, label: t("nav.today") },
        { to: P.alerts, label: t("nav.alerts") },
        { to: P.trends, label: t("nav.trends") },
      ],
    },
    { id: "tech", label: t("nav.group.tech"), items: [{ to: P.docs, label: t("nav.docs") }] },
  ];
}

/**
 * Pie: los tres bloques con sus páginas (Inicio en Producto; «Feed y API» en el bloque técnico hasta
 * que lo absorba Documentación) y, aparte, Claves de firma y Código.
 */
type FootLink = { label: string; to?: string; href?: string };
function footGroups(): NavGroup[] {
  const P = paths();
  const [product, panel, tech] = groups();
  return [
    { ...product, items: [{ to: P.home, label: t("nav.home") }, ...product.items] },
    panel,
    // El ancla no puede parecer un color hexadecimal: lo vigila test/units.test.tsx.
    { ...tech, items: [...tech.items, { to: `${P.howto}#usar-el-feed`, label: t("foot.feed") }] },
  ];
}
function footMore(): FootLink[] {
  return [
    { label: t("foot.keys"), href: `${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json` },
    // Sin URL configurada (repositorio privado), no hay enlace.
    ...(config.repoUrl ? [{ label: t("foot.code"), href: config.repoUrl }] : []),
  ];
}

const groupLabelClass = "text-xs font-medium text-muted-foreground";

/**
 * Menú principal. Desde `md`, en su propia fila y siempre visible. En móvil, detrás del botón «Menú»
 * (`aria-expanded`, `aria-controls`): se cierra al cambiar de página y con Escape, que devuelve el
 * foco al botón. Cada bloque es un `role="group"` con su nombre visible; la página abierta lleva
 * `aria-current="page"` (NavLink).
 */
function MainNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <nav
      id="menu-principal"
      aria-label={t("nav.main")}
      data-testid="main-nav"
      className={cn("order-last basis-full md:block", open ? "block" : "hidden")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) onClose();
      }}
    >
      <div className="flex flex-col gap-3 py-1 md:flex-row md:flex-wrap md:items-center md:gap-x-6 md:gap-y-1 md:py-0">
        {groups().map((g) => (
          <div key={g.id} role="group" aria-labelledby={`menu-${g.id}`} data-testid={`nav-group-${g.id}`} className="flex flex-col gap-1 md:flex-row md:items-center md:gap-1">
            <span id={`menu-${g.id}`} className={cn(groupLabelClass, "md:mr-1")}>
              {g.label}
            </span>
            <ul className="flex flex-wrap gap-1">
              {g.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex min-h-8 shrink-0 items-center rounded-md px-2 py-1.5 text-sm whitespace-nowrap",
                        isActive ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground",
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

function MenuButton({ open, onToggle, buttonRef }: { open: boolean; onToggle: () => void; buttonRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <Button ref={buttonRef} variant="outline" size="sm" className="md:hidden" aria-expanded={open} aria-controls="menu-principal" onClick={onToggle} data-testid="menu-button">
      {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      {t("nav.menu")}
    </Button>
  );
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
  // Menú móvil: abierto solo en la página en que se abrió, así se cierra al cambiar de página
  // (también con el botón atrás) sin un efecto que lo reponga.
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menuOpen = menuAt === location.pathname;
  const setMenuOpen = (open: boolean) => setMenuAt(open ? location.pathname : null);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  return (
    <div className="min-h-screen">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        {t("nav.skip")}
      </a>
      {/* Primera fila: marca, idioma, tema, «Menú» (solo móvil) y, desde `md`, el indicador de
          fuentes (en móvil, en su propia fila). Después, el menú en 3 bloques (en móvil, solo
          abierto). El orden del DOM es el visual y el del foco: el menú va detrás del botón. */}
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:py-4">
        <Link to={P.home} className="rounded-sm text-lg font-semibold tracking-tight" aria-label={t("nav.brand.label", { brand: config.brandName })}>
          {config.brandName}
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <LangSwitch />
          <ThemeToggle />
          <MenuButton open={menuOpen} onToggle={() => setMenuOpen(!menuOpen)} buttonRef={menuButton} />
        </div>
        <SourcesIndicator state={sources} example={example} />
        <MainNav
          open={menuOpen}
          onClose={() => {
            setMenuOpen(false);
            menuButton.current?.focus();
          }}
        />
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
        <nav aria-label={t("nav.footer")} className="grid gap-6 text-sm sm:grid-cols-2 md:grid-cols-4">
          {[...footGroups(), { id: "more" as const, label: t("foot.more"), items: footMore() }].map((g) => (
            <div key={g.id} role="group" aria-labelledby={`pie-${g.id}`} data-testid={`foot-group-${g.id}`} className="space-y-2">
              <span id={`pie-${g.id}`} className={cn(groupLabelClass, "block")}>
                {g.label}
              </span>
              <ul className="grid gap-1.5">
                {(g.items as FootLink[]).map((f) => (
                  <li key={f.label}>
                    {f.to ? (
                      <Link to={f.to} className={footClass}>
                        {f.label}
                      </Link>
                    ) : (
                      <a href={f.href} className={footClass}>
                        {f.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </footer>
    </div>
  );
}
