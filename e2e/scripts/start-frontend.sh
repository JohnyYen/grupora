#!/usr/bin/env bash
# Starts the Next.js dev server for the Playwright suite on its own port.
#
# `next dev` takes an exclusive lock on <app>/.next/dev/lock, so a second dev
# server cannot share the frontend directory with one that is already running
# (for example the developer's server on :3000). The suite therefore runs from
# an isolated mirror under e2e/.tmp/frontend: config files and sources are
# copied and node_modules is symlinked, so the running dev server and its .next
# state are never touched.
#
# --webpack is used because this Next version's Turbopack refuses to resolve
# packages for a project whose node_modules lives outside the detected
# workspace root (the mirror under e2e/).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
E2E_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$E2E_DIR/.." && pwd)"
FRONTEND_DIR="$REPO_ROOT/frontend"
MIRROR="$E2E_DIR/.tmp/frontend"
WEB_PORT="${E2E_WEB_PORT:-3010}"

rm -rf "$MIRROR"
mkdir -p "$MIRROR"

for file in package.json tsconfig.json next.config.ts next-env.d.ts eslint.config.mjs; do
  if [ -e "$FRONTEND_DIR/$file" ]; then
    cp "$FRONTEND_DIR/$file" "$MIRROR/$file"
  fi
done
cp -r "$FRONTEND_DIR/src" "$MIRROR/src"
cp -r "$FRONTEND_DIR/public" "$MIRROR/public"
ln -s "$FRONTEND_DIR/node_modules" "$MIRROR/node_modules"

cd "$MIRROR"
exec node_modules/.bin/next dev --webpack -p "$WEB_PORT"
