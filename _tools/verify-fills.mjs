// Verify re-OCR option fills against their source PDF page.
// A fill is a match when its text appears in that page's text (normalised substring or
// all significant tokens present). Fills whose page text is missing/unreadable are
// reported separately and reverted when --revert is passed.
// Usage: node verify-fills.mjs [--revert]
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const BAK = path.join(BASE, '03-questions', '_bak', 'BANK.pre-crossref.jsonl');
const revert = process.argv.includes('--revert');

const read = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const bank = read(BANK);
const bak = new Map(read(BAK).map((r) => [r.id, r]));

// source_file -> its 02-text file
const textIndex = new Map();
(function walk(dir) {
  const skip = new Set(['_bak300', '_probe']);
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (!skip.has(f.name)) walk(p); }
    else if (f.name.endsWith('.txt')) textIndex.set(f.name.replace(/\.txt$/, ''), p);
  }
})(path.join(BASE, '02-text'));

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((t) => t.length >= 3);

function pageText(file, pageNum) {
  const raw = fs.readFileSync(file, 'utf8');
  const marks = [...raw.matchAll(/===== PAGE (\d+)[^\n]*=====/g)];
  for (let i = 0; i < marks.length; i++) {
    if (parseInt(marks[i][1], 10) !== pageNum) continue;
    const start = marks[i].index + marks[i][0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index : raw.length;
    return raw.slice(start, end);
  }
  return null;
}

function check(text, pageNorm) {
  const n = norm(text);
  if (!n) return false;
  if (pageNorm.includes(n)) return true;
  const ts = tokens(text);
  if (!ts.length) return false;
  // tolerate OCR spacing/punctuation differences: every token must appear somewhere
  return ts.every((t) => pageNorm.includes(t));
}

const fills = [];
for (const r of bank) {
  const b = bak.get(r.id);
  if (!b || !r.options) continue;
  for (const L of ['A', 'B', 'C', 'D']) {
    if (b.options?.[L] || !r.options[L]) continue;
    fills.push({ id: r.id, source_file: r.source_file, source_page: r.source_page, q_no: r.q_no, letter: L, text: r.options[L] });
  }
}

const pageCache = new Map();
const results = [];
for (const f of fills) {
  const file = textIndex.get(f.source_file);
  let verdict = 'no-source-text';
  if (file && f.source_page) {
    const key = f.source_file + '#' + f.source_page;
    if (!pageCache.has(key)) pageCache.set(key, pageText(file, f.source_page));
    const page = pageCache.get(key);
    if (page === null) verdict = 'page-not-found';
    else if (!page.trim()) verdict = 'empty-page-text';
    else verdict = check(f.text, norm(page)) ? 'match' : 'mismatch';
  }
  results.push({ ...f, verdict });
}

const counts = results.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {});
console.log('fills checked:', results.length, JSON.stringify(counts));
for (const r of results.filter((x) => x.verdict !== 'match')) {
  console.log(`  [${r.verdict}] ${r.id} ${r.letter}=${JSON.stringify(r.text)} (page ${r.source_page})`);
}

const report = {
  generated_at: new Date().toISOString(),
  fills: results.length,
  counts,
  details: results,
};
fs.writeFileSync(path.join(BASE, '00-manifest', 'RECOVERY-VERIFY.json'), JSON.stringify(report, null, 2));

if (revert) {
  const bad = new Set(results.filter((r) => r.verdict !== 'match').map((r) => r.id + '\u0000' + r.letter));
  let n = 0;
  for (const r of bank) {
    if (!r.options) continue;
    for (const L of ['A', 'B', 'C', 'D']) {
      if (bad.has(r.id + '\u0000' + L)) { r.options[L] = null; n++; }
    }
  }
  fs.writeFileSync(BANK, bank.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log('reverted:', n, 'slots');
  const inc = bank.filter((r) => !['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L]));
  console.log('incomplete now:', inc.length, 'four-option:', bank.length - inc.length);
}
