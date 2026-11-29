import { describe, expect, it } from "vitest";
import { verifyDetached, type Jwk } from "@/lib/verify";

/**
 * Firma del documento del día comprobada en el navegador (portada, bloque «Firma»): JWS separado
 * ES256 sobre los bytes exactos (RFC 7797), como `src/vs/feed/sign.py`. Se firma aquí con una clave
 * de usar y tirar.
 */

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function signed(doc: string, kid = "test-1") {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as Jwk;
  const head = b64url(new TextEncoder().encode(JSON.stringify({ alg: "ES256", b64: false, crit: ["b64"], kid })));
  const bytes = new TextEncoder().encode(doc);
  const input = new Uint8Array([...new TextEncoder().encode(`${head}.`), ...bytes]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, input));
  return { jws: `${head}..${b64url(sig)}`, key: { ...pub, kid }, bytes };
}

describe("firma del documento del día", () => {
  it("válida con su clave, y da el sha256 de los bytes exactos", async () => {
    const { jws, key, bytes } = await signed('{"kind":"today-flow"}');
    const v = await verifyDetached(bytes.buffer as ArrayBuffer, jws, [key]);
    expect(v).toMatchObject({ ok: true, kid: "test-1", alg: "ES256" });
    expect(v.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("un byte cambiado en el documento: no cuadra", async () => {
    const { jws, key } = await signed('{"kind":"today-flow"}');
    const other = new TextEncoder().encode('{"kind":"today-flaw"}');
    expect(await verifyDetached(other.buffer as ArrayBuffer, jws, [key])).toMatchObject({ ok: false, reason: "signature" });
  });

  it("sin la clave de su `kid`, o con una cabecera que no es ES256 separado: no se da por buena", async () => {
    const { jws, key, bytes } = await signed("{}");
    expect(await verifyDetached(bytes.buffer as ArrayBuffer, jws, [{ ...key, kid: "otra" }])).toMatchObject({ ok: false, reason: "key" });
    const flat = jws.replace("..", ".e30.");
    expect(await verifyDetached(bytes.buffer as ArrayBuffer, flat, [key])).toMatchObject({ ok: false, reason: "format" });
    const none = `${b64url(new TextEncoder().encode('{"alg":"none"}'))}..`;
    expect(await verifyDetached(bytes.buffer as ArrayBuffer, none, [key])).toMatchObject({ ok: false, reason: "format" });
  });
});
