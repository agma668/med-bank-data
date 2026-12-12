// Recover missing answers from the curated MED website corpus.
// A bank row is matched by exact stem or >=0.85 token Jaccard; the answer letter is then
// mapped through matching option text, and option alignment must agree on at least two
// options whenever the bank already has three or more.
// Usage: node crossref-recover.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const MW_ROOT = path.join(BASE, '05-sorted', 'med-website');
const OUT = path.join(BASE, '03-questions', '_bak');
const LETTERS = ['A', 'B', 'C', 'D'];
const dry = process.argv.includes('--dry');

const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
  const p = path.join(dir, f.name);
  return f.isDirectory() ? walk(p) : f.name.endsWith('.jsonl') ? [p] : [];
});
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s) => new Set(norm(s).split(' ').filter((t) => t.length > 2));

const mw = walk(MW_ROOT).flatMap(readJsonl).filter((x) => LETTERS.includes(x.answer));
const bank = readJsonl(BANK);

// Lookup structures: exact stem -> first match, token -> candidate indices, and one
// precomputed token set per MED website row (built once, not per comparison).
const exact = new Map();
const inverted = new Map();
const mwTokens = mw.map((m) => tokens(m.stem));
for (const [i, m] of mw.entries()) {
  const key = norm(m.stem);
  if (!exact.has(key)) exact.set(key, m);
  for (const t of mwTokens[i]) {
    if (!inverted.has(t)) inverted.set(t, []);
    inverted.get(t).push(i);
  }
}

const optionOverlap = (a, b) => {
  let matched = 0;
  let compared = 0;
  for (const L of LETTERS) {
    if (!a[L] || !b[L]) continue;
    compared++;
    if (norm(a[L]) === norm(b[L])) matched++;
  }
  return { matched, compared };
};

let recovered = 0;
let skipped = 0;
const samples = [];

for (const r of bank) {
  if (r.answer || r.answer_withheld) continue;
  if (!r.stem || r.stem.trim().length < 10) continue;

  // 1. Find the MED website counterpart.
  const bankTokens = tokens(r.stem);
  let best = exact.get(norm(r.stem)) || null;
  let bestSim = best ? 1 : 0;
  let bestExact = Boolean(best);
  if (!best) {
    if (bankTokens.size < 5) continue;
    const candidates = new Set();
    for (const t of bankTokens) for (const i of inverted.get(t) || []) candidates.add(i);
    for (const i of candidates) {
      const mt = mwTokens[i];
      let shared = 0;
      for (const t of bankTokens) if (mt.has(t)) shared++;
      const sim = shared / (bankTokens.size + mt.size - shared);
      if (sim > bestSim) { bestSim = sim; best = mw[i]; bestExact = false; }
    }
    if (bestSim < 0.85) { skipped++; continue; }
  }

  // 2. Option alignment: an answer letter is only safe when the option text agrees.
  const bankOpts = r.options || {};
  const mwOpts = best.options || {};
  const { matched, compared } = optionOverlap(bankOpts, mwOpts);
  const bankOptionCount = LETTERS.filter((L) => bankOpts[L]).length;
  if (bankOptionCount >= 3 && matched < 2) { skipped++; continue; }
  if (compared >= 3 && matched < 2) { skipped++; continue; }

  // 3. Map the MED website answer letter onto the bank's letters by option text.
  const mwAnswerText = mwOpts[best.answer];
  let mapped = best.answer;
  if (mwAnswerText) {
    for (const L of LETTERS) {
      if (bankOpts[L] && norm(bankOpts[L]) === norm(mwAnswerText)) { mapped = L; break; }
    }
  }
  if (!bankOpts[mapped] && bankOptionCount >= 3) { skipped++; continue; }

  r.answer = mapped;
  r.answer_source = 'med-website-crossref';
  r.flags = r.flags || [];
  if (!r.flags.includes('crossref_recovered')) r.flags.push('crossref_recovered');
  recovered++;
  if (samples.length < 5) samples.push({ id: r.id, answer: best.answer, sim: bestSim.toFixed(2), exact: bestExact, optMatch: matched, optTotal: compared });
}

if (!dry) {
  fs.mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(BANK, path.join(OUT, `BANK-pre-crossref-${stamp}.jsonl`));
  fs.writeFileSync(BANK, bank.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
console.log(dry ? 'DRY RUN' : 'written', '| recovered:', recovered, 'skipped:', skipped);
console.log('samples:', JSON.stringify(samples, null, 1));
