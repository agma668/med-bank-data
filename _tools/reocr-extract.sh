#!/usr/bin/env bash
# Re-OCR the originals rescued from Drive for the rejected OCR-library files,
# at 600 DPI with column splitting. Resumable like wave3-extract.sh.
set -uo pipefail

PDF_DIR=D:/MED-BANK/01-pdfs/reocr
TXT_DIR=D:/MED-BANK/02-text/reocr
LOGDIR=D:/MED-BANK/00-manifest
cd D:/MED-BANK/_tools || exit 1
mkdir -p "$TXT_DIR"

one () {
  base="$1"
  if [ -s "$TXT_DIR/$base.txt" ] && [ -s "$TXT_DIR/$base.meta.json" ]; then
    echo "SKIP $base"
    return 0
  fi
  rm -f "$TXT_DIR/$base.txt.part"
  echo "=== $(date -Iseconds) START $base"
  if node extract.mjs "$PDF_DIR/$base.pdf" "$TXT_DIR" --dpi 600 --split-columns >"$LOGDIR/reocr-$base.log" 2>&1; then
    echo "OK   $base $(date -Iseconds)"
  else
    echo "FAIL $base"
    return 1
  fi
}
export -f one
export PDF_DIR TXT_DIR LOGDIR

ls "$PDF_DIR"/*.pdf | xargs -n1 basename | sed 's/\.pdf$//' | xargs -P 4 -I{} bash -c 'one "$@"' _ {}
echo "DONE $(date -Iseconds)"
