// Merge parsed rows from the earlier OCR libraries into the existing bank.
// Rules: never overwrite an existing row, never invent text, drop files whose OCR
// is too damaged to yield real options, and keep every id unique.
// Usage: node merge-other.mjs <other.jsonl>
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const QDIR = path.join(BASE, '03-questions');
const inJsonl = process.argv[2] || path.join(QDIR, 'OTHER.jsonl');

const read = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const bank = read(path.join(QDIR, 'BANK.jsonl'));
const other = read(inJsonl);

const norm = (s) =>
  (s || '').toLowerCase().replace(/[\u2018\u2019\u201c\u201d]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
const fp = (r) => norm(r.stem) + '||' + ['A', 'B', 'C', 'D'].map((L) => norm(r.options[L])).join('|');
const loose = (r) => norm(r.stem).split(' ').slice(0, 12).join(' ');
const hasAll = (r) => ['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L]);
const isQuestion = (r) => ['A', 'B', 'C', 'D'].some((L) => r.options && r.options[L]) && (r.stem || '').trim().length >= 10;

// Two-column papers interleave when OCR reads across the gutter, producing a "stem"
// that holds fragments of several questions. Those rows are not recoverable, so they
// are dropped rather than guessed at.
const LEAK = /correct option|for more questions|click here/i;
const looksMerged = (r) => {
  const s = r.stem || '';
  if (LEAK.test(s)) return true;
  if (s.length > 300) return true;
  if ((s.match(/\?/g) || []).length > 1) return true;
  if ((s.match(/\b[A-E]\s*[.)]\s/g) || []).length >= 2) return true;
  return ['A', 'B', 'C', 'D'].some((L) => r.options[L] && LEAK.test(r.options[L]));
};

// ---- per-file quality gate: a file that cannot produce four readable options
// for most of its questions is OCR debris, not a source.
const bySource = new Map();
for (const r of other) {
  if (!bySource.has(r.source_file)) bySource.set(r.source_file, []);
  bySource.get(r.source_file).push(r);
}
const perFile = [];
const accepted = [];
let mergedDropped = 0;
for (const [file, rows] of [...bySource.entries()].sort()) {
  const all = rows.filter(isQuestion);
  const qs = all.filter((r) => !looksMerged(r));
  mergedDropped += all.length - qs.length;
  const ratio = qs.length ? qs.filter(hasAll).length / qs.length : 0;
  const ok = qs.length >= 3 && ratio >= 0.5;
  perFile.push({ file, rows: rows.length, questions: qs.length, four_options: qs.filter(hasAll).length, ratio: +ratio.toFixed(2), accepted: ok });
  if (ok) accepted.push(...qs);
}

// ---- dedupe against the existing bank and within the new rows
const seen = new Map();
const looseSeen = new Map();
for (const r of bank) {
  seen.set(fp(r), r.id);
  const l = loose(r);
  if (l.length > 40) looseSeen.set(l, r.id);
}

// Scanner watermarks ride along in the OCR text of several papers; drop the watermark
// itself and leave the real stem/option wording untouched.
const WATERMARK = /scanned (?:with|by)[^|]*|camscanner|falkf aff/gi;
const clean = (s) =>
  s == null
    ? s
    : s
        .replace(WATERMARK, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+([.,?])/g, '$1')
        .trim();

let dupExact = 0;
let dupNear = 0;
const added = [];
const idUsed = new Set(bank.map((r) => r.id));
for (const r of accepted) {
  const f = fp(r);
  const l = loose(r);
  if (seen.has(f)) { dupExact++; continue; }
  if (l.length > 40 && looseSeen.has(l)) { dupNear++; continue; }

  let id = `OTHER-${r.source_file}#${r.q_no}`;
  let n = 2;
  while (idUsed.has(id)) id = `OTHER-${r.source_file}#${r.q_no}~${n++}`;
  idUsed.add(id);

  const flags = new Set(r.flags || []);
  if (!hasAll(r)) flags.add('incomplete_options');
  if (!r.answer) flags.add('no_printed_answer');
  if (r.answer && !r.options[r.answer]) flags.add('answer_option_missing');

  const row = {
    id,
    source_file: `OTHER:${r.source_file}`,
    source_page: r.source_page ?? null,
    section: r.section ?? null,
    q_no: r.q_no,
    stem: clean(r.stem),
    options: { A: clean(r.options.A ?? null), B: clean(r.options.B ?? null), C: clean(r.options.C ?? null), D: clean(r.options.D ?? null) },
    answer: r.answer ?? null,
    answer_source: r.answer_source ?? null,
    printed_note: r.printed_note ?? null,
    explanation: null,
    flags: [...flags],
    duplicate_of: null,
  };
  added.push(row);
  seen.set(f, id);
  if (l.length > 40) looseSeen.set(l, id);
}

// ---- back up, then write the merged bank
const bakDir = path.join(QDIR, '_bak');
fs.mkdirSync(bakDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.copyFileSync(path.join(QDIR, 'BANK.jsonl'), path.join(bakDir, `BANK-${stamp}.jsonl`));

const merged = [...bank, ...added];
fs.writeFileSync(path.join(QDIR, 'BANK.jsonl'), merged.map((r) => JSON.stringify(r)).join('\n') + '\n');

const report = {
  generated_at: new Date().toISOString(),
  other_rows_parsed: other.length,
  files_rejected: perFile.filter((f) => !f.accepted).map((f) => f.file),
  files_accepted: perFile.filter((f) => f.accepted).length,
  added: added.length,
  dropped_column_merge: mergedDropped,
  duplicates_exact: dupExact,
  duplicates_near: dupNear,
  bank_before: bank.length,
  bank_after: merged.length,
  added_answered: added.filter((r) => r.answer).length,
  added_all_four_options: added.filter(hasAll).length,
  per_file: perFile,
};
fs.writeFileSync(path.join(QDIR, 'OTHER-REPORT.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, per_file: undefined }, null, 2));
