#!/usr/bin/env bash
# Qué jobs de ci.yml hacen falta según los ficheros cambiados (VS-CI-1). Escribe en $GITHUB_OUTPUT
# (o en la salida estándar, para probarlo en local):
#   terraform, web, lighthouse   true | false
#   image                        true | false (build y prueba de humo de la imagen, sin publicar)
#   lh_runs, lh_confirm          pasadas de Lighthouse y de confirmación
#   lh_timeout                   minutos por pantalla
#   lh_fail_fast, lh_forced      1 | 0 (VS_PERF_FAIL_FAST y VS_PERF_FORCED)
#
# Reglas (la tabla completa está en docs/ci/pipeline.md):
# - En un PR solo se mira lo que cambia el PR: el commit de fusión que prepara GitHub contra su
#   primer padre (la base). Si no se puede calcular, se ejecuta todo: ante la duda, más control.
# - En main, en la cola de fusión, cada noche y a mano, se ejecuta todo.
# - Los jobs test, workflows y secretos no se filtran: corren siempre (los tests de Python leen
#   docs/, web/ y .github/).
#
# Uso: ci-changes.sh EVENTO   (EVENTO = github.event_name)
set -euo pipefail

event="${1:?evento}"
out="${GITHUB_OUTPUT:-/dev/stdout}"

terraform=false
web=false
lighthouse=false
image=false

all() {
  terraform=true
  web=true
  lighthouse=true
  image=true
}

if [[ "$event" == "pull_request" ]]; then
  if files="$(git diff --name-only HEAD^1 HEAD)"; then
    while IFS= read -r f; do
      [[ -z "$f" ]] && continue
      # Imagen: lo que cambia sus bases o sus dependencias. Va aparte porque una ruta puede activar
      # varios jobs (uv.lock activa también web y lighthouse). `schema/` entra en el build del portal
      # de la imagen (`COPY schema /schema`, VS-DOCREF-1): un cambio solo de esquema la construye.
      case "$f" in
        Dockerfile | infra/compose/* | uv.lock | pyproject.toml | web/package.json | web/package-lock.json | schema/*) image=true ;;
      esac
      case "$f" in
        # La propia CI: cualquier cambio ejecuta todo.
        .github/workflows/ci.yml | .github/scripts/*) all ;;
        infra/terraform/*) terraform=true ;;
        # Portal y presupuestos/Lighthouse.
        web/*) web=true; lighthouse=true ;;
        # El build del portal genera la referencia de la API desde schema/ (VS-DOCREF-1).
        schema/*) web=true; lighthouse=true ;;
        # La API con fixtures que sirve el portal en las pruebas de humo y en Lighthouse.
        src/vs/api/* | tests/portal_fixture.py | pyproject.toml | uv.lock) web=true; lighthouse=true ;;
        # El resto del backend alimenta los fixtures del portal (feed, flujo del día, métricas):
        # pruebas de humo y axe, sí; Lighthouse lo vuelve a medir main con la mediana de 3.
        src/* | tests/* | config/*) web=true ;;
      esac
    done <<< "$files"
  else
    echo "::warning::No se pudo calcular el diff del PR: se ejecuta todo"
    all
  fi
else
  all
fi

# PR y cola: 1 pasada (3 si no llega), para en el primer fallo y sin la medida forzada de Hoy (solo
# dato). main, noche y a mano: mediana de 3, todo medido.
case "$event" in
  pull_request | merge_group)
    lh_runs=1
    lh_confirm=3
    lh_timeout=10
    lh_fail_fast=1
    lh_forced=0
    ;;
  *)
    lh_runs=3
    lh_confirm=3
    lh_timeout=20
    lh_fail_fast=0
    lh_forced=1
    ;;
esac

{
  echo "terraform=${terraform}"
  echo "web=${web}"
  echo "lighthouse=${lighthouse}"
  echo "image=${image}"
  echo "lh_runs=${lh_runs}"
  echo "lh_confirm=${lh_confirm}"
  echo "lh_timeout=${lh_timeout}"
  echo "lh_fail_fast=${lh_fail_fast}"
  echo "lh_forced=${lh_forced}"
} >> "$out"
