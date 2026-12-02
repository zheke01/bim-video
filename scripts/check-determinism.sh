#!/usr/bin/env bash
# Two renders of the same frame window must be byte-identical. Optional first arg: frame range.
set -euo pipefail

RANGE="${1:-1140-1260}"
A=".tmp/det-a"
B=".tmp/det-b"

command -v node >/dev/null || { echo "FAIL determinism: node not found"; exit 1; }
[ -f render.mjs ] || { echo "FAIL determinism: render.mjs missing"; exit 1; }

rm -rf "$A" "$B"
mkdir -p "$A" "$B"

echo "range $RANGE -> $A"
t0=$(date +%s)
node render.mjs --frames "$RANGE" --out "$A"
t1=$(date +%s)
echo "range $RANGE -> $B"
node render.mjs --frames "$RANGE" --out "$B"
t2=$(date +%s)

count=$(find "$A" -name '*.png' | wc -l | tr -d ' ')
if [ "$count" -eq 0 ]; then
  echo "FAIL determinism: no frames written to $A"
  exit 1
fi

( cd "$A" && sha256sum *.png | sort -k2 > ../det-a.sha )
( cd "$B" && sha256sum *.png | sort -k2 > ../det-b.sha )

if ! diff -q .tmp/det-a.sha .tmp/det-b.sha >/dev/null; then
  first=$(diff .tmp/det-a.sha .tmp/det-b.sha | grep '^<' | head -1 | awk '{print $3}')
  echo "FAIL determinism: frames differ, first at ${first:-unknown}"
  echo "  render A: $((t1-t0))s   render B: $((t2-t1))s"
  echo "  usual causes: wall-clock timing, Math.random, a font that loaded late,"
  echo "  a network texture, or state carried between frames."
  exit 1
fi

echo "PASS determinism: $count frames identical (A $((t1-t0))s, B $((t2-t1))s)"
