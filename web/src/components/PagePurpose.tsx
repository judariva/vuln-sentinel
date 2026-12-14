import { t } from "@/i18n";
import { cn } from "@/lib/utils";

/** Páginas del mapa con pregunta propia (`docs/producto/00-propuesta-portal.md` §5). */
export type PurposeKey =
  | "purpose.home"
  | "purpose.howto"
  | "purpose.live"
  | "purpose.transparency"
  | "purpose.today"
  | "purpose.alerts"
  | "purpose.detail"
  | "purpose.trends"
  | "purpose.docs";

/**
 * La pregunta que responde la página, justo bajo el H1 (VS-NAV-1; regla de pirámide invertida del
 * §7 del mapa). Solo la frase: el rediseño de cada página es de los briefs 7 a 13.
 */
export function PagePurpose({ k, className }: { k: PurposeKey; className?: string }) {
  return (
    <p data-testid="page-purpose" className={cn("text-base font-medium text-foreground", className)}>
      {t(k)}
    </p>
  );
}
