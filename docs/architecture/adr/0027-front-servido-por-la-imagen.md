---
adr: "0027"
titulo: El front lo sirve la propia imagen, en el mismo origen que la API
estado: aceptado
fecha: 2026-11-28
afecta: [CMP-001, CMP-002]
sustituye: "0005 (en parte: dónde se sirve el front; React con Vite sigue igual)"
---

## Contexto

ADR-0005 (P-12) servía el front con Cloudflare Workers static assets. Desde v0.1.4 (PR #11) el
portal ya se construye en la etapa `web` del `Dockerfile` y la API lo sirve en el mismo origen
(`VS_WEB_DIST`, `src/vs/api/serve.py`, `mount_portal`). Desde v0.1.6 (PR #19) el portal llama a la
API con `credentials: same-origin`, para que funcione detrás del acceso autenticado del despliegue.

En todo manda la plataforma (decisión de Juan del 2026-11-28, P-18): el despliegue lo hace la
plataforma por digest (ADR-0025) y no hay token de API de Cloudflare para el pipeline de este repo
(G-10). Publicar un Worker desde aquí ya no es posible tal como estaba pensado.

## Decisión

El front vive donde vive: **lo sirve la propia imagen de la API, en el mismo origen** (decisión de
Juan del 2026-11-28, P-17). Sustituye a ADR-0005 en el punto de dónde se sirve. El resto de ADR-0005
y ADR-0023 (React, Vite, shadcn/ui; hosts y marca en configuración, ADR-0016) sigue en vigor.

## Alternativas descartadas

- Workers static assets (ADR-0005): necesita un token de Cloudflare en el pipeline (G-10), que la
  plataforma no provee.
- Un origen propio para el front: otra pieza que desplegar y otra política de CORS, sin ganancia.

## Consecuencias

- Un solo digest lleva la API y el portal: se despliegan y se revierten juntos.
- Mismo origen: sin CORS y sin `VITE_API_BASE_URL` en producción. La sesión del acceso
  autenticado vale para el portal y para la API.
- Las peticiones del portal llegan a la API. Con escala 0–1 y estáticos pequeños, el coste es
  despreciable (§14); se vigila con las métricas de la API.
- G-12 (plan de Workers) deja de aplicar.
- Si el portal pasa a público (diferido, P-16), se revisa la caché de los estáticos en el borde.
- Prueba: `tests/test_infra.py` comprueba que la imagen final copia `web/dist` de la etapa `web`.

## Evidencia

- `Dockerfile` (etapa `web` y `VS_WEB_DIST`), `src/vs/api/serve.py` (`mount_portal`), 2026-11-28.
- Releases v0.1.4 (2026-11-27) y v0.1.6 (2026-11-28) en GitHub.
