// Re-score the cached page OCR for every verified fill using fuzzy token matching,
// so OCR misspellings ("iditlusion" for "diffusion") do not fail a real fill.
// Reads 00-manifest/RECOVERY-VERIFY-FINAL.json + 00-manifest/ocr-pages/*.txt.
// Usage: node rescore-fills.mjs [--revert]
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const IN = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY-FINAL.json');
const OUT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY-SCORED.json');
const CACHE = path.join(BASE, '00-manifest', 'ocr-pages');
const revert = process.argv.includes('--revert');

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((t) => t.length >= 3);

function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
const tolerance = (t) => (t.length >= 10 ? 2 : t.length >= 6 ? 1 : 0);

function overlap(text, pageTokens) {
  const ts = tokens(text);
  if (!ts.length) return { score: 0, matched: [], missed: ts };
  const set = new Set(pageTokens);
  const matched = [];
  const missed = [];
  for (const t of ts) {
    if (set.has(t)) { matched.push(t); continue; }
    const tol = tolerance(t);
    const hit = tol > 0 && pageTokens.some((p) => Math.abs(p.length - t.length) <= tol && editDistance(t, p) <= tol);
    if (hit) matched.push(t + '~');
    else missed.push(t);
  }
  return { score: +(matched.length / ts.length).toFixed(3), matched, missed };
}

const data = JSON.parse(fs.readFileSync(IN, 'utf8'));
const results = [];
for (const r of data.results) {
  const pages = r.scores.map((s) => s.page);
  let best = { page: null, score: -1, matched: [], missed: [] };
  let bestStem = 0;
  for (const p of pages) {
    const file = path.join(CACHE, `${r.source_file}__p${p}.txt`);
    if (!fs.existsSync(file)) continue;
    const pageTokens = fs.readFileSync(file, 'utf8').split(' ').filter(Boolean);
    const o = overlap(r.text, pageTokens);
    if (o.score > best.score) best = { page: p, ...o };
    bestStem = Math.max(bestStem, overlap(r.stem, pageTokens).score);
  }
  const isCode = !/\s/.test(r.text) && /\d/.test(r.text) && r.text.length >= 6;
  const verdict = isCode ? 'garbage' : best.score >= 0.75 ? 'confirmed' : best.score >= 0.5 ? 'unclear' : 'not-found';
  results.push({
    id: r.id, source_file: r.source_file, source_page: r.source_page, q_no: r.q_no, letter: r.letter,
    text: r.text, stem: r.stem, page: best.page, score: +Math.max(best.score, 0).toFixed(3),
    stem_score: bestStem, matched: best.matched, missed: best.missed, verdict,
  });
}
const counts = results.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {});
fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), counts, results }, null, 2));
console.log('verdicts:', JSON.stringify(counts));

for (const r of results) {
  if (r.verdict !== 'confirmed') console.log(`${r.verdict.padEnd(9)} ${r.score.toFixed(2)} stem=${r.stem_score.toFixed(2)} ${r.letter} ${JSON.stringify(r.text).slice(0, 42)} | ${r.source_file}#${r.q_no} p${r.source_page}->${r.page} missed=${JSON.stringify(r.missed)}`);
}

if (revert) {
  const bank = fs.readFileSync(BANK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const bad = new Set(results.filter((r) => r.verdict === 'not-found' || r.verdict === 'garbage').map((r) => r.id + '\u0000' + r.letter));
  let rn = 0;
  for (const row of bank) {
    if (!row.options) continue;
    for (const L of ['A', 'B', 'C', 'D']) if (bad.has(row.id + '\u0000' + L)) { row.options[L] = null; rn++; }
  }
  fs.writeFileSync(BANK, bank.map((row) => JSON.stringify(row)).join('\n') + '\n');
  const inc = bank.filter((row) => !['A', 'B', 'C', 'D'].every((L) => row.options && row.options[L]));
  console.log('reverted:', rn, '| incomplete:', inc.length, '| four-option:', bank.length - inc.length);
}
