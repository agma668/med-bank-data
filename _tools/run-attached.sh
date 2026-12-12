#!/usr/bin/env bash
cd /d/MED-BANK/_tools
for n in 1 2 3 4 5 6 7 8 9 10; do
  before=$(node -e "try{console.log(require('D:/MED-BANK/00-manifest/RECOVERY-VERIFY-ATTACHED.json').results.length)}catch(e){console.log(0)}")
  echo "=== attempt $n, results before: $before ==="
  node --max-old-space-size=2048 verify-fills-attached.mjs 2>&1 | grep -v "getPathGenerator\|Image too small\|Line cannot\|Estimating\|diacritics"
  after=$(node -e "console.log(require('D:/MED-BANK/00-manifest/RECOVERY-VERIFY-ATTACHED.json').results.length)")
  echo "=== attempt $n done, results after: $after ==="
  if [ "$after" -ge 116 ]; then echo ALLDONE; break; fi
  if [ "$after" -le "$before" ]; then echo NOPROGRESS; break; fi
done
