// Merge parsed rows from PDF sources into the existing bank, without rebuilding it.
// Same guarantees as merge-other.mjs (never overwrite, never invent, drop damaged OCR)
// but rows keep their real PDF source_file and "<pdf>#<n>" ids, so provenance stays honest.
// Usage: node merge-pdf.mjs <parsed.jsonl> <batch-name>
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const QDIR = path.join(BASE, '03-questions');
const inJsonl = process.argv[2];
const batch = process.argv[3] || 'batch';
const ratioArg = process.argv.indexOf('--min-ratio');
// Share of a file's questions that must come out with all four options. The default
// protects the bank from damaged OCR; a verified high-DPI scan of a known paper can
// pass a lower floor, because the bank keeps incomplete-but-real rows flagged.
const minRatio = ratioArg === -1 ? 0.5 : Number(process.argv[ratioArg + 1]);
if (!inJsonl) {
  console.error('usage: node merge-pdf.mjs <parsed.jsonl> <batch-name> [--min-ratio 0.5]');
  process.exit(2);
}

const read = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const bank = read(path.join(QDIR, 'BANK.jsonl'));
const rows = read(inJsonl);

const norm = (s) =>
  (s || '').toLowerCase().replace(/[\u2018\u2019\u201c\u201d]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
const fp = (r) => norm(r.stem) + '||' + ['A', 'B', 'C', 'D'].map((L) => norm(r.options[L])).join('|');
const loose = (r) => norm(r.stem).split(' ').slice(0, 12).join(' ');
const hasAll = (r) => ['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L]);
const isQuestion = (r) => ['A', 'B', 'C', 'D'].some((L) => r.options && r.options[L]) && (r.stem || '').trim().length >= 10;

// A page whose OCR read across the gutter holds fragments of several questions at
// once. Those rows cannot be repaired without guessing, so they are dropped.
const LEAK = /correct option|for more questions|click here/i;
const looksMerged = (r) => {
  const s = r.stem || '';
  if (LEAK.test(s)) return true;
  if (s.length > 300) return true;
  if ((s.match(/\?/g) || []).length > 1) return true;
  if ((s.match(/\b[A-E]\s*[.)]\s/g) || []).length >= 2) return true;
  return ['A', 'B', 'C', 'D'].some((L) => r.options[L] && LEAK.test(r.options[L]));
};

// A late OCR pass can splice the start of the next question into an option. That row
// holds text that does not belong to it, so it is dropped rather than flagged.
const NEXT_Q = /\bQ\.?\s*\d{1,3}\b/;
const hasBleed = (r) => ['A', 'B', 'C', 'D'].some((L) => r.options[L] && NEXT_Q.test(r.options[L]));

const WATERMARK = /scanned (?:with|by)[^|]*|camscanner|falkf aff/gi;
const clean = (s) =>
  s == null
    ? s
    : s.replace(WATERMARK, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([.,?])/g, '$1').trim();

const ocrNoise = (r) => {
  const t = (r.stem || '') + ' ' + ['A', 'B', 'C', 'D'].map((L) => r.options[L] || '').join(' ');
  return (t.match(/[|\[\]{}<>~^`]/g) || []).length > 4;
};

// ---- per-file quality gate
const bySource = new Map();
for (const r of rows) {
  if (!bySource.has(r.source_file)) bySource.set(r.source_file, []);
  bySource.get(r.source_file).push(r);
}
const perFile = [];
const accepted = [];
let mergedDropped = 0;
for (const [file, rs] of [...bySource.entries()].sort()) {
  const all = rs.filter(isQuestion);
  const qs = all.filter((r) => !looksMerged(r) && !hasBleed(r));
  mergedDropped += all.length - qs.length;
  const ratio = qs.length ? qs.filter(hasAll).length / qs.length : 0;
  const ok = qs.length >= 3 && ratio >= minRatio;
  perFile.push({
    file,
    rows: rs.length,
    questions: qs.length,
    four_options: qs.filter(hasAll).length,
    answered: qs.filter((r) => r.answer).length,
    ratio: +ratio.toFixed(2),
    accepted: ok,
  });
  if (ok) accepted.push(...qs);
}

// ---- dedupe against the bank and within this batch
const seen = new Map();
const looseSeen = new Map();
for (const r of bank) {
  seen.set(fp(r), r.id);
  const l = loose(r);
  if (l.length > 40) looseSeen.set(l, r.id);
}

let dupExact = 0;
let dupNear = 0;
const added = [];
const idUsed = new Set(bank.map((r) => r.id));
for (const r of accepted) {
  const f = fp(r);
  const l = loose(r);
  if (seen.has(f)) { dupExact++; continue; }
  if (l.length > 40 && looseSeen.has(l)) { dupNear++; continue; }

  // Ids must stay unique even when a paper restarts at Q1 inside one PDF.
  let id = `${r.source_file}#${r.q_no}`;
  let n = 2;
  while (idUsed.has(id)) id = `${r.source_file}#${r.q_no}~${n++}`;
  idUsed.add(id);

  const flags = new Set();
  if (!hasAll(r)) flags.add('incomplete_options');
  if (!r.answer) flags.add('no_printed_answer');
  if (r.answer && !r.options[r.answer]) flags.add('answer_option_missing');
  if (ocrNoise(r)) flags.add('ocr_noise');

  added.push({
    id,
    source_file: r.source_file,
    source_page: r.source_page ?? null,
    section: r.section ?? null,
    q_no: r.q_no,
    stem: clean(r.stem),
    options: { A: clean(r.options.A), B: clean(r.options.B), C: clean(r.options.C), D: clean(r.options.D) },
    answer: r.answer ?? null,
    answer_source: r.answer_source ?? null,
    printed_note: r.printed_note ?? null,
    explanation: null,
    flags: [...flags],
    duplicate_of: null,
  });
  seen.set(f, id);
  if (l.length > 40) looseSeen.set(l, id);
}

// ---- back up, then append
const bakDir = path.join(QDIR, '_bak');
fs.mkdirSync(bakDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.copyFileSync(path.join(QDIR, 'BANK.jsonl'), path.join(bakDir, `BANK-${stamp}.jsonl`));

const merged = [...bank, ...added];
fs.writeFileSync(path.join(QDIR, 'BANK.jsonl'), merged.map((r) => JSON.stringify(r)).join('\n') + '\n');

// ---- by-source files for the new sources
const srcDir = path.join(QDIR, 'by-source');
fs.mkdirSync(srcDir, { recursive: true });
for (const { file } of perFile) {
  const mine = merged.filter((r) => r.source_file === file);
  if (!mine.length) continue;
  fs.writeFileSync(path.join(srcDir, file + '.jsonl'), mine.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

// ---- review queue: new rows that need a human look
const reviewFile = path.join(BASE, '04-review', 'REVIEW.jsonl');
const existingReview = fs.existsSync(reviewFile) ? read(reviewFile) : [];
const reviewIds = new Set(existingReview.map((r) => r.id));
const newReview = added.filter(
  (r) => !hasAll(r) || r.flags.includes('ocr_noise') || (r.stem || '').trim().length < 10
);
const freshReview = newReview.filter((r) => !reviewIds.has(r.id));
fs.writeFileSync(
  reviewFile,
  [...existingReview, ...freshReview].map((r) => JSON.stringify(r)).join('\n') + '\n'
);

// ---- stats + index, recounted from the merged bank
const byFile = new Map();
for (const r of merged) byFile.set(r.source_file, (byFile.get(r.source_file) || 0) + 1);
const answeredTotal = merged.filter((r) => r.answer).length;
const fourTotal = merged.filter(hasAll).length;
const stats = {
  generated_at: new Date().toISOString(),
  parsed_rows: rows.length,
  unique_questions: merged.length,
  duplicates_exact_this_batch: dupExact,
  duplicates_near_this_batch: dupNear,
  with_all_four_options: fourTotal,
  answered_total: answeredTotal,
  answered_pct: +((answeredTotal / merged.length) * 100).toFixed(1),
  sources: byFile.size,
  last_batch: {
    name: batch,
    added: added.length,
    added_answered: added.filter((r) => r.answer).length,
    added_all_four_options: added.filter(hasAll).length,
    dropped_column_merge: mergedDropped,
    files_accepted: perFile.filter((f) => f.accepted).length,
    files_rejected: perFile.filter((f) => !f.accepted).map((f) => f.file),
    min_four_option_ratio: minRatio,
  },
};
fs.writeFileSync(path.join(QDIR, 'STATS.json'), JSON.stringify({ stats, perFile }, null, 2));

const md = ['# Question bank index', '', `Generated ${stats.generated_at}`, ''];
md.push('| Source file | Questions | 4 options | Answered |');
md.push('|---|---|---|---|');
for (const [file, n] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const mine = merged.filter((r) => r.source_file === file);
  md.push(`| ${file} | ${n} | ${mine.filter(hasAll).length} | ${mine.filter((r) => r.answer).length} |`);
}
md.push('', '## Totals', '');
for (const [k, v] of Object.entries(stats)) if (typeof v !== 'object') md.push(`- **${k}**: ${v}`);
fs.writeFileSync(path.join(QDIR, 'INDEX.md'), md.join('\n'));

const report = { ...stats, per_file: perFile };
fs.writeFileSync(path.join(QDIR, `${batch.toUpperCase()}-REPORT.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...stats, per_file: perFile }, null, 2));
