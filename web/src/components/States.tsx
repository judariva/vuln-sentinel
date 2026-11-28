import { AlertTriangle, RotateCw } from "lucide-react";
import { ApiError, type ApiErrorKind } from "@/api/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function Loading({ label = "Cargando…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

/** Qué pasó y qué puede hacer la persona, por tipo de fallo. Sin jerga ni mensajes del navegador. */
const COPY: Record<ApiErrorKind, { title: string; body: string; reload?: boolean }> = {
  network: {
    title: "No hay conexión con la API",
    body: "El portal no recibió respuesta. Comprueba tu conexión y vuelve a intentarlo en unos minutos.",
  },
  session: {
    title: "Tu sesión ha caducado",
    body: "La API respondió con una página de inicio de sesión en vez de datos. Recarga la página para volver a entrar.",
    reload: true,
  },
  server: {
    title: "La API está fallando",
    body: "La API respondió con un error interno. Suele resolverse solo: vuelve a intentarlo en unos minutos.",
  },
  notfound: {
    title: "No existe",
    body: "La API no tiene ese documento. Si llegaste por un enlace, revísalo.",
  },
  shape: {
    title: "La API devolvió datos que el portal no entiende",
    body: "La respuesta no tiene la forma esperada, así que no se muestra a medias. Recarga la página: puede haber una versión nueva del portal.",
    reload: true,
  },
  http: {
    title: "La API rechazó la petición",
    body: "Vuelve a intentarlo. Si se repite, recarga la página.",
  },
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
      <AlertTitle>{copy.title}</AlertTitle>
      <AlertDescription>
        <p title={error.message}>{copy.body}</p>
        <p className="text-foreground">Mientras tanto, el estado de las alertas es desconocido: no significa que no las haya.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {copy.reload ? (
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
              <RotateCw aria-hidden="true" />
              Recargar la página
            </Button>
          ) : onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              Reintentar
            </Button>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}
