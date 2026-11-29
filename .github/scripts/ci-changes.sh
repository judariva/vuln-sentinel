#!/usr/bin/env bash
# Qué jobs de ci.yml hacen falta según los ficheros cambiados (VS-CI-1). Escribe en $GITHUB_OUTPUT
# (o en la salida estándar, para probarlo en local):
#   terraform, web, lighthouse   true | false
#   lh_runs, lh_confirm          pasadas de Lighthouse y de confirmación
#   lh_timeout                   minutos por pantalla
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

all() {
  terraform=true
  web=true
  lighthouse=true
}

if [[ "$event" == "pull_request" ]]; then
  if files="$(git diff --name-only HEAD^1 HEAD)"; then
    while IFS= read -r f; do
      [[ -z "$f" ]] && continue
      case "$f" in
        # La propia CI: cualquier cambio ejecuta todo.
        .github/workflows/ci.yml | .github/scripts/*) all ;;
        infra/terraform/*) terraform=true ;;
        # Portal y presupuestos/Lighthouse.
        web/*) web=true; lighthouse=true ;;
        # La API con fixtures que sirve el portal en las pruebas de humo y en Lighthouse.
        src/vs/api/* | tests/portal_fixture.py | pyproject.toml | uv.lock) web=true; lighthouse=true ;;
        # El resto del backend alimenta los fixtures del portal (feed, flujo del día, métricas):
        # pruebas de humo y axe, sí; Lighthouse lo vuelve a medir main con la mediana de 3.
        src/* | tests/* | config/* | schema/*) web=true ;;
      esac
    done <<< "$files"
  else
    echo "::warning::No se pudo calcular el diff del PR: se ejecuta todo"
    all
  fi
else
  all
fi

case "$event" in
  pull_request | merge_group)
    lh_runs=1
    lh_confirm=3
    lh_timeout=8
    ;;
  *)
    lh_runs=3
    lh_confirm=3
    lh_timeout=15
    ;;
esac

{
  echo "terraform=${terraform}"
  echo "web=${web}"
  echo "lighthouse=${lighthouse}"
  echo "lh_runs=${lh_runs}"
  echo "lh_confirm=${lh_confirm}"
  echo "lh_timeout=${lh_timeout}"
} >> "$out"
