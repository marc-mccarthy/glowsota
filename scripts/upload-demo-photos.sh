#!/usr/bin/env bash
# Makes the shared demo photo pool from night-01 to night-48 images (PNG or JPEG, any size) and
# uploads it to the DEV photos bucket as demo/night-NN.jpg (1200x900) and demo/night-NN-thumb.jpg
# (400x300). DEV only: PROD never gets demo data. Needs macOS sips and a logged-in Supabase CLI.
# Usage: bash scripts/upload-demo-photos.sh <folder with night-NN images>
set -euo pipefail

DEV_REF=jmsosrmkkvepxkytlzbk
COUNT=48

die() { echo "upload-demo-photos: $1" >&2; exit 1; }

[ $# -eq 1 ] || die "usage: bash scripts/upload-demo-photos.sh <folder with night-NN images>"
SRC=$1
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

# Center-crops to 4:3, then resizes and writes a JPEG of the given width.
jpeg() {
  local in=$1 out=$2 width=$3 w h cw ch
  w=$(sips -g pixelWidth "$in" | awk '/pixelWidth/ {print $2}')
  h=$(sips -g pixelHeight "$in" | awk '/pixelHeight/ {print $2}')
  if [ $((w * 3)) -gt $((h * 4)) ]; then cw=$((h * 4 / 3)); ch=$h; else cw=$w; ch=$((w * 3 / 4)); fi
  sips -s format jpeg -s formatOptions 80 -c "$ch" "$cw" "$in" --out "$out.tmp.jpg" > /dev/null
  sips -z $((width * 3 / 4)) "$width" "$out.tmp.jpg" --out "$out" > /dev/null
  rm -f "$out.tmp.jpg"
}

for i in $(seq -w 1 $COUNT); do
  in="$SRC/night-$i.png"
  [ -f "$in" ] || in="$SRC/night-$i.jpg"
  [ -f "$in" ] || die "missing $SRC/night-$i.png or .jpg"
  jpeg "$in" "$OUT/night-$i.jpg" 1200
  jpeg "$in" "$OUT/night-$i-thumb.jpg" 400
done

supabase storage cp --experimental --recursive --jobs 8 --content-type image/jpeg --cache-control "max-age=31536000" \
  --yes "$OUT/" ss:///photos/demo --remote="$DEV_REF"
echo "Uploaded $COUNT demo photos and thumbnails to photos/demo on DEV ($DEV_REF)."
