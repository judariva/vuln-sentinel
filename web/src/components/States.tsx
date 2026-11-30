import { AlertTriangle, RotateCw } from "lucide-react";
import { ApiError, type ApiErrorKind } from "@/api/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t, type PlainKey } from "@/i18n";

export function Loading({ label }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label ?? t("state.loading")}</span>
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

/** Qué pasó y qué puede hacer la persona, por tipo de fallo. Sin jerga ni mensajes del navegador. */
const COPY: Record<ApiErrorKind, { title: PlainKey; body: PlainKey; reload?: boolean }> = {
  network: { title: "error.network.title", body: "error.network.body" },
  session: { title: "error.session.title", body: "error.session.body", reload: true },
  server: { title: "error.server.title", body: "error.server.body" },
  notfound: { title: "error.notFound.title", body: "error.notFound.body" },
  shape: { title: "error.shape.title", body: "error.shape.body", reload: true },
  http: { title: "error.rejected.title", body: "error.rejected.body" },
};

/**
 * Fail-closed también en el portal: si la API falla, se dice qué pasó y se ofrece reintentar;
 * nunca «sin novedades». El detalle técnico queda en `title` del texto, para quien lo necesite.
 */
export function LoadError({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const kind: ApiErrorKind = error instanceof ApiError ? error.kind : "network";
  const copy = COPY[kind];
  return (
    <Alert variant="destructive" role="alert">
      <AlertTriangle aria-hidden="true" />
      <AlertTitle>{t(copy.title)}</AlertTitle>
      <AlertDescription>
        <p title={error.message}>{t(copy.body)}</p>
        <p className="text-foreground">{t("state.unknownAlerts")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {copy.reload ? (
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
              <RotateCw aria-hidden="true" />
              {t("state.reload")}
            </Button>
          ) : onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              {t("state.retry")}
            </Button>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}
