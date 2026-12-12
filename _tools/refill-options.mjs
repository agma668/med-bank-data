// Fill option text the bank is missing, using a fresh parse of the same sources.
// Rules: never overwrite existing option text, never guess a letter, and refuse to match
// a by-number candidate when the source repeats question numbers unless the stems agree.
// Usage: node refill-options.mjs <reparsed.jsonl> [--dry] [--with-answers]
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const QDIR = path.join(BASE, '03-questions');
const inJsonl = process.argv[2];
const dry = process.argv.includes('--dry');
const withAnswers = process.argv.includes('--with-answers');
if (!inJsonl) {
  console.error('usage: node refill-options.mjs <reparsed.jsonl> [--dry] [--with-answers]');
  process.exit(2);
}

const read = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const bank = read(path.join(QDIR, 'BANK.jsonl'));
const fresh = read(inJsonl);

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const toks = (s) => new Set(norm(s).split(' ').filter((t) => t.length > 2));
const sim = (a, b) => {
  const A = toks(a);
  const B = toks(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared++;
  return shared / (A.size + B.size - shared);
};
const LETTERS = ['A', 'B', 'C', 'D'];
const hasAll = (r) => LETTERS.every((L) => r.options[L]);
// Keep a row's flags in step with its options and answer.
const syncFlags = (row) => {
  const flags = new Set(row.flags || []);
  for (const L of LETTERS) {
    if (row.options[L]) flags.delete('missing_' + L);
    else flags.add('missing_' + L);
  }
  if (hasAll(row)) flags.delete('incomplete_options');
  else flags.add('incomplete_options');
  if (row.answer) flags.delete('no_printed_answer');
  else flags.add('no_printed_answer');
  row.flags = [...flags];
};

// index the fresh parse: source -> q_no -> rows
const freshBySource = new Map();
for (const r of fresh) {
  if (r.source_file.startsWith('OTHER:')) continue;
  if (!freshBySource.has(r.source_file)) freshBySource.set(r.source_file, new Map());
  const m = freshBySource.get(r.source_file);
  if (!m.has(r.q_no)) m.set(r.q_no, []);
  m.get(r.q_no).push(r);
}
// a source whose numbers repeat must be matched by stem
const dupSources = new Set();
for (const [s, m] of freshBySource) for (const [, rs] of m) if (rs.length > 1) dupSources.add(s);

const beforeCounts = { four: bank.filter(hasAll).length, answered: bank.filter((r) => r.answer).length };
let touched = 0;
let optionsAdded = 0;
let answersAdded = 0;
let refusedAmbiguous = 0;
const perSource = new Map();

for (const row of bank) {
  if (row.source_file.startsWith('OTHER:')) continue;
  if (hasAll(row)) continue;
  const m = freshBySource.get(row.source_file);
  if (!m) continue;
  const cands = m.get(row.q_no) || [];
  if (!cands.length) continue;

  let pick = null;
  if (cands.length === 1) {
    pick = cands[0];
  } else {
    const scored = cands.map((c) => ({ c, s: sim(c.stem, row.stem) })).sort((a, b) => b.s - a.s);
    // Two different questions share this number: only a clear stem match is safe.
    if (scored[0].s >= 0.55 && (scored.length === 1 || scored[0].s - scored[1].s >= 0.15)) pick = scored[0].c;
    else {
      refusedAmbiguous++;
      continue;
    }
  }

  let changed = false;
  for (const L of LETTERS) {
    if (!row.options[L] && pick.options[L]) {
      row.options[L] = pick.options[L];
      optionsAdded++;
      changed = true;
    }
  }
  if (withAnswers && !row.answer && !row.answer_withheld && pick.answer && !dupSources.has(row.source_file)) {
    if (row.options[pick.answer]) {
      row.answer = pick.answer;
      row.answer_source = pick.answer_source || 'reparse';
      answersAdded++;
      changed = true;
    }
  }

  if (!changed) continue;
  touched++;
  perSource.set(row.source_file, (perSource.get(row.source_file) || 0) + 1);

  syncFlags(row);
}

const report = {
  generated_at: new Date().toISOString(),
  dry_run: dry,
  with_answers: withAnswers,
  rows_touched: touched,
  options_filled: optionsAdded,
  answers_filled: answersAdded,
  refused_ambiguous_number: refusedAmbiguous,
  four_options_before: beforeCounts.four,
  four_options_after: bank.filter(hasAll).length,
  answered_before: beforeCounts.answered,
  answered_after: bank.filter((r) => r.answer).length,
  sources_touched: perSource.size,
  top_sources: [...perSource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
};

if (!dry) {
  const bakDir = path.join(QDIR, '_bak');
  fs.mkdirSync(bakDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(path.join(QDIR, 'BANK.jsonl'), path.join(bakDir, `BANK-prerefill-${stamp}.jsonl`));
  fs.writeFileSync(path.join(QDIR, 'BANK.jsonl'), bank.map((r) => JSON.stringify(r)).join('\n') + '\n');

  // Rows that just became complete no longer belong in the review queue.
  const reviewFile = path.join(BASE, '04-review', 'REVIEW.jsonl');
  if (fs.existsSync(reviewFile)) {
    const complete = new Set(bank.filter(hasAll).map((r) => r.id));
    const review = read(reviewFile).filter((r) => !(complete.has(r.id) && !r.answer));
    fs.writeFileSync(reviewFile, review.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }
  fs.writeFileSync(path.join(QDIR, 'REFILL-REPORT.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
