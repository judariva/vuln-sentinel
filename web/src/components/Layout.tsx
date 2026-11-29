import { LockKeyhole, Moon, Sun } from "lucide-react";
import * as m from "motion/react-m";
import { useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { config } from "@/config";
import { cn } from "@/lib/utils";
import { PATHS } from "@/routes";
import { applyTheme, storedTheme, THEME_KEY, type Theme } from "@/theme/tokens";

const NAV: { to: string; label: string; restricted?: boolean }[] = [
  { to: PATHS.home, label: "Portada" },
  { to: PATHS.today, label: "Hoy" },
  { to: PATHS.live, label: "En vivo" },
  { to: PATHS.trends, label: "Tendencias" },
  { to: PATHS.metrics, label: "Métricas" },
  { to: PATHS.sources, label: "Fuentes", restricted: true },
  { to: PATHS.admin, label: "Administración", restricted: true },
];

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
      className="ml-auto md:ml-0"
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
  return (
    <div className="min-h-screen">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        Saltar al contenido
      </a>
      {/* Móvil: marca y tema en la primera fila; la navegación debajo, en una sola línea que se
          desplaza si no cabe. Desde `md`, todo en una fila. */}
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:py-4">
        <p className="text-lg font-semibold tracking-tight">{config.brandName}</p>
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
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-sm whitespace-nowrap sm:px-3",
                  isActive ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              {item.label}
              {item.restricted ? (
                <>
                  <LockKeyhole className="size-3" aria-hidden="true" />
                  <span className="sr-only">(detrás de Access)</span>
                </>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <ThemeToggle />
      </header>
      <Separator />
      {/* «En vivo» usa el ancho de la referencia de diseño (1320 px): la escena y el panel lateral
          no caben legibles en el de las demás pantallas. */}
      {/* Portada y Hoy: la columna de 1.200 px de la demo aprobada (VS-FRONT-5), más el margen. */}
      <main
        id="contenido"
        className={cn(
          "mx-auto space-y-6 px-4 py-6",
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
    </div>
  );
}
