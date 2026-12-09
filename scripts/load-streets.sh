#!/usr/bin/env bash
# Loads MetroGIS road centerlines into street_segments, replacing what is there, then snaps every
# display to its street again and refreshes the hot streets.
# Usage: bash scripts/load-streets.sh <database> [source]
#   database  a database name (glowsota_test) or a postgres:// connection URI
#   source    any GDAL source with a RoadCenterline layer; default downloads the Met Council file
set -euo pipefail

URL=https://gisdata.metc.state.mn.us/gisdata/Transportation/trans_road_centerlines_gac.zip
FIELDS=ST_PRE_MOD,ST_PRE_DIR,ST_PRE_TYP,ST_PRE_SEP,ST_NAME,ST_POS_TYP,ST_POS_DIR,ST_POS_MOD,CTU_NAME_L,CTU_NAME_R
HERE="$(cd "$(dirname "$0")" && pwd)"
CACHE="$HERE/../.cache/streets"

die() { echo "load-streets: $1" >&2; exit 1; }

[ $# -ge 1 ] || die "usage: bash scripts/load-streets.sh <database> [source]"
DB=$1
case "$DB" in
  *://* | *=*) PG="PG:$DB" ;;
  *) PG="PG:dbname=$DB" ;;
esac

if [ $# -ge 2 ]; then
  SRC=$2
else
  mkdir -p "$CACHE"
  curl -sSfL -z "$CACHE/trans_road_centerlines_gac.zip" -o "$CACHE/trans_road_centerlines_gac.zip" "$URL"
  unzip -q -o "$CACHE/trans_road_centerlines_gac.zip" -d "$CACHE/unzipped"
  SRC="$CACHE/unzipped/trans_road_centerlines_gac/fgdb/trans_road_centerlines_gac_NoDomains.gdb"
fi

SCHEMA=$(ogrinfo -ro -so "$SRC" RoadCenterline) || die "cannot read the RoadCenterline layer in $SRC"
for f in ${FIELDS//,/ }; do
  grep -q "^$f: " <<<"$SCHEMA" || die "field $f is missing from $SRC; check it with ogrinfo -so"
done

psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -c "drop schema if exists street_import cascade; create schema street_import;"
ogr2ogr -f PostgreSQL "$PG" "$SRC" RoadCenterline \
  -nln street_import.raw -nlt MULTILINESTRING -t_srs EPSG:4326 -preserve_fid \
  -lco GEOMETRY_NAME=geom -lco FID=objectid -lco SPATIAL_INDEX=NONE \
  -select "$FIELDS"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/load-streets.sql"
