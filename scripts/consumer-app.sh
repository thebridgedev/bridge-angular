#!/usr/bin/env bash
# TBP-741 for bridge-angular (TBP-1191): packs the package, installs it into a small Angular app (.github/fixtures/ng-app,
# what `ng new` makes plus Bridge's three edits) on the given Angular major, builds it with the CLI's default budgets
# (a size warning fails: the sign-in pages and the languages must stay out of the first bundle), starts it with a fake
# Bridge and smoke-tests it in Chromium. Then the same with server rendering (TBP-1319, .github/fixtures/ng-ssr-app:
# `ng new --ssr` plus bridgeSession() in server.ts): built without the server's secrets, refused to start without
# BRIDGE_SESSION_SECRET, then started and smoke-tested.
#   bash scripts/consumer-app.sh 21|22
# PACKED=<tgz> skips the pack. NG_APP_WORKDIR=<dir> keeps the app there.
set -euo pipefail

NG="${1:?usage: scripts/consumer-app.sh <21|22>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/ng-app}" && pwd)"
SMOKE_CONFIG="${SMOKE_CONFIG:-$FIXTURE/smoke/playwright.config.ts}"
APP_PORT="${APP_PORT:-4173}"
SSR_APP_PORT="${SSR_APP_PORT:-4174}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT SSR_APP_PORT FAKE_BRIDGE_PORT

case "$NG" in
  21) DEPS=(@angular/core@^21 @angular/common@^21 @angular/compiler@^21 @angular/router@^21 @angular/platform-browser@^21 @angular/build@^21 @angular/cli@^21 @angular/compiler-cli@^21 typescript@~5.9 rxjs@~7.8 tslib@^2) ;;
  22) DEPS=(@angular/core@^22 @angular/common@^22 @angular/compiler@^22 @angular/router@^22 @angular/platform-browser@^22 @angular/build@^22 @angular/cli@^22 @angular/compiler-cli@^22 typescript@~6.0 rxjs@~7.8 tslib@^2) ;;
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
SSR_WORK="$WORK-ssr"
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null || true; done; [ -n "${NG_APP_WORKDIR:-}" ] || rm -rf "$WORK" "$SSR_WORK"; }
trap cleanup EXIT
mkdir -p "$WORK"
tar --exclude=node_modules --exclude=dist --exclude=.angular -cf - -C "$FIXTURE" . | tar -xf - -C "$WORK"
cd "$WORK"
sed -i.bak "s|localhost:4799|localhost:$FAKE_BRIDGE_PORT|" src/environments/environment.ts && rm -f src/environments/environment.ts.bak

echo "==> Angular $NG: install the packed package (${DEPS[*]})"
npm install --no-audit --no-fund "${DEPS[@]}" "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const v=require("@angular/core/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected Angular ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`Angular ${v}`)' "$NG"

echo "==> Angular $NG: build (production, default budgets)"
NG_CLI_ANALYTICS=false ./node_modules/.bin/ng build 2>&1 | tee build.log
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
mkdir -p "$SSR_WORK"
tar --exclude=node_modules --exclude=dist --exclude=.angular -cf - -C "$SSR_FIXTURE" . | tar -xf - -C "$SSR_WORK"
cd "$SSR_WORK"
sed -i.bak "s|localhost:4799|localhost:$FAKE_BRIDGE_PORT|" src/environments/environment.ts && rm -f src/environments/environment.ts.bak

echo "==> Angular $NG with server rendering: install the packed package"
npm install --no-audit --no-fund "${DEPS[@]}" "@angular/ssr@^$NG" "@angular/platform-server@^$NG" express@^5 @types/express@^5 @types/node@^22 "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const v=require("@angular/ssr/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected @angular/ssr ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`@angular/ssr ${v}`)' "$NG"

echo "==> Angular $NG with server rendering: build (without the app key or the session secret: a build needs no secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET NG_CLI_ANALYTICS=false ./node_modules/.bin/ng build 2>&1 | tee build.log
if grep -qiE 'budget|exceeded maximum' build.log; then
  echo "the server-rendered build went over a size budget" >&2; exit 1
fi

export BRIDGE_ISSUER="http://localhost:$FAKE_BRIDGE_PORT/identity-access/apps/app-test"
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
