#!/usr/bin/env bash
# Runs the database tests on a throwaway local Postgres (no Docker, no cloud).
# Usage: scripts/db-test.sh [test-file-substring]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}"
export PATH="$PGBIN:$PATH"
TMP="$(mktemp -d)"; PORT="${PGTEST_PORT:-54329}"
cleanup() { pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

initdb -D "$TMP/data" -U postgres --auth=trust >/dev/null
pg_ctl -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
PSQL=(psql -X -q -h "$TMP" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c "create database app" >/dev/null
P=("${PSQL[@]}" -d app)
"${P[@]}" -f "$ROOT/supabase/tests/support/stub_supabase.sql"
for f in "${MIGRATIONS_DIR:-$ROOT/supabase/migrations}"/*.sql; do "${P[@]}" -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 1; }; done
"${P[@]}" -f "$ROOT/supabase/seed.sql" >/dev/null || { echo "SEED FAILED"; exit 1; }
"${P[@]}" -f "$ROOT/supabase/tests/support/mini_tap.sql" >/dev/null

fail=0; total=0
for f in "$ROOT"/supabase/tests/database/*${1:-}*.sql; do
  out="$("${P[@]}" -t -A -f "$f" 2>&1)" || { echo "== $(basename "$f"): ERROR"; echo "$out" | tail -15; fail=1; continue; }
  ok=$(grep -c '^ok ' <<<"$out" || true); bad=$(grep -c '^not ok ' <<<"$out" || true)
  total=$((total + ok)); echo "== $(basename "$f"): $ok passed, $bad failed"
  if [ "$bad" -gt 0 ]; then grep -A3 '^not ok ' <<<"$out"; fail=1; fi
done
echo "total passed: $total"; exit $fail
