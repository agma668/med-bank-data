// Per-file chooser for the 400-DPI redo. compare-restore.mjs used byte size,
// which keeps a 400-DPI pass that has more noise but fewer clean option lines.
// Here we score by detected option lines (the thing that decides whether a
// question is usable) and keep whichever pass wins; ties keep the 400-DPI text.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const TEXT = path.join(BASE, '02-text');
const BAK = path.join(TEXT, '_bak300');

const list = fs
  .readFileSync(path.join(BASE, '00-manifest', 'redo-300.txt'), 'utf8')
  .split('\n')
  .map((s) => s.replace(/\r$/, ''))
  .filter(Boolean);

const OPT = /^[ \t]*[A-D][).][ \t]+\S/gm;
const NUM = /^[ \t]*\d{1,3}[).][ \t]+\S/gm;
const answer = (txt) => ({
  opts: (txt.match(OPT) || []).length,
  qs: (txt.match(NUM) || []).length,
});

let restored = 0;
let kept = 0;
let skipped = 0;
const restoredFiles = [];
for (const pdf of list) {
  const rel = pdf.replace('D:/MED-BANK/01-pdfs/', '');
  const dir = path.dirname(rel);
  const base = path.basename(pdf, '.pdf');
  const curTxt = path.join(TEXT, dir, base + '.txt');
  const curMeta = path.join(TEXT, dir, base + '.meta.json');
  const oldTxt = path.join(BAK, dir, base + '.txt');
  const oldMeta = path.join(BAK, dir, base + '.meta.json');
  if (!fs.existsSync(oldTxt) || !fs.existsSync(curTxt)) {
    skipped++;
    continue;
  }
  const a = answer(fs.readFileSync(oldTxt, 'utf8'));
  const b = answer(fs.readFileSync(curTxt, 'utf8'));
  if (a.opts > b.opts) {
    fs.copyFileSync(oldTxt, curTxt);
    if (fs.existsSync(oldMeta)) fs.copyFileSync(oldMeta, curMeta);
    restored++;
    restoredFiles.push(`${base}: 400dpi ${b.opts} opts -> kept 300dpi ${a.opts} opts`);
  } else {
    kept++;
  }
}
console.log(`option-count chooser: kept 400dpi ${kept}, restored 300dpi ${restored}, skipped ${skipped}`);
restoredFiles.forEach((l) => console.log('  ' + l));
