#!/usr/bin/env bash
# Resumable OCR queue: extracts every PDF that has no .txt yet, 3 at a time.
BASE=/d/MED-BANK
TOOLS=$BASE/_tools
cd "$TOOLS" || exit 1

process_one() {
  pdf="$1"
  rel="${pdf#$BASE/01-pdfs/}"
  dir=$(dirname "$rel")
  out="$BASE/02-text/$dir"
  mkdir -p "$out"
  base=$(basename "$pdf" .pdf)
  if [ -s "$out/$base.txt" ]; then
    echo "SKIP  $rel"
    return 0
  fi
  rm -f "$out/$base.txt.part"
  echo "START $rel"
  node extract.mjs "$pdf" "$out" 2>&1 | grep -v getPathGenerator | tail -1
  echo "DONE  $rel"
}
export -f process_one
export BASE

find "$BASE/01-pdfs" -name '*.pdf' -print0 | xargs -0 -P 3 -I{} bash -c 'process_one "$@"' _ {}
echo QUEUE-COMPLETE
