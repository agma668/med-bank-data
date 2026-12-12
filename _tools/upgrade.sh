#!/usr/bin/env bash
# Re-OCR the early 300-DPI sources at 400 DPI (300 DPI lost ~30% of options),
# 3 at a time, keeping the old text wherever the new pass comes out worse.
BASE=/d/MED-BANK
LOG=$BASE/00-manifest/upgrade.log
BAK=$BASE/02-text/_bak300
cd "$BASE/_tools" || exit 1

echo "== waiting for finish.sh $(date) ==" >>"$LOG"
for i in $(seq 1 900); do
  [ -f "$BASE/00-manifest/FINISHED.txt" ] && break
  sleep 20
done
[ -f "$BASE/00-manifest/FINISHED.txt" ] || { echo "finish.sh never completed; aborting" >>"$LOG"; exit 1; }

# finish.sh writes FINISHED.txt after its queue pass; make sure no extractor is
# still writing text (400 DPI at >3 concurrent node processes thrashes the box).
alive() {
  powershell.exe -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object {\$_.CommandLine -like '*extract.mjs*'}).Count" 2>/dev/null | tr -d '\r\n '
}
echo "== waiting for 0 active extractors $(date) ==" >>"$LOG"
for i in $(seq 1 900); do
  a=$(alive)
  [ "$a" = "0" ] && break
  sleep 20
done

node -e '
const fs=require("fs"),path=require("path");
const out=[];
(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);
 if(e.isDirectory()){if(!e.name.startsWith("_"))walk(p);}
 else if(e.name.endsWith(".meta.json")){const m=JSON.parse(fs.readFileSync(p,"utf8"));
  if(m.dpi===300&&m.ocr_pages>0)out.push(m.source);}}})( "D:/MED-BANK/02-text");
fs.writeFileSync("D:/MED-BANK/00-manifest/redo-300.txt",out.join("\n")+"\n");
console.log(out.length+" files at 300dpi queued for 400dpi");' >>"$LOG" 2>&1

cat >"$BASE/_tools/_one-redo.sh" <<'ONE'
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
ONE
chmod +x "$BASE/_tools/_one-redo.sh"

echo "== redo at 400dpi $(date) ==" >>"$LOG"
# 3 workers: 400 DPI is memory hungry; more thrashes the machine.
tr -d '\r' <"$BASE/00-manifest/redo-300.txt" | grep -v '^$' | xargs -d '\n' -P 3 -I{} bash "$BASE/_tools/_one-redo.sh" "{}"

echo "== keeping the better text per file $(date) ==" >>"$LOG"
node compare-restore.mjs >>"$LOG" 2>&1

echo "== rebuild $(date) ==" >>"$LOG"
node parse-questions.mjs "$BASE/02-text" "$BASE/03-questions/PARSED.jsonl" >>"$LOG" 2>&1
node build-bank.mjs "$BASE/03-questions/PARSED.jsonl" "$BASE/03-questions" "$BASE/02-text" >>"$LOG" 2>&1
node make-manifest.mjs >>"$LOG" 2>&1
date >"$BASE/00-manifest/UPGRADE-DONE.txt"
echo "== upgrade done $(date) ==" >>"$LOG"
