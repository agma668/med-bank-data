#!/usr/bin/env bash
# Extract every wave-2 PDF into the mirrored 02-text tree, then rebuild the bank.
BASE=/d/MED-BANK
LOG=$BASE/00-manifest/wave2.log
SRC=$BASE/01-pdfs/wave2
cd "$BASE/_tools" || exit 1

echo "== wave2 extract $(date) ==" >>"$LOG"

one() {
  pdf="$1"
  BASE=/d/MED-BANK
  rel=${pdf#/d/MED-BANK/01-pdfs/}
  dir=$(dirname "$rel"); base=$(basename "$pdf" .pdf)
  out="$BASE/02-text/$dir"
  mkdir -p "$out"
  [ -s "$out/$base.txt" ] && return 0
  rm -f "$out/$base.txt.part"
  cd "$BASE/_tools" || return 1
  node extract.mjs "$pdf" "$out" --dpi 400 >>"$BASE/00-manifest/wave2.log" 2>&1
  echo "done: $rel" >>"$BASE/00-manifest/wave2.log"
}
export -f one

find "$SRC" -name '*.pdf' -print | sort | xargs -d '\n' -P 2 -I{} bash -c 'one "$@"' _ "{}"

date >"$BASE/00-manifest/WAVE2-DONE.txt"
echo "== wave2 extraction finished $(date) ==" >>"$LOG"
