#!/usr/bin/env bash
# TBP-741 for bridge-angular (TBP-1191, TBP-1341): packs the package, makes a fresh app with the Angular CLI's own
# starter (`ng new --defaults`, pinned to the given major), installs the packed package into it and makes only the
# README's changes (.github/fixtures/ng-app: environment.ts, app.ts, app.routes.ts copied in; the provideBridge edit to
# the starter's app.config.ts by readme-edits.mjs) plus the smoke test's own pages, builds it with the CLI's default
# budgets (a size warning fails: the sign-in pages and the languages must stay out of the first bundle), starts it with a
# fake Bridge and smoke-tests it in Chromium. Then the same with server rendering (TBP-1319, `ng new --ssr`,
# .github/fixtures/ng-ssr-app, and the README's bridgeSession() edit to the starter's server.ts): built without the
# server's secrets, refused to start without BRIDGE_SESSION_SECRET, then started and smoke-tested. Whatever the starter
# turns on stays on.
#   bash scripts/consumer-app.sh 21|22
# PACKED=<tgz> skips the pack. NG_APP_WORKDIR=<dir> keeps the apps there. NG_CLI_VERSION=<spec> runs that CLI's
# `ng new` instead of the major's (to try a new starter).
set -euo pipefail

NG="${1:?usage: scripts/consumer-app.sh <21|22>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/ng-app}" && pwd)"
SMOKE_CONFIG="${SMOKE_CONFIG:-$FIXTURE/smoke/playwright.config.ts}"
EDITS="$ROOT/.github/fixtures/readme-edits.mjs"
APP_PORT="${APP_PORT:-4173}"
SSR_APP_PORT="${SSR_APP_PORT:-4174}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT SSR_APP_PORT FAKE_BRIDGE_PORT NG_CLI_ANALYTICS=false

case "$NG" in
  21|22) CLI="${NG_CLI_VERSION:-$NG}" ;;
  *) echo "Angular $NG is not a supported major (21 or 22)" >&2; exit 2 ;;
esac

if [ -z "${PACKED:-}" ]; then
  echo "==> pack bridge-angular"
  (cd "$ROOT" && npm ci --no-audit --no-fund && cd bridge-angular && npm run package)
  PACKED="$(ls -t "$ROOT"/nebulr-group-bridge-angular-*.tgz | head -1)"
fi
PACKED="$(cd "$(dirname "$PACKED")" && pwd)/$(basename "$PACKED")"

WORK="${NG_APP_WORKDIR:-$(mktemp -d)}"
pids=()
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null || true; done; [ -n "${NG_APP_WORKDIR:-}" ] || rm -rf "$WORK"; }
trap cleanup EXIT
mkdir -p "$WORK"

# The starter, as a developer runs it (no prompts; its own npm install). It fetches from npm, so a failure is tried once
# more: a network hiccup does not block a release, a starter that is really broken still fails.
#   new_app <name> <--ssr|--no-ssr>
new_app() {
  local name="$1" ssr="$2" attempt
  for attempt in 1 2; do
    rm -rf "${WORK:?}/$name"
    if (cd "$WORK" && npx -y "@angular/cli@$CLI" new "$name" --defaults "$ssr" --skip-git --package-manager npm < /dev/null); then
      break
    fi
    [ "$attempt" = 2 ] && { echo "ng new failed twice" >&2; exit 1; }
    echo "==> ng new failed; trying once more in 15 s" >&2
    sleep 15
  done
  node -e 'const v=require(process.argv[2] + "/node_modules/@angular/core/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`ng new made Angular ${v}, expected ${process.argv[1]}`); process.exit(1); } console.log(`the starter made Angular ${v}`)' "$NG" "$WORK/$name"
}

# The README's files and the smoke test's own pages over the starter's app, then the README's edits to the starter's own
# files. The issuer is the fake Bridge's.
add_bridge() {
  local fixture="$1" app="$2"
  tar --exclude=node_modules --exclude=smoke --exclude=README.md -cf - -C "$fixture" . | tar -xf - -C "$app"
  sed -i.bak "s|localhost:4799|localhost:$FAKE_BRIDGE_PORT|" "$app/src/environments/environment.ts" && rm -f "$app/src/environments/environment.ts.bak"
  node "$EDITS" "$app"
  (cd "$app" && npm install --no-audit --no-fund "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"})
}

echo "==> Angular $NG: create the app with @angular/cli@$CLI (ng new --defaults)"
new_app ng-app --no-ssr
echo "==> Angular $NG: the README's changes and the packed package"
add_bridge "$FIXTURE" "$WORK/ng-app"
cd "$WORK/ng-app"

