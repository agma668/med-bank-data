// Map the rejected OCR-library files to the USB's PDFs so re-OCR work is only spent
// on papers the bank does not already hold. Read-only: prints a JSON map.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const report = JSON.parse(fs.readFileSync(path.join(BASE, '03-questions', 'OTHER-REPORT.json'), 'utf8'));
const rejected = report.per_file.filter((f) => !f.accepted).map((f) => f.file);

const bank = fs
  .readFileSync(path.join(BASE, '03-questions', 'BANK.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));
const bankPdfSources = new Set(bank.map((r) => r.source_file).filter((s) => !s.startsWith('OTHER:')));

const pdfs = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.toLowerCase().endsWith('.pdf')) pdfs.push(p);
  }
})(path.join(BASE, '01-pdfs'));

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/unit\s*#?\s*0*(\d+)/g, 'unit$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const tokens = (s) => new Set(norm(s).split(' ').filter((t) => t.length > 2 && !/^(the|and|for|with|session|prep|titans|kips|2025|ocr)$/.test(t)));

// Jaccard over meaningful tokens.
function score(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / new Set([...A, ...B]).size;
}

const out = rejected.map((file) => {
  const bare = file.replace(/^(KIPS-OCR|MCQ-OCR|Study-OCR)__/, '');
  const ranked = pdfs
    .map((p) => ({ pdf: path.relative(BASE, p).replace(/\\/g, '/'), s: score(bare, path.basename(p, '.pdf')) }))
    .sort((a, b) => b.s - a.s);
  const top = ranked[0];
  const onUsb = top.s >= 0.5;
  const inBank = onUsb && bankPdfSources.has(path.basename(top.pdf, '.pdf'));
  return {
    file,
    bare,
    usb_pdf: onUsb ? top.pdf : null,
    match: +top.s.toFixed(2),
    already_in_bank: inBank,
  };
});

// Group the same paper across libraries (identical library file names differ only by prefix).
const groups = new Map();
for (const r of out) {
  const key = norm(r.bare).replace(/\b(1|2)\b/g, '');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}

console.log(
  JSON.stringify(
    {
      rejected: out.length,
      unique_papers: groups.size,
      on_usb: out.filter((r) => r.usb_pdf).length,
      already_in_bank: out.filter((r) => r.already_in_bank).length,
      need_pdf: out.filter((r) => !r.usb_pdf).length,
      map: out,
    },
    null,
    1
  )
);
