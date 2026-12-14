import { Link } from "react-router";
import { PagePurpose } from "@/components/PagePurpose";
import { config } from "@/config";
import { t } from "@/i18n";
import { paths } from "@/routes";

/**
 * Documentación (VS-NAV-1). Página mínima y honesta mientras no existen el tutorial ni `/docs/guias`
 * (brief 5 de VS-PAGES-1): dice qué falta y enlaza solo a lo que ya existe, incluida la referencia
 * de la API (`/docs/referencia`, VS-DOCREF-1). No inventa contenido.
 */
export function DocsPage() {
  const P = paths();
  const link = "underline underline-offset-4";
  return (
    <article aria-labelledby="docs-titulo" className="space-y-6 pb-8" data-testid="docs">
      <header className="space-y-2">
        <h1 id="docs-titulo" className="vs-h1">
          {t("nav.docs")}
        </h1>
        <PagePurpose k="purpose.docs" />
        <p className="vs-lead max-w-[62ch]">{t("docs.lead")}</p>
      </header>
      <p role="note" className="max-w-[62ch] rounded-lg border border-dashed px-3 py-2 text-sm" data-testid="docs-status">
        {t("docs.status")}
      </p>
      <section aria-labelledby="docs-ya" className="space-y-2">
        <h2 id="docs-ya" className="text-xl font-semibold tracking-tight">
          {t("docs.now.title")}
        </h2>
        <ul className="grid gap-1.5 text-sm">
          <li>
            <Link className={link} to={P.reference}>
              {t("docs.now.reference")}
            </Link>
          </li>
          <li>
            <Link className={link} to={`${P.howto}#usar-el-feed`}>
              {t("docs.now.feed")}
            </Link>
          </li>
          <li>
            <Link className={link} to={`${P.howto}#firma`}>
              {t("docs.now.sign")}
            </Link>
          </li>
          <li>
            <a className={link} href={`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`}>
              {t("foot.keys")}
            </a>
          </li>
          {config.repoUrl ? (
            <li>
              <a className={link} href={config.repoUrl}>
                {t("foot.code")}
              </a>
            </li>
          ) : null}
        </ul>
      </section>
    </article>
  );
}
