import { Link, useLocation } from "react-router";
import { ExternalLink } from "@/components/ExternalLink";
import { t } from "@/i18n";
import { cveRecordUrl, osvRecordUrl } from "@/lib/refs";
import { cveOf, paths } from "@/routes";

/**
 * 404 de página (VS-FRONT-IA-1, cambio 5): qué ha pasado y por dónde seguir. Si la dirección lleva
 * un ID de CVE, también se ofrece abrirla fuera (cve.org y OSV).
 */
export function NotFoundPage() {
  const { pathname } = useLocation();
  const P = paths();
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    /* se queda como venía */
  }
  const cve = cveOf(path);
  const cveUrl = cve ? cveRecordUrl(cve) : null;
  const osvUrl = cve ? osvRecordUrl(cve) : null;
  return (
    <section aria-labelledby="nf-titulo" className="space-y-4" data-testid="not-found">
      <h1 id="nf-titulo" className="text-2xl font-semibold">
        {t("notFound.title")}
      </h1>
      <p className="max-w-[62ch]">{t("notFound.body")}</p>
      <ul className="grid gap-1.5 text-sm">
        <li>
          <Link className="underline underline-offset-4" to={cve ? `${P.alerts}?q=${encodeURIComponent(cve)}` : P.alerts}>
            {cve ? t("notFound.search", { cve }) : t("notFound.searchAny")}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={P.today}>
            {t("notFound.back")}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={P.home}>
            {t("notFound.home")}
          </Link>
        </li>
        {cve && cveUrl ? (
          <li>
            <ExternalLink href={cveUrl}>{t("notFound.cveOrg", { cve })}</ExternalLink>
          </li>
        ) : null}
        {cve && osvUrl ? (
          <li>
            <ExternalLink href={osvUrl}>{t("notFound.osv", { cve })}</ExternalLink>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
