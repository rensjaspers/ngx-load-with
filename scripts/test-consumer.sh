#!/usr/bin/env bash
set -euo pipefail

major="${1:-22}"
root="$(cd "$(dirname "$0")/.." && pwd)"
consumer="$root/integration/consumer"

case "$major" in
  21) typescript='~5.9.0' vitest='^4.0.8' jsdom='^27.0.0' ;;
  22) typescript='~6.0.0' vitest='^5.1.0' jsdom='^31.0.0' ;;
  *)
    echo "Unsupported Angular major: $major (supported: 21, 22)" >&2
    exit 1
    ;;
esac

if [[ ! -f "$root/dist/ngx-load-with/package.json" ]]; then
  echo "Build the library first: npm run build" >&2
  exit 1
fi

rm -rf "$consumer/node_modules" "$consumer"/ngx-load-with-*.tgz
tarball="$(npm pack "$root/dist/ngx-load-with" --pack-destination "$consumer" --silent)"

cd "$consumer"
npm install --no-save --no-package-lock --no-audit --no-fund \
  "@angular/build@^$major.0.0" \
  "@angular/cli@^$major.0.0" \
  "@angular/common@^$major.0.0" \
  "@angular/compiler@^$major.0.0" \
  "@angular/compiler-cli@^$major.0.0" \
  "@angular/core@^$major.0.0" \
  "@angular/platform-browser@^$major.0.0" \
  "rxjs@^7.8.0" \
  "tslib@^2.8.0" \
  "typescript@$typescript" \
  "vitest@$vitest" \
  "jsdom@$jsdom" \
  "./$tarball"

npx ng version | grep -E '^(Angular|@angular/core)'
npx ng build
npx ng test --watch=false
