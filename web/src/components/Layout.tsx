import { LockKeyhole, Moon, Sun } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { SourcesBanner, SourcesIndicator, useHeaderSources } from "@/components/SourcesIndicator";
import { Separator } from "@/components/ui/separator";
import { config } from "@/config";
import { cn } from "@/lib/utils";
import { PATHS, titleFor } from "@/routes";
import { applyTheme, storedTheme, THEME_KEY, type Theme } from "@/theme/tokens";

/**
 * Menú (VS-FRONT-IA-1, decisión 1): Hoy · Alertas · Tendencias · En vivo, y la marca lleva a Inicio.
 * «Alertas» entra con su página (VS-FRONT-IA-2, punto 12); también queda activa en la ficha, que
 * cuelga de ella. Administración sale del menú y del pie: solo se abre por su URL.
 */
const NAV: { to: string; label: string }[] = [
  { to: PATHS.today, label: "Hoy" },
  { to: PATHS.alerts, label: "Alertas" },
  { to: PATHS.trends, label: "Tendencias" },
  { to: PATHS.live, label: "En vivo" },
];

/** Pie: Cómo funciona · Transparencia · Fuentes · Feed y API · Claves de firma · Código. */
type FootLink = { label: string; to?: string; href?: string; restricted?: boolean };
const FOOT: FootLink[] = [
  { label: "Cómo funciona", to: PATHS.howto },
  { label: "Transparencia", to: PATHS.transparency },
  // Pública desde VS-FRONT-IA-2 (punto 10): datos reales, sin candado.
  { label: "Fuentes", to: PATHS.sources },
  // El ancla no puede parecer un color hexadecimal: lo vigila test/units.test.tsx.
  { label: "Feed y API", to: `${PATHS.howto}#usar-el-feed` },
  { label: "Claves de firma", href: `${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json` },
  // Sin URL configurada (repositorio privado), no hay enlace.
  ...(config.repoUrl ? [{ label: "Código", href: config.repoUrl }] : []),
];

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
      aria-label={next === "light" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      onClick={() => {
        applyTheme(next);
        safeStorage()?.setItem(THEME_KEY, next);
        setTheme(next);
      }}
    >
      {next === "light" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      <span className="hidden sm:inline">{next === "light" ? "Claro" : "Oscuro"}</span>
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
  return (
    <div className="min-h-screen">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        Saltar al contenido
      </a>
      {/* Móvil: marca y tema en la primera fila; la navegación debajo, en una sola línea que se
          desplaza si no cabe. Desde `md`, todo en una fila. */}
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:py-4">
        <Link to={PATHS.home} className="rounded-sm text-lg font-semibold tracking-tight" aria-label={`${config.brandName}: Inicio`}>
          {config.brandName}
        </Link>
        <nav
          aria-label="Principal"
          // `relative`: los textos `sr-only` (posición absoluta) se quedan dentro de la barra que se
          // desplaza; sin él escapaban y ensanchaban la página en móvil.
          className="relative order-last -mx-4 flex w-[calc(100%+2rem)] flex-nowrap gap-1 overflow-x-auto px-4 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0"
        >
          {NAV.map((item) => (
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
        {/* Tema: junto a la marca en móvil; al final de la fila desde `md`. */}
        <div className="ml-auto md:order-last md:ml-0">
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
          location.pathname === PATHS.live ? "max-w-[1320px]" : location.pathname === PATHS.home || location.pathname === PATHS.today ? "max-w-[1232px]" : "max-w-6xl",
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
        <nav aria-label="Pie">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {FOOT.map((f) => (
              <li key={f.label}>
                {f.to ? (
                  <Link to={f.to} className={cn(footClass, "inline-flex items-center gap-1")}>
                    {f.label}
                    {f.restricted ? (
                      <>
                        <LockKeyhole className="size-3" aria-hidden="true" />
                        <span className="sr-only">(con acceso restringido)</span>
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
