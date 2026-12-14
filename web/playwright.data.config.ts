import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

// Datos correctos (VS-DATA-2, CA-8): cada cifra corregida del portal es la que da la API. Su propio
// servidor con el fixture de VOLUMEN y el documento del día (`--volume 240 --flow`), en otro puerto
// para no chocar con la prueba de humo, que sigue sin `--flow` (comprueba «En vivo sin documento»).
const PORT = Number(process.env.VS_DATA_PORT ?? 8790);
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  ...base,
  testMatch: "datos.spec.ts",
  testIgnore: [],
  use: { ...base.use, baseURL: BASE },
  webServer: {
    command: `uv run python -m tests.portal_fixture --port ${PORT} --static web/dist --volume 240 --flow`,
    cwd: "..",
    url: `${BASE}/v1/feed/alerts/latest.json`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
