import { LockKeyhole } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { t } from "@/i18n";

/**
 * Aviso visible de las pantallas restringidas (PLAN.md §10). En producción van detrás de
 * Cloudflare Access; en la v1 del portal muestran datos de ejemplo, no de la API.
 */
export function AccessNotice() {
  return (
    <Alert data-testid="access-notice" className="border-restricted bg-restricted text-restricted-foreground">
      <LockKeyhole aria-hidden="true" />
      <AlertTitle>{t("access.title")}</AlertTitle>
      <AlertDescription className="text-restricted-foreground">{t("access.body")}</AlertDescription>
    </Alert>
  );
}
