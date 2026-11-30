import { ALERT_ID_RE, ApiError, getJson, getJsonBytes, isAlertsLatest, isVulnRecord } from "@/api/client";
import { config } from "@/config";
import { verifyDetached, type Jwk, type Verdict } from "@/lib/verify";

/**
 * V9, la firma comprobada en el navegador (VS-FRONT-IA-2, punto 14), en cada página que carga un
 * documento firmado: el JWS separado (`<ruta>.jws`) se comprueba sobre los MISMOS bytes que se pintan.
 *
 * `null`: no hay firma que comprobar (la API no la sirve en esa ruta o no se pudo leer). Nunca se
 * dice «firma válida» sin haberla comprobado.
 */

export type SignatureCheck = Verdict | { ok: false; reason: "unavailable"; kid: null; sha256: null };

export const KEYS_PATH = "/.well-known/vuln-sentinel/keys.json";

const isJwks = (d: unknown): d is { keys: Jwk[] } =>
  typeof d === "object" && d !== null && Array.isArray((d as { keys?: unknown }).keys) && (d as { keys: unknown[] }).keys.every((k) => typeof k === "object" && k !== null);

export function loadKeys(signal?: AbortSignal) {
  return getJson(KEYS_PATH, signal, undefined, isJwks);
}

const UNAVAILABLE: SignatureCheck = { ok: false, reason: "unavailable", kid: null, sha256: null };

/** Comprueba `bytes` con la firma de `path` y las claves publicadas. No lanza: un fallo es un veredicto. */
export async function checkSignature(path: string, bytes: ArrayBuffer, signal?: AbortSignal): Promise<SignatureCheck> {
  try {
    const [jwsResp, keys] = await Promise.all([fetch(`${config.apiBaseUrl}${path}.jws`, { credentials: "same-origin", signal }), loadKeys(signal)]);
    if (!jwsResp.ok) return UNAVAILABLE;
    return await verifyDetached(bytes, await jwsResp.text(), keys.keys);
  } catch (err) {
    if (signal?.aborted) throw err;
    return UNAVAILABLE;
  }
}

export function getAlertsLatestSigned(signal: AbortSignal) {
  return getSigned("/v1/feed/alerts/latest.json", signal, isAlertsLatest);
}

export function getVulnSigned(id: string, signal: AbortSignal) {
  if (!ALERT_ID_RE.test(id)) return Promise.reject(new ApiError(404, `Identificador no válido: ${id}`));
  return getSigned(`/v1/vulns/${encodeURIComponent(id)}.json`, signal, isVulnRecord);
}

/** Un documento firmado: lo que se pinta y el veredicto de su firma, de los mismos bytes. */
export async function getSigned<T>(path: string, signal: AbortSignal, guard?: (d: unknown) => d is T): Promise<{ doc: T; signature: SignatureCheck }> {
  const { doc, bytes } = await getJsonBytes(path, signal, undefined, guard);
  return { doc, signature: await checkSignature(path, bytes, signal) };
}
