// After the 400-DPI redo, restore the 300-DPI text for any file that came out worse.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const TEXT = path.join(BASE, '02-text');
const BAK = path.join(TEXT, '_bak300');

const list = fs
  .readFileSync(path.join(BASE, '00-manifest', 'redo-300.txt'), 'utf8')
  .split('\n')
  .filter(Boolean);

let kept = 0;
let reverted = 0;
for (const pdf of list) {
  const rel = pdf.replace('D:/MED-BANK/01-pdfs/', '');
  const dir = path.dirname(rel);
  const base = path.basename(pdf, '.pdf');
  const newTxt = path.join(TEXT, dir, base + '.txt');
  const newMeta = path.join(TEXT, dir, base + '.meta.json');
  const oldTxt = path.join(BAK, dir, base + '.txt');
  const oldMeta = path.join(BAK, dir, base + '.meta.json');
  if (!fs.existsSync(oldTxt)) continue;
  if (!fs.existsSync(newTxt)) {
    // redo produced nothing: put the old one back
    fs.copyFileSync(oldTxt, newTxt);
    if (fs.existsSync(oldMeta)) fs.copyFileSync(oldMeta, newMeta);
    reverted++;
    continue;
  }
  const oldChars = fs.statSync(oldTxt).size;
  const newChars = fs.statSync(newTxt).size;
  if (newChars < oldChars * 0.85) {
    fs.copyFileSync(oldTxt, newTxt);
    if (fs.existsSync(oldMeta)) fs.copyFileSync(oldMeta, newMeta);
    reverted++;
  } else {
    kept++;
  }
}
console.log(`400dpi kept: ${kept}, reverted to 300dpi: ${reverted}`);
