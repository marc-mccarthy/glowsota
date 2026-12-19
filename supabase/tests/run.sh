#!/usr/bin/env bash
# Runs the migration and its tests on a scratch local database (needs PostgreSQL 16 or newer + PostGIS, and GDAL for the address loader).
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-glowsota_test}
bash migrate.sh "$DB"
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
psql -q -d "$DB" -f test31.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test32.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test33.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test34.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test35.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test36.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test37.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test38.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test39.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test40.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test41.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test42.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test43.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test44.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test45.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test46.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test47.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test48.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test49.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test50.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test51.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test52.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test53.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test54.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test55.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test56.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test57.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test58.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test59.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
psql -q -d "$DB" -f test60.sql 2>&1 | grep -E "PASS|FAIL|ERROR"
