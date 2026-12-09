#!/usr/bin/env bash
# Runs the migration and its tests on a scratch local database (needs PostgreSQL 16 or newer + PostGIS).
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-glowsota_test}
dropdb --if-exists "$DB"; createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f stubs.sql -f ../migrations/0001_init.sql -f ../migrations/0003_likes_live_only.sql -f ../migrations/0004_block_comments.sql
psql -q -d "$DB" -f test.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test2.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test3.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test4.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test5.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
