#!/bin/sh
# Rebuild a ship's walkway graph and its review images. Run from the repo root:
#   sh tools/shipmap/build.sh <ship_code> <ship_length_m>
#   sh tools/shipmap/build.sh HM 362.1
#   sh tools/shipmap/build.sh EX 311.1
# Needs the deck SVGs in tools/shipmap/decks/<ship_code> (fetch_deck_svgs.py) and, for the
# restroom symbols and review images, Playwright Chromium, opencv-python and numpy.
# PYTHON picks the interpreter (default python3).
set -e
cd "$(dirname "$0")/../.."
if [ $# -ne 2 ]; then
  echo "usage: sh tools/shipmap/build.sh <ship_code> <ship_length_m>" >&2
  exit 1
fi
S=$1
L=$2
T=tools/shipmap
PY=${PYTHON:-python3}
mkdir -p $T/out
[ -f $T/out/symbols-$S.json ] || $PY $T/find_restrooms.py $T/decks/$S $S $L $T/out/symbols-$S.json
$PY $T/build_walkways.py $T/walkways-$S.paths.json src/pkjs/data/places-$S.js $T/out/symbols-$S.json src/pkjs/data/walkways-$S.js | tee $T/out/build-report-$S.txt
$PY $T/review_walkways.py $T/decks/$S $L src/pkjs/data/walkways-$S.js $T/out/review-$S
