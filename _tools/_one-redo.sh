#!/usr/bin/env bash
pdf="$1"
BASE=/d/MED-BANK
rel=${pdf#D:/MED-BANK/01-pdfs/}
dir=$(dirname "$rel"); base=$(basename "$pdf" .pdf)
t="$BASE/02-text/$dir"
mkdir -p "$BASE/02-text/_bak300/$dir"
[ -f "$t/$base.txt" ] && cp "$t/$base.txt" "$BASE/02-text/_bak300/$dir/$base.txt"
[ -f "$t/$base.meta.json" ] && cp "$t/$base.meta.json" "$BASE/02-text/_bak300/$dir/$base.meta.json"
rm -f "$t/$base.txt.part" "$t/$base.txt"
cd "$BASE/_tools" || exit 1
node extract.mjs "$pdf" "$t" --dpi 400 >>"$BASE/00-manifest/upgrade.log" 2>&1
echo "redo done: $rel" >>"$BASE/00-manifest/upgrade.log"
