import { Link } from "react-router";
import type { SignatureCheck } from "@/lib/signed";
import { PATHS } from "@/routes";

/**
 * Lo que dice la firma del documento de la página (V9, VS-FRONT-IA-2): comprobada aquí, no cuadra o
 * sin comprobar. Forma y texto, nunca solo color. Una firma que no cuadra se dice arriba y alto.
 */
export function SignatureNote({ check, what }: { check: SignatureCheck | null | undefined; what: string }) {
  const how = (
    <Link className="underline underline-offset-4" to={`${PATHS.howto}#firma`}>
      cómo comprobarla tú
    </Link>
  );
  if (!check) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict="pending">
        <span aria-hidden="true">· </span>Comprobando la firma de {what}…
      </p>
    );
  }
  if (check.ok) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict="ok">
        <span aria-hidden="true">✓ </span>Firma de {what} válida. Se ha comprobado en tu navegador con los datos que ves (clave <span className="font-mono">{check.kid}</span>). La
        clave sale de este mismo sitio: {how}.
      </p>
    );
  }
  if (check.reason === "signature") {
    return (
      <p role="alert" className="text-sm font-semibold text-destructive" data-testid="signature-note" data-verdict="signature">
        <span aria-hidden="true">! </span>La firma de {what} no es válida para los datos que ves. No te fíes de esta copia.
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict={check.reason}>
      <span aria-hidden="true">· </span>Firma de {what} sin comprobar. No sabemos si esta copia coincide con la publicada ({how}).
    </p>
  );
}
