import { Link } from "react-router";
import { t } from "@/i18n";
import "@/i18n/shared";
import { rt } from "@/i18n/rich";
import type { SignatureCheck } from "@/lib/signed";
import { paths } from "@/routes";

/**
 * Lo que dice la firma del documento de la página (V9, VS-FRONT-IA-2): comprobada aquí, no cuadra o
 * sin comprobar. Forma y texto, nunca solo color. Una firma que no cuadra se dice arriba y alto.
 */
export function SignatureNote({ check, what }: { check: SignatureCheck | null | undefined; what: string }) {
  const how = () => (
    <Link className="underline underline-offset-4" to={`${paths().guides}#firma`}>
      {t("signature.how")}
    </Link>
  );
  if (!check) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict="pending">
        <span aria-hidden="true">· </span>
        {t("signature.pending", { what })}
      </p>
    );
  }
  if (check.ok) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict="ok">
        <span aria-hidden="true">✓ </span>
        {rt("signature.valid", { mono: (c) => <span className="font-mono">{c}</span>, how }, { what, kid: check.kid })}
      </p>
    );
  }
  if (check.reason === "signature") {
    return (
      <p role="alert" className="text-sm font-semibold text-destructive" data-testid="signature-note" data-verdict="signature">
        <span aria-hidden="true">! </span>
        {t("signature.invalid", { what })}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground" data-testid="signature-note" data-verdict={check.reason}>
      <span aria-hidden="true">· </span>
      {rt("signature.unchecked", { how }, { what })}
    </p>
  );
}
