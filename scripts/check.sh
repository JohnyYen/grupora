#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

usage() {
  printf 'Usage: %s [--all]\n' "${0##*/}" >&2
  printf '  default  Run fast lint, format, type, and backend test checks.\n' >&2
  printf '  --all    Also run the production build and Playwright E2E suite.\n' >&2
}

case "${1:-}" in
  "") FULL_CHECKS=false ;;
  --all)
    if [[ $# -ne 1 ]]; then
      usage
      exit 2
    fi
    FULL_CHECKS=true
    ;;
  -h|--help)
    usage
    exit 0
    ;;
  *)
    usage
    exit 2
    ;;
esac

run_check() {
  local directory="$1"
  shift
  printf '\n[check] (%s) %s\n' "$directory" "$*"
  (cd "$ROOT_DIR/$directory" && "$@")
}

run_check backend uv run ruff check app tests
run_check backend uv run ruff format --check app tests
run_check backend uv run pytest -q
run_check frontend npm run lint
run_check frontend npm run typecheck

if [[ "$FULL_CHECKS" == true ]]; then
  run_check frontend npm run build
  run_check e2e npm test
fi

printf '\n[check] all requested checks passed\n'
