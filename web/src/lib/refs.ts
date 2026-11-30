/**
 * Referencias públicas de terceros a las que enlaza el portal (VS-FRONT-IA-1, cambio 5): el registro
 * oficial de la CVE y su ficha en OSV.
 *
 * Es la ÚNICA excepción a «ninguna URL escrita a mano» (ADR-0016). Esa regla protege los hosts, el
 * nombre y la marca del despliegue, que van en configuración. Estas dos no son del despliegue: son
 * las direcciones públicas y estables de dos catálogos de vulnerabilidades, iguales para todos. Un
 * test comprueba que aquí no entra ningún otro host (`test/units.test.tsx`).
 */

const CVE_RECORD = "https://www.cve.org/CVERecord?id=";
const OSV_RECORD = "https://osv.dev/vulnerability/";

/** Solo IDs de CVE bien formados: lo que se pega en la URL nunca es texto libre. */
const CVE_RE = /^CVE-\d{4}-\d{4,}$/;

export function cveRecordUrl(cve: string): string | null {
  return CVE_RE.test(cve) ? `${CVE_RECORD}${cve}` : null;
}

export function osvRecordUrl(cve: string): string | null {
  return CVE_RE.test(cve) ? `${OSV_RECORD}${cve}` : null;
}

/** Hosts permitidos en este fichero (lo comprueba el test). */
export const REFERENCE_HOSTS = ["www.cve.org", "osv.dev"] as const;
