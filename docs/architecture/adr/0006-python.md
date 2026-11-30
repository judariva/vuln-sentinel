---
adr: "0006"
titulo: Python para núcleo y API (3.15 desde el 2026-11-30)
estado: aceptado
fecha: 2026-11-25
afecta: [CMP-002, CMP-003, CMP-004, CMP-005, CMP-006]
sustituye: null
---

## Contexto

Hay que comparar rangos de versión de muchos ecosistemas y generar OSV.

## Decisión

Python 3.13, `uv`, FastAPI, Alembic. `univers` y `packageurl-python` para versiones y purl.

## Alternativas descartadas

- TypeScript: menos bibliotecas maduras de rangos de versión multi-ecosistema.

## Consecuencias

Un solo lenguaje en el núcleo. El front va aparte, en React (ADR-0005). Decisión de Juan (P-12),
2026-11-25.

## Evidencia

Pendiente de confirmar en F1a las versiones de `univers` y `packageurl-python`.

## Enmienda 2026-11-30: Python 3.15 (VS-DEPS-1)

Se pasa de 3.13 a **3.15** en todas partes a la vez: `requires-python = ">=3.15,<3.16"`,
`.python-version`, `uv.lock` (hashes de las wheels cp315), ruff con `target-version = "py315"`, la
imagen `python:3.15-slim-bookworm` por digest en los dos Dockerfile y la CI.

- **Por qué a la vez:** la imagen instala con `pip --require-hashes` desde `uv.lock`. Con el lock en
  3.13, la imagen 3.15 no se construye (PR de Dependabot #18): no hay hashes de cp315.
- **Comprobado antes:** todas las dependencias nativas publican wheels cp315 en PyPI, y sin hashes el
  código importa en 3.15 y pasan los tests.
- **Cómo no se repite:** el job `image` de la CI construye la imagen en los PR que tocan las bases o
  las dependencias (`docs/ci/pipeline.md`).