echo "==> Angular $NG: build (production, default budgets)"
./node_modules/.bin/ng build 2>&1 | tee build.log
if grep -qiE 'budget|exceeded maximum' build.log; then
  echo "the build went over a size budget: Bridge's pages or languages reached the first bundle" >&2; exit 1
fi
grep -E 'Initial total' build.log || true

echo "==> Angular $NG: start the app and the fake Bridge"
node fake-bridge.mjs & pids+=($!)
node serve.mjs & pids+=($!)
for url in "http://127.0.0.1:$FAKE_BRIDGE_PORT/identity-access/apps/app-test/.well-known/openid-configuration" "http://127.0.0.1:$APP_PORT/"; do
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$url" && break; sleep 0.5; done
  curl -fsS -o /dev/null "$url" || { echo "did not start: $url" >&2; exit 1; }
done

echo "==> Angular $NG: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$APP_PORT" npx playwright test --config "$SMOKE_CONFIG"
echo "==> Angular $NG: the app from the packed package OK"

# TBP-1319: the server-rendered app, with the server sign-in session.
SSR_FIXTURE="$(cd "${SSR_FIXTURE:-$ROOT/.github/fixtures/ng-ssr-app}" && pwd)"
echo "==> Angular $NG with server rendering: create the app with @angular/cli@$CLI (ng new --defaults --ssr)"
new_app ng-ssr-app --ssr
echo "==> Angular $NG with server rendering: the README's changes and the packed package"
add_bridge "$SSR_FIXTURE" "$WORK/ng-ssr-app"
cd "$WORK/ng-ssr-app"
node -e 'const v=require("@angular/ssr/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected @angular/ssr ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`@angular/ssr ${v}`)' "$NG"

echo "==> Angular $NG with server rendering: build (without the app key or the session secret: a build needs no secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET ./node_modules/.bin/ng build 2>&1 | tee build.log
if grep -qiE 'budget|exceeded maximum' build.log; then
  echo "the server-rendered build went over a size budget" >&2; exit 1
fi

export BRIDGE_ISSUER="http://localhost:$FAKE_BRIDGE_PORT/identity-access/apps/app-test"
# Angular's own host check (not Bridge's): the server answers only the hosts it is told about, as on any real host.
export NG_ALLOWED_HOSTS="127.0.0.1,localhost"
echo "==> Angular $NG with server rendering: without BRIDGE_SESSION_SECRET the server refuses to start"
env -u BRIDGE_SESSION_SECRET BRIDGE_APP_KEY=consumer-app-test-key PORT="$SSR_APP_PORT" node dist/ng-ssr-app/server/server.mjs > no-secret.log 2>&1 & nosecret=$!; pids+=($nosecret)
for _ in $(seq 1 60); do kill -0 "$nosecret" 2>/dev/null || break; sleep 0.5; done
if kill -0 "$nosecret" 2>/dev/null; then
  kill "$nosecret" 2>/dev/null || true
  echo "the server started without BRIDGE_SESSION_SECRET; bridgeSession should refuse to" >&2; tail -20 no-secret.log >&2; exit 1
fi
if ! grep -q 'session mode needs a secret' no-secret.log; then
  echo "the server stopped without BRIDGE_SESSION_SECRET, but not with the no-secret error" >&2; tail -20 no-secret.log >&2; exit 1
fi

# A test key and a test session secret, not secrets: the fake Bridge serves no revocation list, and the smoke test
# signs nobody in.
echo "==> Angular $NG with server rendering: start the server"
BRIDGE_APP_KEY=consumer-app-test-key BRIDGE_SESSION_SECRET=consumer-app-test-session-secret-0123456789 PORT="$SSR_APP_PORT" node dist/ng-ssr-app/server/server.mjs & pids+=($!)
for _ in $(seq 1 60); do curl -fs -o /dev/null "http://127.0.0.1:$SSR_APP_PORT/" && break; sleep 0.5; done
curl -fsS -o /dev/null "http://127.0.0.1:$SSR_APP_PORT/" || { echo "did not start: http://127.0.0.1:$SSR_APP_PORT/" >&2; exit 1; }

echo "==> Angular $NG with server rendering: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$SSR_APP_PORT" npx playwright test --config "$SSR_FIXTURE/smoke/playwright.config.ts"
echo "==> Angular $NG with server rendering: the app from the packed package OK"
