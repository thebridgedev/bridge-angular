#!/usr/bin/env bash
# The server sign-in session in Chromium (TBP-1319): packs bridge-angular, installs it into the SSR demo
# (demos/ssr-session), builds the demo against the local session Bridge, and runs e2e/session/*.spec.ts.
#   bash scripts/session-e2e.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/bridge-angular" && npm run package > /dev/null
cd "$ROOT/demos/ssr-session"
# The tarball keeps its version from build to build: installed afresh, never from npm's cache.
rm -rf node_modules/@nebulr-group/bridge-angular package-lock.json
npm install --no-audit --no-fund --prefer-online > /dev/null
BRIDGE_ISSUER="http://localhost:${SESSION_BRIDGE_PORT:-4401}/identity-access/apps/app-acme" npm run build
cd "$ROOT"
npx playwright test --config e2e/playwright.session.config.ts "$@"
