import { Link, useLocation } from "react-router";
import { ExternalLink } from "@/components/ExternalLink";
import { cveRecordUrl, osvRecordUrl } from "@/lib/refs";
import { cveOf, PATHS } from "@/routes";

/**
 * 404 de página (VS-FRONT-IA-1, cambio 5): qué ha pasado y por dónde seguir. Si la dirección lleva
 * un ID de CVE, también se ofrece abrirla fuera (cve.org y OSV).
 */
export function NotFoundPage() {
  const { pathname } = useLocation();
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
        Página no encontrada
      </h1>
      <p className="max-w-[62ch]">Esta dirección no existe en el portal. Puede que el enlace esté mal o que la página haya cambiado de sitio.</p>
      <ul className="grid gap-1.5 text-sm">
        <li>
          <Link className="underline underline-offset-4" to={cve ? `${PATHS.alerts}?q=${encodeURIComponent(cve)}` : PATHS.alerts}>
            {cve ? `Buscar ${cve} en Alertas` : "Buscar una CVE en Alertas"}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={PATHS.today}>
            Volver a Hoy
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={PATHS.home}>
            Ir a Inicio
          </Link>
        </li>
        {cveUrl ? (
          <li>
            <ExternalLink href={cveUrl}>{`${cve} en cve.org (registro oficial)`}</ExternalLink>
          </li>
        ) : null}
        {osvUrl ? (
          <li>
            <ExternalLink href={osvUrl}>{`${cve} en OSV.dev`}</ExternalLink>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
