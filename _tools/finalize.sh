#!/usr/bin/env bash
# Wait for every extraction pipeline, then rebuild the bank once from everything.
BASE=/d/MED-BANK
LOG=$BASE/00-manifest/finalize.log
cd "$BASE/_tools" || exit 1

echo "== finalize waiting $(date) ==" >>"$LOG"
for i in $(seq 1 1200); do
  if [ -f "$BASE/00-manifest/WAVE2-DONE.txt" ] && [ -f "$BASE/00-manifest/UPGRADE-DONE.txt" ]; then break; fi
  sleep 20
done

# No extractor may still be writing.
alive() {
  powershell.exe -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object {\$_.CommandLine -like '*extract.mjs*'}).Count" 2>/dev/null | tr -d '\r\n '
}
for i in $(seq 1 120); do
  [ "$(alive)" = "0" ] && break
  sleep 20
done

echo "== final rebuild $(date) ==" >>"$LOG"
node parse-questions.mjs "$BASE/02-text" "$BASE/03-questions/PARSED.jsonl" >>"$LOG" 2>&1
node build-bank.mjs "$BASE/03-questions/PARSED.jsonl" "$BASE/03-questions" "$BASE/02-text" >>"$LOG" 2>&1
node make-manifest.mjs >>"$LOG" 2>&1
date >"$BASE/00-manifest/FINAL-DONE.txt"
echo "== final done $(date) ==" >>"$LOG"
