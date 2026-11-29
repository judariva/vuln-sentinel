/**
 * Comprobación de la firma de un documento del feed en el navegador (ADR-0008): JWS separado ES256
 * sobre los bytes exactos (RFC 7797, `b64: false`), como `src/vs/feed/sign.py`. Con WebCrypto, sin
 * dependencias.
 *
 * Ojo con lo que demuestra: la clave sale de `keys.json` del MISMO origen. Quien controle el origen
 * podría cambiar a la vez documento, firma y clave (`docs/feed/keys.md`). La comprobación fuerte es
 * fijar la huella de la clave fuera del origen; el portal lo dice al lado del resultado.
 */

export interface Jwk {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  kid?: string;
  alg?: string;
}

export type Verdict =
  | { ok: true; kid: string; alg: "ES256"; sha256: string }
  | { ok: false; reason: "format" | "key" | "signature" | "unsupported"; kid: string | null; sha256: string | null };

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const b = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function verifyDetached(doc: ArrayBuffer, jws: string, keys: readonly Jwk[]): Promise<Verdict> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, reason: "unsupported", kid: null, sha256: null };
  const sha256 = hex(await subtle.digest("SHA-256", doc));
  const parts = jws.trim().split(".");
  if (parts.length !== 3 || parts[1] !== "") return { ok: false, reason: "format", kid: null, sha256 };
  let header: { alg?: string; b64?: boolean; crit?: string[]; kid?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
  } catch {
    return { ok: false, reason: "format", kid: null, sha256 };
  }
  const kid = typeof header.kid === "string" ? header.kid : null;
  if (header.alg !== "ES256" || header.b64 !== false || !header.crit?.includes("b64")) return { ok: false, reason: "format", kid, sha256 };
  const jwk = keys.find((k) => k.kid === kid && k.kty === "EC" && k.crv === "P-256" && k.x && k.y);
  if (!jwk || !kid) return { ok: false, reason: "key", kid, sha256 };
  try {
    const key = await subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const head = new TextEncoder().encode(`${parts[0]}.`);
    const input = new Uint8Array(head.length + doc.byteLength);
    input.set(head, 0);
    input.set(new Uint8Array(doc), head.length);
    const sig = b64urlDecode(parts[2]);
    if (sig.length !== 64) return { ok: false, reason: "signature", kid, sha256 };
    const good = await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, input);
    return good ? { ok: true, kid, alg: "ES256", sha256 } : { ok: false, reason: "signature", kid, sha256 };
  } catch {
    return { ok: false, reason: "key", kid, sha256 };
  }
}
