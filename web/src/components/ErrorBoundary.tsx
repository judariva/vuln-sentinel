import { AlertTriangle, RotateCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * Marca en sessionStorage con la hora de la última recarga automática por un bloque que no cargaba.
 * Solo se recarga sola si la anterior fue hace más de `RELOAD_WINDOW_MS`: nunca en bucle.
 */
const RELOADED_KEY = "vs-chunk-reload";
const RELOAD_WINDOW_MS = 60_000;

/**
 * Error al descargar un bloque de JS de una pantalla. Suele pasar tras un despliegue: la página
 * abierta pide bloques con hashes que ya no existen. Los mensajes cambian por navegador.
 */
export function isChunkError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk/i.test(
    msg,
  );
}

function session(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

interface Props {
  children: ReactNode;
  /** Cambiarla (p. ej. la ruta) vacía el error: navegar a otra pantalla vuelve a intentarlo. */
  resetKey?: string;
  /** Para pruebas: cómo se recarga la página. */
  reload?: () => void;
}

interface State {
  error: Error | null;
  key?: string;
}

/**
 * Ninguna excepción al pintar deja la pantalla en negro: se muestra qué pasó y cómo seguir, con la
 * cabecera y la navegación intactas. Si falla un bloque de JS, se recarga una vez sola (versión nueva).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey };
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Error al pintar la pantalla", error, info.componentStack);
    if (!isChunkError(error)) return;
    const store = session();
    if (!store) return; // sin almacenamiento no se puede evitar un bucle: recarga la persona
    const last = Number(store.getItem(RELOADED_KEY) ?? 0);
    const now = Date.now();
    if (now - last > RELOAD_WINDOW_MS) {
      store.setItem(RELOADED_KEY, String(now));
      this.reload();
    }
  }

  private reload() {
    (this.props.reload ?? (() => window.location.reload()))();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    return (
      <Alert variant="destructive" role="alert">
        <AlertTriangle aria-hidden="true" />
        <AlertTitle>{chunk ? "Hay una versión nueva del portal" : "Esta pantalla no se pudo mostrar"}</AlertTitle>
        <AlertDescription>
          <p title={error.message}>
            {chunk
              ? "Falta una parte de la versión que tienes abierta. Recarga la página para usar la nueva."
              : "Algo falló al pintarla. Recarga la página; si se repite, vuelve más tarde."}
          </p>
          <p className="text-foreground">El estado de las alertas es desconocido: no significa que no las haya.</p>
          <div className="mt-2">
            <Button size="sm" variant="outline" onClick={() => this.reload()}>
              <RotateCw aria-hidden="true" />
              Recargar la página
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }
}
