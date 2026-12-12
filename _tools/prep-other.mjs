// Normalise the earlier OCR libraries into page-marked text the parser understands.
// Source: 05-other-extracts/<library>/**.txt  ->  02-text/_other/<library>__<name>.txt
// Never edits the originals; only rewrites the "--- PDF page n ---" markers.
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'D:/MED-BANK/05-other-extracts';
const OUT = 'D:/MED-BANK/02-text/_other';
const SKIP = /^(00 - Index|README)\.txt$/i;
const MARK = /^-{2,}\s*PDF page\s+(\d+)\s*-{2,}\s*$/i;

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.name.toLowerCase().endsWith('.txt') && !SKIP.test(e.name)) acc.push(p);
  }
  return acc;
}

fs.mkdirSync(OUT, { recursive: true });
const files = walk(SRC).sort();
const index = [];
const used = new Set();

for (const file of files) {
  const rel = path.relative(SRC, file).split(path.sep);
  const library = rel[0];
  const base = path.basename(file, '.txt').replace(/[\\/:*?"<>|]/g, '-').trim();
  let name = `${library}__${base}`;
  if (used.has(name)) {
    let n = 2;
    while (used.has(`${name}~${n}`)) n++;
    name = `${name}~${n}`;
  }
  used.add(name);

  const raw = fs.readFileSync(file, 'utf8');
  let pages = 0;
  const body = raw
    .split(/\r?\n/)
    .map((line) => {
      const m = line.match(MARK);
      if (!m) return line;
      pages++;
      return `===== PAGE ${m[1]} [ocr:${library}] =====`;
    })
    .join('\n');

  fs.writeFileSync(path.join(OUT, `${name}.txt`), body);
  fs.writeFileSync(
    path.join(OUT, `${name}.meta.json`),
    JSON.stringify({ source_txt: file.replace(/\\/g, '/'), library, pages }, null, 2)
  );
  index.push({ name, library, pages, bytes: body.length });
}

fs.writeFileSync(path.join(SRC, 'SOURCES.json'), JSON.stringify(index, null, 2));
console.log(JSON.stringify({ converted: index.length, pages: index.reduce((a, b) => a + b.pages, 0) }, null, 2));
