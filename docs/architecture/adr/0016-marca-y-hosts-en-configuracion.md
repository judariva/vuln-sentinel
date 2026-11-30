---
adr: "0016"
titulo: Hosts, nombre y marca en configuración
estado: aceptado
fecha: 2026-11-25
afecta: [CMP-001, CMP-002, CMP-005, CMP-011]
sustituye: null
---

## Contexto

Al principio el producto vive en `vuln.` y `api.vuln.` de la zona actual (P-3). Si funciona, puede
migrar a una marca propia, con dominio propio, sostenida con donaciones (ADR-0021). Esa migración
no debe exigir tocar código.

## Decisión

Nada de lo que depende de la marca se escribe en el código:
- hosts públicos (front, API, feed);
- nombre del producto y textos de marca;
- emisor del feed y `kid` de la clave (el `kid`, desde VS-BRAND-1, sale de la clave; ver abajo);
- URL base de las alertas y de `/.well-known/`;
- plantillas de posts.

Todo sale de configuración:
- `config/brand.example.yaml` en el repo, con valores ficticios;
- los valores reales, en variables del pipeline (regla 8);
- en el front, como variables de build de Vite (`VITE_*`) inyectadas en el despliegue.

Los identificadores del contrato **no** dependen de la marca: los IDs de alerta (`VS-CVE-…`) y el
prefijo `vuln_sentinel` de la extensión OSV son estables y no cambian si cambia el nombre comercial.

## Alternativas descartadas

- Hosts escritos en el código y en los tests: la migración sería un cambio de código y un riesgo de
  romper el contrato.

## Consecuencias

- Migrar consiste en: DNS y Tunnel nuevos, variables nuevas, redirección 301 de los hosts antiguos
  durante el periodo de convivencia y aviso en el feed (`/.well-known/` publica los dos emisores).
- Un test falla si aparece un host de la zona real en el código o en los fixtures.

## Enmienda VS-BRAND-1 (2026-11-30)

Producción arrancó sin `VS_BRAND` y cargó la marca de ejemplo: emisor `*.example.org` y `kid`
`example-2026-01` sobre la clave real. Cambia:

- **Marca real en la imagen, no en git.** El build (`images.yml`) genera `config/brand.yaml` con
  `python -m vs.feed.brand` desde el origen del pipeline (`VS_FEED_BASE_URL`). Está en `.gitignore`.
- **Sin vuelta al ejemplo en producción** (Azure, `IDENTITY_ENDPOINT`): la API y los jobs paran al
  arrancar sin `VS_BRAND`, con `brand.example.yaml` o con un emisor en un dominio reservado
  (RFC 2606). Fuera de producción, por defecto `brand.yaml` si existe y si no la de ejemplo.
- **`VS_BRAND` explícita** en el módulo Terraform para la API y todos los jobs (`brand_file`).
- **El `kid` ya no es configuración**: es la huella RFC 7638 de la clave, calculada en tiempo de
  ejecución. Los `kid` anteriores de la misma clave van en `feed.legacy_key_ids` y el JWKS los
  publica como alias. Detalle y efecto para el consumidor: `docs/feed/keys.md`.

## Evidencia

Decisión de Juan (P-3), 2026-11-25. Enmienda: brief VS-BRAND-1, aprobado por Juan el 2026-11-30.
