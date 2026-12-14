import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

// Datos correctos (VS-DATA-2, CA-8): cada cifra corregida del portal es la que da la API. Su propio
// servidor con el fixture de VOLUMEN y el documento del día (`--volume 240 --flow`), en otro puerto
// para no chocar con la prueba de humo, que sigue sin `--flow` (comprueba «En vivo sin documento»).
// La referencia de la API (VS-DOCREF-1 y 2) necesita además un montaje sin documento del día (404
// del día), uno como la API en Azure (sin clave, con lo que guardó publish: 503 de la cabeza del
// índice) y uno sin ninguna firma guardada (503 de las demás firmas y del JWKS).
const PORT = Number(process.env.VS_DATA_PORT ?? 8790);
const BASE = `http://127.0.0.1:${PORT}`;

const server = (port: number, flags: string) => ({
  command: `uv run python -m tests.portal_fixture --port ${port} --static web/dist ${flags}`,
  cwd: "..",
  url: `http://127.0.0.1:${port}/v1/feed/alerts/latest.json`,
  reuseExistingServer: false,
  timeout: 120_000,
  stdout: "ignore" as const,
  stderr: "pipe" as const,
});

export default defineConfig({
  ...base,
  testMatch: ["datos.spec.ts", "referencia.spec.ts"],
  testIgnore: [],
  use: { ...base.use, baseURL: BASE },
  webServer: [
    server(PORT, "--volume 240 --flow"),
    server(Number(process.env.VS_REF_NODOC_PORT ?? 8791), ""),
    server(Number(process.env.VS_REF_NOKEY_PORT ?? 8792), "--flow --unsigned"),
    server(Number(process.env.VS_REF_NOSIG_PORT ?? 8793), "--flow --no-signatures"),
    // VS-DATA-3B: una CVE con nivel retirada y el documento del día 1.2.0 que la marca.
    server(Number(process.env.VS_DATA_WITHDRAWN_PORT ?? 8794), "--volume 240 --flow --withdrawn"),
  ],
});
