#!/usr/bin/env bash
# Runs the migration and its tests on a scratch local database (needs PostgreSQL 16 or newer + PostGIS, and GDAL for the address loader).
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-glowsota_test}
dropdb --if-exists "$DB"; createdb "$DB"
# One psql call per file, as Supabase applies each migration in its own session, so a search path set in one never leaks into the next.
for f in stubs.sql ../migrations/0001_init.sql ../migrations/0003_likes_live_only.sql ../migrations/0004_block_comments.sql ../migrations/0005_table_grants.sql ../migrations/0006_demo.sql ../migrations/0008_search.sql ../migrations/0009_near.sql ../migrations/0010_places.sql ../migrations/0011_stars.sql ../migrations/0013_filters.sql ../migrations/0014_display_saved.sql ../migrations/0015_checkin_rules.sql ../migrations/0016_hot_streets.sql ../migrations/0017_display_source.sql ../migrations/0018_routes.sql ../migrations/0019_tours.sql ../migrations/0020_social.sql ../migrations/0021_reserved_names.sql ../migrations/0022_owner_claims.sql ../migrations/0024_add_display.sql ../migrations/0025_city_pages.sql ../migrations/0026_trending_heat.sql ../migrations/0027_count_revivals.sql ../migrations/0028_city_page_fixes.sql ../migrations/0029_trending_fixes.sql ../migrations/0030_hide_posters.sql ../migrations/0032_delete_account.sql ../migrations/0033_delete_account_fixes.sql ../migrations/0034_delete_account_followups.sql ../migrations/0035_sitemap.sql ../migrations/0036_map_files.sql ../migrations/0037_moderation.sql ../migrations/0038_tonight.sql ../migrations/0039_date_night.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done
psql -q -d "$DB" -f test.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test2.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test3.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test4.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test5.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
bash ../../scripts/load-addresses.sh "$DB" fixtures/addresses.geojson > /dev/null
bash ../../scripts/load-addresses.sh "$DB" fixtures/addresses.geojson > /dev/null
psql -q -d "$DB" -f test6.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
# Guide places load before the demo seed, so the seed's activity on them is tested too; they leave after test8.
node ../../scripts/load-places.mjs "$DB" > /dev/null
node ../../scripts/load-places.mjs "$DB" > /dev/null
psql -q -d "$DB" -f places.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
MINUS5=$(mktemp)
node -e 'const f=require("fs");const d=JSON.parse(f.readFileSync(process.argv[1]));f.writeFileSync(process.argv[2],JSON.stringify(d.slice(0,-5)))' ../../data/givemethemike-2026.json "$MINUS5"
node ../../scripts/load-places.mjs "$DB" --file "$MINUS5" > /dev/null
rm -f "$MINUS5"
psql -q -d "$DB" -f places-reload.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f demo-setup.sql
node ../../scripts/seed-demo.mjs "$DB" --count 1000 --real-addresses > /dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "create table demo_first as select demo_fingerprint() as f"
node ../../scripts/seed-demo.mjs "$DB" --count 1000 --real-addresses > /dev/null
psql -q -v count=1000 -d "$DB" -f test7.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
node ../../scripts/seed-demo.mjs "$DB" --remove > /dev/null
psql -q -d "$DB" -f test8.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "delete from displays where source is not null; delete from location_optouts where address = 'places test opt-out'; delete from auth.users where id = '00000000-0000-4000-a000-000000000001'"
psql -q -d "$DB" -f test9.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test10.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test11.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test12.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test13.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test14.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
bash ../../scripts/load-streets.sh "$DB" fixtures/streets.geojson > /dev/null
bash ../../scripts/load-streets.sh "$DB" fixtures/streets.geojson > /dev/null
psql -q -d "$DB" -f test15.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test16.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test17.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test18.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test19.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test20.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test21.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test22.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test23.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test24.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test25.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test26.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test27.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test28.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test29.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test30.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
