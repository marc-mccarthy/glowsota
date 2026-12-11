#!/usr/bin/env bash
# Builds a local database with the real Twin Cities addresses and streets, the guide places and a large demo seed,
# then times every map, list, search, hot-street and route query (supabase/tests/scale.sql).
# Usage: bash scripts/scale-check.sh [database] [--reuse]
#   database  a scratch local database, default glowsota_scale (dropped and made again unless --reuse)
#   --reuse   skip the build and time the queries on the database as it is
# SCALE_COUNT (default 100000) sets the demo displays, SCALE_LIMIT_MS (default 50) the time each query must beat.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DB=glowsota_scale
REUSE=
for a in "$@"; do
  case "$a" in
    --reuse) REUSE=1 ;;
    *) DB=$a ;;
  esac
done

if [ -z "$REUSE" ]; then
  bash "$HERE/../supabase/tests/migrate.sh" "$DB"
  bash "$HERE/load-addresses.sh" "$DB" > /dev/null
  bash "$HERE/load-streets.sh" "$DB" > /dev/null
  node "$HERE/load-places.mjs" "$DB" > /dev/null
  node "$HERE/seed-demo.mjs" "$DB" --count "${SCALE_COUNT:-100000}" --real-addresses > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -c "select refresh_display_scores(); select refresh_hot_streets(); select refresh_recent_people();" > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -c "vacuum analyze"
fi

OUT=$(PGOPTIONS="-c scale.limit_ms=${SCALE_LIMIT_MS:-50}" psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/../supabase/tests/scale.sql" 2>&1)
echo "$OUT" | sed 's/^psql:[^ ]* NOTICE:  //'
if grep -q "FAIL" <<<"$OUT"; then
  echo "scale-check: a query took longer than ${SCALE_LIMIT_MS:-50} ms" >&2
  exit 1
fi
