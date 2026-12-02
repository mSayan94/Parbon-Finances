#!/usr/bin/env bash
#
# Bump the app version everywhere it has to match.
#
#   ./scripts/release.sh 2.0.1
#
# Three files carry the version and all three must agree:
#   web/config.js      APP_VERSION  -- what the footer and lock screen show
#   sw.js          SW_VERSION   -- names the cache, and makes sw.js byte-different
#   package.json   version      -- so the tooling and the app don't drift
#
# sw.js is the important one. A browser only installs a new service worker if
# sw.js itself comes back byte-different from the copy it has. Change the app
# but not sw.js and the old worker keeps serving the old cached shell for ever,
# and nobody is told there is anything newer. Bump the version on EVERY deploy
# that touches index.html, web/config.js, js/ or icons/.
#
# tests/static/version.test.mjs fails if these ever drift apart.
set -euo pipefail

cd "$(dirname "$0")/.."

VERSION="${1:-}"
if [[ -z "$VERSION" ]]; then
  echo "usage: ./scripts/release.sh <version>    e.g. ./scripts/release.sh 2.0.1" >&2
  echo "current: $(grep -o "APP_VERSION: '[^']*'" web/config.js | cut -d"'" -f2)" >&2
  exit 1
fi
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "version must look like 1.2.3 (got '$VERSION')" >&2
  exit 1
fi

perl -pi -e "s/APP_VERSION: '[^']*'/APP_VERSION: '$VERSION'/" web/config.js
perl -pi -e "s/^const SW_VERSION = '[^']*';/const SW_VERSION = '$VERSION';/" web/sw.js
perl -pi -e "s/^  \"version\": \"[^\"]*\",/  \"version\": \"$VERSION\",/" package.json

echo "version set to $VERSION in:"
grep -n "APP_VERSION:" web/config.js
grep -n "^const SW_VERSION" web/sw.js
grep -n '"version":' package.json

echo
echo "next: node --test tests/static  &&  git commit -am \"Release v$VERSION\"  &&  git push"
