#!/usr/bin/env bash
# Verificación local con paridad con la CI (.github/workflows/ci.yml, jobs `test` y `web`).
#
#   scripts/verify.sh [py|web|all]      (por defecto: all)
#
# - No instala nada: usa el entorno de uv y node_modules que ya existan. Si faltan, el paso
#   sale NO_EJECUTABLE en vez de saltarse en silencio.
# - Los tests `db` necesitan PostgreSQL. Si VS_TEST_DATABASE_URL no está definida, levanta un
#   postgres:17 desechable con Docker, como la CI. Un test `db` saltado hace fallar la
#   verificación: un verde sin base de datos no es el verde de la CI.
# - Última línea: VERIFY=PASS | VERIFY=FAIL | VERIFY=NOT_RUNNABLE, más el resumen por paso.
#
# Playwright y Lighthouse no se ejecutan aquí (necesitan navegador): son de la CI.
set -uo pipefail

MODE="${1:-all}"
case "$MODE" in py|web|all) ;; *) echo "uso: $0 [py|web|all]" >&2; exit 2 ;; esac
cd "$(dirname "$0")/.." || exit 2

declare -a SUMMARY=()
STATUS=PASS
note() { SUMMARY+=("$1=$2"); }
fail() { note "$1" FAIL; STATUS=FAIL; }
unrunnable() { note "$1" NOT_RUNNABLE; [ "$STATUS" = PASS ] && STATUS=NOT_RUNNABLE; }
step() { # step <nombre> <comando...>
  local name="$1"; shift
  echo "== $name: $*"
  if "$@"; then note "$name" PASS; else fail "$name"; fi
}

PG=""
# Temporal propio, fuera de /tmp: el sandbox de Codex deja un /tmp/.git vacío mientras corre, y
# con él todo /tmp parece «dentro de un repo» (vs.feed.sign rechaza ahí las claves de prueba).
mkdir -p "$HOME/.cache"
VERIFY_TMP=$(mktemp -d "$HOME/.cache/vs-verify.XXXXXX") || exit 2
export TMPDIR="$VERIFY_TMP"
cleanup() {
  [ -n "$PG" ] && docker rm -f "$PG" >/dev/null 2>&1
  rm -rf "$VERIFY_TMP"
}
trap cleanup EXIT

start_pg() {
  [ -n "${VS_TEST_DATABASE_URL:-}" ] && return 0
  command -v docker >/dev/null 2>&1 || { echo "!! sin docker"; return 1; }
  local port try ok
  for try in 1 2 3; do
    PG="vs-verify-$$-$try"
    port=$(( 40000 + RANDOM % 20000 ))
    if docker run -d --rm --name "$PG" -e POSTGRES_PASSWORD=test \
      -p "127.0.0.1:${port}:5432" postgres:17 >/dev/null; then
      break
    fi
    echo "!! docker run falló (intento $try, puerto $port)"
    PG=""
  done
  [ -n "$PG" ] || return 1
  # La imagen arranca, inicializa y reinicia: se pide una consulta real dos veces seguidas.
  ok=0
  for _ in $(seq 1 60); do
    if docker exec "$PG" psql -U postgres -tAc 'select 1' >/dev/null 2>&1; then
      ok=$((ok + 1)); [ "$ok" -ge 2 ] && break
    else ok=0; fi
    sleep 1
  done
  [ "$ok" -ge 2 ] || { echo "!! postgres no responde"; docker logs "$PG" 2>&1 | tail -5; return 1; }
  export VS_TEST_DATABASE_URL="postgresql://postgres:test@localhost:${port}/postgres"
}

run_py() {
  if [ ! -d .venv ]; then unrunnable "py.entorno"; return; fi
  step ruff.check uv run --no-sync ruff check .
  step ruff.format uv run --no-sync ruff format --check .
  if ! start_pg; then
    unrunnable "pytest.db"
    echo "!! sin VS_TEST_DATABASE_URL ni Docker: los tests db no se pueden ejecutar"
    return
  fi
  echo "== pytest (con PostgreSQL)"
  local out
  out=$(mktemp)
  uv run --no-sync pytest -rfEs -p no:cacheprovider 2>&1 | tee "$out" | tail -25
  local rc=${PIPESTATUS[0]}
  if [ "$rc" -ne 0 ]; then fail pytest
  elif grep -q "sin VS_TEST_DATABASE_URL" "$out"; then
    echo "!! hay tests db saltados con la base de datos levantada"; fail pytest.db_saltados
  else note pytest PASS; fi
  grep -E "^[0-9]+ (passed|failed)|passed|failed" "$out" | tail -1 | sed 's/^/   resumen pytest: /'
  grep -E "^(FAILED|ERROR) " "$out" | sed 's/^/   /'
  rm -f "$out"
  step eval.fake uv run --no-sync python -m vs.agent.eval --model fake
}

run_web() {
  if ! command -v npm >/dev/null 2>&1 && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    # shellcheck disable=SC1091
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null
  fi
  if ! command -v npm >/dev/null 2>&1; then unrunnable "web.npm"; return; fi
  if [ ! -d web/node_modules ]; then unrunnable "web.node_modules"; return; fi
  step web.lint bash -c 'cd web && npm run --silent lint'
  step web.build bash -c 'cd web && npm run --silent build'
  step web.budget bash -c 'cd web && npm run --silent budget'
  step web.test bash -c 'cd web && npm test --silent'
}

[ "$MODE" != web ] && run_py
[ "$MODE" != py ] && run_web

echo
printf '%s\n' "${SUMMARY[@]}"
echo "VERIFY=$STATUS"
[ "$STATUS" = PASS ]
