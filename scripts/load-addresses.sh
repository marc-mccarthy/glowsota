#!/usr/bin/env bash
# Loads MetroGIS address points into address_points, replacing what is there.
# Usage: bash scripts/load-addresses.sh <database> [source]
#   database  a database name (glowsota_test) or a postgres:// connection URI
#   source    any GDAL source with an AddressPoints layer; default downloads the Met Council file
set -euo pipefail

URL=https://gisdata.metc.state.mn.us/gisdata/Location/loc_address_points.zip
FIELDS=ANUMBERPRE,ANUMBER,ANUMBERSUF,ST_PRE_MOD,ST_PRE_DIR,ST_PRE_TYP,ST_PRE_SEP,ST_NAME,ST_POS_TYP,ST_POS_DIR,ST_POS_MOD,ZIP,CTU_NAME,POSTCOMM,STATUS
HERE="$(cd "$(dirname "$0")" && pwd)"
CACHE="$HERE/../.cache/addresses"

die() { echo "load-addresses: $1" >&2; exit 1; }

[ $# -ge 1 ] || die "usage: bash scripts/load-addresses.sh <database> [source]"
DB=$1
case "$DB" in
  *://* | *=*) PG="PG:$DB" ;;
  *) PG="PG:dbname=$DB" ;;
esac

if [ $# -ge 2 ]; then
  SRC=$2
else
  mkdir -p "$CACHE"
  curl -sSfL -z "$CACHE/loc_address_points.zip" -o "$CACHE/loc_address_points.zip" "$URL"
  rm -rf "$CACHE/unzipped"
  unzip -q "$CACHE/loc_address_points.zip" -d "$CACHE/unzipped"
  SRC="$CACHE/unzipped/loc_address_points/fgdb/loc_address_points_NoDomains.gdb"
fi

SCHEMA=$(ogrinfo -ro -so "$SRC" AddressPoints) || die "cannot read the AddressPoints layer in $SRC"
for f in ${FIELDS//,/ }; do
  grep -q "^$f: " <<<"$SCHEMA" || die "field $f is missing from $SRC; check it with ogrinfo -so"
done

psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -c "drop schema if exists address_import cascade; create schema address_import;"
ogr2ogr -f PostgreSQL "$PG" "$SRC" AddressPoints \
  -nln address_import.raw -nlt POINT -t_srs EPSG:4326 -preserve_fid \
  -lco GEOMETRY_NAME=geom -lco FID=objectid -lco SPATIAL_INDEX=NONE \
  -select "$FIELDS" -where "STATUS IS NULL OR STATUS = 'Active'"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/load-addresses.sql"
