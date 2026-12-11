#!/usr/bin/env bash
# Type-checks some internal entries with the Angular compiler (strict templates), without building the package:
#   bash scripts/check-entries.sh sign-in-form sign-up-form
# Several people (or agents) can run it at once: each run has its own tsconfig, removed after.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -gt 0 ] || { echo "usage: scripts/check-entries.sh <entry>..." >&2; exit 2; }
files=""
for entry in "$@"; do files="$files\"internal/$entry/src/index.ts\","; done
config="tsconfig.check-$$.json"
trap 'rm -f "$config"' EXIT
cat > "$config" <<JSON
{ "extends": "./tsconfig.lib.json", "compilerOptions": { "noEmit": true, "declaration": false }, "files": [${files%,}], "include": [] }
JSON
../node_modules/.bin/ngc -p "$config"
echo "checked: $*"
