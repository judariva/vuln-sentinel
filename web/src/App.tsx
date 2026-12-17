import { Fragment, lazy, Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Layout } from "@/components/Layout";
import { Loading } from "@/components/States";
import { langOf, LANGS, ready, setLang, type Lang } from "@/i18n";
import { useLang } from "@/i18n/react";
import { HomePage } from "@/pages/Home";
import { NotFoundPage } from "@/pages/NotFound";
import { PATHS, pathsFor, REDIRECTS } from "@/routes";

/**
 * Pantalla diferida que, antes de pintarse, espera a que su espacio de textos esté cargado en el
 * idioma activo (el módulo de la pantalla lo registra al evaluarse; el inglés llega con `import()`).
 */
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType) {
  return lazy(() => load().then(async (m) => {
    await ready();
    return { default: pick(m) };
  }));
}

// Solo la portada va en el JS inicial. Las demás pantallas se descargan al abrirlas (T8b:
// presupuesto y Lighthouse); Recharts, solo con Métricas. Hoy también: con sus gráficos dentro del
// JS inicial, la carga en móvil se alargaba (Lighthouse Hoy, VS-FRONT-6).
const TodayPage = page(() => import("@/pages/Today"), (m) => m.TodayPage);
const MetricsPage = page(() => import("@/pages/Metrics"), (m) => m.MetricsPage);
const AlertDetailPage = page(() => import("@/pages/AlertDetail"), (m) => m.AlertDetailPage);
// Gestión, solo en desarrollo (VS-NAV-1): en producción la condición es `false` y el bloque no se
// genera, así que el portal público no la lleva.
const AdminPage = import.meta.env.DEV ? page(() => import("@/pages/Admin"), (m) => m.AdminPage) : null;
const DocsPage = page(() => import("@/pages/Docs"), (m) => m.DocsPage);
const GuidesPage = page(() => import("@/pages/Guides"), (m) => m.GuidesPage);
const LivePage = page(() => import("@/pages/Live"), (m) => m.LivePage);
const TrendsPage = page(() => import("@/pages/Trends"), (m) => m.TrendsPage);
const AlertsPage = page(() => import("@/pages/Alerts"), (m) => m.AlertsPage);
const HowToPage = page(() => import("@/pages/HowTo"), (m) => m.HowToPage);
const ReferencePage = page(() => import("@/pages/Reference"), (m) => m.ReferencePage);

/**
 * Ruta antigua → la nueva, con la búsqueda y el ancla (un marcador a `/metricas?x#y` sigue sirviendo).
 * Si el destino lleva ancla (`/en-vivo#fuentes`), va detrás de la búsqueda; la de la petición manda.
 */
function Redirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  const [path, anchor] = to.split("#");
  return <Navigate replace to={`${path}${search}${hash || (anchor ? `#${anchor}` : "")}`} />;
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

/**
 * Las rutas de un idioma. Gestión solo existe en español (fuera del catálogo de textos) y solo en
 * desarrollo: fuera del portal público hasta que lea la API (VS-NAV-1).
 */
function routesFor(lang: Lang) {
  const P = pathsFor(lang);
  const screens: [string, ReactNode][] = [
    [P.today, <TodayPage />],
    [P.live, <LivePage />],
    [P.alerts, <AlertsPage />],
    [`${P.detail}/:id`, <AlertDetailPage />],
    [P.trends, <TrendsPage />],
    [P.transparency, <MetricsPage />],
    [P.howto, <HowToPage />],
    [P.docs, <DocsPage />],
    [P.guides, <GuidesPage />],
    [P.reference, <ReferencePage />],
    ...(lang === "es" && AdminPage ? ([[PATHS.admin, <AdminPage />]] as [string, ReactNode][]) : []),
  ];
  return [
    <Route key={`${lang}:home`} path={P.home} element={<HomePage />} />,
    ...screens.map(([path, el]) => <Route key={`${lang}:${path}`} path={path} element={<Page>{el}</Page>} />),
  ];
}

export function App() {
  const { pathname } = useLocation();
  const want = langOf(pathname);
  const lang = useLang();
  // El idioma sale de la ruta. Si cambia (selector o enlace), se carga y se vuelve a montar todo:
  // los textos de módulo (etiquetas, rótulos) se leen otra vez en el idioma nuevo.
  useEffect(() => {
    if (want !== lang) void setLang(want);
  }, [want, lang]);
  if (want !== lang) return <Loading />;
  return (
    <Fragment key={lang}>
      <Layout>
        {/* Ninguna excepción al pintar deja la pantalla en negro; cambiar de pantalla la vacía. */}
        <ErrorBoundary resetKey={pathname}>
          <Routes>
            {LANGS.flatMap(routesFor)}
            {Object.entries(REDIRECTS).map(([from, to]) => (
              <Route key={from} path={from} element={<Redirect to={to} />} />
            ))}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </ErrorBoundary>
      </Layout>
    </Fragment>
  );
}
