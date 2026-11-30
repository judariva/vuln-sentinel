import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Layout } from "@/components/Layout";
import { Loading } from "@/components/States";
import { HomePage } from "@/pages/Home";
import { NotFoundPage } from "@/pages/NotFound";
import { PATHS, REDIRECTS } from "@/routes";

// Solo la portada va en el JS inicial. Las demás pantallas se descargan al abrirlas (T8b:
// presupuesto y Lighthouse); Recharts, solo con Métricas. Hoy también: con sus gráficos dentro del
// JS inicial, la carga en móvil se alargaba (Lighthouse Hoy, VS-FRONT-6).
const TodayPage = lazy(() => import("@/pages/Today").then((m) => ({ default: m.TodayPage })));
const MetricsPage = lazy(() => import("@/pages/Metrics").then((m) => ({ default: m.MetricsPage })));
const AlertDetailPage = lazy(() => import("@/pages/AlertDetail").then((m) => ({ default: m.AlertDetailPage })));
const SourcesPage = lazy(() => import("@/pages/Sources").then((m) => ({ default: m.SourcesPage })));
const AdminPage = lazy(() => import("@/pages/Admin").then((m) => ({ default: m.AdminPage })));
const LivePage = lazy(() => import("@/pages/Live").then((m) => ({ default: m.LivePage })));
const TrendsPage = lazy(() => import("@/pages/Trends").then((m) => ({ default: m.TrendsPage })));
const AlertsPage = lazy(() => import("@/pages/Alerts").then((m) => ({ default: m.AlertsPage })));
const HowToPage = lazy(() => import("@/pages/HowTo").then((m) => ({ default: m.HowToPage })));

/** Ruta antigua → la nueva, con la búsqueda y el ancla (un marcador a `/metricas?x#y` sigue sirviendo). */
function Redirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate replace to={`${to}${search}${hash}`} />;
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

export function App() {
  const { pathname } = useLocation();
  return (
    <Layout>
      {/* Ninguna excepción al pintar deja la pantalla en negro; cambiar de pantalla la vacía. */}
      <ErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path={PATHS.home} element={<HomePage />} />
          <Route
            path={PATHS.today}
            element={
              <Page>
                <TodayPage />
              </Page>
            }
          />
          <Route
            path={PATHS.live}
            element={
              <Page>
                <LivePage />
              </Page>
            }
          />
          <Route
            path={PATHS.alerts}
            element={
              <Page>
                <AlertsPage />
              </Page>
            }
          />
          <Route
            path={`${PATHS.detail}/:id`}
            element={
              <Page>
                <AlertDetailPage />
              </Page>
            }
          />
          <Route
            path={PATHS.trends}
            element={
              <Page>
                <TrendsPage />
              </Page>
            }
          />
          <Route
            path={PATHS.transparency}
            element={
              <Page>
                <MetricsPage />
              </Page>
            }
          />
          <Route
            path={PATHS.howto}
            element={
              <Page>
                <HowToPage />
              </Page>
            }
          />
          {Object.entries(REDIRECTS).map(([from, to]) => (
            <Route key={from} path={from} element={<Redirect to={to} />} />
          ))}
          <Route
            path={PATHS.sources}
            element={
              <Page>
                <SourcesPage />
              </Page>
            }
          />
          <Route
            path={PATHS.admin}
            element={
              <Page>
                <AdminPage />
              </Page>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </ErrorBoundary>
    </Layout>
  );
}
