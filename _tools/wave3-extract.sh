#!/usr/bin/env bash
# OCR the wave3 papers (ETEA, SZABMU, National 2020 PLS, AKU PLS solved papers)
# into 02-text/wave3, 4 files at a time, small papers first.
# Resumable: a PDF with a finished .txt + .meta.json is skipped.
set -uo pipefail

PDF_DIR=D:/MED-BANK/01-pdfs/wave3
TXT_DIR=D:/MED-BANK/02-text/wave3
LOGDIR=D:/MED-BANK/00-manifest
cd D:/MED-BANK/_tools || exit 1
mkdir -p "$TXT_DIR"

# Ascending by page count so the quick papers finish first.
FILES=(
  ETEA-MDCAT-2023
  ETEA-MDCAT-2024
  ETEA-RECONDUCTED-2023
  SZABMU-MDCAT-RECONDUCT-2024
  National-MDCAT-Key-2020-PLS
  SZABMU-RECONDUCTED-MDCAT-2024
  AKU-PAST-PAPERS-PLS-2
  AKU-PastPaper-Solved-PLS-1
)

one () {
  base="$1"
  if [ -s "$TXT_DIR/$base.txt" ] && [ -s "$TXT_DIR/$base.meta.json" ]; then
    echo "SKIP $base"
    return 0
  fi
  rm -f "$TXT_DIR/$base.txt.part"
  echo "=== $(date -Iseconds) START $base"
  if node extract.mjs "$PDF_DIR/$base.pdf" "$TXT_DIR" --dpi 400 --split-columns >"$LOGDIR/wave3-$base.log" 2>&1; then
    echo "OK   $base $(date -Iseconds)"
  else
    echo "FAIL $base"
    return 1
  fi
}
export -f one
export PDF_DIR TXT_DIR LOGDIR

printf '%s\n' "${FILES[@]}" | xargs -P 4 -I{} bash -c 'one "$@"' _ {}
echo "DONE $(date -Iseconds)"
