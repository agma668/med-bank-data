#!/usr/bin/env bash
# Finish the job: wait for running extractors, OCR whatever is left, rebuild the bank.
BASE=/d/MED-BANK
LOG=$BASE/00-manifest/finish.log
cd "$BASE/_tools" || exit 1

alive() {
  powershell.exe -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object {\$_.CommandLine -like '*extract.mjs*'}).Count" 2>/dev/null | tr -d '\r\n '
}

echo "== waiting for active extractors $(date) ==" >>"$LOG"
for i in $(seq 1 240); do
  a=$(alive)
  [ "$a" = "0" ] && break
  sleep 20
done

echo "== queue pass $(date) ==" >>"$LOG"
bash run-queue.sh >>"$LOG" 2>&1

echo "== rebuild $(date) ==" >>"$LOG"
node parse-questions.mjs "$BASE/02-text" "$BASE/03-questions/PARSED.jsonl" >>"$LOG" 2>&1
node build-bank.mjs "$BASE/03-questions/PARSED.jsonl" "$BASE/03-questions" "$BASE/02-text" >>"$LOG" 2>&1
node make-manifest.mjs >>"$LOG" 2>&1 || true
date >"$BASE/00-manifest/FINISHED.txt"
echo "== done $(date) ==" >>"$LOG"
